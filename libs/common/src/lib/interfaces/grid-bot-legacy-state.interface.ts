/**
 * The state shape of the standalone "Grid Bot Command Center" tracker
 * (localStorage key `gridBotCommandCenter_v3`), used as the import and
 * export format for migrating data between the standalone tool and
 * Ghostfolio. Per-bot check-in values live in combined rows whose keys
 * are derived from the bot symbol (`solTx` / `solProfit` for SOL).
 */
export interface GridBotLegacyBotConfig {
  currentPrice?: number;
  daysActive?: number;
  grossStepPct?: number;
  grids?: number;
  lower?: number;
  netStepPct?: number;
  pair?: string;
  spacing?: string;
  status?: string;
  upper?: number;
  watchTriggerDown?: number;
}

export interface GridBotLegacyCheckIn {
  date: string;
  notes?: string;
  [key: string]: number | string | undefined;
}

export interface GridBotLegacyTrade {
  fee?: number;
  feeAsset?: string;
  pair: string;
  price: number | string;
  qty: number | string;
  side: string;
  time: string;
  total?: number | string;
}

export interface GridBotLegacyState {
  bots?: { [symbol: string]: GridBotLegacyBotConfig };
  checkIns?: GridBotLegacyCheckIn[];
  feePerSidePct?: number;
  feeRoundTripPct?: number;
  pionexTrades?: GridBotLegacyTrade[];
  reviewDate?: string;
}
