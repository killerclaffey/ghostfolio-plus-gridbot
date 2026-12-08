import {
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Min
} from 'class-validator';

import type {
  TaxCostBasisMethod,
  TaxFilingStatus
} from '../interfaces/tax-profile.interface';

export class TaxProfileDto {
  @IsNumber()
  @IsOptional()
  @Min(0)
  cityTaxRatePct?: number;

  @IsOptional()
  @IsString()
  cryptoWashSaleAppliesFrom?: string | null;

  @IsBoolean()
  @IsOptional()
  cryptoWashSaleWarnings?: boolean;

  @IsIn(['FIFO', 'SPECIFIC_ID'] as TaxCostBasisMethod[])
  @IsOptional()
  defaultCostBasisMethod?: TaxCostBasisMethod;

  @IsNumber()
  @IsOptional()
  @Min(0)
  estimatedMagi?: number;

  @IsNumber()
  @IsOptional()
  estimatedOtherTaxableIncome?: number;

  @IsIn(['HOH', 'MFJ', 'MFS', 'SINGLE'] as TaxFilingStatus[])
  @IsOptional()
  filingStatus?: TaxFilingStatus;

  @IsBoolean()
  @IsOptional()
  includeStateEstimate?: boolean;

  @IsOptional()
  @IsString()
  stateOfResidence?: string;
}
