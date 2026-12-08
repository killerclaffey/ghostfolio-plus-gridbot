import { GridBotCandle } from './interfaces';

/**
 * Pure math for grid trading bots, ported from the standalone
 * "Grid Bot Command Center" tracker. All derived values are computed
 * from the bot configuration and candles; nothing is stored.
 */

export function getGeometricGridLevels({
  gridCount,
  lowerPrice,
  upperPrice
}: {
  gridCount: number;
  lowerPrice: number;
  upperPrice: number;
}): number[] {
  if (gridCount < 1 || lowerPrice <= 0 || upperPrice <= lowerPrice) {
    return [];
  }

  const ratio = Math.pow(upperPrice / lowerPrice, 1 / gridCount);
  const levels: number[] = [];

  for (let i = 0; i <= gridCount; i++) {
    levels.push(lowerPrice * Math.pow(ratio, i));
  }

  return levels;
}

export function getGridStepPercent({
  gridCount,
  lowerPrice,
  upperPrice
}: {
  gridCount: number;
  lowerPrice: number;
  upperPrice: number;
}): number {
  if (gridCount < 1 || lowerPrice <= 0 || upperPrice <= lowerPrice) {
    return 0;
  }

  return (Math.pow(upperPrice / lowerPrice, 1 / gridCount) - 1) * 100;
}

export function getNetGridStepPercent({
  feePerSidePercent,
  gridCount,
  lowerPrice,
  upperPrice
}: {
  feePerSidePercent: number;
  gridCount: number;
  lowerPrice: number;
  upperPrice: number;
}): number {
  return (
    getGridStepPercent({ gridCount, lowerPrice, upperPrice }) -
    2 * feePerSidePercent
  );
}

export function getRangePositionPercent({
  currentPrice,
  lowerPrice,
  upperPrice
}: {
  currentPrice: number;
  lowerPrice: number;
  upperPrice: number;
}): number {
  if (upperPrice <= lowerPrice) {
    return 0;
  }

  return ((currentPrice - lowerPrice) / (upperPrice - lowerPrice)) * 100;
}

export function getDownBufferPercent({
  currentPrice,
  lowerPrice
}: {
  currentPrice: number;
  lowerPrice: number;
}): number {
  if (currentPrice <= 0) {
    return 0;
  }

  return ((currentPrice - lowerPrice) / currentPrice) * 100;
}

export function getDaysActive({
  now = new Date(),
  startedAt
}: {
  now?: Date;
  startedAt: Date;
}): number {
  return Math.max(0, (now.getTime() - startedAt.getTime()) / 86_400_000);
}

export interface GridBotSnapshotLike {
  cumulativeGridProfit: number;
  date: Date;
  totalArbitrages: number;
}

export interface GridBotSnapshotPeriodDeltas {
  deltaArbitrages: number | null;
  deltaDays: number | null;
  deltaGridProfit: number | null;
  periodArbitragesPerDay: number | null;
}

/**
 * Enriches snapshots with period deltas against the previous snapshot
 * of the same bot (the reference tracker's snapshot-log behavior).
 * The first snapshot has no predecessor, so its deltas stay null
 * instead of being zero-filled. Period velocity (arbitrages per day
 * of the period) is only defined for periods longer than zero days.
 */
export function getSnapshotsWithPeriodDeltas<T extends GridBotSnapshotLike>(
  snapshots: T[]
): (T & GridBotSnapshotPeriodDeltas)[] {
  const sorted = [...snapshots].sort((a, b) => {
    return a.date.getTime() - b.date.getTime();
  });

  return sorted.map((snapshot, index) => {
    const previous = index > 0 ? sorted[index - 1] : null;

    if (!previous) {
      return {
        ...snapshot,
        deltaArbitrages: null,
        deltaDays: null,
        deltaGridProfit: null,
        periodArbitragesPerDay: null
      };
    }

    const deltaArbitrages = snapshot.totalArbitrages - previous.totalArbitrages;
    const deltaDays =
      (snapshot.date.getTime() - previous.date.getTime()) / 86_400_000;
    const deltaGridProfit =
      snapshot.cumulativeGridProfit - previous.cumulativeGridProfit;

    return {
      ...snapshot,
      deltaArbitrages,
      deltaDays,
      deltaGridProfit,
      periodArbitragesPerDay: deltaDays > 0 ? deltaArbitrages / deltaDays : null
    };
  });
}

export function getPeriodChangePercent({
  endPrice,
  startPrice
}: {
  endPrice: number;
  startPrice: number;
}): number {
  if (startPrice === 0) {
    return 0;
  }

  return (endPrice / startPrice - 1) * 100;
}

/**
 * Exponential moving average, seeded with the first value
 * (same semantics as the reference tracker).
 */
export function calculateExponentialMovingAverage(
  values: number[],
  period: number
): number[] {
  if (values.length === 0 || period < 1) {
    return [];
  }

  const smoothingFactor = 2 / (period + 1);
  const result: number[] = [];
  let ema = values[0];

  for (let i = 0; i < values.length; i++) {
    ema =
      i === 0
        ? values[i]
        : values[i] * smoothingFactor + ema * (1 - smoothingFactor);

    result.push(ema);
  }

  return result;
}

/**
 * Relative strength index (Wilder's smoothing). Values before the
 * first full period are reported as the neutral value 50, matching
 * the reference tracker.
 */
export function calculateRelativeStrengthIndex(
  values: number[],
  period = 14
): number[] {
  const result = new Array(values.length).fill(50);

  if (values.length <= period) {
    return result;
  }

  let gains = 0;
  let losses = 0;

  for (let i = 1; i <= period; i++) {
    const change = values[i] - values[i - 1];

    if (change >= 0) {
      gains += change;
    } else {
      losses -= change;
    }
  }

  let averageGain = gains / period;
  let averageLoss = losses / period;

  result[period] =
    averageLoss === 0 ? 100 : 100 - 100 / (1 + averageGain / averageLoss);

  for (let i = period + 1; i < values.length; i++) {
    const change = values[i] - values[i - 1];

    averageGain = (averageGain * (period - 1) + Math.max(0, change)) / period;
    averageLoss = (averageLoss * (period - 1) + Math.max(0, -change)) / period;

    result[i] =
      averageLoss === 0 ? 100 : 100 - 100 / (1 + averageGain / averageLoss);
  }

  return result;
}

/**
 * Average true range: simple mean of the last `period` true ranges
 * (same semantics as the reference tracker).
 */
export function calculateAverageTrueRange(
  candles: GridBotCandle[],
  period = 14
): number {
  if (candles.length < 2) {
    return 0;
  }

  const trueRanges: number[] = [];

  for (let i = 1; i < candles.length; i++) {
    const candle = candles[i];
    const previousCandle = candles[i - 1];

    trueRanges.push(
      Math.max(
        candle.high - candle.low,
        Math.abs(candle.high - previousCandle.close),
        Math.abs(candle.low - previousCandle.close)
      )
    );
  }

  const slice = trueRanges.slice(-period);

  return slice.reduce((sum, value) => sum + value, 0) / slice.length;
}

/**
 * Bollinger Bands centered on the simple moving average of the
 * trailing window (partial windows at the start of the series).
 *
 * Note: the reference tracker centered the bands on an EMA while
 * labeling the center line "SMA"; this port uses a true SMA.
 */
export function calculateBollingerBands(
  values: number[],
  period = 20,
  standardDeviationMultiplier = 2
): { lower: number[]; middle: number[]; upper: number[] } {
  const lower: number[] = [];
  const middle: number[] = [];
  const upper: number[] = [];

  for (let i = 0; i < values.length; i++) {
    const slice = values.slice(Math.max(0, i - period + 1), i + 1);
    const mean = slice.reduce((sum, value) => sum + value, 0) / slice.length;
    const standardDeviation = Math.sqrt(
      slice.reduce((sum, value) => sum + (value - mean) ** 2, 0) / slice.length
    );

    middle.push(mean);
    upper.push(mean + standardDeviationMultiplier * standardDeviation);
    lower.push(mean - standardDeviationMultiplier * standardDeviation);
  }

  return { lower, middle, upper };
}
