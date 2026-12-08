import { CreateGridBotDto, UpdateGridBotDto } from '@ghostfolio/common/dtos';
import {
  GridBotCandlesResponse,
  GridBotsResponse,
  GridBotsSummaryResponse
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
  UseGuards
} from '@nestjs/common';
import { REQUEST } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { GridBot } from '@prisma/client';
import { StatusCodes, getReasonPhrase } from 'http-status-codes';

import { BinanceKlinesService } from './binance-klines.service';
import { GetGridBotCandlesDto } from './get-grid-bot-candles.dto';
import { GridBotsService } from './grid-bots.service';

@Controller('grid-bots')
export class GridBotsController {
  private readonly logger = new Logger(GridBotsController.name);

  public constructor(
    private readonly binanceKlinesService: BinanceKlinesService,
    private readonly gridBotsService: GridBotsService,
    @Inject(REQUEST) private readonly request: RequestWithUser
  ) {}

  @Post()
  @UseGuards(AuthGuard('jwt'))
  public async createGridBot(
    @Body() data: CreateGridBotDto
  ): Promise<GridBot> {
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
