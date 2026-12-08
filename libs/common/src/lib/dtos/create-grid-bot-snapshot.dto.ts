import {
  IsDateString,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min
} from 'class-validator';

export class CreateGridBotSnapshotDto {
  @IsNumber()
  cumulativeGridProfit: number;

  @IsDateString()
  date: string;

  @IsNumber()
  @IsOptional()
  equityValue?: number | null;

  @IsOptional()
  @IsString()
  notes?: string | null;

  @IsInt()
  @Min(0)
  totalArbitrages: number;

  @IsNumber()
  @IsOptional()
  truePnl?: number | null;
}
