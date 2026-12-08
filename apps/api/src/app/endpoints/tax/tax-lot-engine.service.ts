import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import type { TaxProfile } from '@ghostfolio/common/interfaces';
import {
  computeTaxEstimate,
  getRealizedGainLossByTerm,
  roundToCents,
  runTaxLotEngine,
  TaxAssetKind,
  TaxEngineResult,
  TaxSourceEvent
} from '@ghostfolio/common/tax-helper';
import { getTaxYearRules } from '@ghostfolio/common/tax-rules';

import { BadRequestException, Injectable } from '@nestjs/common';
import { TaxComputationRun, TaxLotSource } from '@prisma/client';

export interface TaxRecomputeResult {
  engineResult: TaxEngineResult;
  run: TaxComputationRun;
}

/**
 * Collects source events (Ghostfolio orders, grid bot fills, tax
 * income events, opening lots), runs the pure lot engine from
 * libs/common and persists the outcome as a versioned
 * TaxComputationRun (INTEGRATION_PLAN.md §T.3/§T.4). Lots are
 * materialized with deterministic ids (`SOURCE:sourceRefId`) so
 * rebuilds upsert the same rows and specific-ID elections stay stable.
 */
@Injectable()
export class TaxLotEngineService {
  public constructor(private readonly prismaService: PrismaService) {}

  public async collectEvents({
    userId
  }: {
    userId: string;
  }): Promise<TaxSourceEvent[]> {
    const [accounts, orders, fills, incomeEvents, openingLots] =
      await Promise.all([
        this.prismaService.account.findMany({ where: { userId } }),
        this.prismaService.order.findMany({
          include: { SymbolProfile: true },
          orderBy: { date: 'asc' },
          where: { userId }
        }),
        this.prismaService.gridBotTradeFill.findMany({
          include: { gridBot: { select: { accountId: true } } },
          orderBy: { tradedAt: 'asc' },
          where: { userId }
        }),
        this.prismaService.taxIncomeEvent.findMany({
          orderBy: { occurredAt: 'asc' },
          where: { userId }
        }),
        this.prismaService.taxLot.findMany({
          where: { source: 'OPENING_BALANCE', userId }
        })
      ]);

    const accountById = new Map(
      accounts.map((account) => {
        return [account.id, account];
      })
    );
    const isRetirement = (accountId: string | null) => {
      return accountId
        ? (accountById.get(accountId)?.isRetirement ?? false)
        : false;
    };

    const events: TaxSourceEvent[] = [];

    for (const order of orders) {
      const profile = order.SymbolProfile;
      const assetKind = this.getOrderAssetKind({
        assetSubClass: profile?.assetSubClass,
        dataSource: profile?.dataSource
      });
      const assetKey = profile?.symbol ?? 'UNKNOWN';
      const base = {
        accountId: order.accountId,
        accountIsRetirement: isRetirement(order.accountId),
        assetKey,
        assetKind,
        date: order.date,
        symbolProfileId: order.symbolProfileId
      };

      if (order.type === 'BUY') {
        events.push({
          ...base,
          basisReportedToIrs: assetKind === 'CRYPTO' ? null : true,
          fee: order.fee,
          kind: 'BUY',
          quantity: order.quantity,
          source: 'ORDER_BUY',
          sourceRefId: order.id,
          totalAmount: order.quantity * order.unitPrice
        });
      } else if (order.type === 'SELL') {
        events.push({
          ...base,
          fee: order.fee,
          kind: 'SELL',
          quantity: order.quantity,
          source: 'ORDER_SELL',
          sourceRefId: order.id,
          totalAmount: order.quantity * order.unitPrice
        });
      }
      // DIVIDEND / INTEREST are income, read directly by TaxService;
      // FEE / LIABILITY rows carry no lot or income meaning (plan §T.3)
    }

    for (const fill of fills) {
      const assetKey = fill.pair.split('_')[0] ?? fill.pair;
      const accountId = fill.gridBot?.accountId ?? null;
      const feeInBase = fill.feeAsset === assetKey;
      const feeInQuote = !feeInBase && fill.fee > 0;

      if (fill.side === 'BUY') {
        events.push({
          accountId,
          accountIsRetirement: isRetirement(accountId),
          assetKey,
          assetKind: 'CRYPTO',
          basisReportedToIrs: null,
          date: fill.tradedAt,
          fee: feeInQuote ? fill.fee : 0,
          kind: 'BUY',
          // A fee paid in the base asset reduces the quantity credited
          quantity: feeInBase ? fill.quantity - fill.fee : fill.quantity,
          source: 'GRID_FILL_BUY',
          sourceRefId: fill.id,
          totalAmount: fill.total
        });
      } else if (fill.side === 'SELL') {
        events.push({
          accountId,
          accountIsRetirement: isRetirement(accountId),
          assetKey,
          assetKind: 'CRYPTO',
          date: fill.tradedAt,
          fee: feeInQuote ? fill.fee : 0,
          kind: 'SELL',
          quantity: fill.quantity,
          source: 'GRID_FILL_SELL',
          sourceRefId: fill.id,
          totalAmount: fill.total
        });
      }
    }

    for (const incomeEvent of incomeEvents) {
      if (
        !['AIRDROP', 'MINING', 'STAKING'].includes(incomeEvent.kind) ||
        incomeEvent.fmvTotal == null
      ) {
        // Unpriced receipts stay out of the ledger until priced —
        // visible via the summary's unpriced count, never zero-filled
        continue;
      }

      events.push({
        accountId: incomeEvent.accountId,
        accountIsRetirement: isRetirement(incomeEvent.accountId),
        assetKey: incomeEvent.assetKey,
        assetKind: 'CRYPTO',
        date: incomeEvent.occurredAt,
        kind: 'INCOME',
        quantity: incomeEvent.quantity,
        source:
          incomeEvent.kind === 'STAKING'
            ? 'STAKING_REWARD'
            : incomeEvent.kind,
        sourceRefId: incomeEvent.id,
        totalAmount: incomeEvent.fmvTotal
      });
    }

    for (const lot of openingLots) {
      events.push({
        accountId: lot.accountId,
        accountIsRetirement: isRetirement(lot.accountId),
        assetKey: lot.assetKey,
        assetKind: lot.assetKind,
        basisReportedToIrs: lot.basisReportedToIrs,
        date: lot.acquiredAt,
        kind: 'BUY',
        quantity: lot.quantityTotal,
        source: 'OPENING_BALANCE',
        sourceRefId: lot.sourceRefId ?? lot.id,
        symbolProfileId: lot.symbolProfileId,
        // The materialized row's totalBasis is the REMAINING basis
        // after prior runs consumed part of the lot; the source event
        // must be rebuilt from the original basis or every recompute
        // would shrink the lot's basis again (run idempotency, §T.4).
        totalAmount: lot.originalBasis ?? lot.totalBasis
      });
    }

    return events;
  }

  /**
   * Prices unpriced income events from the latest MarketData close on
   * or before the receipt date (plan §T.3). Returns the number priced.
   */
  public async priceUnpricedIncomeEvents({
    userId
  }: {
    userId: string;
  }): Promise<number> {
    const unpriced = await this.prismaService.taxIncomeEvent.findMany({
      where: { fmvTotal: null, userId }
    });

    let priced = 0;

    for (const event of unpriced) {
      const marketData = await this.prismaService.marketData.findFirst({
        orderBy: { date: 'desc' },
        where: {
          date: { lte: event.occurredAt },
          symbol: event.assetKey
        }
      });

      if (!marketData) {
        continue;
      }

      await this.prismaService.taxIncomeEvent.update({
        data: {
          fmvPerUnit: marketData.marketPrice,
          fmvTotal: event.quantity * marketData.marketPrice
        },
        where: { id: event.id }
      });
      priced++;
    }

    return priced;
  }

  public async recompute({
    elections = {},
    profile,
    userId,
    year
  }: {
    elections?: Record<string, string[]>;
    profile: TaxProfile;
    userId: string;
    year: number;
  }): Promise<TaxRecomputeResult> {
    const rules = getTaxYearRules(year);

    if (!rules) {
      throw new BadRequestException(
        `No tax rules configured for tax year ${year}`
      );
    }

    await this.priceUnpricedIncomeEvents({ userId });

    const events = await this.collectEvents({ userId });
    const cryptoWashSaleAppliesFrom = profile.cryptoWashSaleAppliesFrom
      ? new Date(profile.cryptoWashSaleAppliesFrom)
      : null;

    const engineResult = runTaxLotEngine({
      cryptoWashSaleAppliesFrom,
      elections,
      events
    });

    const realized = getRealizedGainLossByTerm({
      dispositions: engineResult.dispositions,
      year
    });
    const income = await this.getIncomeTotals({ userId, year });
    const carryforwardRow =
      await this.prismaService.taxCarryforward.findUnique({
        where: { userId_taxYear: { taxYear: year - 1, userId } }
      });
    const carryforwardIn = {
      longTermLoss: carryforwardRow?.longTermLoss ?? 0,
      shortTermLoss: carryforwardRow?.shortTermLoss ?? 0
    };
    const estimate = computeTaxEstimate({
      carryforwardIn,
      dividendIncome: income.dividends,
      interestIncome: income.interest,
      longTermGainLoss: realized.longTerm,
      profile,
      rules,
      shortTermGainLoss: realized.shortTerm,
      stakingIncome: income.staking + income.airdrop + income.mining
    });

    const yearDispositions = engineResult.dispositions.filter(
      (disposition) => {
        return disposition.disposedAt.getUTCFullYear() === year;
      }
    );
    const yearAdjustments = engineResult.washSaleAdjustments.filter(
      (adjustment) => {
        return yearDispositions.some((disposition) => {
          return (
            disposition.sourceRefId === adjustment.dispositionSourceRefId
          );
        });
      }
    );

    const summary = {
      carryforwardIn,
      estimate,
      income,
      realized,
      rulesVersion: rules.version,
      wouldBeWashSales: {
        count: engineResult.wouldBeWashSales.length,
        totalDisallowed: roundToCents(
          engineResult.wouldBeWashSales.reduce((sum, adjustment) => {
            return sum + adjustment.disallowedAmount;
          }, 0)
        )
      }
    };

    const run = await this.prismaService.$transaction(async (tx) => {
      await tx.taxComputationRun.updateMany({
        data: { status: 'SUPERSEDED' },
        where: { status: 'CURRENT', taxYear: year, userId }
      });

      const createdRun = await tx.taxComputationRun.create({
        data: {
          elections: elections as object,
          method:
            Object.keys(elections).length > 0 ? 'SPECIFIC_ID' : 'FIFO',
          rulesVersion: rules.version,
          status: 'CURRENT',
          summary: summary as object,
          taxYear: year,
          userId
        }
      });

      // Materialize lots (deterministic ids → upsert)
      for (const lot of engineResult.lots) {
        const data = {
          accountId: lot.accountId,
          acquiredAt: lot.acquiredAt,
          assetKey: lot.assetKey,
          assetKind: lot.assetKind,
          basisReportedToIrs: lot.basisReportedToIrs,
          holdingPeriodAdjustedAt:
            lot.holdingPeriodTackedDays > 0 ? new Date() : null,
          holdingPeriodTackedDays: lot.holdingPeriodTackedDays,
          originalBasis: lot.initialBasis,
          quantityOpen: Math.max(0, lot.quantityOpen),
          quantityTotal: lot.quantityTotal,
          source: lot.source as TaxLotSource,
          sourceRefId: lot.sourceRefId,
          symbolProfileId: lot.symbolProfileId ?? null,
          totalBasis: Math.max(0, lot.totalBasis),
          userId
        };

        await tx.taxLot.upsert({
          create: { ...data, id: lot.id },
          update: data,
          where: { id: lot.id }
        });
      }

      // Link income events to the lots they created
      for (const lot of engineResult.lots) {
        if (['AIRDROP', 'MINING', 'STAKING_REWARD'].includes(lot.source)) {
          await tx.taxIncomeEvent.updateMany({
            data: { lotId: lot.id },
            where: { id: lot.sourceRefId, userId }
          });
        }
      }

      // Persist this year's dispositions with fragments + adjustments
      const fragmentIdByKey = new Map<string, string>();

      for (const disposition of yearDispositions) {
        const created = await tx.taxDisposition.create({
          data: {
            accountId: disposition.accountId,
            adjustmentAmount: disposition.washDisallowed,
            adjustmentCode:
              disposition.washDisallowed > 0 ? 'W' : null,
            assetKey: disposition.assetKey,
            assetKind: disposition.assetKind,
            basis: disposition.basis,
            disposedAt: disposition.disposedAt,
            form8949Category: disposition.form8949Category,
            gainLoss: disposition.gainLoss,
            isLongTerm: disposition.fragments.some((fragment) => {
              return fragment.isLongTerm;
            }),
            proceeds: disposition.proceeds,
            quantity: disposition.quantity,
            runId: createdRun.id,
            source: disposition.source,
            sourceRefId: disposition.sourceRefId,
            userId
          }
        });

        for (const fragment of disposition.fragments) {
          const createdFragment = await tx.taxDispositionFragment.create({
            data: {
              basisUsed: fragment.basisUsed,
              dispositionId: created.id,
              isLongTerm: fragment.isLongTerm,
              lotId: fragment.lotId,
              quantity: fragment.quantity,
              washDisallowed: fragment.washDisallowed
            }
          });
          fragmentIdByKey.set(
            `${disposition.sourceRefId}|${fragment.lotId}`,
            createdFragment.id
          );
        }
      }

      const dispositionIdByRef = new Map(
        (
          await tx.taxDisposition.findMany({
            select: { id: true, sourceRefId: true },
            where: { runId: createdRun.id }
          })
        ).map((row) => {
          return [row.sourceRefId, row.id];
        })
      );

      for (const adjustment of yearAdjustments) {
        const dispositionId = dispositionIdByRef.get(
          adjustment.dispositionSourceRefId
        );
        const fragmentId = fragmentIdByKey.get(
          `${adjustment.dispositionSourceRefId}|${adjustment.fragmentLotId}`
        );

        if (!dispositionId || !fragmentId) {
          continue;
        }

        await tx.taxWashSaleAdjustment.create({
          data: {
            basisAddedToReplacement:
              adjustment.basisAddedToReplacement,
            disallowedAmount: adjustment.disallowedAmount,
            dispositionId,
            fragmentId,
            holdingPeriodTackedDays: adjustment.holdingPeriodTackedDays,
            isPermanentLoss: adjustment.isPermanentLoss,
            replacementAccountId: adjustment.replacementAccountId,
            replacementAccountIsRetirement:
              adjustment.replacementAccountIsRetirement,
            replacementLotId: adjustment.replacementLotId,
            runId: createdRun.id,
            userId
          }
        });
      }

      // Persist the carryforward this year produces (read by next
      // year's estimate; the T2 year-close report finalizes it)
      await tx.taxCarryforward.upsert({
        create: {
          longTermLoss: estimate.carryforwardOut.longTermLoss,
          shortTermLoss: estimate.carryforwardOut.shortTermLoss,
          taxYear: year,
          userId
        },
        update: {
          longTermLoss: estimate.carryforwardOut.longTermLoss,
          shortTermLoss: estimate.carryforwardOut.shortTermLoss
        },
        where: { userId_taxYear: { taxYear: year, userId } }
      });

      return createdRun;
    });

    return { engineResult, run };
  }

  public async getIncomeTotals({
    userId,
    year
  }: {
    userId: string;
    year: number;
  }): Promise<{
    airdrop: number;
    dividends: number;
    interest: number;
    mining: number;
    staking: number;
    unpricedEventCount: number;
  }> {
    const start = new Date(Date.UTC(year, 0, 1));
    const end = new Date(Date.UTC(year + 1, 0, 1));

    const [incomeEvents, orders] = await Promise.all([
      this.prismaService.taxIncomeEvent.findMany({
        where: { occurredAt: { gte: start, lt: end }, userId }
      }),
      this.prismaService.order.findMany({
        where: {
          date: { gte: start, lt: end },
          type: { in: ['DIVIDEND', 'INTEREST'] },
          userId
        }
      })
    ]);

    const totals = {
      airdrop: 0,
      dividends: 0,
      interest: 0,
      mining: 0,
      staking: 0,
      unpricedEventCount: 0
    };

    for (const event of incomeEvents) {
      if (event.fmvTotal == null) {
        totals.unpricedEventCount++;
        continue;
      }

      if (event.kind === 'STAKING') {
        totals.staking += event.fmvTotal;
      } else if (event.kind === 'AIRDROP') {
        totals.airdrop += event.fmvTotal;
      } else if (event.kind === 'MINING') {
        totals.mining += event.fmvTotal;
      }
    }

    for (const order of orders) {
      const amount = order.quantity * order.unitPrice - order.fee;

      if (order.type === 'DIVIDEND') {
        totals.dividends += amount;
      } else {
        totals.interest += amount;
      }
    }

    return totals;
  }


  private getOrderAssetKind({
    assetSubClass,
    dataSource
  }: {
    assetSubClass?: string | null;
    dataSource?: string | null;
  }): TaxAssetKind {
    if (assetSubClass === 'CRYPTOCURRENCY' || dataSource === 'COINGECKO') {
      return 'CRYPTO';
    }

    if (assetSubClass === 'MUTUALFUND') {
      return 'FUND';
    }

    return 'SECURITY';
  }
}
