export type TaxFilingStatus = 'HOH' | 'MFJ' | 'MFS' | 'SINGLE';

export type TaxCostBasisMethod = 'FIFO' | 'SPECIFIC_ID';

/**
 * User-entered tax profile, stored in the user settings
 * (UserSettings.taxProfile). All fields are optional: an incomplete
 * profile degrades the planning estimate to "gains only" instead of
 * inventing income figures (see INTEGRATION_PLAN.md §T.3).
 */
export interface TaxProfile {
  cityTaxRatePct?: number;
  cryptoWashSaleAppliesFrom?: string | null;
  cryptoWashSaleWarnings?: boolean;
  defaultCostBasisMethod?: TaxCostBasisMethod;
  estimatedMagi?: number;
  estimatedOtherTaxableIncome?: number;
  filingStatus?: TaxFilingStatus;
  includeStateEstimate?: boolean;
  stateOfResidence?: string;
}
