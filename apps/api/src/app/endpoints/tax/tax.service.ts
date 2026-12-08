import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import {
  CreateTaxIncomeEventDto,
  CreateTaxOpeningLotDto,
  UpdateTaxAccountFlagsDto
} from '@ghostfolio/common/dtos';
import type {
  TaxDispositionsResponse,
  TaxLotsResponse,
  TaxLotView,
  TaxProfile,
  TaxSummaryResponse,
  TaxWashSalesResponse
} from '@ghostfolio/common/interfaces';
import {
  getLongTermDate,
  getTaxLotId,
  isLongTermHolding,
  roundToCents,
  runTaxLotEngine
} from '@ghostfolio/common/tax-helper';

import { Injectable, NotFoundException } from '@nestjs/common';
import { TaxIncomeEvent, TaxLot } from '@prisma/client';
import { createHash } from 'node:crypto';
import { parse as parseCsv } from 'papaparse';

import { TaxLotEngineService } from './tax-lot-engine.service';

@Injectable()
export class TaxService {
  public constructor(
    private readonly prismaService: PrismaService,
    private readonly taxLotEngineService: TaxLotEngineService
  ) {}

  public async getSummary({
    profile,
    userId,
    year
  }: {
    profile: TaxProfile;
    userId: string;
    year: number;
  }): Promise<TaxSummaryResponse> {
    let run = await this.getCurrentRun({ userId, year });

    if (!run) {
      const result = await this.taxLotEngineService.recompute({
        profile,
        userId,
        year
      });
      run = result.run;
    }

    const summary = (run.summary ?? {}) as {
      carryforwardIn?: { longTermLoss: number; shortTermLoss: number };
      estimate?: TaxSummaryResponse['estimate'];
      income?: {
        airdrop: number;
        dividends: number;
        interest: number;
        mining: number;
        staking: number;
        unpricedEventCount: number;
      };
      realized?: {
        longTerm: number;
        shortTerm: number;
      };
      wouldBeWashSales?: { count: number; totalDisallowed: number };
    };

    const [accounts, dispositions, adjustments, incomeTotals] =
      await Promise.all([
        this.prismaService.account.findMany({
          orderBy: { name: 'asc' },
          where: { userId }
        }),
        this.prismaService.taxDisposition.findMany({
          where: { runId: run.id }
        }),
        this.prismaService.taxWashSaleAdjustment.findMany({
          where: { runId: run.id }
        }),
        this.taxLotEngineService.getIncomeTotals({ userId, year })
      ]);

    return {
      accounts: accounts.map((account) => {
        return {
          id: account.id,
          isRetirement: account.isRetirement,
          name: account.name,
          taxAccountKind: account.taxAccountKind
        };
      }),
      allAccountsFlagged: accounts.every((account) => {
        return account.taxAccountKind != null;
      }),
      carryforwardIn: summary.carryforwardIn ?? {
        longTermLoss: 0,
        shortTermLoss: 0
      },
      estimate: summary.estimate ?? null,
      income: {
        dividends: roundToCents(incomeTotals.dividends),
        interest: roundToCents(incomeTotals.interest),
        staking: roundToCents(
          incomeTotals.staking + incomeTotals.airdrop + incomeTotals.mining
        ),
        unpricedEventCount: incomeTotals.unpricedEventCount
      },
      permanentLossTotal: roundToCents(
        adjustments
          .filter((adjustment) => adjustment.isPermanentLoss)
          .reduce((sum, adjustment) => {
            return sum + adjustment.disallowedAmount;
          }, 0)
      ),
      profile,
      profileComplete: summary.estimate?.profileComplete ?? false,
      realized: {
        longTerm: roundToCents(summary.realized?.longTerm ?? 0),
        shortTerm: roundToCents(summary.realized?.shortTerm ?? 0),
        unmatchedDispositionCount: dispositions.filter((disposition) => {
          return disposition.quantity === 0;
        }).length
      },
      rulesVersion: run.rulesVersion,
      runId: run.id,
      washSaleCount: adjustments.length,
      washSaleDisallowedTotal: roundToCents(
        adjustments.reduce((sum, adjustment) => {
          return sum + adjustment.disallowedAmount;
        }, 0)
      ),
      wouldBeWashSales: summary.wouldBeWashSales ?? {
        count: 0,
        totalDisallowed: 0
      },
      year
    };
  }

  public async getLots({
    userId
  }: {
    userId: string;
  }): Promise<TaxLotsResponse> {
    const lots = await this.prismaService.taxLot.findMany({
      orderBy: { acquiredAt: 'asc' },
      where: { quantityOpen: { gt: 0 }, userId }
    });

    const now = new Date();
    const views: TaxLotView[] = [];

    for (const lot of lots) {
      views.push(await this.toLotView({ lot, now }));
    }

    return { lots: views };
  }

  public async getDispositions({
    profile,
    userId,
    year
  }: {
    profile: TaxProfile;
    userId: string;
    year: number;
  }): Promise<TaxDispositionsResponse> {
    const run = await this.ensureRun({ profile, userId, year });
    const dispositions = await this.prismaService.taxDisposition.findMany({
      include: { fragments: true },
      orderBy: { disposedAt: 'asc' },
      where: { runId: run.id }
    });

    return {
      dispositions: dispositions.map((disposition) => {
        return {
          accountId: disposition.accountId,
          assetKey: disposition.assetKey,
          assetKind: disposition.assetKind,
          basis: disposition.basis,
          disposedAt: disposition.disposedAt.toISOString(),
          form8949Category: disposition.form8949Category,
          fragments: disposition.fragments.map((fragment) => {
            return {
              basisUsed: fragment.basisUsed,
              isLongTerm: fragment.isLongTerm,
              lotId: fragment.lotId,
              quantity: fragment.quantity,
              washDisallowed: fragment.washDisallowed
            };
          }),
          gainLoss: disposition.gainLoss,
          hasUnmatchedQuantity: disposition.quantity === 0,
          id: disposition.id,
          proceeds: disposition.proceeds,
          quantity: disposition.quantity,
          source: disposition.source,
          sourceRefId: disposition.sourceRefId,
          washDisallowed: disposition.adjustmentAmount
        };
      })
    };
  }

  public async getWashSales({
    mode,
    profile,
    userId,
    year
  }: {
    mode?: string;
    profile: TaxProfile;
    userId: string;
    year: number;
  }): Promise<TaxWashSalesResponse> {
    const run = await this.ensureRun({ profile, userId, year });
    const adjustments =
      await this.prismaService.taxWashSaleAdjustment.findMany({
        where: { runId: run.id }
      });

    let wouldBeAdjustments: TaxWashSalesResponse['wouldBeAdjustments'] = [];

    if (mode === 'projected' && profile.cryptoWashSaleWarnings !== false) {
      // Re-run the engine in-memory to surface crypto would-be wash
      // sales (not persisted — they are warnings, not adjustments)
      const events = await this.taxLotEngineService.collectEvents({
        userId
      });
      const result = runTaxLotEngine({ events });
      const lotIdByEngineId = new Map<string, string>();

      for (const lot of result.lots) {
        lotIdByEngineId.set(lot.id, lot.id);
      }

      wouldBeAdjustments = result.wouldBeWashSales
        .filter((adjustment) => {
          const disposition = result.dispositions.find((item) => {
            return item.sourceRefId === adjustment.dispositionSourceRefId;
          });

          return disposition?.disposedAt.getUTCFullYear() === year;
        })
        .map((adjustment) => {
          return {
            basisAddedToReplacement: adjustment.basisAddedToReplacement,
            disallowedAmount: roundToCents(adjustment.disallowedAmount),
            dispositionId: adjustment.dispositionSourceRefId,
            id: `would-be:${adjustment.dispositionSourceRefId}:${adjustment.replacementLotId}`,
            isPermanentLoss: adjustment.isPermanentLoss,
            replacementAccountId: adjustment.replacementAccountId,
            replacementAccountIsRetirement:
              adjustment.replacementAccountIsRetirement,
            replacementLotId: adjustment.replacementLotId
          };
        });
    }

    return {
      adjustments: adjustments.map((adjustment) => {
        return {
          basisAddedToReplacement: adjustment.basisAddedToReplacement,
          disallowedAmount: adjustment.disallowedAmount,
          dispositionId: adjustment.dispositionId,
          id: adjustment.id,
          isPermanentLoss: adjustment.isPermanentLoss,
          replacementAccountId: null,
          replacementAccountIsRetirement:
            adjustment.replacementAccountIsRetirement,
          replacementLotId: adjustment.replacementLotId
        };
      }),
      wouldBeAdjustments
    };
  }

  public async createIncomeEvent({
    data,
    userId
  }: {
    data: CreateTaxIncomeEventDto;
    userId: string;
  }): Promise<TaxIncomeEvent> {
    const occurredAt = new Date(data.occurredAt);
    const sourceRefId = this.getDeterministicRef(
      `manual:${userId}:${data.kind}:${data.assetKey}:${occurredAt.toISOString()}:${data.quantity}:${Math.random()}`
    );

    const event = await this.prismaService.taxIncomeEvent.create({
      data: {
        accountId: data.accountId,
        assetKey: data.assetKey.toUpperCase(),
        fmvPerUnit: data.fmvPerUnit,
        fmvTotal:
          data.fmvPerUnit != null
            ? data.fmvPerUnit * data.quantity
            : undefined,
        kind: data.kind,
        occurredAt,
        quantity: data.quantity,
        sourceRefId,
        userId
      }
    });

    if (event.fmvTotal == null) {
      await this.taxLotEngineService.priceUnpricedIncomeEvents({ userId });
    }

    return this.prismaService.taxIncomeEvent.findUniqueOrThrow({
      where: { id: event.id }
    });
  }

  /**
   * Imports a Pionex staking.csv export: `issued_profit` rows become
   * staking income events (deduped on a hash of the row), `stake` /
   * `unstake` movements are transfers inside the same account and are
   * counted but create no events. Unknown tags are reported, never
   * silently dropped.
   */
  public async importStakingCsv({
    accountId,
    content,
    userId
  }: {
    accountId?: string;
    content: string;
    userId: string;
  }): Promise<{
    added: number;
    duplicates: number;
    transfers: number;
    unknownTags: string[];
  }> {
    const { data } = parseCsv<Record<string, string>>(content, {
      header: true,
      skipEmptyLines: true
    });

    let added = 0;
    let duplicates = 0;
    let transfers = 0;
    const unknownTags = new Set<string>();

    for (const row of data) {
      const tag = (row['Tag'] ?? '').trim();
      const dateRaw = row['date(UTC+0)'] ?? '';
      const occurredAt = new Date(
        `${dateRaw.replace(' ', 'T')}Z`
      );

      if (isNaN(occurredAt.getTime())) {
        continue;
      }

      if (tag === 'stake' || tag === 'unstake') {
        transfers++;
        continue;
      }

      if (tag !== 'issued_profit') {
        if (tag) {
          unknownTags.add(tag);
        }
        continue;
      }

      const quantity = parseFloat(row['Received Quantity'] ?? '');
      const currency = (row['Received Currency'] ?? '').trim();

      if (!quantity || !currency) {
        continue;
      }

      const sourceRefId = this.getDeterministicRef(
        `staking:${userId}:${dateRaw}:${quantity}:${currency}`
      );
      const existing = await this.prismaService.taxIncomeEvent.findUnique({
        where: { userId_sourceRefId: { sourceRefId, userId } }
      });

      if (existing) {
        duplicates++;
        continue;
      }

      await this.prismaService.taxIncomeEvent.create({
        data: {
          accountId,
          assetKey: currency.toUpperCase(),
          kind: 'STAKING',
          occurredAt,
          quantity,
          sourceRefId,
          userId
        }
      });
      added++;
    }

    await this.taxLotEngineService.priceUnpricedIncomeEvents({ userId });

    return {
      added,
      duplicates,
      transfers,
      unknownTags: [...unknownTags]
    };
  }

  public async createOpeningLot({
    data,
    userId
  }: {
    data: CreateTaxOpeningLotDto;
    userId: string;
  }): Promise<TaxLot> {
    const sourceRefId = this.getDeterministicRef(
      `opening:${userId}:${data.assetKey}:${data.acquiredAt}:${data.quantity}:${data.totalBasis}:${Math.random()}`
    );
    const id = getTaxLotId({
      source: 'OPENING_BALANCE',
      sourceRefId
    });

    return this.prismaService.taxLot.create({
      data: {
        accountId: data.accountId,
        acquiredAt: new Date(data.acquiredAt),
        assetKey: data.assetKey.toUpperCase(),
        assetKind: data.assetKind as never,
        basisReportedToIrs: data.basisReportedToIrs,
        id,
        originalBasis: data.totalBasis,
        quantityOpen: data.quantity,
        quantityTotal: data.quantity,
        source: 'OPENING_BALANCE',
        sourceRefId,
        totalBasis: data.totalBasis,
        userId
      }
    });
  }

  public async updateAccountFlags({
    accountId,
    data,
    userId
  }: {
    accountId: string;
    data: UpdateTaxAccountFlagsDto;
    userId: string;
  }) {
    const account = await this.prismaService.account.findFirst({
      where: { id: accountId, userId }
    });

    if (!account) {
      throw new NotFoundException('Account not found');
    }

    return this.prismaService.account.update({
      data: {
        isRetirement: data.isRetirement,
        taxAccountKind: data.taxAccountKind
      },
      where: { id_userId: { id: accountId, userId } }
    });
  }

  private getDeterministicRef(seed: string): string {
    return createHash('sha256').update(seed).digest('hex').slice(0, 32);
  }

  private async ensureRun({
    profile,
    userId,
    year
  }: {
    profile: TaxProfile;
    userId: string;
    year: number;
  }) {
    const run = await this.getCurrentRun({ userId, year });

    if (run) {
      return run;
    }

    const result = await this.taxLotEngineService.recompute({
      profile,
      userId,
      year
    });

    return result.run;
  }

  private async getCurrentRun({
    userId,
    year
  }: {
    userId: string;
    year: number;
  }) {
    return this.prismaService.taxComputationRun.findFirst({
      orderBy: { createdAt: 'desc' },
      where: { status: 'CURRENT', taxYear: year, userId }
    });
  }

  private async toLotView({
    lot,
    now
  }: {
    lot: TaxLot;
    now: Date;
  }): Promise<TaxLotView> {
    const marketData = await this.prismaService.marketData.findFirst({
      orderBy: { date: 'desc' },
      where: { symbol: lot.assetKey }
    });
    const currentPrice = marketData?.marketPrice ?? null;
    const unitBasis =
      lot.quantityOpen > 0 ? lot.totalBasis / lot.quantityOpen : 0;
    const longTermDate = getLongTermDate({
      acquiredAt: lot.acquiredAt,
      holdingPeriodTackedDays: lot.holdingPeriodTackedDays
    });
    const isLongTerm = isLongTermHolding({
      acquiredAt: lot.acquiredAt,
      disposedAt: now,
      holdingPeriodTackedDays: lot.holdingPeriodTackedDays
    });

    return {
      accountId: lot.accountId,
      acquiredAt: lot.acquiredAt.toISOString(),
      assetKey: lot.assetKey,
      assetKind: lot.assetKind,
      currentPrice,
      daysToLongTerm: isLongTerm
        ? 0
        : Math.max(
            0,
            Math.ceil(
              (longTermDate.getTime() - now.getTime()) /
                (24 * 60 * 60 * 1000)
            )
          ),
      id: lot.id,
      isLongTerm,
      longTermDate: longTermDate.toISOString(),
      quantityOpen: lot.quantityOpen,
      quantityTotal: lot.quantityTotal,
      source: lot.source,
      totalBasis: roundToCents(lot.totalBasis),
      unitBasis: roundToCents(unitBasis),
      unrealizedGainLoss:
        currentPrice != null
          ? roundToCents(currentPrice * lot.quantityOpen - lot.totalBasis)
          : null
    };
  }
}
