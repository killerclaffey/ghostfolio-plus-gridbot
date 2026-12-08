import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import { GridBotLegacyState } from '@ghostfolio/common/interfaces';

import { GridBotLegacyService } from './grid-bot-legacy.service';
import { PionexImportService } from './pionex-import.service';

// Synthetic backup in the standalone tracker's format (invented values)
const LEGACY_STATE: GridBotLegacyState = {
  bots: {
    ADA: {
      daysActive: 10.5,
      grids: 20,
      lower: 0.1,
      pair: 'ADAUSDT',
      spacing: 'geometric',
      status: 'HOLD',
      upper: 0.16,
      watchTriggerDown: 0.11
    },
    SOL: {
      daysActive: 100.25,
      grids: 20,
      lower: 40,
      pair: 'SOLUSDT',
      spacing: 'geometric',
      status: 'HOLD',
      upper: 90,
      watchTriggerDown: 44
    }
  },
  checkIns: [
    {
      adaProfit: 2.5,
      adaTx: 40,
      date: '2026-11-01',
      notes: 'November check-in',
      solProfit: 100,
      solTx: 300
    },
    {
      adaProfit: 4.25,
      adaTx: 75,
      date: '2026-12-01',
      notes: 'December check-in',
      solProfit: 150.75,
      solTx: 420
    }
  ],
  feePerSidePct: 0.1,
  feeRoundTripPct: 0.2,
  pionexTrades: [
    {
      fee: 0.03,
      feeAsset: 'USDT',
      pair: 'SOL_USDT',
      price: 60.5,
      qty: 0.5,
      side: 'BUY',
      time: '2026-03-02 10:15:00',
      total: 30.25
    }
  ],
  reviewDate: '2026-12-07'
};

describe('GridBotLegacyService', () => {
  const userId = 'user-1';

  let gridBotLegacyService: GridBotLegacyService;
  let pionexImportService: { importParsedFills: jest.Mock };
  let prismaService: {
    gridBot: {
      create: jest.Mock;
      findFirst: jest.Mock;
      findMany: jest.Mock;
      update: jest.Mock;
    };
    gridBotSnapshot: {
      create: jest.Mock;
      delete: jest.Mock;
      deleteMany: jest.Mock;
      findFirst: jest.Mock;
      findMany: jest.Mock;
      update: jest.Mock;
    };
    gridBotTradeFill: { findMany: jest.Mock };
  };

  beforeEach(() => {
    pionexImportService = {
      importParsedFills: jest
        .fn()
        .mockResolvedValue({ duplicates: 0, imported: 1 })
    };

    prismaService = {
      gridBot: {
        create: jest
          .fn()
          .mockImplementation(({ data }: { data: { baseSymbol: string } }) => {
            return Promise.resolve({
              id: `bot-${data.baseSymbol.toLowerCase()}`,
              ...data
            });
          }),
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        update: jest.fn()
      },
      gridBotSnapshot: {
        create: jest.fn().mockResolvedValue({}),
        delete: jest.fn(),
        deleteMany: jest.fn(),
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        update: jest.fn().mockResolvedValue({})
      },
      gridBotTradeFill: { findMany: jest.fn().mockResolvedValue([]) }
    };

    gridBotLegacyService = new GridBotLegacyService(
      pionexImportService as unknown as PionexImportService,
      prismaService as unknown as PrismaService
    );
  });

  describe('importJson', () => {
    it('creates the bots and splits combined check-ins into per-bot snapshots', async () => {
      const result = await gridBotLegacyService.importJson({
        state: LEGACY_STATE,
        userId
      });

      expect(result.botsCreated).toBe(2);
      expect(result.snapshotsAdded).toBe(4);
      expect(result.fillsAdded).toBe(1);
      expect(result.warnings).toEqual([]);

      const createdSnapshots = prismaService.gridBotSnapshot.create.mock
        .calls as { data: Record<string, unknown> }[][];

      expect(
        createdSnapshots.map(([call]) => {
          return call.data;
        })
      ).toContainEqual(
        expect.objectContaining({
          cumulativeGridProfit: 100,
          date: new Date('2026-11-01T00:00:00.000Z'),
          gridBotId: 'bot-sol',
          notes: 'November check-in',
          totalArbitrages: 300,
          userId
        })
      );
      expect(
        createdSnapshots.map(([call]) => {
          return call.data;
        })
      ).toContainEqual(
        expect.objectContaining({
          cumulativeGridProfit: 4.25,
          gridBotId: 'bot-ada',
          totalArbitrages: 75
        })
      );
    });

    it('derives startedAt from daysActive anchored at the review date', async () => {
      await gridBotLegacyService.importJson({ state: LEGACY_STATE, userId });

      const solCreate = prismaService.gridBot.create.mock.calls.find(
        ([{ data }]) => {
          return data.baseSymbol === 'SOL';
        }
      );

      // 2026-12-07 minus 100.25 days
      expect(solCreate[0].data.startedAt.toISOString()).toBe(
        '2026-08-28T18:00:00.000Z'
      );
    });

    it('merges into existing bots field by field instead of replacing them', async () => {
      prismaService.gridBot.findFirst.mockImplementation(
        ({ where }: { where: { baseSymbol: string } }) => {
          return Promise.resolve({
            baseSymbol: where.baseSymbol,
            id: `bot-${where.baseSymbol.toLowerCase()}`,
            startedAt: new Date('2025-01-01T00:00:00.000Z')
          });
        }
      );
      prismaService.gridBot.update.mockImplementation(({ data, where }) => {
        return Promise.resolve({ id: where.id, ...data });
      });

      const result = await gridBotLegacyService.importJson({
        state: LEGACY_STATE,
        userId
      });

      expect(result.botsCreated).toBe(0);
      expect(result.botsUpdated).toBe(2);

      const solUpdate = prismaService.gridBot.update.mock.calls.find(
        ([{ where }]) => {
          return where.id === 'bot-sol';
        }
      );
      expect(solUpdate[0].data.lowerPrice).toBe(40);
      // startedAt of the existing bot is not part of the merge
      expect(solUpdate[0].data.startedAt).toBeUndefined();
    });

    it('updates an existing snapshot on the same date instead of duplicating it', async () => {
      prismaService.gridBotSnapshot.findFirst.mockResolvedValue({
        cumulativeGridProfit: 1,
        id: 'snapshot-existing',
        notes: null,
        totalArbitrages: 1
      });

      const result = await gridBotLegacyService.importJson({
        state: LEGACY_STATE,
        userId
      });

      expect(result.snapshotsAdded).toBe(0);
      expect(result.snapshotsUpdated).toBe(4);
      expect(prismaService.gridBotSnapshot.create).not.toHaveBeenCalled();
    });

    it('never deletes snapshots or fills that are absent from the backup (true merge, unlike the standalone tool)', async () => {
      await gridBotLegacyService.importJson({ state: LEGACY_STATE, userId });

      expect(prismaService.gridBotSnapshot.delete).not.toHaveBeenCalled();
      expect(prismaService.gridBotSnapshot.deleteMany).not.toHaveBeenCalled();
    });

    it('warns about a bot without a price range instead of inventing one', async () => {
      const result = await gridBotLegacyService.importJson({
        state: {
          bots: { NEW: { pair: 'NEWUSDT' } },
          reviewDate: '2026-12-07'
        },
        userId
      });

      expect(result.botsCreated).toBe(0);
      expect(result.warnings).toHaveLength(1);
      expect(result.warnings[0]).toContain('NEW');
    });

    it('rejects payloads that are not a tracker backup', async () => {
      await expect(
        gridBotLegacyService.importJson({ state: {}, userId })
      ).rejects.toThrow('does not look like a Grid Bot Command Center backup');
    });
  });

  describe('exportJson', () => {
    it('rebuilds the legacy shape with combined check-in rows', async () => {
      const startedAt = new Date(Date.now() - 100 * 86_400_000);

      prismaService.gridBot.findMany.mockResolvedValue([
        {
          baseSymbol: 'SOL',
          feePerSidePct: 0.1,
          gridCount: 20,
          id: 'bot-sol',
          lowerPrice: 40,
          pair: 'SOLUSDT',
          spacing: 'GEOMETRIC',
          startedAt,
          status: 'HOLD',
          upperPrice: 90,
          watchTriggerDown: 44
        },
        {
          baseSymbol: 'ADA',
          feePerSidePct: 0.1,
          gridCount: 20,
          id: 'bot-ada',
          lowerPrice: 0.1,
          pair: 'ADAUSDT',
          spacing: 'GEOMETRIC',
          startedAt,
          status: null,
          upperPrice: 0.16,
          watchTriggerDown: null
        }
      ]);
      prismaService.gridBotSnapshot.findMany.mockResolvedValue([
        {
          cumulativeGridProfit: 100,
          date: new Date('2026-11-01T00:00:00.000Z'),
          gridBotId: 'bot-sol',
          notes: 'November check-in',
          totalArbitrages: 300
        },
        {
          cumulativeGridProfit: 2.5,
          date: new Date('2026-11-01T00:00:00.000Z'),
          gridBotId: 'bot-ada',
          notes: 'November check-in',
          totalArbitrages: 40
        }
      ]);
      prismaService.gridBotTradeFill.findMany.mockResolvedValue([
        {
          fee: 0.03,
          feeAsset: 'USDT',
          pair: 'SOL_USDT',
          price: 60.5,
          quantity: 0.5,
          side: 'BUY',
          total: 30.25,
          tradedAt: new Date('2026-03-02T10:15:00.000Z')
        }
      ]);

      const state = await gridBotLegacyService.exportJson({ userId });

      expect(state.bots.SOL.lower).toBe(40);
      expect(state.bots.SOL.grossStepPct).toBeCloseTo(4.14, 2);
      expect(state.bots.SOL.daysActive).toBeCloseTo(100, 0);
      expect(state.checkIns).toEqual([
        {
          adaProfit: 2.5,
          adaTx: 40,
          date: '2026-11-01',
          notes: 'November check-in',
          solProfit: 100,
          solTx: 300
        }
      ]);
      expect(state.pionexTrades).toEqual([
        {
          fee: 0.03,
          feeAsset: 'USDT',
          pair: 'SOL_USDT',
          price: 60.5,
          qty: 0.5,
          side: 'BUY',
          time: '2026-03-02 10:15:00',
          total: 30.25
        }
      ]);
      expect(state.feeRoundTripPct).toBe(0.2);
    });
  });
});
