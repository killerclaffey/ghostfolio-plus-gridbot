import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { FetchService } from '@ghostfolio/api/services/fetch/fetch.service';
import { RedisCacheService } from '@ghostfolio/api/services/redis-cache/redis-cache.service';
import { GridBotCandle } from '@ghostfolio/common/interfaces';

import { Injectable, Logger } from '@nestjs/common';
import ms from 'ms';

/**
 * Fetches OHLC klines from the public Binance API. The primary host
 * (api.binance.com) restricts US IP addresses, so a fallback host
 * (the Binance public data API mirror) is tried next. Both base URLs
 * are configurable. No synthetic data is ever substituted: if every
 * host fails, the call fails.
 */
@Injectable()
export class BinanceKlinesService {
  private readonly logger = new Logger(BinanceKlinesService.name);

  public constructor(
    private readonly configurationService: ConfigurationService,
    private readonly fetchService: FetchService,
    private readonly redisCacheService: RedisCacheService
  ) {}

  public async getCandles({
    interval = '4h',
    limit = 42,
    symbol
  }: {
    interval?: string;
    limit?: number;
    symbol: string;
  }): Promise<GridBotCandle[]> {
    const cacheKey = `grid-bots-klines-${symbol}-${interval}-${limit}`;
    const cachedCandles =
      await this.redisCacheService.get(cacheKey);

    if (cachedCandles) {
      return JSON.parse(cachedCandles) as GridBotCandle[];
    }

    const baseUrls = [
      this.configurationService.get('BINANCE_KLINES_BASE_URL'),
      this.configurationService.get('BINANCE_KLINES_FALLBACK_BASE_URL')
    ].filter((baseUrl, index, allBaseUrls) => {
      return allBaseUrls.indexOf(baseUrl) === index;
    });

    let lastError = new Error(`Failed to fetch klines for ${symbol}`);

    for (const baseUrl of baseUrls) {
      try {
        const candles = await this.fetchCandles({
          baseUrl,
          interval,
          limit,
          symbol
        });

        await this.redisCacheService.set(
          cacheKey,
          JSON.stringify(candles),
          ms('5 minutes')
        );

        return candles;
      } catch (error) {
        lastError = error as Error;

        this.logger.warn(
          `Failed to fetch klines for ${symbol} from ${baseUrl}: ${lastError.message}`
        );
      }
    }

    throw lastError;
  }

  private async fetchCandles({
    baseUrl,
    interval,
    limit,
    symbol
  }: {
    baseUrl: string;
    interval: string;
    limit: number;
    symbol: string;
  }): Promise<GridBotCandle[]> {
    const queryParams = new URLSearchParams({
      interval,
      limit: limit.toString(),
      symbol
    });

    const response = await this.fetchService.fetch(
      `${baseUrl}/api/v3/klines?${queryParams.toString()}`,
      {
        signal: AbortSignal.timeout(
          this.configurationService.get('REQUEST_TIMEOUT')
        )
      }
    );

    if (!response.ok) {
      throw new Error(
        `Binance klines request failed with status ${response.status}`
      );
    }

    const rows: unknown = await response.json();

    if (!Array.isArray(rows)) {
      throw new Error('Binance klines response is not an array');
    }

    // Binance returns one array per candle:
    // [openTime, open, high, low, close, volume, closeTime, ...]
    return rows.map((row) => {
      if (!Array.isArray(row) || row.length < 5) {
        throw new Error('Binance klines response contains an invalid row');
      }

      return {
        close: parseFloat(row[4]),
        high: parseFloat(row[2]),
        low: parseFloat(row[3]),
        open: parseFloat(row[1]),
        time: row[0]
      };
    });
  }
}
