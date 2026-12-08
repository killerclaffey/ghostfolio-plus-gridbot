import type { RequestWithUser } from '@ghostfolio/common/types';

import { HttpException } from '@nestjs/common';
import { StatusCodes } from 'http-status-codes';

import { BinanceKlinesService } from './binance-klines.service';
import { GridBotsController } from './grid-bots.controller';
import { GridBotsService } from './grid-bots.service';

jest.mock('@ghostfolio/api/services/fetch/fetch.service', () => {
  return {
    FetchService: jest.fn()
  };
});

describe('GridBotsController', () => {
  let binanceKlinesService: { getCandles: jest.Mock };
  let gridBotsController: GridBotsController;
  let gridBotsService: {
    createGridBot: jest.Mock;
    deleteGridBot: jest.Mock;
    getGridBot: jest.Mock;
    getGridBots: jest.Mock;
    getSummary: jest.Mock;
    updateGridBot: jest.Mock;
  };

  beforeEach(() => {
    binanceKlinesService = { getCandles: jest.fn() };
    gridBotsService = {
      createGridBot: jest.fn(),
      deleteGridBot: jest.fn(),
      getGridBot: jest.fn(),
      getGridBots: jest.fn(),
      getSummary: jest.fn(),
      updateGridBot: jest.fn()
    };

    gridBotsController = new GridBotsController(
      binanceKlinesService as unknown as BinanceKlinesService,
      gridBotsService as unknown as GridBotsService,
      { user: { id: 'user-1' } } as unknown as RequestWithUser
    );
  });

  describe('createGridBot', () => {
    it('creates the bot for the user of the request', async () => {
      gridBotsService.createGridBot.mockResolvedValue({ id: 'bot-1' });

      const data = {
        baseSymbol: 'SOL',
        lowerPrice: 50,
        name: 'SOL Grid Bot',
        pair: 'SOLUSDT',
        startedAt: '2025-11-13T00:00:00.000Z',
        upperPrice: 80
      };

      await gridBotsController.createGridBot(data);

      expect(gridBotsService.createGridBot).toHaveBeenCalledWith({
        data,
        userId: 'user-1'
      });
    });
  });

  describe('getCandles', () => {
    it('returns the candles of the bot’s pair', async () => {
      gridBotsService.getGridBot.mockResolvedValue({ pair: 'SOLUSDT' });
      binanceKlinesService.getCandles.mockResolvedValue([
        { close: 59.55, high: 61.42, low: 59.42, open: 61.33, time: 1 }
      ]);

      const response = await gridBotsController.getCandles('bot-1', {
        interval: '4h',
        limit: 42
      });

      expect(response.candles).toHaveLength(1);
      expect(binanceKlinesService.getCandles).toHaveBeenCalledWith({
        interval: '4h',
        limit: 42,
        symbol: 'SOLUSDT'
      });
    });

    it('throws a 404 if the bot does not exist for the user', async () => {
      gridBotsService.getGridBot.mockResolvedValue(null);

      await expect(
        gridBotsController.getCandles('bot-x', {})
      ).rejects.toMatchObject({ status: StatusCodes.NOT_FOUND });
      expect(binanceKlinesService.getCandles).not.toHaveBeenCalled();
    });

    it('throws a 502 if the klines cannot be fetched', async () => {
      gridBotsService.getGridBot.mockResolvedValue({ pair: 'SOLUSDT' });
      binanceKlinesService.getCandles.mockRejectedValue(
        new Error('Binance klines request failed')
      );

      await expect(
        gridBotsController.getCandles('bot-1', {})
      ).rejects.toMatchObject({ status: StatusCodes.BAD_GATEWAY });
    });
  });

  describe('updateGridBot / deleteGridBot', () => {
    it('throws a 404 if the bot to update does not exist for the user', async () => {
      gridBotsService.updateGridBot.mockResolvedValue(null);

      await expect(
        gridBotsController.updateGridBot({ name: 'Renamed' }, 'bot-x')
      ).rejects.toBeInstanceOf(HttpException);
    });

    it('throws a 404 if the bot to delete does not exist for the user', async () => {
      gridBotsService.deleteGridBot.mockResolvedValue(null);

      await expect(
        gridBotsController.deleteGridBot('bot-x')
      ).rejects.toMatchObject({ status: StatusCodes.NOT_FOUND });
    });
  });
});
