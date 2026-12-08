import type { GridBot, GridBotSnapshot } from '@ghostfolio/prisma/browser';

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
  totalArbitrages: number | null;
  totalCashInvested: number;
  totalFeesPaid: number;
  totalFills: number;
  totalProfitReleased: number;
  totalReinvestedProfit: number;
}
