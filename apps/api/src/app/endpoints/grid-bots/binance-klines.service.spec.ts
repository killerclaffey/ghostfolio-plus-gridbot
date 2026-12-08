import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { FetchService } from '@ghostfolio/api/services/fetch/fetch.service';
import { RedisCacheService } from '@ghostfolio/api/services/redis-cache/redis-cache.service';

import { BinanceKlinesService } from './binance-klines.service';

jest.mock('@ghostfolio/api/services/fetch/fetch.service', () => {
  return {
    FetchService: jest.fn()
  };
});

// Real Binance klines response shape: one array per candle with
// [openTime, open, high, low, close, volume, closeTime, ...]
const BINANCE_KLINES_RESPONSE = [
  [
    1796659200000,
    '61.33000000',
    '61.42000000',
    '59.42000000',
    '59.55000000',
    '912850.90300000',
    1796673599999,
    '55011063.92279000',
    176429,
    '462297.27300000',
    '27856642.34811000',
    '0'
  ],
  [
    1796673600000,
    '59.55000000',
    '59.76000000',
    '58.94000000',
    '59.15000000',
    '581210.71200000',
    1796687999999,
    '34545104.91368000',
    62876,
    '291111.84200000',
    '17301475.85496000',
    '0'
  ]
];

describe('BinanceKlinesService', () => {
  let binanceKlinesService: BinanceKlinesService;
  let fetch: jest.Mock;
  let get: jest.Mock;
  let getConfiguration: jest.Mock;
  let set: jest.Mock;

  beforeEach(() => {
    fetch = jest.fn();
    get = jest.fn().mockResolvedValue(undefined);
    getConfiguration = jest.fn().mockImplementation((key: string) => {
      switch (key) {
        case 'BINANCE_KLINES_BASE_URL':
          return 'https://api.binance.com';
        case 'BINANCE_KLINES_FALLBACK_BASE_URL':
          return 'https://data-api.binance.vision';
        case 'REQUEST_TIMEOUT':
          return 3000;
        default:
          return undefined;
      }
    });
    set = jest.fn().mockResolvedValue(undefined);

    binanceKlinesService = new BinanceKlinesService(
      { get: getConfiguration } as unknown as ConfigurationService,
      { fetch } as unknown as FetchService,
      { get, set } as unknown as RedisCacheService
    );
  });

  it('maps the array rows of the Binance response to candles', async () => {
    fetch.mockResolvedValue({
      json: async () => BINANCE_KLINES_RESPONSE,
      ok: true
    });

    const candles = await binanceKlinesService.getCandles({
      symbol: 'SOLUSDT'
    });

    expect(candles).toEqual([
      { close: 59.55, high: 61.42, low: 59.42, open: 61.33, time: 1796659200000 },
      { close: 59.15, high: 59.76, low: 58.94, open: 59.55, time: 1796673600000 }
    ]);
    expect(fetch).toHaveBeenCalledWith(
      'https://api.binance.com/api/v3/klines?interval=4h&limit=42&symbol=SOLUSDT',
      expect.anything()
    );
  });

  it('caches the candles after a successful fetch', async () => {
    fetch.mockResolvedValue({
      json: async () => BINANCE_KLINES_RESPONSE,
      ok: true
    });

    await binanceKlinesService.getCandles({ symbol: 'SOLUSDT' });

    expect(set).toHaveBeenCalledWith(
      'grid-bots-klines-SOLUSDT-4h-42',
      expect.any(String),
      expect.any(Number)
    );
  });

  it('returns the cached candles without fetching', async () => {
    get.mockResolvedValue(
      JSON.stringify([
        { close: 1, high: 2, low: 0.5, open: 1.5, time: 1796659200000 }
      ])
    );

    const candles = await binanceKlinesService.getCandles({
      symbol: 'SOLUSDT'
    });

    expect(candles).toEqual([
      { close: 1, high: 2, low: 0.5, open: 1.5, time: 1796659200000 }
    ]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('falls back to the second host if the primary host fails', async () => {
    fetch
      .mockResolvedValueOnce({ ok: false, status: 451 })
      .mockResolvedValueOnce({
        json: async () => BINANCE_KLINES_RESPONSE,
        ok: true
      });

    const candles = await binanceKlinesService.getCandles({
      symbol: 'SOLUSDT'
    });

    expect(candles).toHaveLength(2);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenLastCalledWith(
      'https://data-api.binance.vision/api/v3/klines?interval=4h&limit=42&symbol=SOLUSDT',
      expect.anything()
    );
  });

  it('throws if every host fails (no synthetic fallback data)', async () => {
    fetch.mockResolvedValue({ ok: false, status: 503 });

    await expect(
      binanceKlinesService.getCandles({ symbol: 'SOLUSDT' })
    ).rejects.toThrow('Binance klines request failed with status 503');
    expect(set).not.toHaveBeenCalled();
  });

  it('throws if the response does not have the expected shape', async () => {
    fetch.mockResolvedValue({
      json: async () => ({ code: 0, msg: 'Service unavailable' }),
      ok: true
    });

    await expect(
      binanceKlinesService.getCandles({ symbol: 'SOLUSDT' })
    ).rejects.toThrow('Binance klines response is not an array');
  });
});
