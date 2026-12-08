import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import { CreateGridBotDto } from '@ghostfolio/common/dtos';

import { BadRequestException, ConflictException } from '@nestjs/common';

import { GridBotsService } from './grid-bots.service';

describe('GridBotsService', () => {
  const userId = 'user-1';

  let gridBotsService: GridBotsService;
  let prismaService: {
    gridBot: {
      create: jest.Mock;
      delete: jest.Mock;
      findFirst: jest.Mock;
      findMany: jest.Mock;
      update: jest.Mock;
    };
    gridBotSnapshot: {
      create: jest.Mock;
      delete: jest.Mock;
      findFirst: jest.Mock;
      findMany: jest.Mock;
      update: jest.Mock;
    };
    gridBotTradeFill: {
      aggregate: jest.Mock;
      count: jest.Mock;
      findMany: jest.Mock;
      groupBy: jest.Mock;
    };
  };

  const createData: CreateGridBotDto = {
    baseSymbol: 'SOL',
    lowerPrice: 50,
    name: 'SOL Grid Bot',
    pair: 'SOLUSDT',
    startedAt: '2025-11-13T00:00:00.000Z',
    upperPrice: 80
  };

  beforeEach(() => {
    prismaService = {
      gridBot: {
        create: jest.fn(),
        delete: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn()
      },
      gridBotSnapshot: {
        create: jest.fn(),
        delete: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn()
      },
      gridBotTradeFill: {
        aggregate: jest.fn(),
        count: jest.fn(),
        findMany: jest.fn(),
        groupBy: jest.fn().mockResolvedValue([])
      }
    };

    gridBotsService = new GridBotsService(
      prismaService as unknown as PrismaService
    );
  });

  describe('createGridBot', () => {
    it('creates the bot scoped to the user with startedAt as a date', async () => {
      prismaService.gridBot.create.mockResolvedValue({ id: 'bot-1' });

      await gridBotsService.createGridBot({ data: createData, userId });

      expect(prismaService.gridBot.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          baseSymbol: 'SOL',
          lowerPrice: 50,
          pair: 'SOLUSDT',
          startedAt: new Date('2025-11-13T00:00:00.000Z'),
          upperPrice: 80,
          userId
        })
      });
    });

    it('rejects an upper price that is not above the lower price', async () => {
      await expect(
        gridBotsService.createGridBot({
          data: { ...createData, upperPrice: 50 },
          userId
        })
      ).rejects.toThrow(BadRequestException);
      expect(prismaService.gridBot.create).not.toHaveBeenCalled();
    });
  });

  describe('getGridBots', () => {
    it('attaches the latest snapshot and the derived days active', async () => {
      const startedAt = new Date(Date.now() - 10 * 86_400_000);

      prismaService.gridBot.findMany.mockResolvedValue([
        {
          id: 'bot-1',
          snapshots: [
            {
              cumulativeGridProfit: 12.5,
              date: new Date(),
              totalArbitrages: 30
            }
          ],
          startedAt
        },
        { id: 'bot-2', snapshots: [], startedAt }
      ]);

      const gridBots = await gridBotsService.getGridBots({ userId });

      expect(gridBots[0].latestSnapshot.totalArbitrages).toBe(30);
      expect(gridBots[0].daysActive).toBeCloseTo(10, 0);
      expect(gridBots[1].latestSnapshot).toBeNull();
      expect(
        (gridBots[0] as unknown as { snapshots: unknown }).snapshots
      ).toBeUndefined();
    });
  });

  describe('getSummary', () => {
    it('aggregates the KPI values across bots and fills', async () => {
      const startedAt = new Date(Date.now() - 100 * 86_400_000);

      prismaService.gridBot.findMany.mockResolvedValue([
        {
          _count: { fills: 3 },
          cashInvested: 1000,
          feePerSidePct: 0.1,
          gridCount: 20,
          id: 'bot-1',
          lowerPrice: 50,
          name: 'SOL Grid Bot',
          pair: 'SOLUSDT',
          profitReleased: 25,
          reinvestedProfit: 40,
          snapshots: [
            {
              cumulativeGridProfit: 120,
              date: new Date('2026-12-01T00:00:00.000Z'),
              totalArbitrages: 200
            }
          ],
          startedAt,
          upperPrice: 80
        },
        {
          _count: { fills: 0 },
          cashInvested: 500,
          feePerSidePct: 0.1,
          gridCount: 20,
          id: 'bot-2',
          lowerPrice: 0.105,
          name: 'ADA Grid Bot',
          pair: 'ADAUSDT',
          profitReleased: 0,
          reinvestedProfit: 0,
          snapshots: [],
          startedAt,
          upperPrice: 0.155
        }
      ]);
      prismaService.gridBotTradeFill.aggregate.mockResolvedValue({
        _count: 3,
        _sum: { fee: 1.5 }
      });
      prismaService.gridBotTradeFill.groupBy.mockResolvedValue([
        { _sum: { fee: 1.2 }, feeAsset: 'USDT' },
        { _sum: { fee: 0.3 }, feeAsset: 'SOL' }
      ]);

      const summary = await gridBotsService.getSummary({ userId });

      expect(summary.combinedGridProfit).toBe(120);
      expect(summary.totalArbitrages).toBe(200);
      expect(summary.totalCashInvested).toBe(1500);
      expect(summary.totalProfitReleased).toBe(25);
      expect(summary.totalReinvestedProfit).toBe(40);
      expect(summary.totalFills).toBe(3);
      expect(summary.totalFeesPaid).toBe(1.5);
      // Fees stay separated per fee currency, never summed across currencies
      expect(summary.feesByAsset).toEqual([
        { feeAsset: 'USDT', totalFees: 1.2 },
        { feeAsset: 'SOL', totalFees: 0.3 }
      ]);
      expect(summary.bots[0].lifetimeArbitragesPerDay).toBeCloseTo(2, 0);
      expect(summary.bots[0].netStepPercent).toBeCloseTo(2.177848652379777, 8);
      // No snapshot: values stay null instead of being zero-filled
      expect(summary.bots[1].cumulativeGridProfit).toBeNull();
      expect(summary.bots[1].lifetimeArbitragesPerDay).toBeNull();
    });

    it('keeps the combined profit null if no bot has a snapshot', async () => {
      prismaService.gridBot.findMany.mockResolvedValue([]);
      prismaService.gridBotTradeFill.aggregate.mockResolvedValue({
        _count: 0,
        _sum: { fee: null }
      });

      const summary = await gridBotsService.getSummary({ userId });

      expect(summary.combinedGridProfit).toBeNull();
      expect(summary.totalArbitrages).toBeNull();
      expect(summary.totalFeesPaid).toBe(0);
      expect(summary.bots).toEqual([]);
    });
  });

  describe('updateGridBot', () => {
    it('returns null for a bot of another user', async () => {
      prismaService.gridBot.findFirst.mockResolvedValue(null);

      const result = await gridBotsService.updateGridBot({
        data: { name: 'Renamed' },
        id: 'bot-x',
        userId
      });

      expect(result).toBeNull();
      expect(prismaService.gridBot.update).not.toHaveBeenCalled();
    });

    it('validates the merged price range against the stored bot', async () => {
      prismaService.gridBot.findFirst.mockResolvedValue({
        id: 'bot-1',
        lowerPrice: 50,
        upperPrice: 80
      });

      await expect(
        gridBotsService.updateGridBot({
          data: { lowerPrice: 90 },
          id: 'bot-1',
          userId
        })
      ).rejects.toThrow(BadRequestException);
      expect(prismaService.gridBot.update).not.toHaveBeenCalled();
    });
  });

  describe('deleteGridBot', () => {
    it('returns null for a bot of another user', async () => {
      prismaService.gridBot.findFirst.mockResolvedValue(null);

      const result = await gridBotsService.deleteGridBot({
        id: 'bot-x',
        userId
      });

      expect(result).toBeNull();
      expect(prismaService.gridBot.delete).not.toHaveBeenCalled();
    });

    it('deletes the bot of the user', async () => {
      prismaService.gridBot.findFirst.mockResolvedValue({ id: 'bot-1' });
      prismaService.gridBot.delete.mockResolvedValue({ id: 'bot-1' });

      const result = await gridBotsService.deleteGridBot({
        id: 'bot-1',
        userId
      });

      expect(result).toEqual({ id: 'bot-1' });
      expect(prismaService.gridBot.delete).toHaveBeenCalledWith({
        where: { id: 'bot-1' }
      });
    });
  });

  describe('snapshots', () => {
    const snapshotData = {
      cumulativeGridProfit: 120.5,
      date: '2026-12-01T00:00:00.000Z',
      totalArbitrages: 200
    };

    it('creates a snapshot for a bot of the user', async () => {
      prismaService.gridBot.findFirst.mockResolvedValue({ id: 'bot-1' });
      prismaService.gridBotSnapshot.findFirst.mockResolvedValue(null);
      prismaService.gridBotSnapshot.create.mockResolvedValue({
        id: 'snapshot-1'
      });

      const result = await gridBotsService.createSnapshot({
        data: snapshotData,
        gridBotId: 'bot-1',
        userId
      });

      expect(result).toEqual({ id: 'snapshot-1' });
      expect(prismaService.gridBotSnapshot.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          cumulativeGridProfit: 120.5,
          date: new Date('2026-12-01T00:00:00.000Z'),
          gridBotId: 'bot-1',
          totalArbitrages: 200,
          userId
        })
      });
    });

    it('normalizes the snapshot date to the UTC day', async () => {
      prismaService.gridBot.findFirst.mockResolvedValue({ id: 'bot-1' });
      prismaService.gridBotSnapshot.findFirst.mockResolvedValue(null);
      prismaService.gridBotSnapshot.create.mockResolvedValue({
        id: 'snapshot-1'
      });

      await gridBotsService.createSnapshot({
        data: {
          ...snapshotData,
          date: '2026-12-01T13:45:30.000Z'
        },
        gridBotId: 'bot-1',
        userId
      });

      expect(prismaService.gridBotSnapshot.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          date: new Date('2026-12-01T00:00:00.000Z')
        })
      });
    });

    it('returns null when creating a snapshot for a bot of another user', async () => {
      prismaService.gridBot.findFirst.mockResolvedValue(null);

      const result = await gridBotsService.createSnapshot({
        data: snapshotData,
        gridBotId: 'bot-x',
        userId
      });

      expect(result).toBeNull();
      expect(prismaService.gridBotSnapshot.create).not.toHaveBeenCalled();
    });

    it('rejects a second snapshot for the same bot and date', async () => {
      prismaService.gridBot.findFirst.mockResolvedValue({ id: 'bot-1' });
      prismaService.gridBotSnapshot.findFirst.mockResolvedValue({
        id: 'snapshot-1'
      });

      await expect(
        gridBotsService.createSnapshot({
          data: snapshotData,
          gridBotId: 'bot-1',
          userId
        })
      ).rejects.toThrow(ConflictException);
      expect(prismaService.gridBotSnapshot.create).not.toHaveBeenCalled();
    });

    it('lists snapshots with period deltas against the prior snapshot', async () => {
      prismaService.gridBot.findFirst.mockResolvedValue({ id: 'bot-1' });
      prismaService.gridBotSnapshot.findMany.mockResolvedValue([
        {
          cumulativeGridProfit: 100,
          date: new Date('2026-11-01T00:00:00.000Z'),
          id: 'snapshot-1',
          totalArbitrages: 50
        },
        {
          cumulativeGridProfit: 160,
          date: new Date('2026-12-01T00:00:00.000Z'),
          id: 'snapshot-2',
          totalArbitrages: 110
        }
      ]);

      const snapshots = await gridBotsService.getSnapshots({
        gridBotId: 'bot-1',
        userId
      });

      expect(snapshots[0].deltaArbitrages).toBeNull();
      expect(snapshots[1].deltaArbitrages).toBe(60);
      expect(snapshots[1].deltaGridProfit).toBe(60);
      expect(snapshots[1].deltaDays).toBe(30);
      expect(snapshots[1].periodArbitragesPerDay).toBe(2);
    });

    it('updates a snapshot of the user', async () => {
      prismaService.gridBotSnapshot.findFirst.mockResolvedValue({
        date: new Date('2026-12-01T00:00:00.000Z'),
        gridBotId: 'bot-1',
        id: 'snapshot-1'
      });
      prismaService.gridBotSnapshot.update.mockResolvedValue({
        id: 'snapshot-1',
        totalArbitrages: 210
      });

      const result = await gridBotsService.updateSnapshot({
        data: { totalArbitrages: 210 },
        snapshotId: 'snapshot-1',
        userId
      });

      expect(result.totalArbitrages).toBe(210);
      expect(prismaService.gridBotSnapshot.update).toHaveBeenCalledWith({
        data: expect.objectContaining({ totalArbitrages: 210 }),
        where: { id: 'snapshot-1' }
      });
    });

    it('rejects moving a snapshot onto a date that already has one', async () => {
      prismaService.gridBotSnapshot.findFirst
        .mockResolvedValueOnce({
          date: new Date('2026-12-01T00:00:00.000Z'),
          gridBotId: 'bot-1',
          id: 'snapshot-1'
        })
        .mockResolvedValueOnce({ id: 'snapshot-2' });

      await expect(
        gridBotsService.updateSnapshot({
          data: { date: '2026-11-01T00:00:00.000Z' },
          snapshotId: 'snapshot-1',
          userId
        })
      ).rejects.toThrow(ConflictException);
      expect(prismaService.gridBotSnapshot.update).not.toHaveBeenCalled();
    });

    it('returns null when updating a snapshot of another user', async () => {
      prismaService.gridBotSnapshot.findFirst.mockResolvedValue(null);

      const result = await gridBotsService.updateSnapshot({
        data: { totalArbitrages: 1 },
        snapshotId: 'snapshot-x',
        userId
      });

      expect(result).toBeNull();
      expect(prismaService.gridBotSnapshot.update).not.toHaveBeenCalled();
    });

    it('deletes a snapshot of the user only', async () => {
      prismaService.gridBotSnapshot.findFirst.mockResolvedValue(null);

      const missing = await gridBotsService.deleteSnapshot({
        snapshotId: 'snapshot-x',
        userId
      });

      expect(missing).toBeNull();
      expect(prismaService.gridBotSnapshot.delete).not.toHaveBeenCalled();

      prismaService.gridBotSnapshot.findFirst.mockResolvedValue({
        id: 'snapshot-1'
      });
      prismaService.gridBotSnapshot.delete.mockResolvedValue({
        id: 'snapshot-1'
      });

      const result = await gridBotsService.deleteSnapshot({
        snapshotId: 'snapshot-1',
        userId
      });

      expect(result).toEqual({ id: 'snapshot-1' });
    });
  });

  describe('getFills', () => {
    it('returns a page of fills and the total for a bot of the user', async () => {
      prismaService.gridBot.findFirst.mockResolvedValue({ id: 'bot-1' });
      prismaService.gridBotTradeFill.findMany.mockResolvedValue([
        { id: 'fill-1' }
      ]);
      prismaService.gridBotTradeFill.count.mockResolvedValue(21);

      const result = await gridBotsService.getFills({
        gridBotId: 'bot-1',
        skip: 20,
        take: 20,
        userId
      });

      expect(result.total).toBe(21);
      expect(result.fills).toEqual([{ id: 'fill-1' }]);
      expect(prismaService.gridBotTradeFill.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 20, take: 20 })
      );
    });

    it('returns null for a bot of another user', async () => {
      prismaService.gridBot.findFirst.mockResolvedValue(null);

      const result = await gridBotsService.getFills({
        gridBotId: 'bot-x',
        userId
      });

      expect(result).toBeNull();
      expect(prismaService.gridBotTradeFill.findMany).not.toHaveBeenCalled();
    });
  });

  describe('getTrends', () => {
    it('returns per-bot snapshot deltas and monthly fill aggregates', async () => {
      prismaService.gridBot.findMany.mockResolvedValue([
        {
          id: 'bot-1',
          name: 'SOL Grid Bot',
          pair: 'SOLUSDT',
          snapshots: [
            {
              cumulativeGridProfit: 10,
              date: new Date('2026-01-01T00:00:00.000Z'),
              equityValue: null,
              id: 'snapshot-1',
              totalArbitrages: 40,
              truePnl: null
            },
            {
              cumulativeGridProfit: 25,
              date: new Date('2026-01-31T00:00:00.000Z'),
              equityValue: 1200,
              id: 'snapshot-2',
              totalArbitrages: 100,
              truePnl: -50
            }
          ]
        }
      ]);
      prismaService.gridBotTradeFill.findMany.mockResolvedValue([
        {
          fee: 0.5,
          feeAsset: 'USDT',
          gridBotId: 'bot-1',
          tradedAt: new Date('2026-01-10T12:00:00.000Z')
        },
        {
          fee: 0.25,
          feeAsset: 'SOL',
          gridBotId: 'bot-1',
          tradedAt: new Date('2026-01-20T12:00:00.000Z')
        },
        {
          fee: 0.5,
          feeAsset: 'USDT',
          gridBotId: 'bot-1',
          tradedAt: new Date('2026-02-02T12:00:00.000Z')
        }
      ]);

      const result = await gridBotsService.getTrends({ userId });

      expect(result.bots).toHaveLength(1);
      expect(result.bots[0].gridBotId).toBe('bot-1');
      expect(result.bots[0].monthlyFills).toEqual([
        {
          fees: [
            { feeAsset: 'SOL', totalFees: 0.25 },
            { feeAsset: 'USDT', totalFees: 0.5 }
          ],
          fills: 2,
          month: '2026-01'
        },
        {
          fees: [{ feeAsset: 'USDT', totalFees: 0.5 }],
          fills: 1,
          month: '2026-02'
        }
      ]);
      expect(result.bots[0].snapshots).toHaveLength(2);
      expect(result.bots[0].snapshots[0].periodArbitragesPerDay).toBeNull();
      expect(result.bots[0].snapshots[1].deltaArbitrages).toBe(60);
      expect(result.bots[0].snapshots[1].periodArbitragesPerDay).toBe(2);
      expect(prismaService.gridBot.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { userId } })
      );
      expect(prismaService.gridBotTradeFill.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { userId } })
      );
    });

    it('reports fills without a bot as an unassigned group', async () => {
      prismaService.gridBot.findMany.mockResolvedValue([]);
      prismaService.gridBotTradeFill.findMany.mockResolvedValue([
        {
          fee: 1,
          feeAsset: 'USDT',
          gridBotId: null,
          tradedAt: new Date('2026-01-10T12:00:00.000Z')
        }
      ]);

      const result = await gridBotsService.getTrends({ userId });

      expect(result.bots).toEqual([
        {
          gridBotId: null,
          monthlyFills: [
            {
              fees: [{ feeAsset: 'USDT', totalFees: 1 }],
              fills: 1,
              month: '2026-01'
            }
          ],
          name: 'Unassigned fills',
          pair: null,
          snapshots: []
        }
      ]);
    });

    it('returns no bots and no groups when the user has no data', async () => {
      prismaService.gridBot.findMany.mockResolvedValue([]);
      prismaService.gridBotTradeFill.findMany.mockResolvedValue([]);

      const result = await gridBotsService.getTrends({ userId });

      expect(result).toEqual({ bots: [] });
    });
  });
});
