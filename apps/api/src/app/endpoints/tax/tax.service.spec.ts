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

  describe('getWashSales', () => {
    it('returns the persisted replacement account id for real adjustments', async () => {
      const prismaService = {
        taxComputationRun: {
          findFirst: jest.fn().mockResolvedValue({ id: 'run-1' })
        },
        taxWashSaleAdjustment: {
          findMany: jest.fn().mockResolvedValue([
            {
              basisAddedToReplacement: 0,
              disallowedAmount: 200,
              dispositionId: 'disp-1',
              id: 'adj-1',
              isPermanentLoss: true,
              replacementAccountId: 'account-ira',
              replacementAccountIsRetirement: true,
              replacementLotId: 'lot-ira'
            }
          ])
        }
      };
      const engineService = {
        collectEvents: jest.fn(),
        recompute: jest.fn()
      };

      const taxService = new TaxService(
        prismaService as unknown as PrismaService,
        engineService as unknown as TaxLotEngineService
      );

      const result = await taxService.getWashSales({
        profile: {},
        userId,
        year: 2026
      });

      expect(result.adjustments).toHaveLength(1);
      expect(result.adjustments[0].replacementAccountId).toBe(
        'account-ira'
      );
      expect(result.adjustments[0].isPermanentLoss).toBe(true);
    });
  });

  describe('getForm8949Report', () => {
    const mixedDisposition = {
      accountId: 'a-1',
      assetKey: 'BETA',
      assetKind: 'SECURITY',
      disposedAt: new Date('2026-06-01T00:00:00.000Z'),
      fragments: [
        {
          basisUsed: 1000,
          isLongTerm: true,
          lotId: 'lot-old',
          quantity: 50,
          washDisallowed: 0
        },
        {
          basisUsed: 1500,
          isLongTerm: false,
          lotId: 'lot-new',
          quantity: 50,
          washDisallowed: 0
        }
      ],
      id: 'disp-1',
      proceeds: 4000,
      quantity: 100,
      source: 'ORDER_SELL'
    };

    it('categorizes per fragment from the persisted run (mixed terms split)', async () => {
      const prismaService = {
        taxCarryforward: {
          findUnique: jest.fn().mockResolvedValue(null)
        },
        taxComputationRun: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'run-1',
            rulesVersion: 'us-2026.1 (Rev. Proc. 2025-32)'
          })
        },
        taxDisposition: {
          findMany: jest.fn().mockResolvedValue([mixedDisposition])
        },
        taxLot: {
          findMany: jest.fn().mockResolvedValue([
            {
              acquiredAt: new Date('2024-03-01T00:00:00.000Z'),
              basisReportedToIrs: false,
              id: 'lot-old'
            },
            {
              acquiredAt: new Date('2026-01-15T00:00:00.000Z'),
              basisReportedToIrs: true,
              id: 'lot-new'
            }
          ])
        }
      };
      const engineService = { recompute: jest.fn() };

      const taxService = new TaxService(
        prismaService as unknown as PrismaService,
        engineService as unknown as TaxLotEngineService
      );

      const report = await taxService.getForm8949Report({
        profile: { filingStatus: 'SINGLE' },
        userId,
        year: 2026
      });

      const categoryA = report.categories.find((c) => c.category === 'A');
      const categoryE = report.categories.find((c) => c.category === 'E');

      expect(categoryA.rows).toHaveLength(1);
      expect(categoryA.rows[0]).toMatchObject({
        basis: 1500,
        gainLoss: 500,
        isLongTerm: false,
        proceeds: 2000
      });
      expect(categoryE.rows).toHaveLength(1);
      expect(categoryE.rows[0]).toMatchObject({
        basis: 1000,
        gainLoss: 1000,
        isLongTerm: true,
        proceeds: 2000
      });
      expect(report.scheduleD.shortTermFromForms).toBe(500);
      expect(report.scheduleD.longTermFromForms).toBe(1000);
      expect(report.scheduleD.rulesAvailable).toBe(true);
      expect(report.rulesVersion).toBe('us-2026.1 (Rev. Proc. 2025-32)');
      expect(engineService.recompute).not.toHaveBeenCalled();
    });

    it('builds the report in-memory for a year without rules tables', async () => {
      const prismaService = {
        taxCarryforward: {
          findUnique: jest.fn().mockResolvedValue({
            longTermLoss: 0,
            shortTermLoss: 700
          })
        },
        taxComputationRun: {
          findFirst: jest.fn().mockResolvedValue(null)
        }
      };
      const engineService = {
        collectEvents: jest.fn().mockResolvedValue([
          {
            accountId: 'a-1',
            assetKey: 'DELTA',
            assetKind: 'SECURITY',
            basisReportedToIrs: true,
            date: new Date('2027-02-01T00:00:00.000Z'),
            kind: 'BUY',
            quantity: 10,
            source: 'ORDER_BUY',
            sourceRefId: 'buy-1',
            totalAmount: 1000
          },
          {
            accountId: 'a-1',
            assetKey: 'DELTA',
            assetKind: 'SECURITY',
            date: new Date('2027-03-01T00:00:00.000Z'),
            kind: 'SELL',
            quantity: 10,
            source: 'ORDER_SELL',
            sourceRefId: 'sell-1',
            totalAmount: 1500
          }
        ]),
        recompute: jest.fn()
      };

      const taxService = new TaxService(
        prismaService as unknown as PrismaService,
        engineService as unknown as TaxLotEngineService
      );

      const report = await taxService.getForm8949Report({
        profile: { filingStatus: 'SINGLE' },
        userId,
        year: 2027
      });

      const categoryA = report.categories.find((c) => c.category === 'A');

      expect(categoryA.rows).toHaveLength(1);
      expect(categoryA.rows[0].gainLoss).toBe(500);
      expect(report.scheduleD.carryforwardIn).toEqual({
        longTermLoss: 0,
        shortTermLoss: 700
      });
      expect(report.scheduleD.netShortTerm).toBe(-200);
      expect(report.scheduleD.rulesAvailable).toBe(false);
      expect(report.scheduleD.carryforwardOut).toBeNull();
      expect(report.rulesVersion).toBeNull();
      expect(engineService.recompute).not.toHaveBeenCalled();
    });
  });

  describe('getDispositions', () => {
    it('labels a mixed sale from its fragment categories, not the legacy disposition category', async () => {
      // Same BETA sale as the getForm8949Report fixture: the stored
      // disposition-level category says "E" (legacy any-fragment
      // rule), but the fragments file under A (short-term, basis
      // reported) and E (long-term, basis not reported) in the T2
      // report — the T1 list must show both.
      const prismaService = {
        taxComputationRun: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'run-1',
            rulesVersion: 'us-2026.1 (Rev. Proc. 2025-32)'
          })
        },
        taxDisposition: {
          findMany: jest.fn().mockResolvedValue([
            {
              accountId: 'a-1',
              adjustmentAmount: 0,
              assetKey: 'BETA',
              assetKind: 'SECURITY',
              basis: 2500,
              disposedAt: new Date('2026-06-01T00:00:00.000Z'),
              form8949Category: 'E',
              fragments: [
                {
                  basisUsed: 1000,
                  isLongTerm: true,
                  lotId: 'lot-old',
                  quantity: 50,
                  washDisallowed: 0
                },
                {
                  basisUsed: 1500,
                  isLongTerm: false,
                  lotId: 'lot-new',
                  quantity: 50,
                  washDisallowed: 0
                }
              ],
              gainLoss: 1500,
              id: 'disp-1',
              proceeds: 4000,
              quantity: 100,
              source: 'ORDER_SELL',
              sourceRefId: 'sell-1'
            }
          ])
        },
        taxLot: {
          findMany: jest.fn().mockResolvedValue([
            { basisReportedToIrs: false, id: 'lot-old' },
            { basisReportedToIrs: true, id: 'lot-new' }
          ])
        }
      };
      const engineService = { recompute: jest.fn() };

      const taxService = new TaxService(
        prismaService as unknown as PrismaService,
        engineService as unknown as TaxLotEngineService
      );

      const { dispositions } = await taxService.getDispositions({
        profile: { filingStatus: 'SINGLE' },
        userId,
        year: 2026
      });

      expect(dispositions).toHaveLength(1);
      expect(dispositions[0].form8949Categories).toEqual(['A', 'E']);
      expect(dispositions[0]).not.toHaveProperty('form8949Category');
    });

    it('returns an empty category list for a disposition without fragments', async () => {
      const prismaService = {
        taxComputationRun: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'run-1',
            rulesVersion: 'us-2026.1 (Rev. Proc. 2025-32)'
          })
        },
        taxDisposition: {
          findMany: jest.fn().mockResolvedValue([
            {
              accountId: 'a-1',
              adjustmentAmount: 0,
              assetKey: 'BETA',
              assetKind: 'SECURITY',
              basis: 0,
              disposedAt: new Date('2026-06-01T00:00:00.000Z'),
              form8949Category: 'C',
              fragments: [],
              gainLoss: 0,
              id: 'disp-unmatched',
              proceeds: 0,
              quantity: 0,
              source: 'ORDER_SELL',
              sourceRefId: 'sell-unmatched'
            }
          ])
        },
        taxLot: {
          findMany: jest.fn().mockResolvedValue([])
        }
      };
      const engineService = { recompute: jest.fn() };

      const taxService = new TaxService(
        prismaService as unknown as PrismaService,
        engineService as unknown as TaxLotEngineService
      );

      const { dispositions } = await taxService.getDispositions({
        profile: { filingStatus: 'SINGLE' },
        userId,
        year: 2026
      });

      expect(dispositions[0].form8949Categories).toEqual([]);
      expect(dispositions[0].hasUnmatchedQuantity).toBe(true);
      expect(prismaService.taxLot.findMany).not.toHaveBeenCalled();
    });
  });

  describe('getIncomeReport', () => {
    it('lists staking events and dividend orders with FMV and totals', async () => {
      const prismaService = {
        order: {
          findMany: jest.fn().mockResolvedValue([
            {
              SymbolProfile: { symbol: 'ACME' },
              accountId: 'a-1',
              date: new Date('2026-05-01T00:00:00.000Z'),
              fee: 0,
              quantity: 1,
              type: 'DIVIDEND',
              unitPrice: 35
            }
          ])
        },
        taxIncomeEvent: {
          findMany: jest.fn().mockResolvedValue([
            {
              accountId: 'a-1',
              assetKey: 'SOL',
              fmvPerUnit: 100,
              fmvTotal: 200,
              kind: 'STAKING',
              occurredAt: new Date('2026-04-01T00:00:00.000Z'),
              quantity: 2
            }
          ])
        }
      };
      const engineService = {
        getIncomeTotals: jest.fn().mockResolvedValue({
          airdrop: 0,
          dividends: 35,
          interest: 0,
          mining: 0,
          staking: 200,
          unpricedEventCount: 1
        })
      };

      const taxService = new TaxService(
        prismaService as unknown as PrismaService,
        engineService as unknown as TaxLotEngineService
      );

      const report = await taxService.getIncomeReport({ userId, year: 2026 });

      expect(report.events).toHaveLength(2);
      expect(report.events[0]).toMatchObject({
        assetKey: 'SOL',
        fmvTotal: 200,
        kind: 'STAKING'
      });
      expect(report.events[1]).toMatchObject({
        assetKey: 'ACME',
        fmvTotal: 35,
        kind: 'DIVIDEND'
      });
      expect(report.totals).toEqual({
        airdrop: 0,
        dividends: 35,
        interest: 0,
        mining: 0,
        staking: 200
      });
      expect(report.unpricedEventCount).toBe(1);
    });
  });
});
