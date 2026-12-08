import 'reflect-metadata';
import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';

import { TaxLotEngineService } from './tax-lot-engine.service';
import { TaxService } from './tax.service';

describe('TaxService', () => {
  const userId = 'user-1';

  describe('importStakingCsv', () => {
    const stakingCsv = [
      '"date(UTC+0)","Received Quantity","Received Currency","Sent Quantity","Sent Currency","Tag"',
      '"2026-05-11 15:42:38","","","0.4947","SOL","stake"',
      '"2026-05-11 16:00:00","0.0000010624692732","SOL","","","issued_profit"',
      '"2026-05-11 17:00:00","0.000002","SOL","","","issued_profit"',
      '"2026-05-11 18:00:00","0.5","SOL","","","mystery_tag"'
    ].join('\n');

    let createdEvents: Record<string, unknown>[];
    let engineService: { priceUnpricedIncomeEvents: jest.Mock };
    let prismaService: Record<string, Record<string, jest.Mock>>;
    let taxService: TaxService;

    beforeEach(() => {
      createdEvents = [];
      engineService = {
        priceUnpricedIncomeEvents: jest.fn().mockResolvedValue(0)
      };
      prismaService = {
        taxIncomeEvent: {
          create: jest.fn().mockImplementation(({ data }) => {
            createdEvents.push(data);

            return Promise.resolve(data);
          }),
          findUnique: jest.fn().mockImplementation(({ where }) => {
            const found = createdEvents.find((event) => {
              return event.sourceRefId === where.userId_sourceRefId.sourceRefId;
            });

            return Promise.resolve(found ?? null);
          })
        }
      };

      taxService = new TaxService(
        prismaService as unknown as PrismaService,
        engineService as unknown as TaxLotEngineService
      );
    });

    it('imports issued_profit rows, counts transfers and reports unknown tags', async () => {
      const result = await taxService.importStakingCsv({
        content: stakingCsv,
        userId
      });

      expect(result).toEqual({
        added: 2,
        duplicates: 0,
        transfers: 1,
        unknownTags: ['mystery_tag']
      });
      expect(createdEvents).toHaveLength(2);
      expect(createdEvents[0]).toMatchObject({
        assetKey: 'SOL',
        kind: 'STAKING',
        quantity: 0.0000010624692732
      });
      expect(engineService.priceUnpricedIncomeEvents).toHaveBeenCalled();
    });

    it('dedupes on re-import of the same file', async () => {
      await taxService.importStakingCsv({ content: stakingCsv, userId });
      const second = await taxService.importStakingCsv({
        content: stakingCsv,
        userId
      });

      expect(second.added).toBe(0);
      expect(second.duplicates).toBe(2);
      expect(createdEvents).toHaveLength(2);
    });
  });

  describe('getSummary', () => {
    it('shapes the dashboard payload from the current run', async () => {
      const run = {
        id: 'run-1',
        rulesVersion: 'us-2026.1 (Rev. Proc. 2025-32)',
        summary: {
          carryforwardIn: { longTermLoss: 0, shortTermLoss: 100 },
          estimate: { profileComplete: true },
          realized: { longTerm: 1200, shortTerm: -300 },
          wouldBeWashSales: { count: 2, totalDisallowed: 55 }
        },
        taxYear: 2026
      };

      const prismaService = {
        account: {
          findMany: jest.fn().mockResolvedValue([
            {
              id: 'a-1',
              isRetirement: true,
              name: 'Roth IRA',
              taxAccountKind: 'ROTH_IRA'
            },
            {
              id: 'a-2',
              isRetirement: false,
              name: 'Brokerage',
              taxAccountKind: null
            }
          ])
        },
        taxComputationRun: {
          findFirst: jest.fn().mockResolvedValue(run)
        },
        taxDisposition: { findMany: jest.fn().mockResolvedValue([]) },
        taxWashSaleAdjustment: {
          findMany: jest.fn().mockResolvedValue([
            {
              disallowedAmount: 100,
              isPermanentLoss: true
            }
          ])
        }
      };
      const engineService = {
        getIncomeTotals: jest.fn().mockResolvedValue({
          airdrop: 0,
          dividends: 25,
          interest: 5,
          mining: 0,
          staking: 40,
          unpricedEventCount: 3
        }),
        recompute: jest.fn()
      };

      const taxService = new TaxService(
        prismaService as unknown as PrismaService,
        engineService as unknown as TaxLotEngineService
      );

      const summary = await taxService.getSummary({
        profile: { filingStatus: 'SINGLE' },
        userId,
        year: 2026
      });

      expect(summary.allAccountsFlagged).toBe(false);
      expect(summary.permanentLossTotal).toBe(100);
      expect(summary.realized).toMatchObject({
        longTerm: 1200,
        shortTerm: -300
      });
      expect(summary.income).toEqual({
        dividends: 25,
        interest: 5,
        staking: 40,
        unpricedEventCount: 3
      });
      expect(summary.wouldBeWashSales).toEqual({
        count: 2,
        totalDisallowed: 55
      });
      expect(engineService.recompute).not.toHaveBeenCalled();
    });
  });
});
