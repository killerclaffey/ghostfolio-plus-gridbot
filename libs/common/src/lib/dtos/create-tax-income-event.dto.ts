import {
  IsIn,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  Min
} from 'class-validator';

export class CreateTaxIncomeEventDto {
  @IsOptional()
  @IsString()
  accountId?: string;

  @IsString()
  assetKey: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  fmvPerUnit?: number;

  @IsIn(['AIRDROP', 'MINING', 'STAKING'])
  kind: string;

  @IsISO8601()
  occurredAt: string;

  @IsNumber()
  @Min(0)
  quantity: number;
}
