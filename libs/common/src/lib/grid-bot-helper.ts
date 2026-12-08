import { GridBotCandle, GridBotMonthlyFillAggregate } from './interfaces';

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

export interface GridBotFillLike {
  fee: number;
  feeAsset: string | null;
  tradedAt: Date;
}

/**
 * Month bucket key in UTC ("2026-03"). Bucketing is always UTC so a
 * fill near midnight never lands in different months depending on the
 * viewer's time zone.
 */
export function getUtcMonthKey(date: Date): string {
  const month = `${date.getUTCMonth() + 1}`.padStart(2, '0');

  return `${date.getUTCFullYear()}-${month}`;
}

/**
 * Aggregates fills into per-month buckets (UTC). Only months that
 * actually contain fills are returned — no zero-filled months are
 * invented, neither inside nor beyond the data range. Fees are
 * grouped by fee asset and are never summed across assets, because
 * fees paid in different currencies are not comparable numbers.
 */
export function getMonthlyFillAggregates(
  fills: GridBotFillLike[]
): GridBotMonthlyFillAggregate[] {
  const aggregatesByMonth = new Map<
    string,
    { feesByAsset: Map<string | null, number>; fills: number }
  >();

  for (const fill of fills) {
    const month = getUtcMonthKey(fill.tradedAt);
    const aggregate = aggregatesByMonth.get(month) ?? {
      feesByAsset: new Map<string | null, number>(),
      fills: 0
    };

    aggregate.fills += 1;
    aggregate.feesByAsset.set(
      fill.feeAsset,
      (aggregate.feesByAsset.get(fill.feeAsset) ?? 0) + fill.fee
    );
    aggregatesByMonth.set(month, aggregate);
  }

  return [...aggregatesByMonth.entries()]
    .sort(([monthA], [monthB]) => {
      return monthA.localeCompare(monthB);
    })
    .map(([month, { feesByAsset, fills: fillCount }]) => {
      return {
        fees: [...feesByAsset.entries()]
          .map(([feeAsset, totalFees]) => {
            return { feeAsset, totalFees };
          })
          .sort((a, b) => {
            return `${a.feeAsset ?? ''}`.localeCompare(`${b.feeAsset ?? ''}`);
          }),
        fills: fillCount,
        month
      };
    });
}

export interface GridBotMonthlyFeesByAsset {
  feeAsset: string | null;
  months: string[];
  totalFees: (number | null)[];
}

/**
 * Aligns monthly fee totals of several bots (or fill groups) per fee
 * asset over the union of all months present in the data. Months in
 * which an asset has no fees stay null (a gap in the chart) instead
 * of being zero-filled; totals of different assets are kept in
 * separate series and never summed.
 */
export function getMonthlyFeesByAsset(
  aggregatesByGroup: GridBotMonthlyFillAggregate[][]
): GridBotMonthlyFeesByAsset[] {
  const months = [
    ...new Set(
      aggregatesByGroup.flatMap((aggregates) => {
        return aggregates.map(({ month }) => {
          return month;
        });
      })
    )
  ].sort();

  const totalsByAsset = new Map<string | null, Map<string, number>>();

  for (const aggregates of aggregatesByGroup) {
    for (const { fees, month } of aggregates) {
      for (const { feeAsset, totalFees } of fees) {
        const totalsByMonth = totalsByAsset.get(feeAsset) ?? new Map();

        totalsByMonth.set(month, (totalsByMonth.get(month) ?? 0) + totalFees);
        totalsByAsset.set(feeAsset, totalsByMonth);
      }
    }
  }

  return [...totalsByAsset.entries()]
    .sort(([assetA], [assetB]) => {
      return `${assetA ?? ''}`.localeCompare(`${assetB ?? ''}`);
    })
    .map(([feeAsset, totalsByMonth]) => {
      return {
        feeAsset,
        months,
        totalFees: months.map((month) => {
          return totalsByMonth.get(month) ?? null;
        })
      };
    });
}

export interface GridBotSnapshotSeriesLike {
  cumulativeGridProfit: number;
  date: Date;
  equityValue: number | null;
  truePnl: number | null;
}

export interface GridBotCombinedSnapshotPoint {
  cumulativeGridProfit: number;
  date: Date;
  equityValue: number | null;
  truePnl: number | null;
}

/**
 * Builds the combined (all bots) snapshot series at the union of all
 * snapshot dates. Cumulative values are carried forward from each
 * bot's latest snapshot at or before the date: a cumulative figure
 * does not change between check-ins, so the last reported value is
 * the value on every later date until a newer check-in replaces it.
 * A bot only contributes after its first snapshot. Equity and true
 * PnL use each bot's last reported (non-null) value at or before the
 * date and are summed over the bots that have reported them; while
 * no bot has reported them, the combined value stays null (the
 * chart shows an honest empty state) instead of a fabricated zero.
 */
export function getCombinedSnapshotSeries(
  snapshotsByBot: GridBotSnapshotSeriesLike[][]
): GridBotCombinedSnapshotPoint[] {
  const sortedByBot = snapshotsByBot.map((snapshots) => {
    return [...snapshots].sort((a, b) => {
      return a.date.getTime() - b.date.getTime();
    });
  });

  const dates = getUnionSnapshotDates(sortedByBot);

  return dates.map((date) => {
    const time = date.getTime();
    let cumulativeGridProfit = 0;
    let equityValue: number | null = null;
    let truePnl: number | null = null;

    for (const snapshots of sortedByBot) {
      let latestEquityValue: number | null = null;
      let latestSnapshot: GridBotSnapshotSeriesLike | null = null;
      let latestTruePnl: number | null = null;

      for (const snapshot of snapshots) {
        if (snapshot.date.getTime() > time) {
          break;
        }

        latestSnapshot = snapshot;

        if (snapshot.equityValue !== null) {
          latestEquityValue = snapshot.equityValue;
        }

        if (snapshot.truePnl !== null) {
          latestTruePnl = snapshot.truePnl;
        }
      }

      if (!latestSnapshot) {
        continue;
      }

      cumulativeGridProfit += latestSnapshot.cumulativeGridProfit;

      if (latestEquityValue !== null) {
        equityValue = (equityValue ?? 0) + latestEquityValue;
      }

      if (latestTruePnl !== null) {
        truePnl = (truePnl ?? 0) + latestTruePnl;
      }
    }

    return {
      cumulativeGridProfit,
      date,
      equityValue,
      truePnl
    };
  });
}

/**
 * The sorted union of all snapshot dates across bots — the shared
 * x-axis the per-bot and combined snapshot series are aligned to.
 */
export function getUnionSnapshotDates(
  snapshotsByBot: { date: Date }[][]
): Date[] {
  const times = [
    ...new Set(
      snapshotsByBot.flatMap((snapshots) => {
        return snapshots.map(({ date }) => {
          return date.getTime();
        });
      })
    )
  ].sort((a, b) => {
    return a - b;
  });

  return times.map((time) => {
    return new Date(time);
  });
}

/**
 * Aligns one bot's snapshot metric to shared dates using the last
 * reported value: at each date, the value of the bot's most recent
 * snapshot at or before that date whose selected metric is not null.
 * Dates before the first reported value stay null — the series
 * starts at the first check-in that reports the metric instead of
 * starting at a fabricated zero.
 */
export function getCarriedForwardSnapshotValues({
  dates,
  select,
  snapshots
}: {
  dates: Date[];
  select: (snapshot: GridBotSnapshotSeriesLike) => number | null;
  snapshots: GridBotSnapshotSeriesLike[];
}): (number | null)[] {
  const sorted = [...snapshots].sort((a, b) => {
    return a.date.getTime() - b.date.getTime();
  });

  return dates.map((date) => {
    const time = date.getTime();
    let value: number | null = null;

    for (const snapshot of sorted) {
      if (snapshot.date.getTime() > time) {
        break;
      }

      const selected = select(snapshot);

      if (selected !== null) {
        value = selected;
      }
    }

    return value;
  });
}

export interface GridBotPeriodVelocityLike {
  date: Date;
  periodArbitragesPerDay: number | null;
}

/**
 * Aligns period velocities to shared dates. Unlike cumulative
 * metrics, a period velocity is only defined at the bot's own
 * check-in dates (it describes the period ending at that check-in),
 * so every other date stays null; the chart connects the bot's own
 * points across the gaps.
 */
export function getPeriodVelocitiesAtDates({
  dates,
  snapshots
}: {
  dates: Date[];
  snapshots: GridBotPeriodVelocityLike[];
}): (number | null)[] {
  const velocityByTime = new Map(
    snapshots.map(({ date, periodArbitragesPerDay }) => {
      return [date.getTime(), periodArbitragesPerDay];
    })
  );

  return dates.map((date) => {
    return velocityByTime.get(date.getTime()) ?? null;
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
