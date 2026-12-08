import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import {
  getDaysActive,
  getGridStepPercent,
  getNetGridStepPercent
} from '@ghostfolio/common/grid-bot-helper';
import {
  GridBotJsonImportResponse,
  GridBotLegacyCheckIn,
  GridBotLegacyState
} from '@ghostfolio/common/interfaces';

import { BadRequestException, Injectable } from '@nestjs/common';
import { GridBot, GridBotSpacing } from '@prisma/client';

import { PionexImportService, PionexParsedFill } from './pionex-import.service';

/**
 * Migrates data between Ghostfolio and the standalone "Grid Bot
 * Command Center" tracker's JSON backup format.
 *
 * Deliberate difference from the standalone tool: its "non-destructive
 * merge" actually replaces the check-in list wholesale when the pasted
 * JSON contains one. This import is a true merge — bot configs are
 * merged field by field, snapshots are upserted by (bot, date) and
 * fills are deduped — so importing an older backup can never delete
 * check-ins or fills that only exist in Ghostfolio.
 */
@Injectable()
export class GridBotLegacyService {
  public constructor(
    private readonly pionexImportService: PionexImportService,
    private readonly prismaService: PrismaService
  ) {}

  public async exportJson({
    userId
  }: {
    userId: string;
  }): Promise<GridBotLegacyState> {
    const [gridBots, snapshots, fills] = await Promise.all([
      this.prismaService.gridBot.findMany({
        orderBy: { createdAt: 'asc' },
        where: { userId }
      }),
      this.prismaService.gridBotSnapshot.findMany({
        orderBy: { date: 'asc' },
        where: { userId }
      }),
      this.prismaService.gridBotTradeFill.findMany({
        orderBy: { tradedAt: 'asc' },
        where: { userId }
      })
    ]);

    const feePerSidePct = gridBots[0]?.feePerSidePct ?? 0.1;
    const bots: GridBotLegacyState['bots'] = {};
    const botById = new Map<string, GridBot>();

    for (const gridBot of gridBots) {
      botById.set(gridBot.id, gridBot);
      bots[gridBot.baseSymbol] = {
        daysActive: roundTo(getDaysActive({ startedAt: gridBot.startedAt }), 2),
        grossStepPct: roundTo(
          getGridStepPercent({
            gridCount: gridBot.gridCount,
            lowerPrice: gridBot.lowerPrice,
            upperPrice: gridBot.upperPrice
          }),
          2
        ),
        grids: gridBot.gridCount,
        lower: gridBot.lowerPrice,
        netStepPct: roundTo(
          getNetGridStepPercent({
            feePerSidePercent: gridBot.feePerSidePct,
            gridCount: gridBot.gridCount,
            lowerPrice: gridBot.lowerPrice,
            upperPrice: gridBot.upperPrice
          }),
          2
        ),
        pair: gridBot.pair,
        spacing: gridBot.spacing.toLowerCase(),
        status: gridBot.status ?? undefined,
        upper: gridBot.upperPrice,
        watchTriggerDown: gridBot.watchTriggerDown ?? undefined
      };
    }

    const checkInsByDate = new Map<
      string,
      {
        date: string;
        notes: string[];
        values: Map<string, { profit: number; tx: number }>;
      }
    >();

    for (const snapshot of snapshots) {
      const gridBot = botById.get(snapshot.gridBotId);

      if (!gridBot) {
        continue;
      }

      const date = snapshot.date.toISOString().slice(0, 10);
      let entry = checkInsByDate.get(date);

      if (!entry) {
        entry = { date, notes: [], values: new Map() };
        checkInsByDate.set(date, entry);
      }

      entry.values.set(gridBot.baseSymbol, {
        profit: snapshot.cumulativeGridProfit,
        tx: snapshot.totalArbitrages
      });

      if (snapshot.notes && !entry.notes.includes(snapshot.notes)) {
        entry.notes.push(snapshot.notes);
      }
    }

    return {
      bots,
      checkIns: [...checkInsByDate.values()].map(({ date, notes, values }) => {
        const checkIn: GridBotLegacyCheckIn = { date };

        for (const [symbol, { profit, tx }] of values) {
          checkIn[`${symbol.toLowerCase()}Profit`] = profit;
          checkIn[`${symbol.toLowerCase()}Tx`] = tx;
        }

        if (notes.length > 0) {
          checkIn.notes = notes.join('; ');
        }

        return checkIn;
      }),
      feePerSidePct,
      feeRoundTripPct: feePerSidePct * 2,
      pionexTrades: fills.map((fill) => {
        return {
          fee: fill.fee,
          feeAsset: fill.feeAsset ?? undefined,
          pair: fill.pair,
          price: fill.price,
          qty: fill.quantity,
          side: fill.side,
          time: formatLegacyDateTime(fill.tradedAt),
          total: fill.total
        };
      }),
      reviewDate: new Date().toISOString().slice(0, 10)
    };
  }

  public async importJson({
    state,
    userId
  }: {
    state: GridBotLegacyState;
    userId: string;
  }): Promise<GridBotJsonImportResponse> {
    if (
      !state ||
      typeof state !== 'object' ||
      (!state.bots && !state.checkIns && !state.pionexTrades)
    ) {
      throw new BadRequestException(
        'The JSON does not look like a Grid Bot Command Center backup (no bots, checkIns or pionexTrades)'
      );
    }

    const result: GridBotJsonImportResponse = {
      botsCreated: 0,
      botsUpdated: 0,
      fillsAdded: 0,
      fillsDuplicates: 0,
      snapshotsAdded: 0,
      snapshotsUpdated: 0,
      warnings: []
    };

    const anchorDate = state.reviewDate
      ? (parseLegacyDate(state.reviewDate) ?? new Date())
      : new Date();
    const gridBotBySymbol = new Map<string, GridBot>();

    for (const [symbol, config] of Object.entries(state.bots ?? {})) {
      const baseSymbol = symbol.toUpperCase();
      const existing = await this.prismaService.gridBot.findFirst({
        orderBy: { createdAt: 'asc' },
        where: { baseSymbol, userId }
      });

      if (existing) {
        const updated = await this.prismaService.gridBot.update({
          data: {
            feePerSidePct: state.feePerSidePct,
            gridCount: config.grids,
            lowerPrice: config.lower,
            pair: config.pair?.toUpperCase(),
            spacing:
              config.spacing?.toLowerCase() === 'geometric'
                ? GridBotSpacing.GEOMETRIC
                : undefined,
            status: config.status,
            upperPrice: config.upper,
            watchTriggerDown: config.watchTriggerDown
          },
          where: { id: existing.id }
        });

        gridBotBySymbol.set(baseSymbol, updated);
        result.botsUpdated++;
        continue;
      }

      if (config.lower == null || config.upper == null) {
        result.warnings.push(
          `Bot ${baseSymbol} skipped: the backup has no price range for it and no matching bot exists in Ghostfolio`
        );
        continue;
      }

      const pair = config.pair?.toUpperCase() ?? `${baseSymbol}USDT`;
      const created = await this.prismaService.gridBot.create({
        data: {
          baseSymbol,
          feePerSidePct: state.feePerSidePct ?? 0.1,
          gridCount: config.grids ?? 20,
          lowerPrice: config.lower,
          name: `${baseSymbol} Grid Bot`,
          pair,
          quoteSymbol: pair.slice(baseSymbol.length) || 'USDT',
          spacing: GridBotSpacing.GEOMETRIC,
          startedAt:
            config.daysActive != null
              ? new Date(anchorDate.getTime() - config.daysActive * 86_400_000)
              : anchorDate,
          status: config.status ?? null,
          upperPrice: config.upper,
          userId,
          watchTriggerDown: config.watchTriggerDown ?? null
        }
      });

      gridBotBySymbol.set(baseSymbol, created);
      result.botsCreated++;
    }

    for (const checkIn of state.checkIns ?? []) {
      const date = parseLegacyDate(checkIn.date);

      if (!date) {
        result.warnings.push(
          `Check-in skipped: unparseable date "${checkIn.date}"`
        );
        continue;
      }

      for (const [baseSymbol, gridBot] of gridBotBySymbol) {
        const tx = checkIn[`${baseSymbol.toLowerCase()}Tx`];
        const profit = checkIn[`${baseSymbol.toLowerCase()}Profit`];

        if (typeof tx !== 'number' && typeof profit !== 'number') {
          continue;
        }

        const existing = await this.prismaService.gridBotSnapshot.findFirst({
          where: { date, gridBotId: gridBot.id }
        });

        if (existing) {
          await this.prismaService.gridBotSnapshot.update({
            data: {
              cumulativeGridProfit:
                typeof profit === 'number'
                  ? profit
                  : existing.cumulativeGridProfit,
              notes: checkIn.notes ?? existing.notes,
              totalArbitrages:
                typeof tx === 'number' ? tx : existing.totalArbitrages
            },
            where: { id: existing.id }
          });
          result.snapshotsUpdated++;
        } else if (typeof tx === 'number' && typeof profit === 'number') {
          await this.prismaService.gridBotSnapshot.create({
            data: {
              cumulativeGridProfit: profit,
              date,
              gridBotId: gridBot.id,
              notes: checkIn.notes ?? null,
              totalArbitrages: tx,
              userId
            }
          });
          result.snapshotsAdded++;
        } else {
          result.warnings.push(
            `Check-in ${checkIn.date} for ${baseSymbol} skipped: it needs both a transaction count and a profit value to create a new snapshot`
          );
        }
      }
    }

    const fills: PionexParsedFill[] = [];

    for (const trade of state.pionexTrades ?? []) {
      const tradedAt = parseLegacyDate(trade.time);
      const price = Number(trade.price);
      const quantity = Number(trade.qty);

      if (!tradedAt || !Number.isFinite(price) || !Number.isFinite(quantity)) {
        result.warnings.push(
          `A trade in pionexTrades was skipped: unparseable time, price or quantity (${trade.time})`
        );
        continue;
      }

      fills.push({
        dedupeKey: `${trade.time}|${trade.pair}|${trade.side}|${trade.price}|${trade.qty}`,
        fee: trade.fee ?? 0,
        feeAsset: trade.feeAsset ?? null,
        pair: trade.pair,
        price,
        quantity,
        side: trade.side,
        total: trade.total != null ? Number(trade.total) : price * quantity,
        tradeType: null,
        tradedAt
      });
    }

    if (fills.length > 0) {
      const { duplicates, imported } =
        await this.pionexImportService.importParsedFills({ fills, userId });

      result.fillsAdded = imported;
      result.fillsDuplicates = duplicates;
    }

    return result;
  }
}

function formatLegacyDateTime(date: Date): string {
  return date
    .toISOString()
    .replace('T', ' ')
    .replace(/\.\d{3}Z$/, '');
}

function parseLegacyDate(value: string): Date | null {
  if (!value) {
    return null;
  }

  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? `${value}T00:00:00.000Z`
    : value.includes('T')
      ? value
      : `${value.replace(' ', 'T')}Z`;
  const date = new Date(normalized);

  return Number.isNaN(date.getTime()) ? null : date;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;

  return Math.round(value * factor) / factor;
}
