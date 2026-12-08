import { Transform, TransformFnParams } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

export class GetGridBotCandlesDto {
  @IsOptional()
  @IsString()
  interval? = '4h';

  @IsInt()
  @IsOptional()
  @Max(100)
  @Min(1)
  @Transform(({ value }: TransformFnParams) => {
    return parseInt(value as string, 10);
  })
  limit? = 42;
}
