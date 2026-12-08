import type { TaxEstimateResult } from '../../tax-helper';
import type { TaxProfile } from '../tax-profile.interface';

export interface TaxAccountFlagItem {
  id: string;
  isRetirement: boolean;
  name: string | null;
  taxAccountKind: string | null;
}

export interface TaxSummaryResponse {
  accounts: TaxAccountFlagItem[];
  allAccountsFlagged: boolean;
  carryforwardIn: { longTermLoss: number; shortTermLoss: number };
  estimate: TaxEstimateResult | null;
  income: {
    dividends: number;
    interest: number;
    staking: number;
    unpricedEventCount: number;
  };
  permanentLossTotal: number;
  profile: TaxProfile | null;
  profileComplete: boolean;
  realized: {
    longTerm: number;
    shortTerm: number;
    unmatchedDispositionCount: number;
  };
  rulesVersion: string | null;
  runId: string | null;
  washSaleCount: number;
  washSaleDisallowedTotal: number;
  wouldBeWashSales: { count: number; totalDisallowed: number };
  year: number;
}

export interface TaxLotView {
  accountId: string | null;
  acquiredAt: string;
  assetKey: string;
  assetKind: string;
  currentPrice: number | null;
  daysToLongTerm: number | null;
  id: string;
  isLongTerm: boolean;
  longTermDate: string;
  quantityOpen: number;
  quantityTotal: number;
  source: string;
  totalBasis: number;
  unitBasis: number;
  unrealizedGainLoss: number | null;
}

export interface TaxLotsResponse {
  lots: TaxLotView[];
}

export interface TaxDispositionFragmentView {
  basisUsed: number;
  isLongTerm: boolean;
  lotId: string;
  quantity: number;
  washDisallowed: number;
}

export interface TaxDispositionView {
  accountId: string | null;
  assetKey: string;
  assetKind: string;
  basis: number;
  disposedAt: string;
  /**
   * Distinct per-fragment Form 8949 categories (canonical A–F order),
   * matching the T2 report exactly; empty when nothing matched.
   */
  form8949Categories: string[];
  fragments: TaxDispositionFragmentView[];
  gainLoss: number;
  hasUnmatchedQuantity: boolean;
  id: string;
  proceeds: number;
  quantity: number;
  source: string;
  sourceRefId: string | null;
  washDisallowed: number;
}

export interface TaxDispositionsResponse {
  dispositions: TaxDispositionView[];
}

export interface TaxWashSaleView {
  basisAddedToReplacement: number;
  disallowedAmount: number;
  dispositionId: string;
  id: string;
  isPermanentLoss: boolean;
  replacementAccountId: string | null;
  replacementAccountIsRetirement: boolean;
  replacementLotId: string;
}

export interface TaxWashSalesResponse {
  adjustments: TaxWashSaleView[];
  wouldBeAdjustments: TaxWashSaleView[];
}

export interface TaxRecomputeResponse {
  dispositionCount: number;
  lotCount: number;
  runId: string;
  washSaleCount: number;
  wouldBeWashSaleCount: number;
  year: number;
}

export interface TaxForm8949RowView {
  adjustmentAmount: number;
  adjustmentCodes: string;
  basis: number;
  category: string;
  coverageAssumed: boolean;
  dateAcquired: string;
  dateSold: string;
  description: string;
  gainLoss: number;
  isLongTerm: boolean;
  proceeds: number;
}

export interface TaxForm8949CategoryView {
  category: string;
  description: string;
  rows: TaxForm8949RowView[];
  totals: {
    adjustmentAmount: number;
    basis: number;
    count: number;
    gainLoss: number;
    proceeds: number;
  };
}

export interface TaxScheduleDView {
  carryforwardIn: { longTermLoss: number; shortTermLoss: number };
  carryforwardOut: {
    longTermLoss: number;
    shortTermLoss: number;
  } | null;
  longTermFromForms: number;
  lossDeductedThisYear: number | null;
  netCapitalGainLoss: number;
  netLongTerm: number;
  netShortTerm: number;
  rulesAvailable: boolean;
  shortTermFromForms: number;
}

export interface TaxForm8949ReportResponse {
  categories: TaxForm8949CategoryView[];
  rulesAvailable: boolean;
  rulesVersion: string | null;
  scheduleD: TaxScheduleDView;
  year: number;
}

export interface TaxIncomeEventView {
  accountId: string | null;
  assetKey: string;
  fmvPerUnit: number | null;
  fmvTotal: number | null;
  kind: string;
  occurredAt: string;
  quantity: number;
}

export interface TaxIncomeReportResponse {
  events: TaxIncomeEventView[];
  totals: {
    airdrop: number;
    dividends: number;
    interest: number;
    mining: number;
    staking: number;
  };
  unpricedEventCount: number;
  year: number;
}
