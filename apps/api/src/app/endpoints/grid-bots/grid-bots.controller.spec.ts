import type { RequestWithUser } from '@ghostfolio/common/types';

import { HttpException } from '@nestjs/common';
import { StatusCodes } from 'http-status-codes';

import { BinanceKlinesService } from './binance-klines.service';
import { GridBotLegacyService } from './grid-bot-legacy.service';
import { GridBotsController } from './grid-bots.controller';
import { GridBotsService } from './grid-bots.service';
import { PionexImportService } from './pionex-import.service';

jest.mock('@ghostfolio/api/services/fetch/fetch.service', () => {
  return {
    FetchService: jest.fn()
  };
});

describe('GridBotsController', () => {
  let binanceKlinesService: { getCandles: jest.Mock };
  let gridBotLegacyService: { exportJson: jest.Mock; importJson: jest.Mock };
  let gridBotsController: GridBotsController;
  let gridBotsService: {
    createGridBot: jest.Mock;
    createSnapshot: jest.Mock;
    deleteGridBot: jest.Mock;
    deleteSnapshot: jest.Mock;
    getFills: jest.Mock;
    getGridBot: jest.Mock;
    getGridBots: jest.Mock;
    getSnapshots: jest.Mock;
    getSummary: jest.Mock;
    getTrends: jest.Mock;
    updateGridBot: jest.Mock;
    updateSnapshot: jest.Mock;
  };
  let pionexImportService: { importFiles: jest.Mock };

  beforeEach(() => {
    binanceKlinesService = { getCandles: jest.fn() };
    gridBotLegacyService = { exportJson: jest.fn(), importJson: jest.fn() };
    gridBotsService = {
      createGridBot: jest.fn(),
      createSnapshot: jest.fn(),
      deleteGridBot: jest.fn(),
      deleteSnapshot: jest.fn(),
      getFills: jest.fn(),
      getGridBot: jest.fn(),
      getGridBots: jest.fn(),
      getSnapshots: jest.fn(),
      getSummary: jest.fn(),
      getTrends: jest.fn(),
      updateGridBot: jest.fn(),
      updateSnapshot: jest.fn()
    };
    pionexImportService = { importFiles: jest.fn() };

    gridBotsController = new GridBotsController(
      binanceKlinesService as unknown as BinanceKlinesService,
      gridBotLegacyService as unknown as GridBotLegacyService,
      gridBotsService as unknown as GridBotsService,
      pionexImportService as unknown as PionexImportService,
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

  describe('snapshots', () => {
    it('creates a snapshot for the user’s bot', async () => {
      gridBotsService.createSnapshot.mockResolvedValue({ id: 'snapshot-1' });

      const data = {
        cumulativeGridProfit: 120.5,
        date: '2026-12-01T00:00:00.000Z',
        totalArbitrages: 200
      };

      await gridBotsController.createSnapshot(data, 'bot-1');

      expect(gridBotsService.createSnapshot).toHaveBeenCalledWith({
        data,
        gridBotId: 'bot-1',
        userId: 'user-1'
      });
    });

    it('throws a 404 when creating a snapshot for a bot of another user', async () => {
      gridBotsService.createSnapshot.mockResolvedValue(null);

      await expect(
        gridBotsController.createSnapshot(
          {
            cumulativeGridProfit: 1,
            date: '2026-12-01T00:00:00.000Z',
            totalArbitrages: 1
          },
          'bot-x'
        )
      ).rejects.toMatchObject({ status: StatusCodes.NOT_FOUND });
    });

    it('wraps the snapshots of a bot in a response object', async () => {
      gridBotsService.getSnapshots.mockResolvedValue([{ id: 'snapshot-1' }]);

      const response = await gridBotsController.getSnapshots('bot-1');

      expect(response).toEqual({ snapshots: [{ id: 'snapshot-1' }] });
    });

    it('throws a 404 when deleting a snapshot of another user', async () => {
      gridBotsService.deleteSnapshot.mockResolvedValue(null);

      await expect(
        gridBotsController.deleteSnapshot('snapshot-x')
      ).rejects.toMatchObject({ status: StatusCodes.NOT_FOUND });
    });
  });

  describe('fills', () => {
    it('returns the fills page of a bot', async () => {
      gridBotsService.getFills.mockResolvedValue({ fills: [], total: 0 });

      const response = await gridBotsController.getFills('bot-1', {
        skip: 0,
        take: 50
      });

      expect(response).toEqual({ fills: [], total: 0 });
      expect(gridBotsService.getFills).toHaveBeenCalledWith({
        gridBotId: 'bot-1',
        skip: 0,
        take: 50,
        userId: 'user-1'
      });
    });

    it('throws a 404 for a bot of another user', async () => {
      gridBotsService.getFills.mockResolvedValue(null);

      await expect(
        gridBotsController.getFills('bot-x', {})
      ).rejects.toMatchObject({ status: StatusCodes.NOT_FOUND });
    });
  });

  describe('import / export', () => {
    it('passes the uploaded files to the Pionex import', async () => {
      pionexImportService.importFiles.mockResolvedValue({ imported: 3 });

      const buffer = Buffer.from('csv');
      const response = await gridBotsController.importPionex([
        { buffer, originalname: 'pionex.zip' }
      ]);

      expect(response).toEqual({ imported: 3 });
      expect(pionexImportService.importFiles).toHaveBeenCalledWith({
        files: [{ buffer, fileName: 'pionex.zip' }],
        userId: 'user-1'
      });
    });

    it('rejects a Pionex import without files', async () => {
      await expect(gridBotsController.importPionex([])).rejects.toMatchObject({
        status: StatusCodes.BAD_REQUEST
      });
      expect(pionexImportService.importFiles).not.toHaveBeenCalled();
    });

    it('delegates the legacy JSON import and export to the legacy service', async () => {
      gridBotLegacyService.importJson.mockResolvedValue({ botsCreated: 1 });
      gridBotLegacyService.exportJson.mockResolvedValue({ bots: {} });

      const state = { bots: { SOL: { lower: 40, upper: 90 } } };

      await gridBotsController.importJson(state);
      await gridBotsController.exportJson();

      expect(gridBotLegacyService.importJson).toHaveBeenCalledWith({
        state,
        userId: 'user-1'
      });
      expect(gridBotLegacyService.exportJson).toHaveBeenCalledWith({
        userId: 'user-1'
      });
    });
  });

  describe('getTrends', () => {
    it('returns the trends of the user of the request', async () => {
      gridBotsService.getTrends.mockResolvedValue({ bots: [] });

      await expect(gridBotsController.getTrends()).resolves.toEqual({
        bots: []
      });
      expect(gridBotsService.getTrends).toHaveBeenCalledWith({
        userId: 'user-1'
      });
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
