import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import {
  GridBotFeeTotal,
  PionexImportResponse
} from '@ghostfolio/common/interfaces';

import { BadRequestException, Injectable } from '@nestjs/common';
import { parse as parseCsv } from 'papaparse';

import { extractZipEntries } from './zip-reader';

export interface PionexParsedFill {
  dedupeKey: string;
  fee: number;
  feeAsset: string | null;
  pair: string;
  price: number;
  quantity: number;
  side: string;
  total: number;
  tradeType: string | null;
  tradedAt: Date;
}

export interface PionexCsvParseResult {
  aggregated: boolean;
  fileName: string;
  fills: PionexParsedFill[];
  format: 'raw' | 'rollup' | 'unknown';
  rowsSeen: number;
  skipped: Map<string, number>;
  unseenValues: Set<string>;
}

interface PionexCsvFile {
  content: string;
  fileName: string;
}

// Base symbols that denote a cash/stablecoin leg rather than a grid bot
// asset: fills in these pairs (e.g. USDT_USD conversions) are manual
// account operations, not bot trades
const NON_BOT_BASE_SYMBOLS = new Set(['BUSD', 'USD', 'USDC', 'USDT']);

const KNOWN_MARKET_TYPES = new Set(['SPOT']);
const KNOWN_ORDER_TYPES = new Set(['LIMIT', 'MARKET']);
const KNOWN_STATES = new Set(['CANCELED', 'FILLED']);

@Injectable()
export class PionexImportService {
  public constructor(private readonly prismaService: PrismaService) {}

  /**
   * Imports Pionex export files (ZIP archives and/or CSV files) for a
   * user. The raw trading details file is canonical: when a raw file is
   * present, the aggregated rollup (trading.csv) is never imported on
   * top of it, because both files describe the same fills and importing
   * both would double-count them.
   */
  public async importFiles({
    files,
    userId
  }: {
    files: { buffer: Buffer; fileName: string }[];
    userId: string;
  }): Promise<PionexImportResponse> {
    const csvFiles = this.collectCsvFiles({ files });

    if (csvFiles.length === 0) {
      throw new BadRequestException(
        'No CSV file found in the uploaded file(s)'
      );
    }

    const parseResults = csvFiles.map(({ content, fileName }) => {
      return this.parseCsvContent({ content, fileName });
    });

    const tradeFiles = parseResults.filter(({ format }) => {
      return format !== 'unknown';
    });

    if (tradeFiles.length === 0) {
      throw new BadRequestException(
        'No Pionex trading details file found. Expected raw-trading-details.csv or trading.csv'
      );
    }

    const hasRawFile = tradeFiles.some(({ format }) => {
      return format === 'raw';
    });
    const usedFiles = tradeFiles.filter(({ format }) => {
      return hasRawFile ? format === 'raw' : format === 'rollup';
    });

    const gridBots = await this.prismaService.gridBot.findMany({
      orderBy: { createdAt: 'asc' },
      select: { baseSymbol: true, id: true, pair: true },
      where: { userId }
    });

    const fills = usedFiles.flatMap(({ fills: fileFills }) => {
      return fileFills;
    });

    const { duplicates, imported } = await this.insertFills({
      fills,
      gridBots,
      userId
    });

    const totalFills = await this.prismaService.gridBotTradeFill.count({
      where: { userId }
    });

    const skipped = new Map<string, number>();
    const unseenValues = new Set<string>();
    let rowsSeen = 0;

    for (const result of usedFiles) {
      rowsSeen += result.rowsSeen;

      for (const [reason, count] of result.skipped) {
        skipped.set(reason, (skipped.get(reason) ?? 0) + count);
      }

      for (const value of result.unseenValues) {
        unseenValues.add(value);
      }
    }

    if (hasRawFile && tradeFiles.length > usedFiles.length) {
      skipped.set(
        'aggregated-rollup-not-imported',
        tradeFiles.length - usedFiles.length
      );
    }

    const { nonBotSymbols, unassignedSymbols } = this.classifySymbols({
      fills,
      gridBots
    });

    const tradedAts = fills.map(({ tradedAt }) => {
      return tradedAt.getTime();
    });

    return {
      aggregated: !hasRawFile,
      dateRange: {
        from: tradedAts.length > 0 ? new Date(Math.min(...tradedAts)) : null,
        to: tradedAts.length > 0 ? new Date(Math.max(...tradedAts)) : null
      },
      duplicates,
      feesByAsset: this.aggregateFeesByAsset({ fills }),
      files: parseResults.map((result) => {
        return {
          aggregated: result.aggregated,
          fileName: result.fileName,
          format: result.format,
          rowsSeen: result.rowsSeen,
          used: usedFiles.includes(result)
        };
      }),
      imported,
      nonBotSymbols,
      rowsSeen,
      skipped: [...skipped.entries()].map(([reason, count]) => {
        return { count, reason };
      }),
      totalFills,
      unassignedSymbols,
      unseenValues: [...unseenValues].sort()
    };
  }

  /**
   * Inserts already-parsed fills with dedupe on the reference key
   * (time|pair|side|price|qty). Shared by the file import and the
   * legacy JSON import. Returns how many fills were added and how many
   * were duplicates of fills already stored (or repeated within the
   * batch itself).
   */
  public async importParsedFills({
    fills,
    userId
  }: {
    fills: PionexParsedFill[];
    userId: string;
  }): Promise<{ duplicates: number; imported: number }> {
    const gridBots = await this.prismaService.gridBot.findMany({
      orderBy: { createdAt: 'asc' },
      select: { baseSymbol: true, id: true, pair: true },
      where: { userId }
    });

    return this.insertFills({ fills, gridBots, userId });
  }

  /**
   * Parses one Pionex CSV export by header names (never positionally)
   * with a real CSV parser, so fully quoted fields are handled. Only
   * FILLED rows become fills; every other row is counted as skipped
   * with a reason, and values outside the known sets (states, order
   * types, market types) are flagged as unseen instead of dropped.
   */
  public parseCsvContent({
    content,
    fileName
  }: {
    content: string;
    fileName: string;
  }): PionexCsvParseResult {
    const result: PionexCsvParseResult = {
      aggregated: false,
      fileName,
      fills: [],
      format: 'unknown',
      rowsSeen: 0,
      skipped: new Map<string, number>(),
      unseenValues: new Set<string>()
    };

    const { data, meta } = parseCsv<Record<string, string>>(content, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (header) => {
        return header.trim().toLowerCase();
      }
    });

    const fields = (meta.fields ?? []).map((field) => {
      return field.trim().toLowerCase();
    });
    const dateField = fields.find((field) => {
      return field.startsWith('date');
    });

    if (!dateField || !fields.includes('symbol')) {
      return result;
    }

    const isRaw = fields.includes('order_type') && fields.includes('state');

    result.aggregated = !isRaw;
    result.format = isRaw ? 'raw' : 'rollup';

    const countSkip = (reason: string) => {
      result.skipped.set(reason, (result.skipped.get(reason) ?? 0) + 1);
    };

    for (const row of data) {
      result.rowsSeen++;

      const rawDate = (row[dateField] ?? '').trim();
      const rawQuantity = (row['executed_qty'] ?? '').trim();
      const rawAmount = (row['amount'] ?? '').trim();
      const rawPrice = (row['price'] ?? '').trim();
      const rawFee = (row['fee'] ?? '').trim();
      const side = (row['side'] ?? '').trim().toUpperCase();
      const symbol = (row['symbol'] ?? '').trim().toUpperCase();

      if (isRaw) {
        const state = (row['state'] ?? '').trim().toUpperCase();

        if (!state) {
          countSkip('missing-state');
          continue;
        }

        if (!KNOWN_STATES.has(state)) {
          result.unseenValues.add(`state:${state}`);
          countSkip('unrecognized-state');
          continue;
        }

        if (state !== 'FILLED') {
          countSkip('canceled');
          continue;
        }

        const orderType = (row['order_type'] ?? '').trim().toUpperCase();

        if (orderType && !KNOWN_ORDER_TYPES.has(orderType)) {
          result.unseenValues.add(`order_type:${orderType}`);
        }

        const marketType = (row['market_type'] ?? '').trim().toUpperCase();

        if (marketType && !KNOWN_MARKET_TYPES.has(marketType)) {
          result.unseenValues.add(`market_type:${marketType}`);
        }
      }

      const tradedAt = this.parsePionexDate(rawDate);
      const quantity = Number(rawQuantity);
      const total = Number(rawAmount);
      const price = Number(rawPrice);
      const fee = rawFee === '' ? 0 : Number(rawFee);

      if (
        !tradedAt ||
        !symbol ||
        !side ||
        !Number.isFinite(quantity) ||
        !Number.isFinite(total) ||
        !Number.isFinite(price) ||
        !Number.isFinite(fee)
      ) {
        countSkip('invalid-row');
        continue;
      }

      result.fills.push({
        dedupeKey: `${rawDate}|${symbol}|${side}|${rawPrice}|${rawQuantity}`,
        fee,
        feeAsset: (row['fee_coin'] ?? '').trim().toUpperCase() || null,
        pair: symbol,
        price,
        quantity,
        side,
        total,
        tradeType: isRaw
          ? (row['order_type'] ?? '').trim().toUpperCase() || null
          : null,
        tradedAt
      });
    }

    return result;
  }

  private aggregateFeesByAsset({
    fills
  }: {
    fills: PionexParsedFill[];
  }): GridBotFeeTotal[] {
    const totals = new Map<string | null, number>();

    for (const { fee, feeAsset } of fills) {
      totals.set(feeAsset, (totals.get(feeAsset) ?? 0) + fee);
    }

    return [...totals.entries()]
      .map(([feeAsset, totalFees]) => {
        return { feeAsset, totalFees };
      })
      .sort((a, b) => {
        return (a.feeAsset ?? '').localeCompare(b.feeAsset ?? '');
      });
  }

  private classifySymbols({
    fills,
    gridBots
  }: {
    fills: PionexParsedFill[];
    gridBots: { baseSymbol: string; id: string; pair: string }[];
  }): { nonBotSymbols: string[]; unassignedSymbols: string[] } {
    const nonBotSymbols = new Set<string>();
    const unassignedSymbols = new Set<string>();

    for (const { pair } of fills) {
      if (this.matchGridBot({ gridBots, pair })) {
        continue;
      }

      if (NON_BOT_BASE_SYMBOLS.has(this.getBaseSymbol(pair))) {
        nonBotSymbols.add(pair);
      } else {
        unassignedSymbols.add(pair);
      }
    }

    return {
      nonBotSymbols: [...nonBotSymbols].sort(),
      unassignedSymbols: [...unassignedSymbols].sort()
    };
  }

  private collectCsvFiles({
    files
  }: {
    files: { buffer: Buffer; fileName: string }[];
  }): PionexCsvFile[] {
    const csvFiles: PionexCsvFile[] = [];

    for (const { buffer, fileName } of files) {
      const isZip =
        fileName.toLowerCase().endsWith('.zip') ||
        (buffer.length > 1 && buffer[0] === 0x50 && buffer[1] === 0x4b);

      if (isZip) {
        for (const entry of extractZipEntries(buffer)) {
          if (entry.name.toLowerCase().endsWith('.csv')) {
            csvFiles.push({
              content: entry.content.toString('utf8'),
              fileName: entry.name
            });
          }
        }
      } else {
        csvFiles.push({ content: buffer.toString('utf8'), fileName });
      }
    }

    return csvFiles;
  }

  private getBaseSymbol(pair: string): string {
    return pair.split('_')[0] ?? pair;
  }

  private async insertFills({
    fills,
    gridBots,
    userId
  }: {
    fills: PionexParsedFill[];
    gridBots: { baseSymbol: string; id: string; pair: string }[];
    userId: string;
  }): Promise<{ duplicates: number; imported: number }> {
    const uniqueFills = new Map<string, PionexParsedFill>();

    for (const fill of fills) {
      if (!uniqueFills.has(fill.dedupeKey)) {
        uniqueFills.set(fill.dedupeKey, fill);
      }
    }

    const candidates = [...uniqueFills.values()];

    if (candidates.length === 0) {
      return { duplicates: fills.length, imported: 0 };
    }

    const existing = await this.prismaService.gridBotTradeFill.findMany({
      select: { dedupeKey: true },
      where: {
        dedupeKey: { in: candidates.map(({ dedupeKey }) => dedupeKey) },
        userId
      }
    });
    const existingKeys = new Set(
      existing.map(({ dedupeKey }) => {
        return dedupeKey;
      })
    );

    const newFills = candidates.filter(({ dedupeKey }) => {
      return !existingKeys.has(dedupeKey);
    });

    if (newFills.length > 0) {
      await this.prismaService.gridBotTradeFill.createMany({
        data: newFills.map((fill) => {
          return {
            dedupeKey: fill.dedupeKey,
            fee: fill.fee,
            feeAsset: fill.feeAsset,
            gridBotId: this.matchGridBot({ gridBots, pair: fill.pair }) ?? null,
            pair: fill.pair,
            price: fill.price,
            quantity: fill.quantity,
            side: fill.side,
            total: fill.total,
            tradeType: fill.tradeType,
            tradedAt: fill.tradedAt,
            userId
          };
        }),
        skipDuplicates: true
      });
    }

    return {
      duplicates: fills.length - newFills.length,
      imported: newFills.length
    };
  }

  private matchGridBot({
    gridBots,
    pair
  }: {
    gridBots: { baseSymbol: string; id: string; pair: string }[];
    pair: string;
  }): string | undefined {
    const squashedPair = pair.replaceAll('_', '').toUpperCase();

    const byPair = gridBots.find(({ pair: botPair }) => {
      return botPair.toUpperCase() === squashedPair;
    });

    if (byPair) {
      return byPair.id;
    }

    const baseSymbol = this.getBaseSymbol(pair).toUpperCase();

    return gridBots.find(({ baseSymbol: botBaseSymbol }) => {
      return botBaseSymbol.toUpperCase() === baseSymbol;
    })?.id;
  }

  private parsePionexDate(value: string): Date | null {
    // Pionex exports UTC timestamps as "2026-01-02 09:49:28" in a
    // column labeled UTC+0; ISO strings are accepted as well
    const normalized = value.includes('T')
      ? value
      : `${value.replace(' ', 'T')}Z`;
    const date = new Date(normalized);

    return Number.isNaN(date.getTime()) ? null : date;
  }
}
