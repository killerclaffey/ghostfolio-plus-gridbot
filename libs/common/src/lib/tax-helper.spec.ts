import { TAX_RULES_2026 } from './tax-rules';
import {
  computeTaxEstimate,
  getLongTermDate,
  isLongTermHolding,
  runTaxLotEngine,
  TaxSourceEvent
} from './tax-helper';

const buy = (
  overrides: Partial<TaxSourceEvent> & Pick<TaxSourceEvent, 'sourceRefId'>
): TaxSourceEvent => {
  return {
    accountId: 'account-1',
    assetKey: 'ACME',
    assetKind: 'SECURITY',
    date: new Date('2025-01-01T00:00:00.000Z'),
    kind: 'BUY',
    quantity: 10,
    source: 'ORDER_BUY',
    totalAmount: 1000,
    ...overrides
  };
};

const sell = (
  overrides: Partial<TaxSourceEvent> & Pick<TaxSourceEvent, 'sourceRefId'>
): TaxSourceEvent => {
  return {
    accountId: 'account-1',
    assetKey: 'ACME',
    assetKind: 'SECURITY',
    date: new Date('2026-01-01T00:00:00.000Z'),
    kind: 'SELL',
    quantity: 10,
    source: 'ORDER_SELL',
    totalAmount: 1500,
    ...overrides
  };
};

describe('tax-helper', () => {
  describe('isLongTermHolding (§1222)', () => {
    it('treats exactly one year as short-term', () => {
      expect(
        isLongTermHolding({
          acquiredAt: new Date('2025-03-10T00:00:00.000Z'),
          disposedAt: new Date('2026-03-10T00:00:00.000Z')
        })
      ).toBe(false);
    });

    it('treats one year plus one day as long-term', () => {
      expect(
        isLongTermHolding({
          acquiredAt: new Date('2025-03-10T00:00:00.000Z'),
          disposedAt: new Date('2026-03-11T00:00:00.000Z')
        })
      ).toBe(true);
    });

    it('counts tacked wash-sale days toward the holding period', () => {
      expect(
        isLongTermHolding({
          acquiredAt: new Date('2026-03-20T00:00:00.000Z'),
          disposedAt: new Date('2027-02-01T00:00:00.000Z'),
          holdingPeriodTackedDays: 56
        })
      ).toBe(true);
      expect(
        getLongTermDate({
          acquiredAt: new Date('2025-03-10T00:00:00.000Z')
        })
      ).toEqual(new Date('2026-03-11T00:00:00.000Z'));
    });
  });

  describe('runTaxLotEngine', () => {
    it('matches FIFO across partial fills with mixed terms', () => {
      const result = runTaxLotEngine({
        events: [
          buy({
            date: new Date('2025-01-01T00:00:00.000Z'),
            quantity: 10,
            sourceRefId: 'buy-1',
            totalAmount: 1000
          }),
          buy({
            date: new Date('2025-06-01T00:00:00.000Z'),
            quantity: 10,
            sourceRefId: 'buy-2',
            totalAmount: 1200
          }),
          sell({
            date: new Date('2026-02-01T00:00:00.000Z'),
            quantity: 15,
            sourceRefId: 'sell-1',
            totalAmount: 2250
          })
        ]
      });

      expect(result.dispositions).toHaveLength(1);
      const [disposition] = result.dispositions;
      expect(disposition.fragments).toHaveLength(2);
      // Lot 1: 10 shares, basis 1000, proceeds 1500, long-term
      expect(disposition.fragments[0]).toMatchObject({
        basisUsed: 1000,
        isLongTerm: true,
        quantity: 10
      });
      // Lot 2: 5 shares, basis 600, proceeds 750, short-term
      expect(disposition.fragments[1]).toMatchObject({
        basisUsed: 600,
        isLongTerm: false,
        quantity: 5
      });
      expect(disposition.basis).toBe(1600);
      expect(disposition.gainLoss).toBe(650);
    });

    it('includes buy fees in basis and deducts sell fees from proceeds', () => {
      const result = runTaxLotEngine({
        events: [
          buy({ fee: 10, sourceRefId: 'buy-1', totalAmount: 1000 }),
          sell({
            date: new Date('2025-06-01T00:00:00.000Z'),
            fee: 10,
            sourceRefId: 'sell-1',
            totalAmount: 1500
          })
        ]
      });

      expect(result.dispositions[0].basis).toBe(1010);
      expect(result.dispositions[0].proceeds).toBe(1490);
      expect(result.dispositions[0].gainLoss).toBe(480);
    });

    it('honors a specific-ID election over FIFO', () => {
      const result = runTaxLotEngine({
        elections: { 'sell-1': ['ORDER_BUY:buy-2'] },
        events: [
          buy({ sourceRefId: 'buy-1', totalAmount: 1000 }),
          buy({
            date: new Date('2025-02-01T00:00:00.000Z'),
            sourceRefId: 'buy-2',
            totalAmount: 2000
          }),
          sell({
            date: new Date('2025-06-01T00:00:00.000Z'),
            sourceRefId: 'sell-1',
            totalAmount: 1500
          })
        ]
      });

      expect(result.dispositions[0].fragments).toHaveLength(1);
      expect(result.dispositions[0].fragments[0].lotId).toBe(
        'ORDER_BUY:buy-2'
      );
      expect(result.dispositions[0].gainLoss).toBe(-500);
    });

    it('creates a lot from a staking income event at FMV', () => {
      const result = runTaxLotEngine({
        events: [
          {
            accountId: 'account-1',
            assetKey: 'SOL',
            assetKind: 'CRYPTO',
            date: new Date('2026-01-10T00:00:00.000Z'),
            kind: 'INCOME',
            quantity: 2,
            source: 'STAKING_REWARD',
            sourceRefId: 'stake-1',
            totalAmount: 300
          },
          sell({
            assetKey: 'SOL',
            assetKind: 'CRYPTO',
            date: new Date('2026-06-01T00:00:00.000Z'),
            quantity: 2,
            source: 'GRID_FILL_SELL',
            sourceRefId: 'sell-1',
            totalAmount: 400
          })
        ]
      });

      expect(result.dispositions[0].basis).toBe(300);
      expect(result.dispositions[0].gainLoss).toBe(100);
      expect(result.dispositions[0].fragments[0].isLongTerm).toBe(false);
    });

    it('defers a wash-sale loss into the replacement lot with tacking', () => {
      const result = runTaxLotEngine({
        events: [
          buy({
            date: new Date('2026-01-05T00:00:00.000Z'),
            sourceRefId: 'buy-1',
            totalAmount: 500
          }),
          sell({
            date: new Date('2026-03-02T00:00:00.000Z'),
            sourceRefId: 'sell-1',
            totalAmount: 400
          }),
          buy({
            date: new Date('2026-03-20T00:00:00.000Z'),
            sourceRefId: 'buy-2',
            totalAmount: 420
          })
        ]
      });

      const [disposition] = result.dispositions;
      expect(disposition.washDisallowed).toBe(100);
      expect(disposition.gainLoss).toBe(0);
      expect(result.washSaleAdjustments).toHaveLength(1);
      expect(result.washSaleAdjustments[0]).toMatchObject({
        basisAddedToReplacement: 100,
        disallowedAmount: 100,
        holdingPeriodTackedDays: 56,
        isPermanentLoss: false,
        replacementLotId: 'ORDER_BUY:buy-2'
      });

      const replacementLot = result.lots.find((lot) => {
        return lot.id === 'ORDER_BUY:buy-2';
      });
      expect(replacementLot?.totalBasis).toBe(520);
      expect(replacementLot?.holdingPeriodTackedDays).toBe(56);
    });

    it('flows the deferred wash-sale basis into a later sale of the replacement lot', () => {
      const result = runTaxLotEngine({
        events: [
          buy({
            date: new Date('2026-01-05T00:00:00.000Z'),
            sourceRefId: 'buy-1',
            totalAmount: 500
          }),
          sell({
            date: new Date('2026-03-02T00:00:00.000Z'),
            sourceRefId: 'sell-1',
            totalAmount: 400
          }),
          buy({
            date: new Date('2026-03-20T00:00:00.000Z'),
            sourceRefId: 'buy-2',
            totalAmount: 420
          }),
          sell({
            date: new Date('2026-04-01T00:00:00.000Z'),
            sourceRefId: 'sell-2',
            totalAmount: 600
          })
        ]
      });

      // The replacement lot's basis is 420 + 100 deferred = 520, so the
      // later sale gains 600 − 520 = 80 (not 600 − 420 = 180)
      const [, secondDisposition] = result.dispositions;
      expect(secondDisposition.basis).toBe(520);
      expect(secondDisposition.gainLoss).toBe(80);

      const replacementLot = result.lots.find((lot) => {
        return lot.id === 'ORDER_BUY:buy-2';
      });
      // initialBasis is the creation basis and is never mutated, so a
      // rebuild can reproduce the run from source events
      expect(replacementLot?.initialBasis).toBe(420);
    });

    it('wash-checks a loss fragment inside a net-gain disposition', () => {
      const result = runTaxLotEngine({
        events: [
          buy({
            date: new Date('2025-01-05T00:00:00.000Z'),
            sourceRefId: 'buy-1',
            totalAmount: 100
          }),
          buy({
            date: new Date('2026-01-05T00:00:00.000Z'),
            sourceRefId: 'buy-2',
            totalAmount: 1000
          }),
          sell({
            date: new Date('2026-03-02T00:00:00.000Z'),
            quantity: 20,
            sourceRefId: 'sell-1',
            totalAmount: 1200
          }),
          buy({
            date: new Date('2026-03-10T00:00:00.000Z'),
            sourceRefId: 'buy-3',
            totalAmount: 550
          })
        ]
      });

      // Fragments: +500 long-term (lot 1) and −400 short-term (lot 2).
      // §1091 applies per share: the −400 fragment is washed by buy-3
      // even though the disposition nets to a gain
      const [disposition] = result.dispositions;
      expect(result.washSaleAdjustments).toHaveLength(1);
      expect(result.washSaleAdjustments[0].disallowedAmount).toBe(400);
      expect(disposition.washDisallowed).toBe(400);
      expect(disposition.gainLoss).toBe(500);

      const replacementLot = result.lots.find((lot) => {
        return lot.id === 'ORDER_BUY:buy-3';
      });
      expect(replacementLot?.totalBasis).toBe(950);
    });

    it('disallows only the replaced portion of a partial wash sale', () => {
      const result = runTaxLotEngine({
        events: [
          buy({
            date: new Date('2026-01-05T00:00:00.000Z'),
            sourceRefId: 'buy-1',
            totalAmount: 500
          }),
          sell({
            date: new Date('2026-03-02T00:00:00.000Z'),
            sourceRefId: 'sell-1',
            totalAmount: 400
          }),
          buy({
            date: new Date('2026-03-10T00:00:00.000Z'),
            quantity: 4,
            sourceRefId: 'buy-2',
            totalAmount: 168
          })
        ]
      });

      // Loss is $10/share; only 4 of 10 shares replaced → $40 disallowed
      expect(result.dispositions[0].washDisallowed).toBe(40);
      expect(result.dispositions[0].gainLoss).toBe(-60);
    });

    it('ignores a rebuy 31 days after the sale (outside the window)', () => {
      const result = runTaxLotEngine({
        events: [
          buy({
            date: new Date('2026-01-05T00:00:00.000Z'),
            sourceRefId: 'buy-1',
            totalAmount: 500
          }),
          sell({
            date: new Date('2026-03-02T00:00:00.000Z'),
            sourceRefId: 'sell-1',
            totalAmount: 400
          }),
          buy({
            date: new Date('2026-04-02T00:00:00.000Z'),
            sourceRefId: 'buy-2',
            totalAmount: 420
          })
        ]
      });

      expect(result.washSaleAdjustments).toHaveLength(0);
      expect(result.dispositions[0].gainLoss).toBe(-100);
    });

    it('makes the loss permanent when the replacement buy is in an IRA', () => {
      const result = runTaxLotEngine({
        events: [
          buy({
            date: new Date('2026-01-05T00:00:00.000Z'),
            sourceRefId: 'buy-1',
            totalAmount: 500
          }),
          sell({
            date: new Date('2026-03-02T00:00:00.000Z'),
            sourceRefId: 'sell-1',
            totalAmount: 400
          }),
          buy({
            accountId: 'ira-1',
            accountIsRetirement: true,
            date: new Date('2026-03-20T00:00:00.000Z'),
            sourceRefId: 'buy-2',
            totalAmount: 420
          })
        ]
      });

      expect(result.washSaleAdjustments).toHaveLength(1);
      expect(result.washSaleAdjustments[0]).toMatchObject({
        basisAddedToReplacement: 0,
        disallowedAmount: 100,
        isPermanentLoss: true,
        replacementAccountIsRetirement: true
      });
      const iraLot = result.lots.find((lot) => {
        return lot.id === 'ORDER_BUY:buy-2';
      });
      // Rev. Rul. 2008-5: the IRA lot's basis is NOT increased
      expect(iraLot?.totalBasis).toBe(420);
      expect(result.dispositions[0].gainLoss).toBe(0);
    });

    it('reports crypto wash sales as would-be warnings only by default', () => {
      const events: TaxSourceEvent[] = [
        buy({
          assetKey: 'SOL',
          assetKind: 'CRYPTO',
          date: new Date('2026-01-05T00:00:00.000Z'),
          source: 'GRID_FILL_BUY',
          sourceRefId: 'fill-1',
          totalAmount: 500
        }),
        sell({
          assetKey: 'SOL',
          assetKind: 'CRYPTO',
          date: new Date('2026-03-02T00:00:00.000Z'),
          source: 'GRID_FILL_SELL',
          sourceRefId: 'fill-2',
          totalAmount: 400
        }),
        buy({
          assetKey: 'SOL',
          assetKind: 'CRYPTO',
          date: new Date('2026-03-02T01:00:00.000Z'),
          source: 'GRID_FILL_BUY',
          sourceRefId: 'fill-3',
          totalAmount: 420
        })
      ];

      const result = runTaxLotEngine({ events });
      expect(result.washSaleAdjustments).toHaveLength(0);
      expect(result.wouldBeWashSales).toHaveLength(1);
      expect(result.wouldBeWashSales[0].disallowedAmount).toBe(100);
      // The loss stays allowed under current law
      expect(result.dispositions[0].gainLoss).toBe(-100);

      const withFlag = runTaxLotEngine({
        cryptoWashSaleAppliesFrom: new Date('2026-01-01T00:00:00.000Z'),
        events
      });
      expect(withFlag.washSaleAdjustments).toHaveLength(1);
      expect(withFlag.dispositions[0].gainLoss).toBe(0);
    });

    it('matches crypto lots per wallet, never across accounts', () => {
      const result = runTaxLotEngine({
        events: [
          buy({
            accountId: 'wallet-a',
            assetKey: 'SOL',
            assetKind: 'CRYPTO',
            sourceRefId: 'buy-1',
            totalAmount: 1000
          }),
          sell({
            accountId: 'wallet-b',
            assetKey: 'SOL',
            assetKind: 'CRYPTO',
            date: new Date('2026-02-01T00:00:00.000Z'),
            sourceRefId: 'sell-1',
            totalAmount: 1500
          })
        ]
      });

      expect(result.dispositions[0].hasUnmatchedQuantity).toBe(true);
      expect(result.dispositions[0].unmatchedQuantity).toBe(10);
    });
  });

  describe('computeTaxEstimate', () => {
    it('caps the capital loss deduction at $3,000 and carries the rest', () => {
      const result = computeTaxEstimate({
        longTermGainLoss: 0,
        profile: {
          estimatedOtherTaxableIncome: 50000,
          filingStatus: 'SINGLE'
        },
        rules: TAX_RULES_2026,
        shortTermGainLoss: -10000
      });

      expect(result.lossDeductedThisYear).toBe(3000);
      expect(result.carryforwardOut).toEqual({
        longTermLoss: 0,
        shortTermLoss: 7000
      });
      // Ordinary tax on 50000 − 3000 = 47000:
      // 10% × 11925 + 12% × 35075 = 1192.50 + 4209.00
      expect(result.estimatedFederalTax).toBeCloseTo(5401.5, 2);
    });

    it('stacks long-term gains through the 0%/15% bands', () => {
      const result = computeTaxEstimate({
        longTermGainLoss: 20000,
        profile: {
          estimatedOtherTaxableIncome: 40000,
          filingStatus: 'SINGLE'
        },
        rules: TAX_RULES_2026,
        shortTermGainLoss: 0
      });

      // Ordinary tax on 40000: 1192.50 + 12% × 28075 = 4561.50
      // Preferential: 9450 fills the 0% band (40000 → 49450),
      // remaining 10550 at 15% = 1582.50
      expect(result.estimatedFederalTax).toBeCloseTo(6144, 2);
      expect(result.taxableIncome).toBe(60000);
    });

    it('nets a short-term loss against a long-term gain', () => {
      const result = computeTaxEstimate({
        longTermGainLoss: 8000,
        profile: {
          estimatedOtherTaxableIncome: 0,
          filingStatus: 'SINGLE'
        },
        rules: TAX_RULES_2026,
        shortTermGainLoss: -3000
      });

      expect(result.netShortTerm).toBe(0);
      expect(result.netLongTerm).toBe(5000);
      // 5000 of long-term gain under the 0% threshold → no federal tax
      expect(result.estimatedFederalTax).toBe(0);
    });

    it('adds the Michigan flat-rate estimate when enabled', () => {
      const result = computeTaxEstimate({
        longTermGainLoss: 10000,
        profile: {
          estimatedOtherTaxableIncome: 40000,
          filingStatus: 'SINGLE',
          includeStateEstimate: true
        },
        rules: TAX_RULES_2026,
        shortTermGainLoss: 0
      });

      // (40000 + 10000) × 4.25%
      expect(result.estimatedStateTax).toBeCloseTo(2125, 2);
    });

    it('applies NIIT only above the MAGI threshold', () => {
      const result = computeTaxEstimate({
        longTermGainLoss: 50000,
        profile: {
          estimatedMagi: 300000,
          estimatedOtherTaxableIncome: 260000,
          filingStatus: 'SINGLE'
        },
        rules: TAX_RULES_2026,
        shortTermGainLoss: 0
      });

      // 3.8% × min(50000 NII, 300000 − 200000 excess) = 1900
      expect(result.estimatedNiit).toBeCloseTo(1900, 2);
    });

    it('degrades to gains-only when the profile is incomplete', () => {
      const result = computeTaxEstimate({
        longTermGainLoss: 5000,
        profile: {},
        rules: TAX_RULES_2026,
        shortTermGainLoss: 1000
      });

      expect(result.profileComplete).toBe(false);
      expect(result.estimatedFederalTax).toBe(0);
      expect(result.netLongTerm).toBe(5000);
      expect(result.netShortTerm).toBe(1000);
    });
  });
});
