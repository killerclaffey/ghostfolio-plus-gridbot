import { Type } from 'class-transformer';
import {
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateNested
} from 'class-validator';

export class TaxLotElectionDto {
  /** Source reference of the disposition (Order id / fill id) */
  @IsString()
  dispositionRefId: string;

  /** Lot ids (engine ids, `SOURCE:sourceRefId`) in consumption order */
  @IsArray()
  @IsString({ each: true })
  lotIds: string[];
}

export class RecomputeTaxDto {
  @IsArray()
  @IsOptional()
  @Type(() => TaxLotElectionDto)
  @ValidateNested({ each: true })
  elections?: TaxLotElectionDto[];

  @IsInt()
  @Max(2100)
  @Min(2000)
  year: number;
}
