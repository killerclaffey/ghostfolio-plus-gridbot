import type { GridBotLegacyState } from '@ghostfolio/common/interfaces';

import {
  IsArray,
  IsNumber,
  IsObject,
  IsOptional,
  IsString
} from 'class-validator';

/**
 * The request body of the legacy JSON import is the standalone
 * tracker's state object itself. Every top-level key of a real backup
 * is declared here (the global validation pipe rejects undeclared
 * properties); the nested shape is validated field by field in
 * GridBotLegacyService, which merges defensively and reports anything
 * it had to skip as warnings. The `indicators` toggles of the old tool
 * are accepted for compatibility but not imported — Ghostfolio keeps
 * its own per-user indicator preferences.
 */
export class ImportGridBotJsonDto implements GridBotLegacyState {
  @IsObject()
  @IsOptional()
  bots?: GridBotLegacyState['bots'];

  @IsArray()
  @IsOptional()
  checkIns?: GridBotLegacyState['checkIns'];

  @IsNumber()
  @IsOptional()
  feePerSidePct?: number;

  @IsNumber()
  @IsOptional()
  feeRoundTripPct?: number;

  @IsObject()
  @IsOptional()
  indicators?: { [symbol: string]: unknown };

  @IsArray()
  @IsOptional()
  pionexTrades?: GridBotLegacyState['pionexTrades'];

  @IsOptional()
  @IsString()
  reviewDate?: string;
}
