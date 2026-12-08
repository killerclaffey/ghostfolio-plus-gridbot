import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import {
  CreateGridBotDto,
  CreateGridBotSnapshotDto,
  UpdateGridBotDto,
  UpdateGridBotSnapshotDto
} from '@ghostfolio/common/dtos';
import {
  getDaysActive,
  getMonthlyFillAggregates,
  getNetGridStepPercent,
  getSnapshotsWithPeriodDeltas
} from '@ghostfolio/common/grid-bot-helper';
import {
  GridBotFillsResponse,
  GridBotItem,
  GridBotSnapshotWithDeltas,
  GridBotsSummaryResponse,
  GridBotsTrendsResponse,
  GridBotTrendsBot
} from '@ghostfolio/common/interfaces';

import {
  BadRequestException,
  ConflictException,
  Injectable
} from '@nestjs/common';
import { GridBot, GridBotSnapshot } from '@prisma/client';

@Injectable()
export class GridBotsService {
  public constructor(private readonly prismaService: PrismaService) {}

  public async createGridBot({
    data,
    userId
  }: {
    data: CreateGridBotDto;
    userId: string;
  }): Promise<GridBot> {
    this.validatePriceRange({
      lowerPrice: data.lowerPrice,
      upperPrice: data.upperPrice
    });

    return this.prismaService.gridBot.create({
      data: {
        accountId: data.accountId,
        baseSymbol: data.baseSymbol,
        cashInvested: data.cashInvested,
        feePerSidePct: data.feePerSidePct,
        gridCount: data.gridCount,
        lowerPrice: data.lowerPrice,
        name: data.name,
        pair: data.pair,
        profitReleased: data.profitReleased,
        quoteSymbol: data.quoteSymbol,
        reinvestedProfit: data.reinvestedProfit,
        releaseProfit: data.releaseProfit,
        spacing: data.spacing,
        startedAt: new Date(data.startedAt),
        status: data.status,
        symbolProfileId: data.symbolProfileId,
        upperPrice: data.upperPrice,
        userId,
        watchTriggerDown: data.watchTriggerDown
      }
    });
  }

  public async deleteGridBot({
    id,
    userId
  }: {
    id: string;
    userId: string;
  }): Promise<GridBot | null> {
    const gridBot = await this.getGridBot({ id, userId });

    if (!gridBot) {
      return null;
    }

    return this.prismaService.gridBot.delete({
      where: { id }
    });
  }

  public async createSnapshot({
    data,
    gridBotId,
    userId
  }: {
    data: CreateGridBotSnapshotDto;
    gridBotId: string;
    userId: string;
  }): Promise<GridBotSnapshot | null> {
    const gridBot = await this.getGridBot({ id: gridBotId, userId });

    if (!gridBot) {
      return null;
    }

    const date = toUtcDay(data.date);
    const existing = await this.prismaService.gridBotSnapshot.findFirst({
      where: { date, gridBotId }
    });

    if (existing) {
      throw new ConflictException(
        'A snapshot already exists for this bot on this date'
      );
    }

    return this.prismaService.gridBotSnapshot.create({
      data: {
        cumulativeGridProfit: data.cumulativeGridProfit,
        date,
        equityValue: data.equityValue,
        gridBotId,
        notes: data.notes,
        totalArbitrages: data.totalArbitrages,
        truePnl: data.truePnl,
        userId
      }
    });
  }

  public async deleteSnapshot({
    snapshotId,
    userId
  }: {
    snapshotId: string;
    userId: string;
  }): Promise<GridBotSnapshot | null> {
    const snapshot = await this.prismaService.gridBotSnapshot.findFirst({
      where: { id: snapshotId, userId }
    });

    if (!snapshot) {
      return null;
    }

    return this.prismaService.gridBotSnapshot.delete({
      where: { id: snapshotId }
    });
  }

  public async getFills({
    gridBotId,
    skip = 0,
    take = 50,
    userId
  }: {
    gridBotId: string;
    skip?: number;
    take?: number;
    userId: string;
  }): Promise<GridBotFillsResponse | null> {
    const gridBot = await this.getGridBot({ id: gridBotId, userId });

    if (!gridBot) {
      return null;
    }

    const [fills, total] = await Promise.all([
      this.prismaService.gridBotTradeFill.findMany({
        orderBy: { tradedAt: 'desc' },
        skip,
        take,
        where: { gridBotId, userId }
      }),
      this.prismaService.gridBotTradeFill.count({
        where: { gridBotId, userId }
      })
    ]);

    return { fills, total };
  }

  public async getSnapshots({
    gridBotId,
    userId
  }: {
    gridBotId: string;
    userId: string;
  }): Promise<GridBotSnapshotWithDeltas[] | null> {
    const gridBot = await this.getGridBot({ id: gridBotId, userId });

    if (!gridBot) {
      return null;
    }

    const snapshots = await this.prismaService.gridBotSnapshot.findMany({
      orderBy: { date: 'asc' },
      where: { gridBotId, userId }
    });

    return getSnapshotsWithPeriodDeltas(snapshots);
  }

  public async updateSnapshot({
    data,
    snapshotId,
    userId
  }: {
    data: UpdateGridBotSnapshotDto;
    snapshotId: string;
    userId: string;
  }): Promise<GridBotSnapshot | null> {
    const snapshot = await this.prismaService.gridBotSnapshot.findFirst({
      where: { id: snapshotId, userId }
    });

    if (!snapshot) {
      return null;
    }

    if (data.date) {
      const date = toUtcDay(data.date);

      if (date.getTime() !== snapshot.date.getTime()) {
        const conflicting = await this.prismaService.gridBotSnapshot.findFirst({
          where: { date, gridBotId: snapshot.gridBotId }
        });

        if (conflicting) {
          throw new ConflictException(
            'A snapshot already exists for this bot on this date'
          );
        }
      }
    }

    return this.prismaService.gridBotSnapshot.update({
      data: {
        cumulativeGridProfit: data.cumulativeGridProfit,
        date: data.date ? toUtcDay(data.date) : undefined,
        equityValue: data.equityValue,
        notes: data.notes,
        totalArbitrages: data.totalArbitrages,
        truePnl: data.truePnl
      },
      where: { id: snapshotId }
    });
  }

  public async getGridBot({
    id,
    userId
  }: {
    id: string;
    userId: string;
  }): Promise<GridBot | null> {
    return this.prismaService.gridBot.findFirst({
      where: { id, userId }
    });
  }

  public async getGridBots({
    userId
  }: {
    userId: string;
  }): Promise<GridBotItem[]> {
    const gridBots = await this.prismaService.gridBot.findMany({
      include: {
        snapshots: {
          orderBy: { date: 'desc' },
          take: 1
        }
      },
      orderBy: { createdAt: 'asc' },
      where: { userId }
    });

    return gridBots.map(({ snapshots, ...gridBot }) => {
      return {
        ...gridBot,
        daysActive: getDaysActive({ startedAt: gridBot.startedAt }),
        latestSnapshot: snapshots[0] ?? null
      };
    });
  }

  public async getSummary({
    userId
  }: {
    userId: string;
  }): Promise<GridBotsSummaryResponse> {
    const [gridBots, fillsAggregate, feesGrouped] = await Promise.all([
      this.prismaService.gridBot.findMany({
        include: {
          _count: { select: { fills: true } },
          snapshots: {
            orderBy: { date: 'desc' },
            take: 1
          }
        },
        orderBy: { createdAt: 'asc' },
        where: { userId }
      }),
      this.prismaService.gridBotTradeFill.aggregate({
        _count: true,
        _sum: { fee: true },
        where: { userId }
      }),
      this.prismaService.gridBotTradeFill.groupBy({
        _sum: { fee: true },
        by: ['feeAsset'],
        orderBy: { feeAsset: 'asc' },
        where: { userId }
      })
    ]);

    let combinedGridProfit: number | null = null;
    let totalArbitrages: number | null = null;
    let totalCashInvested = 0;
    let totalProfitReleased = 0;
    let totalReinvestedProfit = 0;

    const bots = gridBots.map(({ _count, snapshots, ...gridBot }) => {
      const daysActive = getDaysActive({ startedAt: gridBot.startedAt });
      const latestSnapshot = snapshots[0] ?? null;

      totalCashInvested += gridBot.cashInvested;
      totalProfitReleased += gridBot.profitReleased;
      totalReinvestedProfit += gridBot.reinvestedProfit;

      if (latestSnapshot) {
        combinedGridProfit =
          (combinedGridProfit ?? 0) + latestSnapshot.cumulativeGridProfit;
        totalArbitrages =
          (totalArbitrages ?? 0) + latestSnapshot.totalArbitrages;
      }

      return {
        cumulativeGridProfit: latestSnapshot?.cumulativeGridProfit ?? null,
        daysActive,
        fillsCount: _count.fills,
        gridBotId: gridBot.id,
        latestSnapshotDate: latestSnapshot?.date ?? null,
        lifetimeArbitragesPerDay:
          latestSnapshot && daysActive > 0
            ? latestSnapshot.totalArbitrages / daysActive
            : null,
        name: gridBot.name,
        netStepPercent: getNetGridStepPercent({
          feePerSidePercent: gridBot.feePerSidePct,
          gridCount: gridBot.gridCount,
          lowerPrice: gridBot.lowerPrice,
          upperPrice: gridBot.upperPrice
        }),
        pair: gridBot.pair,
        totalArbitrages: latestSnapshot?.totalArbitrages ?? null
      };
    });

    return {
      bots,
      combinedGridProfit,
      feesByAsset: feesGrouped.map(({ _sum, feeAsset }) => {
        return { feeAsset, totalFees: _sum.fee ?? 0 };
      }),
      totalArbitrages,
      totalCashInvested,
      totalFeesPaid: fillsAggregate._sum.fee ?? 0,
      totalFills: fillsAggregate._count,
      totalProfitReleased,
      totalReinvestedProfit
    };
  }

  public async getTrends({
    userId
  }: {
    userId: string;
  }): Promise<GridBotsTrendsResponse> {
    const [gridBots, fills] = await Promise.all([
      this.prismaService.gridBot.findMany({
        include: {
          snapshots: {
            orderBy: { date: 'asc' }
          }
        },
        orderBy: { createdAt: 'asc' },
        where: { userId }
      }),
      this.prismaService.gridBotTradeFill.findMany({
        orderBy: { tradedAt: 'asc' },
        select: {
          fee: true,
          feeAsset: true,
          gridBotId: true,
          tradedAt: true
        },
        where: { userId }
      })
    ]);

    const fillsByGridBotId = new Map<
      string | null,
      { fee: number; feeAsset: string | null; tradedAt: Date }[]
    >();

    for (const fill of fills) {
      const group = fillsByGridBotId.get(fill.gridBotId) ?? [];

      group.push(fill);
      fillsByGridBotId.set(fill.gridBotId, group);
    }

    const bots: GridBotTrendsBot[] = gridBots.map(
      ({ snapshots, ...gridBot }) => {
        return {
          gridBotId: gridBot.id,
          monthlyFills: getMonthlyFillAggregates(
            fillsByGridBotId.get(gridBot.id) ?? []
          ),
          name: gridBot.name,
          pair: gridBot.pair,
          snapshots: getSnapshotsWithPeriodDeltas(snapshots)
        };
      }
    );

    // Fills that are not matched to a bot are reported as their own
    // group instead of being silently dropped from the trends
    const unassignedFills = fillsByGridBotId.get(null) ?? [];

    if (unassignedFills.length > 0) {
      bots.push({
        gridBotId: null,
        monthlyFills: getMonthlyFillAggregates(unassignedFills),
        name: 'Unassigned fills',
        pair: null,
        snapshots: []
      });
    }

    return { bots };
  }

  public async updateGridBot({
    data,
    id,
    userId
  }: {
    data: UpdateGridBotDto;
    id: string;
    userId: string;
  }): Promise<GridBot | null> {
    const gridBot = await this.getGridBot({ id, userId });

    if (!gridBot) {
      return null;
    }

    this.validatePriceRange({
      lowerPrice: data.lowerPrice ?? gridBot.lowerPrice,
      upperPrice: data.upperPrice ?? gridBot.upperPrice
    });

    return this.prismaService.gridBot.update({
      data: {
        accountId: data.accountId,
        baseSymbol: data.baseSymbol,
        cashInvested: data.cashInvested,
        feePerSidePct: data.feePerSidePct,
        gridCount: data.gridCount,
        lowerPrice: data.lowerPrice,
        name: data.name,
        pair: data.pair,
        profitReleased: data.profitReleased,
        quoteSymbol: data.quoteSymbol,
        reinvestedProfit: data.reinvestedProfit,
        releaseProfit: data.releaseProfit,
        spacing: data.spacing,
        startedAt: data.startedAt ? new Date(data.startedAt) : undefined,
        status: data.status,
        symbolProfileId: data.symbolProfileId,
        upperPrice: data.upperPrice,
        watchTriggerDown: data.watchTriggerDown
      },
      where: { id }
    });
  }

  private validatePriceRange({
    lowerPrice,
    upperPrice
  }: {
    lowerPrice: number;
    upperPrice: number;
  }) {
    if (upperPrice <= lowerPrice) {
      throw new BadRequestException(
        'upperPrice must be greater than lowerPrice'
      );
    }
  }
}

/**
 * Snapshots are day-granular (one check-in per bot per day), so the
 * stored date is normalized to UTC midnight: uniqueness per
 * (bot, day) and the period deltas then work in whole days.
 */
function toUtcDay(value: string): Date {
  const date = new Date(value);
  date.setUTCHours(0, 0, 0, 0);

  return date;
}
