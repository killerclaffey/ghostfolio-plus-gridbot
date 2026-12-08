import 'reflect-metadata';
import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';

import { TaxLotEngineService } from './tax-lot-engine.service';

/**
 * Engine-service tests run against a hand-built fake Prisma client with
 * SYNTHETIC data only. Scenario: a stock loss sale in a taxable account
 * whose replacement buy lands in an IRA (Rev. Rul. 2008-5 permanent
 * loss), plus a grid fill whose fee is paid in the base asset.
 */
describe('TaxLotEngineService', () => {
  const userId = 'user-1';

  let createdDispositions: Record<string, unknown>[];
  let createdWashAdjustments: Record<string, unknown>[];
  let engineService: TaxLotEngineService;
  let upsertedLots: Map<string, Record<string, unknown>>;

  beforeEach(() => {
    createdDispositions = [];
    createdWashAdjustments = [];
    upsertedLots = new Map();

    const accounts = [
      { id: 'taxable-1', isRetirement: false },
      { id: 'ira-1', isRetirement: true }
    ];

    const orders = [
      {
        SymbolProfile: {
          assetSubClass: 'STOCK',
          dataSource: 'YAHOO',
          symbol: 'ACME'
        },
        accountId: 'taxable-1',
        date: new Date('2026-01-05T00:00:00.000Z'),
        fee: 0,
        id: 'order-buy-1',
        quantity: 10,
        symbolProfileId: 'profile-acme',
        type: 'BUY',
        unitPrice: 50
      },
      {
        SymbolProfile: {
          assetSubClass: 'STOCK',
          dataSource: 'YAHOO',
          symbol: 'ACME'
        },
        accountId: 'taxable-1',
        date: new Date('2026-03-02T00:00:00.000Z'),
        fee: 0,
        id: 'order-sell-1',
        quantity: 10,
        symbolProfileId: 'profile-acme',
        type: 'SELL',
        unitPrice: 40
      },
      {
        SymbolProfile: {
          assetSubClass: 'STOCK',
          dataSource: 'YAHOO',
          symbol: 'ACME'
        },
        accountId: 'ira-1',
        date: new Date('2026-03-20T00:00:00.000Z'),
        fee: 0,
        id: 'order-buy-2',
        quantity: 10,
        symbolProfileId: 'profile-acme',
        type: 'BUY',
        unitPrice: 42
      },
      {
        SymbolProfile: {
          assetSubClass: 'STOCK',
          dataSource: 'YAHOO',
          symbol: 'ACME'
        },
        accountId: 'taxable-1',
        date: new Date('2026-04-01T00:00:00.000Z'),
        fee: 0,
        id: 'order-div-1',
        quantity: 10,
        symbolProfileId: 'profile-acme',
        type: 'DIVIDEND',
        unitPrice: 1.5
      }
    ];

    const fills = [
      {
        fee: 0.01,
        feeAsset: 'SOL',
        gridBot: { accountId: 'taxable-1' },
        id: 'fill-1',
        pair: 'SOL_USDT',
        quantity: 2,
        side: 'BUY',
        total: 300,
        tradedAt: new Date('2026-02-01T00:00:00.000Z')
      }
    ];

    const tx = {
      taxCarryforward: { upsert: jest.fn().mockResolvedValue({}) },
      taxComputationRun: {
        create: jest.fn().mockResolvedValue({ id: 'run-1' }),
        updateMany: jest.fn().mockResolvedValue({})
      },
      taxDisposition: {
        create: jest.fn().mockImplementation(({ data }) => {
          createdDispositions.push(data);

          return Promise.resolve({
            id: `disp-${createdDispositions.length}`
          });
        }),
        findMany: jest.fn().mockImplementation(() => {
          return Promise.resolve(
            createdDispositions.map((data, index) => {
              return { id: `disp-${index + 1}`, sourceRefId: data.sourceRefId };
            })
          );
        })
      },
      taxDispositionFragment: {
        create: jest.fn().mockImplementation(({ data }) => {
          return Promise.resolve({ id: `frag-${data.lotId}`, ...data });
        })
      },
      taxIncomeEvent: { updateMany: jest.fn().mockResolvedValue({}) },
      taxLot: {
        upsert: jest.fn().mockImplementation(({ create }) => {
          upsertedLots.set(create.id, create);

          return Promise.resolve(create);
        })
      },
      taxWashSaleAdjustment: {
        create: jest.fn().mockImplementation(({ data }) => {
          createdWashAdjustments.push(data);

          return Promise.resolve(data);
        })
      }
    };

    const prismaService = {
      $transaction: jest.fn().mockImplementation((callback) => {
        return callback(tx);
      }),
      account: {
        findMany: jest.fn().mockResolvedValue(accounts)
      },
      gridBotTradeFill: {
        findMany: jest.fn().mockResolvedValue(fills)
      },
      marketData: { findFirst: jest.fn().mockResolvedValue(null) },
      order: { findMany: jest.fn().mockResolvedValue(orders) },
      taxCarryforward: {
        findUnique: jest.fn().mockResolvedValue(null)
      },
      taxIncomeEvent: {
        findMany: jest.fn().mockResolvedValue([]),
        update: jest.fn()
      },
      taxLot: { findMany: jest.fn().mockResolvedValue([]) }
    };

    engineService = new TaxLotEngineService(
      prismaService as unknown as PrismaService
    );
  });

  it('maps orders and fills to events (dividends excluded, fee-in-base nets quantity)', async () => {
    const events = await engineService.collectEvents({ userId });

    expect(events).toHaveLength(4);
    const fillEvent = events.find((event) => {
      return event.sourceRefId === 'fill-1';
    });
    expect(fillEvent).toMatchObject({
      assetKey: 'SOL',
      assetKind: 'CRYPTO',
      kind: 'BUY',
      quantity: 1.99,
      totalAmount: 300
    });
    expect(
      events.some((event) => {
        return event.sourceRefId === 'order-div-1';
      })
    ).toBe(false);
  });

  it('persists a permanent IRA wash-sale loss on recompute', async () => {
    const { engineResult, run } = await engineService.recompute({
      profile: {
        estimatedOtherTaxableIncome: 50000,
        filingStatus: 'SINGLE',
        includeStateEstimate: true
      },
      userId,
      year: 2026
    });

    expect(run.id).toBe('run-1');
    expect(engineResult.washSaleAdjustments).toHaveLength(1);
    expect(engineResult.washSaleAdjustments[0]).toMatchObject({
      disallowedAmount: 100,
      isPermanentLoss: true
    });

    // The disposition is fully washed: gain/loss 0, code W
    expect(createdDispositions).toHaveLength(1);
    expect(createdDispositions[0]).toMatchObject({
      adjustmentAmount: 100,
      adjustmentCode: 'W',
      gainLoss: 0,
      sourceRefId: 'order-sell-1'
    });

    // The IRA replacement lot keeps its own basis (no increase)
    const iraLot = upsertedLots.get('ORDER_BUY:order-buy-2');
    expect(iraLot?.totalBasis).toBe(420);

    expect(createdWashAdjustments).toHaveLength(1);
    expect(createdWashAdjustments[0]).toMatchObject({
      basisAddedToReplacement: 0,
      isPermanentLoss: true,
      replacementAccountId: 'ira-1',
      replacementAccountIsRetirement: true
    });
  });

  it('rebuilds opening-lot events from originalBasis, not the remaining basis', async () => {
    // Simulates the state after a first recompute consumed 5 of 10
    // opening shares: the materialized row's totalBasis is the
    // REMAINING basis (250). Feeding that back as the source event
    // would halve the lot's basis on every recompute — the event must
    // be rebuilt from originalBasis so runs are idempotent (§T.4).
    const prismaService = {
      account: { findMany: jest.fn().mockResolvedValue([]) },
      gridBotTradeFill: { findMany: jest.fn().mockResolvedValue([]) },
      order: { findMany: jest.fn().mockResolvedValue([]) },
      taxIncomeEvent: { findMany: jest.fn().mockResolvedValue([]) },
      taxLot: {
        findMany: jest.fn().mockResolvedValue([
          {
            accountId: 'taxable-1',
            acquiredAt: new Date('2024-06-01T00:00:00.000Z'),
            assetKey: 'ACME',
            assetKind: 'SECURITY',
            basisReportedToIrs: false,
            id: 'OPENING_BALANCE:opening-1',
            originalBasis: 500,
            quantityOpen: 5,
            quantityTotal: 10,
            source: 'OPENING_BALANCE',
            sourceRefId: 'opening-1',
            symbolProfileId: null,
            totalBasis: 250
          }
        ])
      }
    };

    const service = new TaxLotEngineService(
      prismaService as unknown as PrismaService
    );
    const events = await service.collectEvents({ userId });

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      kind: 'BUY',
      quantity: 10,
      source: 'OPENING_BALANCE',
      totalAmount: 500
    });
  });

  it('reports dividend income from orders in the year totals', async () => {
    const totals = await engineService.getIncomeTotals({
      userId,
      year: 2026
    });

    expect(totals.dividends).toBe(15);
    expect(totals.staking).toBe(0);
  });
});
