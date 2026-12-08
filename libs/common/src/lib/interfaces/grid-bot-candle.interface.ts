export interface GridBotCandle {
  close: number;
  high: number;
  low: number;
  open: number;

  // Unix timestamp in milliseconds (open time of the candle)
  time: number;
}
