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

export class CreateGridBotDto {
  @IsOptional()
  @IsString()
  accountId?: string | null;

  @IsString()
  baseSymbol: string;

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
  @IsPositive()
  lowerPrice: number;

  @IsString()
  name: string;

  @IsString()
  pair: string;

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
  startedAt: string;

  @IsOptional()
  @IsString()
  status?: string | null;

  @IsOptional()
  @IsString()
  symbolProfileId?: string | null;

  @IsNumber()
  @IsPositive()
  upperPrice: number;

  @IsNumber()
  @IsOptional()
  @IsPositive()
  watchTriggerDown?: number | null;
}
