import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';

import { PionexImportService } from './pionex-import.service';

// Synthetic Pionex-format exports (invented values, real format)
const RAW_CSV = [
  '"date(UTC+0)","executed_qty","amount","price","order_type","side","symbol","state","fee","fee_coin","market_type","tax_id"',
  '"2026-03-02 10:15:00","0.5000","30.2500","60.5000","LIMIT","BUY","SOL_USDT","FILLED","0.0303","USDT","Spot","s_1"',
  '"2026-03-02 11:45:00","0.5000","31.0000","62.0000","LIMIT","SELL","SOL_USDT","FILLED","0.0310","USDT","Spot","s_1"',
  '"2026-03-03 09:00:00","1.2500","15.6250","12.5000","LIMIT","BUY","XYZ_USDT","CANCELED","0.0000","USDT","Spot","s_2"',
  '"2026-03-03 10:00:00","10.0000","1.3000","0.1300","LIMIT","BUY","ADA_USD","FILLED","0.0013","USD","Spot","s_3"',
  '"2026-03-03 12:00:00","100.0000","100.0000","1.0000","MARKET","SELL","USDT_USD","FILLED","0.0500","USD","Spot","o_1"',
  '"2026-03-04 08:30:00","2.0000","50.0000","25.0000","LIMIT","BUY","BTC_USDT","FILLED","0.0500","USDT","Spot","s_9"',
  '"2026-03-04 09:30:00","0.2500","15.5000","62.0000","LIMIT","SELL","SOL_USDT","PARTIALLY_FILLED","0.0155","USDT","Spot","s_1"',
  '"2026-03-05 07:00:00","0.1000","6.1000","61.0000","STOP_LIMIT","BUY","SOL_USDT","FILLED","0.0061","USDT","Spot","s,1"'
].join('\n');

const ROLLUP_CSV = [
  '"date(UTC+0)","executed_qty","amount","price","side","symbol","fee","fee_coin","market_type","tax_id"',
  '"2026-03-02 10:15:00","1.0000","60.5000","60.5000","BUY","SOL_USDT","0.0605","USDT","Spot","s_1"'
].join('\n');

describe('PionexImportService', () => {
  const userId = 'user-1';

  let pionexImportService: PionexImportService;
  let prismaService: {
    gridBot: { findMany: jest.Mock };
    gridBotTradeFill: {
      count: jest.Mock;
      createMany: jest.Mock;
      findMany: jest.Mock;
    };
  };

  beforeEach(() => {
    prismaService = {
      gridBot: {
        findMany: jest.fn().mockResolvedValue([
          { baseSymbol: 'SOL', id: 'bot-sol', pair: 'SOLUSDT' },
          { baseSymbol: 'ADA', id: 'bot-ada', pair: 'ADAUSDT' }
        ])
      },
      gridBotTradeFill: {
        count: jest.fn().mockResolvedValue(0),
        createMany: jest.fn().mockResolvedValue({ count: 0 }),
        findMany: jest.fn().mockResolvedValue([])
      }
    };

    pionexImportService = new PionexImportService(
      prismaService as unknown as PrismaService
    );
  });

  describe('parseCsvContent', () => {
    it('dispatches on the raw header set and maps columns by name', () => {
      const result = pionexImportService.parseCsvContent({
        content: RAW_CSV,
        fileName: 'raw-trading-details.csv'
      });

      expect(result.format).toBe('raw');
      expect(result.aggregated).toBe(false);
      expect(result.rowsSeen).toBe(8);
      expect(result.fills).toHaveLength(6);

      const [first] = result.fills;
      expect(first.pair).toBe('SOL_USDT');
      expect(first.side).toBe('BUY');
      expect(first.price).toBe(60.5);
      expect(first.quantity).toBe(0.5);
      expect(first.total).toBe(30.25);
      expect(first.fee).toBe(0.0303);
      expect(first.feeAsset).toBe('USDT');
      expect(first.tradeType).toBe('LIMIT');
      expect(first.tradedAt.toISOString()).toBe('2026-03-02T10:15:00.000Z');
      expect(first.dedupeKey).toBe(
        '2026-03-02 10:15:00|SOL_USDT|BUY|60.5000|0.5000'
      );
    });

    it('counts CANCELED rows as skipped and never imports them', () => {
      const result = pionexImportService.parseCsvContent({
        content: RAW_CSV,
        fileName: 'raw-trading-details.csv'
      });

      expect(result.skipped.get('canceled')).toBe(1);
      expect(
        result.fills.some(({ pair }) => {
          return pair === 'XYZ_USDT';
        })
      ).toBe(false);
    });

    it('flags unseen states instead of silently dropping their rows', () => {
      const result = pionexImportService.parseCsvContent({
        content: RAW_CSV,
        fileName: 'raw-trading-details.csv'
      });

      expect(result.unseenValues.has('state:PARTIALLY_FILLED')).toBe(true);
      expect(result.skipped.get('unrecognized-state')).toBe(1);
    });

    it('flags unseen order types but still imports the FILLED row', () => {
      const result = pionexImportService.parseCsvContent({
        content: RAW_CSV,
        fileName: 'raw-trading-details.csv'
      });

      expect(result.unseenValues.has('order_type:STOP_LIMIT')).toBe(true);
      expect(
        result.fills.some(({ tradeType }) => {
          return tradeType === 'STOP_LIMIT';
        })
      ).toBe(true);
    });

    it('parses fully quoted fields containing commas', () => {
      const result = pionexImportService.parseCsvContent({
        content: RAW_CSV,
        fileName: 'raw-trading-details.csv'
      });

      // The last row carries the quoted tax_id "s,1"; a naive split(',')
      // parser would shift every column after it
      const stopLimitFill = result.fills.find(({ tradeType }) => {
        return tradeType === 'STOP_LIMIT';
      });

      expect(stopLimitFill.price).toBe(61);
      expect(stopLimitFill.quantity).toBe(0.1);
    });

    it('dispatches on the rollup header set (no order_type/state columns)', () => {
      const result = pionexImportService.parseCsvContent({
        content: ROLLUP_CSV,
        fileName: 'trading.csv'
      });

      expect(result.format).toBe('rollup');
      expect(result.aggregated).toBe(true);
      expect(result.fills).toHaveLength(1);
      expect(result.fills[0].tradeType).toBeNull();
    });

    it('reports files without the trading headers as unknown', () => {
      const result = pionexImportService.parseCsvContent({
        content:
          '"date(UTC+0)","amount","coin"\n"2026-03-02 10:15:00","5","SOL"',
        fileName: 'dust-collector.csv'
      });

      expect(result.format).toBe('unknown');
      expect(result.fills).toHaveLength(0);
    });
  });

  describe('importFiles', () => {
    const rawFile = {
      buffer: Buffer.from(RAW_CSV, 'utf8'),
      fileName: 'raw-trading-details.csv'
    };
    const rollupFile = {
      buffer: Buffer.from(ROLLUP_CSV, 'utf8'),
      fileName: 'trading.csv'
    };

    it('imports the raw file only when a ZIP contains both raw and rollup', async () => {
      const result = await pionexImportService.importFiles({
        files: [rawFile, rollupFile],
        userId
      });

      expect(result.aggregated).toBe(false);
      expect(result.imported).toBe(6);
      expect(result.files).toEqual([
        expect.objectContaining({
          fileName: 'raw-trading-details.csv',
          used: true
        }),
        expect.objectContaining({ fileName: 'trading.csv', used: false })
      ]);
      expect(result.skipped).toContainEqual({
        count: 1,
        reason: 'aggregated-rollup-not-imported'
      });

      const created = prismaService.gridBotTradeFill.createMany.mock.calls[0][0]
        .data as { pair: string }[];
      // The rollup's merged row must not appear on top of the raw fills
      expect(
        created.some(({ pair }) => {
          return pair === 'SOL_USDT';
        })
      ).toBe(true);
      expect(created).toHaveLength(6);
    });

    it('imports the rollup flagged as aggregated when it is the only trade file', async () => {
      const result = await pionexImportService.importFiles({
        files: [rollupFile],
        userId
      });

      expect(result.aggregated).toBe(true);
      expect(result.imported).toBe(1);
    });

    it('is idempotent: re-importing the same file adds 0 fills', async () => {
      await pionexImportService.importFiles({ files: [rawFile], userId });

      const created = prismaService.gridBotTradeFill.createMany.mock.calls[0][0]
        .data as { dedupeKey: string }[];

      prismaService.gridBotTradeFill.findMany.mockResolvedValue(
        created.map(({ dedupeKey }) => {
          return { dedupeKey };
        })
      );
      prismaService.gridBotTradeFill.createMany.mockClear();

      const result = await pionexImportService.importFiles({
        files: [rawFile],
        userId
      });

      expect(result.imported).toBe(0);
      expect(result.duplicates).toBe(6);
      expect(prismaService.gridBotTradeFill.createMany).not.toHaveBeenCalled();
    });

    it('matches fills to bots by pair, then by base symbol', async () => {
      await pionexImportService.importFiles({ files: [rawFile], userId });

      const created = prismaService.gridBotTradeFill.createMany.mock.calls[0][0]
        .data as { gridBotId: string | null; pair: string }[];
      const byPair = new Map(
        created.map(({ gridBotId, pair }) => {
          return [pair, gridBotId];
        })
      );

      expect(byPair.get('SOL_USDT')).toBe('bot-sol');
      // ADA_USD does not match the ADAUSDT pair, but matches by base symbol
      expect(byPair.get('ADA_USD')).toBe('bot-ada');
      expect(byPair.get('BTC_USDT')).toBeNull();
      expect(byPair.get('USDT_USD')).toBeNull();
    });

    it('reports unassigned and non-bot symbols instead of dropping them', async () => {
      const result = await pionexImportService.importFiles({
        files: [rawFile],
        userId
      });

      expect(result.unassignedSymbols).toEqual(['BTC_USDT']);
      expect(result.nonBotSymbols).toEqual(['USDT_USD']);
    });

    it('aggregates fees per fee currency without mixing currencies', async () => {
      const result = await pionexImportService.importFiles({
        files: [rawFile],
        userId
      });

      expect(result.feesByAsset).toEqual([
        { feeAsset: 'USD', totalFees: expect.closeTo(0.0513, 10) },
        { feeAsset: 'USDT', totalFees: expect.closeTo(0.1174, 10) }
      ]);
      expect(result.dateRange.from.toISOString()).toBe(
        '2026-03-02T10:15:00.000Z'
      );
      expect(result.dateRange.to.toISOString()).toBe(
        '2026-03-05T07:00:00.000Z'
      );
      expect(result.rowsSeen).toBe(8);
      expect(result.skipped).toContainEqual({ count: 1, reason: 'canceled' });
    });

    it('rejects uploads without a trading details file', async () => {
      await expect(
        pionexImportService.importFiles({
          files: [
            {
              buffer: Buffer.from('"a","b"\n"1","2"'),
              fileName: 'notes.csv'
            }
          ],
          userId
        })
      ).rejects.toThrow('No Pionex trading details file found');
    });
  });
});
