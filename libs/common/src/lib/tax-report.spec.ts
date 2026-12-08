import { computeTaxEstimate } from './tax-helper';
import {
  buildForm8949Csv,
  buildForm8949Report,
  buildIncomeEventsCsv,
  getDispositionForm8949Categories,
  getFragmentForm8949Category,
  TaxReportDispositionInput
} from './tax-report';
import { TAX_RULES_2026 } from './tax-rules';

const disposition = (
  overrides: Partial<TaxReportDispositionInput> &
    Pick<TaxReportDispositionInput, 'fragments'>
): TaxReportDispositionInput => {
  return {
    accountId: 'account-1',
    assetKey: 'ACME',
    assetKind: 'SECURITY',
    disposedAt: new Date('2026-06-01T00:00:00.000Z'),
    proceeds: 2000,
    quantity: 100,
    source: 'ORDER_SELL',
    ...overrides
  };
};

const group = (
  report: ReturnType<typeof buildForm8949Report>,
  category: string
) => {
  return report.categories.find((item) => item.category === category);
};

describe('tax-report', () => {
  describe('buildForm8949Report — category mapping (per fragment)', () => {
    it('maps term × basis-reporting to A/B/C/D/E/F per fragment', () => {
      const report = buildForm8949Report({
        capitalLossLimit: 3000,
        dispositions: [
          disposition({
            fragments: [
              {
                acquiredAt: new Date('2026-01-01T00:00:00.000Z'),
                basisReportedToIrs: true,
                basisUsed: 900,
                isLongTerm: false,
                lotId: 'lot-a',
                quantity: 20,
                washDisallowed: 0
              },
              {
                acquiredAt: new Date('2026-01-01T00:00:00.000Z'),
                basisReportedToIrs: false,
                basisUsed: 900,
                isLongTerm: false,
                lotId: 'lot-b',
                quantity: 20,
                washDisallowed: 0
              },
              {
                acquiredAt: new Date('2026-01-01T00:00:00.000Z'),
                basisReportedToIrs: null,
                basisUsed: 900,
                isLongTerm: false,
                lotId: 'lot-c',
                quantity: 20,
                washDisallowed: 0
              },
              {
                acquiredAt: new Date('2024-01-01T00:00:00.000Z'),
                basisReportedToIrs: true,
                basisUsed: 900,
                isLongTerm: true,
                lotId: 'lot-d',
                quantity: 20,
                washDisallowed: 0
              },
              {
                acquiredAt: new Date('2024-01-01T00:00:00.000Z'),
                basisReportedToIrs: false,
                basisUsed: 900,
                isLongTerm: true,
                lotId: 'lot-e',
                quantity: 20,
                washDisallowed: 0
              },
              {
                acquiredAt: new Date('2024-01-01T00:00:00.000Z'),
                basisReportedToIrs: null,
                basisUsed: 900,
                isLongTerm: true,
                lotId: 'lot-f',
                quantity: 20,
                washDisallowed: 0
              }
            ],
            proceeds: 6000,
            quantity: 120
          })
        ],
        year: 2026
      });

      for (const category of ['A', 'B', 'C', 'D', 'E', 'F']) {
        expect(group(report, category).rows).toHaveLength(1);
        expect(group(report, category).rows[0].category).toBe(category);
      }

      // Unknown coverage defaults to C/F and is labeled as assumed
      expect(group(report, 'C').rows[0].coverageAssumed).toBe(true);
      expect(group(report, 'F').rows[0].coverageAssumed).toBe(true);
      expect(group(report, 'A').rows[0].coverageAssumed).toBe(false);
      expect(group(report, 'B').rows[0].coverageAssumed).toBe(false);
    });

    it('splits a mixed-term disposition into fragment rows in different categories', () => {
      const report = buildForm8949Report({
        capitalLossLimit: 3000,
        dispositions: [
          disposition({
            fragments: [
              {
                acquiredAt: new Date('2024-03-01T00:00:00.000Z'),
                basisReportedToIrs: false,
                basisUsed: 1000,
                isLongTerm: true,
                lotId: 'lot-old',
                quantity: 50,
                washDisallowed: 0
              },
              {
                acquiredAt: new Date('2026-01-15T00:00:00.000Z'),
                basisReportedToIrs: true,
                basisUsed: 1500,
                isLongTerm: false,
                lotId: 'lot-new',
                quantity: 50,
                washDisallowed: 0
              }
            ],
            proceeds: 4000,
            quantity: 100
          })
        ],
        year: 2026
      });

      // Long-term fragment → E, short-term fragment → A; proceeds are
      // allocated pro-rata by quantity (2000 each)
      expect(group(report, 'E').rows).toHaveLength(1);
      expect(group(report, 'E').rows[0]).toMatchObject({
        basis: 1000,
        gainLoss: 1000,
        isLongTerm: true,
        proceeds: 2000
      });
      expect(group(report, 'A').rows).toHaveLength(1);
      expect(group(report, 'A').rows[0]).toMatchObject({
        basis: 1500,
        gainLoss: 500,
        isLongTerm: false,
        proceeds: 2000
      });
      expect(report.scheduleD.shortTermFromForms).toBe(500);
      expect(report.scheduleD.longTermFromForms).toBe(1000);
    });

    it('emits code W with the disallowed amount and adds it back to gain/loss', () => {
      const report = buildForm8949Report({
        capitalLossLimit: 3000,
        dispositions: [
          disposition({
            fragments: [
              {
                acquiredAt: new Date('2025-06-01T00:00:00.000Z'),
                basisReportedToIrs: true,
                basisUsed: 5000,
                isLongTerm: false,
                lotId: 'lot-1',
                quantity: 100,
                washDisallowed: 1000
              }
            ],
            proceeds: 4000,
            quantity: 100
          })
        ],
        year: 2026
      });

      expect(group(report, 'A').rows[0]).toMatchObject({
        adjustmentAmount: 1000,
        adjustmentCodes: 'W',
        basis: 5000,
        gainLoss: 0,
        proceeds: 4000
      });
      expect(group(report, 'A').totals.adjustmentAmount).toBe(1000);
    });
  });

  describe('getDispositionForm8949Categories — T1 label rule', () => {
    it('labels a mixed sale with both fragment categories (A + E)', () => {
      // The BETA case: the legacy disposition-level rule labelled this
      // sale "E" (any-fragment long-term), hiding the short-term
      // covered fragment that the T2 report files under A.
      expect(
        getDispositionForm8949Categories([
          { basisReportedToIrs: false, isLongTerm: true },
          { basisReportedToIrs: true, isLongTerm: false }
        ])
      ).toEqual(['A', 'E']);
    });

    it('dedupes fragments that share a category', () => {
      expect(
        getDispositionForm8949Categories([
          { basisReportedToIrs: true, isLongTerm: false },
          { basisReportedToIrs: true, isLongTerm: false }
        ])
      ).toEqual(['A']);
    });

    it('returns categories in canonical A–F order regardless of fragment order', () => {
      expect(
        getDispositionForm8949Categories([
          { basisReportedToIrs: null, isLongTerm: true },
          { basisReportedToIrs: false, isLongTerm: false },
          { basisReportedToIrs: true, isLongTerm: true }
        ])
      ).toEqual(['B', 'D', 'F']);
    });

    it('defaults unknown coverage to C/F, matching the report builder', () => {
      expect(
        getFragmentForm8949Category({
          basisReportedToIrs: null,
          isLongTerm: false
        })
      ).toBe('C');
      expect(
        getFragmentForm8949Category({
          basisReportedToIrs: null,
          isLongTerm: true
        })
      ).toBe('F');
    });

    it('yields no categories for a disposition without fragments', () => {
      expect(getDispositionForm8949Categories([])).toEqual([]);
    });

    it('agrees with buildForm8949Report row categories for the same sale', () => {
      const fragments = [
        {
          acquiredAt: new Date('2024-03-01T00:00:00.000Z'),
          basisReportedToIrs: false,
          basisUsed: 1000,
          isLongTerm: true,
          lotId: 'lot-old',
          quantity: 50,
          washDisallowed: 0
        },
        {
          acquiredAt: new Date('2026-01-15T00:00:00.000Z'),
          basisReportedToIrs: true,
          basisUsed: 1500,
          isLongTerm: false,
          lotId: 'lot-new',
          quantity: 50,
          washDisallowed: 0
        }
      ];
      const report = buildForm8949Report({
        capitalLossLimit: 3000,
        dispositions: [disposition({ fragments })],
        year: 2026
      });
      const reportCategories = report.categories
        .filter((category) => category.rows.length > 0)
        .map((category) => category.category);

      expect(getDispositionForm8949Categories(fragments)).toEqual(
        reportCategories
      );
    });
  });

  describe('buildForm8949Report — Schedule D rollup and carryforward', () => {
    const lossYearDispositions: TaxReportDispositionInput[] = [
      // GAMMA: short-term loss −6000 (category A)
      disposition({
        assetKey: 'GAMMA',
        disposedAt: new Date('2026-11-02T00:00:00.000Z'),
        fragments: [
          {
            acquiredAt: new Date('2026-03-02T00:00:00.000Z'),
            basisReportedToIrs: true,
            basisUsed: 8000,
            isLongTerm: false,
            lotId: 'lot-gamma',
            quantity: 200,
            washDisallowed: 0
          }
        ],
        proceeds: 2000,
        quantity: 200
      }),
      // BETA short-term fragment: +500 (category A)
      disposition({
        assetKey: 'BETA',
        fragments: [
          {
            acquiredAt: new Date('2026-01-15T00:00:00.000Z'),
            basisReportedToIrs: true,
            basisUsed: 1500,
            isLongTerm: false,
            lotId: 'lot-beta-st',
            quantity: 50,
            washDisallowed: 0
          },
          {
            acquiredAt: new Date('2024-03-01T00:00:00.000Z'),
            basisReportedToIrs: false,
            basisUsed: 1000,
            isLongTerm: true,
            lotId: 'lot-beta-lt',
            quantity: 50,
            washDisallowed: 0
          }
        ],
        proceeds: 4000,
        quantity: 100
      }),
      // ACME replacement-lot sale: long-term +800 (category D)
      disposition({
        assetKey: 'ACME',
        disposedAt: new Date('2026-09-01T00:00:00.000Z'),
        fragments: [
          {
            acquiredAt: new Date('2026-02-20T00:00:00.000Z'),
            basisReportedToIrs: true,
            basisUsed: 5200,
            isLongTerm: true,
            lotId: 'lot-acme-replacement',
            quantity: 100,
            washDisallowed: 0
          }
        ],
        proceeds: 6000,
        quantity: 100
      })
    ];

    it('rolls category totals up to net short/long-term', () => {
      const report = buildForm8949Report({
        capitalLossLimit: 3000,
        dispositions: lossYearDispositions,
        year: 2026
      });

      expect(report.scheduleD.shortTermFromForms).toBe(-5500);
      expect(report.scheduleD.longTermFromForms).toBe(1800);
      expect(report.scheduleD.netShortTerm).toBe(-5500);
      expect(report.scheduleD.netLongTerm).toBe(1800);
      expect(report.scheduleD.netCapitalGainLoss).toBe(-3700);
    });

    it('applies the $3,000 loss limit and carries the rest forward (short-term first)', () => {
      const report = buildForm8949Report({
        capitalLossLimit: 3000,
        dispositions: lossYearDispositions,
        year: 2026
      });

      expect(report.scheduleD.lossDeductedThisYear).toBe(3000);
      expect(report.scheduleD.carryforwardOut).toEqual({
        longTermLoss: 0,
        shortTermLoss: 700
      });
    });

    it('honors the $1,500 married-filing-separately limit', () => {
      const report = buildForm8949Report({
        capitalLossLimit: 1500,
        dispositions: lossYearDispositions,
        year: 2026
      });

      expect(report.scheduleD.lossDeductedThisYear).toBe(1500);
      expect(report.scheduleD.carryforwardOut).toEqual({
        longTermLoss: 0,
        shortTermLoss: 2200
      });
    });

    it('reconciles with the T1 planning estimate for identical inputs', () => {
      const report = buildForm8949Report({
        capitalLossLimit: 3000,
        carryforwardIn: { longTermLoss: 250, shortTermLoss: 100 },
        dispositions: lossYearDispositions,
        year: 2026
      });
      const estimate = computeTaxEstimate({
        carryforwardIn: { longTermLoss: 250, shortTermLoss: 100 },
        longTermGainLoss: 1800,
        profile: { filingStatus: 'SINGLE' },
        rules: TAX_RULES_2026,
        shortTermGainLoss: -5500
      });

      expect(report.scheduleD.carryforwardOut).toEqual(
        estimate.carryforwardOut
      );
      expect(report.scheduleD.lossDeductedThisYear).toBe(
        estimate.lossDeductedThisYear
      );
      // Schedule D lines 7/15 keep their own per-term values (the
      // estimate cross-nets internally); line 16 must agree with the
      // estimate's combined net.
      expect(report.scheduleD.netShortTerm).toBe(-5600);
      expect(report.scheduleD.netLongTerm).toBe(1550);
      expect(report.scheduleD.netCapitalGainLoss).toBe(
        estimate.netShortTerm + estimate.netLongTerm
      );
    });

    it("reconciles year over year: next year's carryforward-in equals this year's out", () => {
      const yearOne = buildForm8949Report({
        capitalLossLimit: 3000,
        dispositions: lossYearDispositions,
        year: 2026
      });
      const yearTwo = buildForm8949Report({
        capitalLossLimit: null,
        carryforwardIn: yearOne.scheduleD.carryforwardOut,
        dispositions: [
          disposition({
            assetKey: 'DELTA',
            disposedAt: new Date('2027-03-01T00:00:00.000Z'),
            fragments: [
              {
                acquiredAt: new Date('2027-02-01T00:00:00.000Z'),
                basisReportedToIrs: true,
                basisUsed: 1000,
                isLongTerm: false,
                lotId: 'lot-delta',
                quantity: 10,
                washDisallowed: 0
              }
            ],
            proceeds: 1500,
            quantity: 10
          })
        ],
        year: 2027
      });

      expect(yearTwo.scheduleD.carryforwardIn).toEqual({
        longTermLoss: 0,
        shortTermLoss: 700
      });
      // +500 gain − 700 carryover = −200 net short-term
      expect(yearTwo.scheduleD.netShortTerm).toBe(-200);
      expect(yearTwo.scheduleD.netCapitalGainLoss).toBe(-200);
    });

    it('reports the loss-limit application as unavailable without rules tables', () => {
      const report = buildForm8949Report({
        capitalLossLimit: null,
        dispositions: lossYearDispositions,
        year: 2027
      });

      expect(report.scheduleD.rulesAvailable).toBe(false);
      expect(report.scheduleD.lossDeductedThisYear).toBeNull();
      expect(report.scheduleD.carryforwardOut).toBeNull();
      // Gains/losses are still exact
      expect(report.scheduleD.netCapitalGainLoss).toBe(-3700);
    });

    it('carries nothing forward in a gain year', () => {
      const report = buildForm8949Report({
        capitalLossLimit: 3000,
        dispositions: [
          disposition({
            fragments: [
              {
                acquiredAt: new Date('2026-01-01T00:00:00.000Z'),
                basisReportedToIrs: true,
                basisUsed: 100,
                isLongTerm: false,
                lotId: 'lot-1',
                quantity: 10,
                washDisallowed: 0
              }
            ],
            proceeds: 900,
            quantity: 10
          })
        ],
        year: 2026
      });

      expect(report.scheduleD.lossDeductedThisYear).toBe(0);
      expect(report.scheduleD.carryforwardOut).toEqual({
        longTermLoss: 0,
        shortTermLoss: 0
      });
    });
  });

  describe('buildForm8949Csv', () => {
    it('emits the 8949 columns, category totals and the Schedule D block', () => {
      const report = buildForm8949Report({
        capitalLossLimit: 3000,
        dispositions: [
          disposition({
            fragments: [
              {
                acquiredAt: new Date('2025-06-01T00:00:00.000Z'),
                basisReportedToIrs: true,
                basisUsed: 5000,
                isLongTerm: false,
                lotId: 'lot-1',
                quantity: 100,
                washDisallowed: 1000
              }
            ],
            proceeds: 4000,
            quantity: 100
          })
        ],
        year: 2026
      });
      const csv = buildForm8949Csv(report);
      const lines = csv.trim().split('\n');

      expect(lines[0]).toBe(
        'Category,Description,Date Acquired,Date Sold,Proceeds,Cost or Other Basis,Adjustment Code,Adjustment Amount,Gain or (Loss)'
      );
      expect(lines[1]).toBe(
        'A,100 sh. ACME,2025-06-01,2026-06-01,4000.00,5000.00,W,1000.00,0.00'
      );
      expect(csv).toContain('TOTAL — Category A');
      expect(csv).toContain('TOTAL — All categories');
      expect(csv).toContain('Net capital gain or (loss) (line 16),0.00');
      expect(csv).toContain('Carryforward to 2027 — short-term,0.00');
    });

    it('labels the unknown-coverage assumption in the CSV', () => {
      const report = buildForm8949Report({
        capitalLossLimit: null,
        dispositions: [
          disposition({
            assetKey: 'SOL',
            assetKind: 'CRYPTO',
            fragments: [
              {
                acquiredAt: new Date('2026-01-01T00:00:00.000Z'),
                basisReportedToIrs: null,
                basisUsed: 50,
                isLongTerm: false,
                lotId: 'lot-sol',
                quantity: 1,
                washDisallowed: 0
              }
            ],
            proceeds: 60,
            quantity: 1
          })
        ],
        year: 2027
      });
      const csv = buildForm8949Csv(report);

      expect(csv).toContain(
        'C,1 SOL (coverage unknown — assumed no 1099-B/DA basis reporting)'
      );
      expect(csv).toContain(
        'Loss limit and carryforward out unavailable — no rules tables configured for 2027'
      );
    });
  });

  describe('buildIncomeEventsCsv', () => {
    it('emits per-event FMV rows and marks unpriced events instead of zero-filling', () => {
      const csv = buildIncomeEventsCsv([
        {
          accountId: 'account-1',
          assetKey: 'SOL',
          fmvPerUnit: 100,
          fmvTotal: 200,
          kind: 'STAKING',
          occurredAt: new Date('2026-05-01T00:00:00.000Z'),
          quantity: 2
        },
        {
          accountId: null,
          assetKey: 'SOL',
          fmvPerUnit: null,
          fmvTotal: null,
          kind: 'STAKING',
          occurredAt: new Date('2026-05-02T00:00:00.000Z'),
          quantity: 0.5
        }
      ]);
      const lines = csv.trim().split('\n');

      expect(lines[0]).toBe(
        'Date,Kind,Asset,Quantity,FMV Per Unit (USD),FMV Total (USD),Account ID'
      );
      expect(lines[1]).toBe(
        '2026-05-01,STAKING,SOL,2,100.00,200.00,account-1'
      );
      expect(lines[2]).toContain('UNPRICED — excluded from totals');
    });
  });
});
