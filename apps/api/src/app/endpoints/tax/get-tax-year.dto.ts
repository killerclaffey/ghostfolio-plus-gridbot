import { Transform } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

export class GetTaxYearDto {
  @IsOptional()
  @IsString()
  format?: string;

  @IsOptional()
  @IsString()
  mode?: string;

  @IsInt()
  @IsOptional()
  @Max(2100)
  @Min(2000)
  @Transform(({ value }) => {
    return value === undefined ? undefined : parseInt(value, 10);
  })
  year?: number;
}
