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
  form8949Category: string;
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
