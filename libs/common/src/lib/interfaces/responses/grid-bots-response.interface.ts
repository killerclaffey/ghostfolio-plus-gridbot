import type {
  GridBot,
  GridBotSnapshot,
  GridBotTradeFill
} from '@ghostfolio/prisma/browser';

import { GridBotCandle } from '../grid-bot-candle.interface';

export interface GridBotItem extends GridBot {
  daysActive: number;
  latestSnapshot: GridBotSnapshot | null;
}

export interface GridBotsResponse {
  gridBots: GridBotItem[];
}

export interface GridBotCandlesResponse {
  candles: GridBotCandle[];
}

export interface GridBotSummaryItem {
  cumulativeGridProfit: number | null;
  daysActive: number;
  fillsCount: number;
  gridBotId: string;
  latestSnapshotDate: Date | null;
  lifetimeArbitragesPerDay: number | null;
  name: string;
  netStepPercent: number;
  pair: string;
  totalArbitrages: number | null;
}

export interface GridBotsSummaryResponse {
  bots: GridBotSummaryItem[];
  combinedGridProfit: number | null;
  feesByAsset: GridBotFeeTotal[];
  totalArbitrages: number | null;
  totalCashInvested: number;
  totalFeesPaid: number;
  totalFills: number;
  totalProfitReleased: number;
  totalReinvestedProfit: number;
}

export interface GridBotFeeTotal {
  feeAsset: string | null;
  totalFees: number;
}

export interface GridBotSnapshotWithDeltas extends GridBotSnapshot {
  deltaArbitrages: number | null;
  deltaDays: number | null;
  deltaGridProfit: number | null;
  periodArbitragesPerDay: number | null;
}

export interface GridBotSnapshotsResponse {
  snapshots: GridBotSnapshotWithDeltas[];
}

export interface GridBotFillsResponse {
  fills: GridBotTradeFill[];
  total: number;
}

export interface GridBotMonthlyFeeTotal {
  feeAsset: string | null;
  totalFees: number;
}

export interface GridBotMonthlyFillAggregate {
  fees: GridBotMonthlyFeeTotal[];
  fills: number;
  month: string;
}

export interface GridBotTrendsBot {
  gridBotId: string | null;
  monthlyFills: GridBotMonthlyFillAggregate[];
  name: string;
  pair: string | null;
  snapshots: GridBotSnapshotWithDeltas[];
}

export interface GridBotsTrendsResponse {
  bots: GridBotTrendsBot[];
}

export interface PionexImportFileInfo {
  aggregated: boolean;
  fileName: string;
  format: 'raw' | 'rollup' | 'unknown';
  rowsSeen: number;
  used: boolean;
}

export interface PionexImportSkipped {
  count: number;
  reason: string;
}

export interface PionexImportResponse {
  aggregated: boolean;
  dateRange: {
    from: Date | null;
    to: Date | null;
  };
  duplicates: number;
  feesByAsset: GridBotFeeTotal[];
  files: PionexImportFileInfo[];
  imported: number;
  nonBotSymbols: string[];
  rowsSeen: number;
  skipped: PionexImportSkipped[];
  totalFills: number;
  unassignedSymbols: string[];
  unseenValues: string[];
}

export interface GridBotJsonImportResponse {
  botsCreated: number;
  botsUpdated: number;
  fillsAdded: number;
  fillsDuplicates: number;
  snapshotsAdded: number;
  snapshotsUpdated: number;
  warnings: string[];
}
