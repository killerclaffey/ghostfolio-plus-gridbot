import {
  CreateTaxIncomeEventDto,
  CreateTaxOpeningLotDto,
  RecomputeTaxDto,
  UpdateTaxAccountFlagsDto
} from '@ghostfolio/common/dtos';
import type {
  TaxDispositionsResponse,
  TaxLotsResponse,
  TaxProfile,
  TaxRecomputeResponse,
  TaxSummaryResponse,
  TaxWashSalesResponse
} from '@ghostfolio/common/interfaces';
import type { RequestWithUser } from '@ghostfolio/common/types';

import {
  Body,
  Controller,
  Get,
  HttpException,
  Inject,
  Param,
  Post,
  Put,
  Query,
  UploadedFiles,
  UseGuards,
  UseInterceptors
} from '@nestjs/common';
import { REQUEST } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { FilesInterceptor } from '@nestjs/platform-express';
import { StatusCodes, getReasonPhrase } from 'http-status-codes';

import { GetTaxYearDto } from './get-tax-year.dto';
import { TaxLotEngineService } from './tax-lot-engine.service';
import { TaxService } from './tax.service';

@Controller('tax')
export class TaxController {
  public constructor(
    private readonly taxLotEngineService: TaxLotEngineService,
    private readonly taxService: TaxService,
    @Inject(REQUEST) private readonly request: RequestWithUser
  ) {}

  @Get('summary')
  @UseGuards(AuthGuard('jwt'))
  public async getSummary(
    @Query() query: GetTaxYearDto
  ): Promise<TaxSummaryResponse> {
    return this.taxService.getSummary({
      profile: this.getTaxProfile(),
      userId: this.request.user.id,
      year: query.year ?? new Date().getUTCFullYear()
    });
  }

  @Get('lots')
  @UseGuards(AuthGuard('jwt'))
  public async getLots(): Promise<TaxLotsResponse> {
    return this.taxService.getLots({ userId: this.request.user.id });
  }

  @Get('dispositions')
  @UseGuards(AuthGuard('jwt'))
  public async getDispositions(
    @Query() query: GetTaxYearDto
  ): Promise<TaxDispositionsResponse> {
    return this.taxService.getDispositions({
      profile: this.getTaxProfile(),
      userId: this.request.user.id,
      year: query.year ?? new Date().getUTCFullYear()
    });
  }

  @Get('wash-sales')
  @UseGuards(AuthGuard('jwt'))
  public async getWashSales(
    @Query() query: GetTaxYearDto
  ): Promise<TaxWashSalesResponse> {
    return this.taxService.getWashSales({
      mode: query.mode,
      profile: this.getTaxProfile(),
      userId: this.request.user.id,
      year: query.year ?? new Date().getUTCFullYear()
    });
  }

  @Post('recompute')
  @UseGuards(AuthGuard('jwt'))
  public async recompute(
    @Body() data: RecomputeTaxDto
  ): Promise<TaxRecomputeResponse> {
    const elections: Record<string, string[]> = {};

    for (const election of data.elections ?? []) {
      elections[election.dispositionRefId] = election.lotIds;
    }

    const { engineResult, run } =
      await this.taxLotEngineService.recompute({
        elections,
        profile: this.getTaxProfile(),
        userId: this.request.user.id,
        year: data.year
      });

    return {
      dispositionCount: engineResult.dispositions.filter((disposition) => {
        return disposition.disposedAt.getUTCFullYear() === data.year;
      }).length,
      lotCount: engineResult.lots.length,
      runId: run.id,
      washSaleCount: engineResult.washSaleAdjustments.length,
      wouldBeWashSaleCount: engineResult.wouldBeWashSales.length,
      year: data.year
    };
  }

  @Post('income-events')
  @UseGuards(AuthGuard('jwt'))
  public async createIncomeEvent(@Body() data: CreateTaxIncomeEventDto) {
    return this.taxService.createIncomeEvent({
      data,
      userId: this.request.user.id
    });
  }

  @Post('opening-lots')
  @UseGuards(AuthGuard('jwt'))
  public async createOpeningLot(@Body() data: CreateTaxOpeningLotDto) {
    return this.taxService.createOpeningLot({
      data,
      userId: this.request.user.id
    });
  }

  @Post('import/staking')
  @UseGuards(AuthGuard('jwt'))
  @UseInterceptors(
    FilesInterceptor('files', 10, {
      limits: { fileSize: 25 * 1024 * 1024 }
    })
  )
  public async importStaking(
    @UploadedFiles()
    files: { buffer: Buffer; originalname: string }[],
    @Query('accountId') accountId?: string
  ) {
    if (!files?.length) {
      throw new HttpException(
        getReasonPhrase(StatusCodes.BAD_REQUEST),
        StatusCodes.BAD_REQUEST
      );
    }

    const results: {
      added: number;
      duplicates: number;
      transfers: number;
      unknownTags: string[];
    }[] = [];

    for (const file of files) {
      results.push(
        await this.taxService.importStakingCsv({
          accountId,
          content: file.buffer.toString('utf8'),
          userId: this.request.user.id
        })
      );
    }

    return {
      added: results.reduce((sum, result) => sum + result.added, 0),
      duplicates: results.reduce(
        (sum, result) => sum + result.duplicates,
        0
      ),
      transfers: results.reduce((sum, result) => sum + result.transfers, 0),
      unknownTags: [...new Set(results.flatMap((result) => result.unknownTags))]
    };
  }

  @Put('accounts/:id/flags')
  @UseGuards(AuthGuard('jwt'))
  public async updateAccountFlags(
    @Param('id') id: string,
    @Body() data: UpdateTaxAccountFlagsDto
  ) {
    return this.taxService.updateAccountFlags({
      accountId: id,
      data,
      userId: this.request.user.id
    });
  }

  private getTaxProfile(): TaxProfile {
    return (
      (this.request.user.settings?.settings?.taxProfile as TaxProfile) ?? {
        cryptoWashSaleWarnings: true,
        stateOfResidence: 'MI'
      }
    );
  }
}
