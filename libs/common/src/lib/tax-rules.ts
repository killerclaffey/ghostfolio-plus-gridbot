import type { TaxFilingStatus } from './interfaces/tax-profile.interface';

/**
 * Per-tax-year US tax rules configuration (INTEGRATION_PLAN.md §T.8).
 *
 * Structural law (term test, netting order, wash-sale mechanics) lives in
 * code in tax-helper.ts. Everything that changes by statute or by annual
 * inflation adjustment lives here, as data, one entry per tax year, and
 * every computation run stamps the rules version it used.
 */

export interface TaxBracketBand {
  /** Marginal rate as a fraction, e.g. 0.12 */
  rate: number;
  /** Upper bound of taxable income for this band (Infinity for the top) */
  upTo: number;
}

export interface TaxYearRules {
  capitalGainThresholds: Record<
    TaxFilingStatus,
    { fifteenPercentUpTo: number; zeroPercentUpTo: number }
  >;
  capitalLossLimit: Record<TaxFilingStatus, number>;
  michiganRatePct: number;
  niitRate: number;
  niitThresholds: Record<TaxFilingStatus, number>;
  ordinaryBrackets: Record<TaxFilingStatus, TaxBracketBand[]>;
  version: string;
  year: number;
}

const ORDINARY_BRACKETS_2026_SINGLE: TaxBracketBand[] = [
  { rate: 0.1, upTo: 11925 },
  { rate: 0.12, upTo: 48475 },
  { rate: 0.22, upTo: 103350 },
  { rate: 0.24, upTo: 197300 },
  { rate: 0.32, upTo: 250525 },
  { rate: 0.35, upTo: 626350 },
  { rate: 0.37, upTo: Infinity }
];

const ORDINARY_BRACKETS_2026_MFJ: TaxBracketBand[] = [
  { rate: 0.1, upTo: 23850 },
  { rate: 0.12, upTo: 96950 },
  { rate: 0.22, upTo: 206700 },
  { rate: 0.24, upTo: 394600 },
  { rate: 0.32, upTo: 501050 },
  { rate: 0.35, upTo: 751600 },
  { rate: 0.37, upTo: Infinity }
];

const ORDINARY_BRACKETS_2026_HOH: TaxBracketBand[] = [
  { rate: 0.1, upTo: 17000 },
  { rate: 0.12, upTo: 64850 },
  { rate: 0.22, upTo: 103350 },
  { rate: 0.24, upTo: 197300 },
  { rate: 0.32, upTo: 250500 },
  { rate: 0.35, upTo: 626350 },
  { rate: 0.37, upTo: Infinity }
];

const ORDINARY_BRACKETS_2026_MFS: TaxBracketBand[] = [
  { rate: 0.1, upTo: 11925 },
  { rate: 0.12, upTo: 48475 },
  { rate: 0.22, upTo: 103350 },
  { rate: 0.24, upTo: 197300 },
  { rate: 0.32, upTo: 250525 },
  { rate: 0.35, upTo: 375800 },
  { rate: 0.37, upTo: Infinity }
];

/**
 * Tax year 2026. Ordinary brackets and §1(h) thresholds per
 * Rev. Proc. 2025-32; NIIT thresholds are statutory (not indexed);
 * Michigan rate 4.25% per MCL 206.51 (confirmed for 2026).
 */
export const TAX_RULES_2026: TaxYearRules = {
  capitalGainThresholds: {
    HOH: { fifteenPercentUpTo: 579600, zeroPercentUpTo: 66200 },
    MFJ: { fifteenPercentUpTo: 613700, zeroPercentUpTo: 98900 },
    MFS: { fifteenPercentUpTo: 306850, zeroPercentUpTo: 49450 },
    SINGLE: { fifteenPercentUpTo: 545500, zeroPercentUpTo: 49450 }
  },
  capitalLossLimit: { HOH: 3000, MFJ: 3000, MFS: 1500, SINGLE: 3000 },
  michiganRatePct: 4.25,
  niitRate: 0.038,
  niitThresholds: { HOH: 200000, MFJ: 250000, MFS: 125000, SINGLE: 200000 },
  ordinaryBrackets: {
    HOH: ORDINARY_BRACKETS_2026_HOH,
    MFJ: ORDINARY_BRACKETS_2026_MFJ,
    MFS: ORDINARY_BRACKETS_2026_MFS,
    SINGLE: ORDINARY_BRACKETS_2026_SINGLE
  },
  version: 'us-2026.1 (Rev. Proc. 2025-32)',
  year: 2026
};

export const TAX_RULES_BY_YEAR: Record<number, TaxYearRules> = {
  2026: TAX_RULES_2026
};

export function getTaxYearRules(year: number): TaxYearRules | null {
  return TAX_RULES_BY_YEAR[year] ?? null;
}
