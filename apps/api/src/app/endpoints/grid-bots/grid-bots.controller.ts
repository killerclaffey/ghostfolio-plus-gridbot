import {
  CreateGridBotDto,
  CreateGridBotSnapshotDto,
  UpdateGridBotDto,
  UpdateGridBotSnapshotDto
} from '@ghostfolio/common/dtos';
import {
  GridBotCandlesResponse,
  GridBotFillsResponse,
  GridBotJsonImportResponse,
  GridBotLegacyState,
  GridBotsResponse,
  GridBotSnapshotsResponse,
  GridBotsSummaryResponse,
  GridBotsTrendsResponse,
  PionexImportResponse
} from '@ghostfolio/common/interfaces';
import type { RequestWithUser } from '@ghostfolio/common/types';

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpException,
  Inject,
  Logger,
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
import { GridBot, GridBotSnapshot } from '@prisma/client';
import { StatusCodes, getReasonPhrase } from 'http-status-codes';

import { BinanceKlinesService } from './binance-klines.service';
import { GetGridBotCandlesDto } from './get-grid-bot-candles.dto';
import { GetGridBotFillsDto } from './get-grid-bot-fills.dto';
import { GridBotLegacyService } from './grid-bot-legacy.service';
import { GridBotsService } from './grid-bots.service';
import { ImportGridBotJsonDto } from './import-grid-bot-json.dto';
import { PionexImportService } from './pionex-import.service';

@Controller('grid-bots')
export class GridBotsController {
  private readonly logger = new Logger(GridBotsController.name);

  public constructor(
    private readonly binanceKlinesService: BinanceKlinesService,
    private readonly gridBotLegacyService: GridBotLegacyService,
    private readonly gridBotsService: GridBotsService,
    private readonly pionexImportService: PionexImportService,
    @Inject(REQUEST) private readonly request: RequestWithUser
  ) {}

  @Post()
  @UseGuards(AuthGuard('jwt'))
  public async createGridBot(@Body() data: CreateGridBotDto): Promise<GridBot> {
    return this.gridBotsService.createGridBot({
      data,
      userId: this.request.user.id
    });
  }

  @Delete(':id')
  @UseGuards(AuthGuard('jwt'))
  public async deleteGridBot(@Param('id') id: string): Promise<GridBot> {
    const gridBot = await this.gridBotsService.deleteGridBot({
      id,
      userId: this.request.user.id
    });

    if (!gridBot) {
      throw new HttpException(
        getReasonPhrase(StatusCodes.NOT_FOUND),
        StatusCodes.NOT_FOUND
      );
    }

    return gridBot;
  }

  @Get()
  @UseGuards(AuthGuard('jwt'))
  public async getGridBots(): Promise<GridBotsResponse> {
    const gridBots = await this.gridBotsService.getGridBots({
      userId: this.request.user.id
    });

    return { gridBots };
  }

  @Get('summary')
  @UseGuards(AuthGuard('jwt'))
  public async getSummary(): Promise<GridBotsSummaryResponse> {
    return this.gridBotsService.getSummary({
      userId: this.request.user.id
    });
  }

  @Get('trends')
  @UseGuards(AuthGuard('jwt'))
  public async getTrends(): Promise<GridBotsTrendsResponse> {
    return this.gridBotsService.getTrends({
      userId: this.request.user.id
    });
  }

  @Get('export/json')
  @UseGuards(AuthGuard('jwt'))
  public async exportJson(): Promise<GridBotLegacyState> {
    return this.gridBotLegacyService.exportJson({
      userId: this.request.user.id
    });
  }

  @Post('import/json')
  @UseGuards(AuthGuard('jwt'))
  public async importJson(
    @Body() data: ImportGridBotJsonDto
  ): Promise<GridBotJsonImportResponse> {
    return this.gridBotLegacyService.importJson({
      state: data,
      userId: this.request.user.id
    });
  }

  @Post('import/pionex')
  @UseGuards(AuthGuard('jwt'))
  @UseInterceptors(
    FilesInterceptor('files', 10, {
      limits: { fileSize: 25 * 1024 * 1024 }
    })
  )
  public async importPionex(
    @UploadedFiles()
    files: { buffer: Buffer; originalname: string }[]
  ): Promise<PionexImportResponse> {
    if (!files?.length) {
      throw new HttpException(
        getReasonPhrase(StatusCodes.BAD_REQUEST),
        StatusCodes.BAD_REQUEST
      );
    }

    return this.pionexImportService.importFiles({
      files: files.map(({ buffer, originalname }) => {
        return { buffer, fileName: originalname };
      }),
      userId: this.request.user.id
    });
  }

  @Get(':id/fills')
  @UseGuards(AuthGuard('jwt'))
  public async getFills(
    @Param('id') id: string,
    @Query() { skip, take }: GetGridBotFillsDto
  ): Promise<GridBotFillsResponse> {
    const result = await this.gridBotsService.getFills({
      gridBotId: id,
      skip,
      take,
      userId: this.request.user.id
    });

    if (!result) {
      throw new HttpException(
        getReasonPhrase(StatusCodes.NOT_FOUND),
        StatusCodes.NOT_FOUND
      );
    }

    return result;
  }

  @Get(':id/snapshots')
  @UseGuards(AuthGuard('jwt'))
  public async getSnapshots(
    @Param('id') id: string
  ): Promise<GridBotSnapshotsResponse> {
    const snapshots = await this.gridBotsService.getSnapshots({
      gridBotId: id,
      userId: this.request.user.id
    });

    if (!snapshots) {
      throw new HttpException(
        getReasonPhrase(StatusCodes.NOT_FOUND),
        StatusCodes.NOT_FOUND
      );
    }

    return { snapshots };
  }

  @Post(':id/snapshots')
  @UseGuards(AuthGuard('jwt'))
  public async createSnapshot(
    @Body() data: CreateGridBotSnapshotDto,
    @Param('id') id: string
  ): Promise<GridBotSnapshot> {
    const snapshot = await this.gridBotsService.createSnapshot({
      data,
      gridBotId: id,
      userId: this.request.user.id
    });

    if (!snapshot) {
      throw new HttpException(
        getReasonPhrase(StatusCodes.NOT_FOUND),
        StatusCodes.NOT_FOUND
      );
    }

    return snapshot;
  }

  @Put('snapshots/:snapshotId')
  @UseGuards(AuthGuard('jwt'))
  public async updateSnapshot(
    @Body() data: UpdateGridBotSnapshotDto,
    @Param('snapshotId') snapshotId: string
  ): Promise<GridBotSnapshot> {
    const snapshot = await this.gridBotsService.updateSnapshot({
      data,
      snapshotId,
      userId: this.request.user.id
    });

    if (!snapshot) {
      throw new HttpException(
        getReasonPhrase(StatusCodes.NOT_FOUND),
        StatusCodes.NOT_FOUND
      );
    }

    return snapshot;
  }

  @Delete('snapshots/:snapshotId')
  @UseGuards(AuthGuard('jwt'))
  public async deleteSnapshot(
    @Param('snapshotId') snapshotId: string
  ): Promise<GridBotSnapshot> {
    const snapshot = await this.gridBotsService.deleteSnapshot({
      snapshotId,
      userId: this.request.user.id
    });

    if (!snapshot) {
      throw new HttpException(
        getReasonPhrase(StatusCodes.NOT_FOUND),
        StatusCodes.NOT_FOUND
      );
    }

    return snapshot;
  }

  @Get(':id/candles')
  @UseGuards(AuthGuard('jwt'))
  public async getCandles(
    @Param('id') id: string,
    @Query() { interval, limit }: GetGridBotCandlesDto
  ): Promise<GridBotCandlesResponse> {
    const gridBot = await this.gridBotsService.getGridBot({
      id,
      userId: this.request.user.id
    });

    if (!gridBot) {
      throw new HttpException(
        getReasonPhrase(StatusCodes.NOT_FOUND),
        StatusCodes.NOT_FOUND
      );
    }

    try {
      const candles = await this.binanceKlinesService.getCandles({
        interval,
        limit,
        symbol: gridBot.pair
      });

      return { candles };
    } catch (error) {
      this.logger.error(error);

      throw new HttpException(
        getReasonPhrase(StatusCodes.BAD_GATEWAY),
        StatusCodes.BAD_GATEWAY
      );
    }
  }

  @Put(':id')
  @UseGuards(AuthGuard('jwt'))
  public async updateGridBot(
    @Body() data: UpdateGridBotDto,
    @Param('id') id: string
  ): Promise<GridBot> {
    const gridBot = await this.gridBotsService.updateGridBot({
      data,
      id,
      userId: this.request.user.id
    });

    if (!gridBot) {
      throw new HttpException(
        getReasonPhrase(StatusCodes.NOT_FOUND),
        StatusCodes.NOT_FOUND
      );
    }

    return gridBot;
  }
}
