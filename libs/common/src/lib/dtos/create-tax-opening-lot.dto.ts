import {
  IsBoolean,
  IsIn,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  Min
} from 'class-validator';

export class CreateTaxOpeningLotDto {
  @IsOptional()
  @IsString()
  accountId?: string;

  @IsISO8601()
  acquiredAt: string;

  @IsString()
  assetKey: string;

  @IsIn(['CRYPTO', 'FUND', 'SECURITY'])
  assetKind: string;

  @IsBoolean()
  @IsOptional()
  basisReportedToIrs?: boolean;

  @IsNumber()
  @Min(0)
  quantity: number;

  @IsNumber()
  @Min(0)
  totalBasis: number;
}
