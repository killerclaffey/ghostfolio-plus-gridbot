import { Transform, TransformFnParams } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export class GetGridBotFillsDto {
  @IsInt()
  @IsOptional()
  @Min(0)
  @Transform(({ value }: TransformFnParams) => {
    return parseInt(value as string, 10);
  })
  skip? = 0;

  @IsInt()
  @IsOptional()
  @Max(500)
  @Min(1)
  @Transform(({ value }: TransformFnParams) => {
    return parseInt(value as string, 10);
  })
  take? = 50;
}
