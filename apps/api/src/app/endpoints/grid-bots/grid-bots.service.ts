import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import { CreateGridBotDto, UpdateGridBotDto } from '@ghostfolio/common/dtos';
import {
  getDaysActive,
  getNetGridStepPercent
} from '@ghostfolio/common/grid-bot-helper';
import {
  GridBotItem,
  GridBotsSummaryResponse
} from '@ghostfolio/common/interfaces';

import { BadRequestException, Injectable } from '@nestjs/common';
import { GridBot } from '@prisma/client';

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
    const [gridBots, fillsAggregate] = await Promise.all([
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
      totalArbitrages,
      totalCashInvested,
      totalFeesPaid: fillsAggregate._sum.fee ?? 0,
      totalFills: fillsAggregate._count,
      totalProfitReleased,
      totalReinvestedProfit
    };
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
