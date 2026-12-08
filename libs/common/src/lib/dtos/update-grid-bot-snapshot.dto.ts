import {
  IsDateString,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min
} from 'class-validator';

export class UpdateGridBotSnapshotDto {
  @IsNumber()
  @IsOptional()
  cumulativeGridProfit?: number;

  @IsDateString()
  @IsOptional()
  date?: string;

  @IsNumber()
  @IsOptional()
  equityValue?: number | null;

  @IsOptional()
  @IsString()
  notes?: string | null;

  @IsInt()
  @IsOptional()
  @Min(0)
  totalArbitrages?: number;

  @IsNumber()
  @IsOptional()
  truePnl?: number | null;
}
