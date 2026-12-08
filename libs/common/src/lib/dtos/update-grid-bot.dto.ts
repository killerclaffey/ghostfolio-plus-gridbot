import { GridBotSpacing } from '@ghostfolio/prisma/enums';

import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Max,
  Min
} from 'class-validator';

export class UpdateGridBotDto {
  @IsOptional()
  @IsString()
  accountId?: string | null;

  @IsOptional()
  @IsString()
  baseSymbol?: string;

  @IsNumber()
  @IsOptional()
  @Min(0)
  cashInvested?: number;

  @IsNumber()
  @IsOptional()
  @Min(0)
  feePerSidePct?: number;

  @IsInt()
  @IsOptional()
  @Max(500)
  @Min(1)
  gridCount?: number;

  @IsNumber()
  @IsOptional()
  @IsPositive()
  lowerPrice?: number;

  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  pair?: string;

  @IsNumber()
  @IsOptional()
  @Min(0)
  profitReleased?: number;

  @IsOptional()
  @IsString()
  quoteSymbol?: string;

  @IsNumber()
  @IsOptional()
  @Min(0)
  reinvestedProfit?: number;

  @IsBoolean()
  @IsOptional()
  releaseProfit?: boolean;

  @IsEnum(GridBotSpacing)
  @IsOptional()
  spacing?: GridBotSpacing;

  @IsDateString()
  @IsOptional()
  startedAt?: string;

  @IsOptional()
  @IsString()
  status?: string | null;

  @IsOptional()
  @IsString()
  symbolProfileId?: string | null;

  @IsNumber()
  @IsOptional()
  @IsPositive()
  upperPrice?: number;

  @IsNumber()
  @IsOptional()
  @IsPositive()
  watchTriggerDown?: number | null;
}
