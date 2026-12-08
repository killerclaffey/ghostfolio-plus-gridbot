import { IsBoolean, IsIn, IsOptional, IsString } from 'class-validator';

export class UpdateTaxAccountFlagsDto {
  @IsBoolean()
  isRetirement: boolean;

  @IsIn([
    'EXCHANGE',
    'IRA',
    'ROTH_IRA',
    'TAXABLE',
    'WALLET_SELF_CUSTODY'
  ])
  @IsOptional()
  @IsString()
  taxAccountKind?: string;
}
