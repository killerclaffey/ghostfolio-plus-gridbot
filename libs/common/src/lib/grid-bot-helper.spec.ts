import {
  calculateAverageTrueRange,
  calculateBollingerBands,
  calculateExponentialMovingAverage,
  calculateRelativeStrengthIndex,
  getCarriedForwardSnapshotValues,
  getCombinedSnapshotSeries,
  getDaysActive,
  getDownBufferPercent,
  getGeometricGridLevels,
  getGridStepPercent,
  getMonthlyFeesByAsset,
  getMonthlyFillAggregates,
  getNetGridStepPercent,
  getPeriodChangePercent,
  getPeriodVelocitiesAtDates,
  getRangePositionPercent,
  getSnapshotsWithPeriodDeltas,
  getUnionSnapshotDates,
  getUtcMonthKey,
  GridBotFillLike,
  GridBotSnapshotSeriesLike
} from './grid-bot-helper';
import { GridBotCandle } from './interfaces';

// Synthetic SOL candle series (42 candles, 4h) following the reference
// tracker's Dec 1-7, 2026 fallback profile: start 72.47, low 56.54,
// end 59.33. Used as a fixture only; not real market data.
const SOL_CANDLES: GridBotCandle[] = [
  {
    time: 1796256000000,
    open: 72.47,
    high: 73.33964,
    low: 71.60036,
    close: 72.47
  },
  {
    time: 1796270400000,
    open: 72.47,
    high: 73.77469674853795,
    low: 71.60036,
    close: 72.89989797286358
  },
  {
    time: 1796284800000,
    open: 72.89989797286358,
    high: 73.77469674853795,
    low: 71.82100905727265,
    close: 72.6933290053367
  },
  {
    time: 1796299200000,
    open: 72.6933290053367,
    high: 73.56564895340074,
    low: 70.88972327034352,
    close: 71.75073205500357
  },
  {
    time: 1796313600000,
    open: 71.75073205500357,
    high: 72.61174083966361,
    low: 69.63132995630811,
    close: 70.47705461164789
  },
  {
    time: 1796328000000,
    open: 70.47705461164789,
    high: 71.32277926698767,
    low: 68.67232058658531,
    close: 69.50639735484344
  },
  {
    time: 1796342400000,
    open: 69.50639735484344,
    high: 70.34047412310157,
    low: 68.39799592667786,
    close: 69.22874081647558
  },
  {
    time: 1796356800000,
    open: 69.22874081647558,
    high: 70.33198849063211,
    low: 68.39799592667786,
    close: 69.49801234252185
  },
  {
    time: 1796371200000,
    open: 69.49801234252185,
    high: 70.58150922650624,
    low: 68.66403619441158,
    close: 69.74457433449233
  },
  {
    time: 1796385600000,
    open: 69.74457433449233,
    high: 70.58150922650624,
    low: 68.57475069343435,
    close: 69.40764240226149
  },
  {
    time: 1796400000000,
    open: 69.40764240226149,
    high: 70.24053411108862,
    low: 67.54032219485194,
    close: 68.36064999478941
  },
  {
    time: 1796414400000,
    open: 68.36064999478941,
    high: 69.18097779472689,
    low: 66.20368805956713,
    close: 67.00778143680884
  },
  {
    time: 1796428800000,
    open: 67.00778143680884,
    high: 67.81187481405055,
    low: 65.18694681262681,
    close: 65.97869110589758
  },
  {
    time: 1796443200000,
    open: 65.97869110589758,
    high: 66.77043539916835,
    low: 64.86465298680272,
    close: 65.6524827801647
  },
  {
    time: 1796457600000,
    open: 65.6524827801647,
    high: 66.66167482440908,
    low: 64.86465298680272,
    close: 65.8712201822224
  },
  {
    time: 1796472000000,
    open: 65.8712201822224,
    high: 66.8525147868452,
    low: 65.08076554003573,
    close: 66.05979722020277
  },
  {
    time: 1796486400000,
    open: 66.05979722020277,
    high: 66.8525147868452,
    low: 64.87352827294416,
    close: 65.6614658633038
  },
  {
    time: 1796500800000,
    open: 65.6614658633038,
    high: 66.44940345366345,
    low: 63.784719325906565,
    close: 64.55943251609976
  },
  {
    time: 1796515200000,
    open: 64.55943251609976,
    high: 65.33414570629296,
    low: 62.40748867134169,
    close: 63.16547436370616
  },
  {
    time: 1796529600000,
    open: 63.16547436370616,
    high: 63.92346005607063,
    low: 61.363215868310355,
    close: 62.10851808533437
  },
  {
    time: 1796544000000,
    open: 62.10851808533437,
    high: 62.85382030235838,
    low: 61.017756255968116,
    close: 61.75886260725518
  },
  {
    time: 1796558400000,
    open: 61.75886260725518,
    high: 62.691485276369384,
    low: 61.017756255968116,
    close: 61.94810798060216
  },
  {
    time: 1796572800000,
    open: 61.94810798060216,
    high: 62.841906248390885,
    low: 61.204730684834935,
    close: 62.09674530473408
  },
  {
    time: 1796587200000,
    open: 62.09674530473408,
    high: 62.841906248390885,
    low: 60.91301812734854,
    close: 61.652852355615934
  },
  {
    time: 1796601600000,
    open: 61.652852355615934,
    high: 62.392686583883325,
    low: 59.78378178385798,
    close: 60.50990059094938
  },
  {
    time: 1796616000000,
    open: 60.50990059094938,
    high: 61.236019398040774,
    low: 58.378437146806235,
    close: 59.08748699069457
  },
  {
    time: 1796630400000,
    open: 59.08748699069457,
    high: 59.79653683458291,
    low: 57.31772896489412,
    close: 58.01389571345559
  },
  {
    time: 1796644800000,
    open: 58.01389571345559,
    high: 58.710062462017056,
    low: 56.958912952986076,
    close: 57.65072161233409
  },
  {
    time: 1796659200000,
    open: 57.65072161233409,
    high: 58.513143676237625,
    low: 56.958912952986076,
    close: 57.81931193304113
  },
  {
    time: 1796673600000,
    open: 57.81931193304113,
    high: 58.63128301733387,
    low: 57.12548018984463,
    close: 57.93605041238525
  },
  {
    time: 1796688000000,
    open: 57.93605041238525,
    high: 58.63128301733387,
    low: 56.764654863020596,
    close: 57.45410411236902
  },
  {
    time: 1796702400000,
    open: 57.45410411236902,
    high: 58.14355336171745,
    low: 56.457409612445254,
    close: 57.143127138102486
  },
  {
    time: 1796716800000,
    open: 57.143127138102486,
    high: 57.82884466375972,
    low: 55.888850563196975,
    close: 56.56766251335726
  },
  {
    time: 1796731200000,
    open: 56.56766251335726,
    high: 57.24647446351755,
    low: 55.67889544869359,
    close: 56.3551573367344
  },
  {
    time: 1796745600000,
    open: 56.3551573367344,
    high: 57.54067877144384,
    low: 55.67889544869359,
    close: 56.858378232652015
  },
  {
    time: 1796760000000,
    open: 56.858378232652015,
    high: 58.583105938167165,
    low: 56.176077693860194,
    close: 57.88844460293198
  },
  {
    time: 1796774400000,
    open: 57.88844460293198,
    high: 59.56406293424986,
    low: 57.1937832676968,
    close: 58.857769697875355
  },
  {
    time: 1796788800000,
    open: 58.857769697875355,
    high: 59.935431368634795,
    low: 58.15147646150085,
    close: 59.22473455398695
  },
  {
    time: 1796803200000,
    open: 59.22473455398695,
    high: 59.935431368634795,
    low: 58.19673153440921,
    close: 58.90357442753969
  },
  {
    time: 1796817600000,
    open: 58.90357442753969,
    high: 59.610417320670166,
    low: 57.62933243666158,
    close: 58.32928384277488
  },
  {
    time: 1796832000000,
    open: 58.32928384277488,
    high: 59.02923524888818,
    low: 57.430880351343795,
    close: 58.12842140824271
  },
  {
    time: 1796846400000,
    open: 58.12842140824271,
    high: 59.3486820663022,
    low: 57.430880351343795,
    close: 59.33
  }
];

const SOL_CLOSES = SOL_CANDLES.map(({ close }) => close);

describe('grid-bot-helper', () => {
  describe('getGeometricGridLevels', () => {
    it('returns gridCount + 1 levels from lower to upper price', () => {
      const levels = getGeometricGridLevels({
        gridCount: 20,
        lowerPrice: 50,
        upperPrice: 80
      });

      expect(levels).toHaveLength(21);
      expect(levels[0]).toBeCloseTo(50, 10);
      expect(levels[20]).toBeCloseTo(80, 10);
    });

    it('spaces the levels geometrically (constant ratio)', () => {
      const levels = getGeometricGridLevels({
        gridCount: 20,
        lowerPrice: 50,
        upperPrice: 80
      });

      // Geometric midpoint of 50 and 80
      expect(levels[10]).toBeCloseTo(63.24555320336762, 10);
      expect(levels[1] / levels[0]).toBeCloseTo(levels[20] / levels[19], 12);
    });

    it('returns an empty array for an invalid configuration', () => {
      expect(
        getGeometricGridLevels({ gridCount: 0, lowerPrice: 50, upperPrice: 80 })
      ).toEqual([]);
      expect(
        getGeometricGridLevels({
          gridCount: 20,
          lowerPrice: 80,
          upperPrice: 50
        })
      ).toEqual([]);
    });
  });

  describe('getGridStepPercent / getNetGridStepPercent', () => {
    it('matches the reference values for the SOL bot (50 to 80, 20 grids)', () => {
      expect(
        getGridStepPercent({ gridCount: 20, lowerPrice: 50, upperPrice: 80 })
      ).toBeCloseTo(2.377848652379777, 10);
      expect(
        getNetGridStepPercent({
          feePerSidePercent: 0.1,
          gridCount: 20,
          lowerPrice: 50,
          upperPrice: 80
        })
      ).toBeCloseTo(2.177848652379777, 10);
    });

    it('matches the reference values for the ADA bot (0.105 to 0.155, 20 grids)', () => {
      expect(
        getGridStepPercent({
          gridCount: 20,
          lowerPrice: 0.105,
          upperPrice: 0.155
        })
      ).toBeCloseTo(1.9664078590183376, 10);
      expect(
        getNetGridStepPercent({
          feePerSidePercent: 0.1,
          gridCount: 20,
          lowerPrice: 0.105,
          upperPrice: 0.155
        })
      ).toBeCloseTo(1.7664078590183376, 10);
    });
  });

  describe('getRangePositionPercent / getDownBufferPercent', () => {
    it('matches the reference values at a price of 59.33 in a 50 to 80 range', () => {
      expect(
        getRangePositionPercent({
          currentPrice: 59.33,
          lowerPrice: 50,
          upperPrice: 80
        })
      ).toBeCloseTo(31.1, 10);
      expect(
        getDownBufferPercent({ currentPrice: 59.33, lowerPrice: 50 })
      ).toBeCloseTo(15.72560256194168, 10);
    });
  });

  describe('getDaysActive', () => {
    it('derives the days from startedAt instead of a stored number', () => {
      const startedAt = new Date('2026-11-13T00:00:00.000Z');
      const now = new Date('2026-12-07T18:00:00.000Z');

      expect(getDaysActive({ now, startedAt })).toBeCloseTo(24.75, 10);
    });

    it('never returns a negative value', () => {
      const startedAt = new Date('2027-01-01T00:00:00.000Z');
      const now = new Date('2026-12-07T00:00:00.000Z');

      expect(getDaysActive({ now, startedAt })).toBe(0);
    });
  });

  describe('getPeriodChangePercent', () => {
    it('matches the reference 7-day change of the SOL fixture', () => {
      expect(
        getPeriodChangePercent({
          endPrice: SOL_CLOSES[SOL_CLOSES.length - 1],
          startPrice: SOL_CLOSES[0]
        })
      ).toBeCloseTo(-18.13164067890162, 8);
    });
  });

  describe('calculateExponentialMovingAverage', () => {
    it('is seeded with the first value', () => {
      expect(calculateExponentialMovingAverage([10, 20, 30], 20)[0]).toBe(10);
    });

    it('matches the reference values for the SOL fixture', () => {
      expect(
        calculateExponentialMovingAverage(SOL_CLOSES, 20).at(-1)
      ).toBeCloseTo(59.40658725441917, 8);
      expect(
        calculateExponentialMovingAverage(SOL_CLOSES, 50).at(-1)
      ).toBeCloseTo(63.19233879284409, 8);
    });

    it('returns an empty array for an empty series', () => {
      expect(calculateExponentialMovingAverage([], 20)).toEqual([]);
    });
  });

  describe('calculateRelativeStrengthIndex', () => {
    it('reports the neutral value 50 before the first full period', () => {
      const rsi = calculateRelativeStrengthIndex(SOL_CLOSES, 14);

      expect(rsi[0]).toBe(50);
      expect(rsi[13]).toBe(50);
      expect(rsi[14]).toBeCloseTo(13.043298910591375, 8);
    });

    it('matches the reference value for the SOL fixture', () => {
      expect(calculateRelativeStrengthIndex(SOL_CLOSES, 14).at(-1)).toBeCloseTo(
        41.51084344396326,
        8
      );
    });

    it('returns 100 for a series that only goes up', () => {
      const values = Array.from({ length: 30 }, (_, i) => i + 1);

      expect(calculateRelativeStrengthIndex(values, 14).at(-1)).toBe(100);
    });
  });

  describe('calculateAverageTrueRange', () => {
    it('matches the reference value for the SOL fixture', () => {
      expect(calculateAverageTrueRange(SOL_CANDLES, 14)).toBeCloseTo(
        1.8413832886567256,
        8
      );
    });

    it('returns 0 for fewer than two candles', () => {
      expect(calculateAverageTrueRange([], 14)).toBe(0);
      expect(calculateAverageTrueRange([SOL_CANDLES[0]], 14)).toBe(0);
    });
  });

  describe('calculateBollingerBands', () => {
    it('centers the bands on the simple moving average', () => {
      const { lower, middle, upper } = calculateBollingerBands(
        SOL_CLOSES,
        20,
        2
      );

      expect(middle.at(-1)).toBeCloseTo(58.49038113898884, 8);
      expect(upper.at(-1)).toBeCloseTo(61.490695153286325, 8);
      expect(lower.at(-1)).toBeCloseTo(55.49006712469135, 8);
    });

    it('differs from the EMA-centered bands of the reference implementation', () => {
      const { middle } = calculateBollingerBands(SOL_CLOSES, 20, 2);
      const emaCenter = calculateExponentialMovingAverage(SOL_CLOSES, 20).at(
        -1
      );

      expect(middle.at(-1)).not.toBeCloseTo(emaCenter, 4);
    });
  });

  describe('getSnapshotsWithPeriodDeltas', () => {
    const snapshot = ({
      cumulativeGridProfit,
      date,
      totalArbitrages
    }: {
      cumulativeGridProfit: number;
      date: string;
      totalArbitrages: number;
    }) => {
      return {
        cumulativeGridProfit,
        date: new Date(date),
        totalArbitrages
      };
    };

    it('leaves the deltas of the first snapshot null instead of zero-filling them', () => {
      const [first] = getSnapshotsWithPeriodDeltas([
        snapshot({
          cumulativeGridProfit: 100,
          date: '2026-11-01T00:00:00.000Z',
          totalArbitrages: 50
        })
      ]);

      expect(first.deltaArbitrages).toBeNull();
      expect(first.deltaDays).toBeNull();
      expect(first.deltaGridProfit).toBeNull();
      expect(first.periodArbitragesPerDay).toBeNull();
    });

    it('computes deltas and period velocity against the prior snapshot', () => {
      const [, second] = getSnapshotsWithPeriodDeltas([
        snapshot({
          cumulativeGridProfit: 100,
          date: '2026-11-01T00:00:00.000Z',
          totalArbitrages: 50
        }),
        snapshot({
          cumulativeGridProfit: 145.5,
          date: '2026-12-01T00:00:00.000Z',
          totalArbitrages: 110
        })
      ]);

      expect(second.deltaDays).toBe(30);
      expect(second.deltaArbitrages).toBe(60);
      expect(second.deltaGridProfit).toBeCloseTo(45.5);
      expect(second.periodArbitragesPerDay).toBe(2);
    });

    it('sorts out-of-order snapshots by date before computing deltas', () => {
      const result = getSnapshotsWithPeriodDeltas([
        snapshot({
          cumulativeGridProfit: 145.5,
          date: '2026-12-01T00:00:00.000Z',
          totalArbitrages: 110
        }),
        snapshot({
          cumulativeGridProfit: 100,
          date: '2026-11-01T00:00:00.000Z',
          totalArbitrages: 50
        })
      ]);

      expect(result[0].totalArbitrages).toBe(50);
      expect(result[1].deltaArbitrages).toBe(60);
    });

    it('reports no period velocity for a zero-day period', () => {
      const [, second] = getSnapshotsWithPeriodDeltas([
        snapshot({
          cumulativeGridProfit: 100,
          date: '2026-11-01T00:00:00.000Z',
          totalArbitrages: 50
        }),
        snapshot({
          cumulativeGridProfit: 101,
          date: '2026-11-01T00:00:00.000Z',
          totalArbitrages: 55
        })
      ]);

      expect(second.deltaDays).toBe(0);
      expect(second.periodArbitragesPerDay).toBeNull();
    });

    it('keeps negative deltas when a check-in corrects the counters downwards', () => {
      const [, second] = getSnapshotsWithPeriodDeltas([
        snapshot({
          cumulativeGridProfit: 100,
          date: '2026-11-01T00:00:00.000Z',
          totalArbitrages: 50
        }),
        snapshot({
          cumulativeGridProfit: 90,
          date: '2026-11-11T00:00:00.000Z',
          totalArbitrages: 45
        })
      ]);

      expect(second.deltaArbitrages).toBe(-5);
      expect(second.deltaGridProfit).toBe(-10);
      expect(second.periodArbitragesPerDay).toBe(-0.5);
    });
  });

  describe('getUtcMonthKey', () => {
    it('buckets by UTC month, including near month boundaries', () => {
      expect(getUtcMonthKey(new Date('2026-01-01T00:30:00.000Z'))).toBe(
        '2026-01'
      );
      expect(getUtcMonthKey(new Date('2026-01-31T23:59:59.000Z'))).toBe(
        '2026-01'
      );
      expect(getUtcMonthKey(new Date('2026-02-01T00:00:00.000Z'))).toBe(
        '2026-02'
      );
      expect(getUtcMonthKey(new Date('2026-12-31T23:59:59.000Z'))).toBe(
        '2026-12'
      );
    });
  });

  describe('getMonthlyFillAggregates', () => {
    const fill = ({
      fee = 0.1,
      feeAsset = 'USDT',
      tradedAt
    }: {
      fee?: number;
      feeAsset?: string | null;
      tradedAt: string;
    }): GridBotFillLike => {
      return { fee, feeAsset, tradedAt: new Date(tradedAt) };
    };

    it('returns an empty array when there are no fills', () => {
      expect(getMonthlyFillAggregates([])).toEqual([]);
    });

    it('counts fills per UTC month and sorts months ascending', () => {
      const aggregates = getMonthlyFillAggregates([
        fill({ tradedAt: '2026-03-02T10:00:00.000Z' }),
        fill({ tradedAt: '2026-01-15T10:00:00.000Z' }),
        fill({ tradedAt: '2026-01-20T10:00:00.000Z' }),
        fill({ tradedAt: '2026-01-31T23:30:00.000Z' })
      ]);

      expect(aggregates.map(({ fills, month }) => [month, fills])).toEqual([
        ['2026-01', 3],
        ['2026-03', 1]
      ]);
    });

    it('does not invent months without fills', () => {
      const aggregates = getMonthlyFillAggregates([
        fill({ tradedAt: '2026-01-15T10:00:00.000Z' }),
        fill({ tradedAt: '2026-04-15T10:00:00.000Z' })
      ]);

      expect(aggregates.map(({ month }) => month)).toEqual([
        '2026-01',
        '2026-04'
      ]);
    });

    it('groups fees by asset and never sums across assets', () => {
      const aggregates = getMonthlyFillAggregates([
        fill({ fee: 1.5, feeAsset: 'USDT', tradedAt: '2026-01-05T00:00:00.000Z' }),
        fill({ fee: 2.5, feeAsset: 'USDT', tradedAt: '2026-01-06T00:00:00.000Z' }),
        fill({ fee: 0.25, feeAsset: 'SOL', tradedAt: '2026-01-06T00:00:00.000Z' }),
        fill({ fee: 3, feeAsset: null, tradedAt: '2026-01-07T00:00:00.000Z' })
      ]);

      expect(aggregates).toEqual([
        {
          fees: [
            { feeAsset: null, totalFees: 3 },
            { feeAsset: 'SOL', totalFees: 0.25 },
            { feeAsset: 'USDT', totalFees: 4 }
          ],
          fills: 4,
          month: '2026-01'
        }
      ]);
    });
  });

  describe('getMonthlyFeesByAsset', () => {
    it('aligns per-asset fees over the union of months with null gaps', () => {
      const result = getMonthlyFeesByAsset([
        getMonthlyFillAggregates([
          { fee: 1, feeAsset: 'USDT', tradedAt: new Date('2026-01-05T00:00:00.000Z') },
          { fee: 2, feeAsset: 'USDT', tradedAt: new Date('2026-03-05T00:00:00.000Z') },
          { fee: 0.5, feeAsset: 'SOL', tradedAt: new Date('2026-03-05T00:00:00.000Z') }
        ]),
        getMonthlyFillAggregates([
          { fee: 4, feeAsset: 'USDT', tradedAt: new Date('2026-02-05T00:00:00.000Z') }
        ])
      ]);

      expect(result).toEqual([
        {
          feeAsset: 'SOL',
          months: ['2026-01', '2026-02', '2026-03'],
          totalFees: [null, null, 0.5]
        },
        {
          feeAsset: 'USDT',
          months: ['2026-01', '2026-02', '2026-03'],
          totalFees: [1, 4, 2]
        }
      ]);
    });

    it('returns an empty array when no group has fills', () => {
      expect(getMonthlyFeesByAsset([[], []])).toEqual([]);
    });
  });

  describe('snapshot series alignment', () => {
    const seriesSnapshot = ({
      cumulativeGridProfit,
      date,
      equityValue = null,
      truePnl = null
    }: {
      cumulativeGridProfit: number;
      date: string;
      equityValue?: number | null;
      truePnl?: number | null;
    }): GridBotSnapshotSeriesLike => {
      return {
        cumulativeGridProfit,
        date: new Date(date),
        equityValue,
        truePnl
      };
    };

    const botA = [
      seriesSnapshot({
        cumulativeGridProfit: 10,
        date: '2026-01-01T00:00:00.000Z',
        equityValue: 1000,
        truePnl: -100
      }),
      seriesSnapshot({
        cumulativeGridProfit: 25,
        date: '2026-03-01T00:00:00.000Z',
        equityValue: 1100,
        truePnl: -60
      })
    ];

    const botB = [
      seriesSnapshot({
        cumulativeGridProfit: 5,
        date: '2026-02-01T00:00:00.000Z'
      }),
      seriesSnapshot({
        cumulativeGridProfit: 9,
        date: '2026-03-01T00:00:00.000Z',
        equityValue: 500,
        truePnl: 20
      })
    ];

    it('computes the union of snapshot dates across bots', () => {
      expect(
        getUnionSnapshotDates([botA, botB]).map((date) => {
          return date.toISOString();
        })
      ).toEqual([
        '2026-01-01T00:00:00.000Z',
        '2026-02-01T00:00:00.000Z',
        '2026-03-01T00:00:00.000Z'
      ]);
    });

    it('carries the last reported value forward and starts with null', () => {
      const dates = getUnionSnapshotDates([botA, botB]);

      expect(
        getCarriedForwardSnapshotValues({
          dates,
          select: ({ cumulativeGridProfit }) => cumulativeGridProfit,
          snapshots: botB
        })
      ).toEqual([null, 5, 9]);

      // Bot B reports equity only in March: January and February
      // stay null instead of showing a fabricated zero
      expect(
        getCarriedForwardSnapshotValues({
          dates,
          select: ({ equityValue }) => equityValue,
          snapshots: botB
        })
      ).toEqual([null, null, 500]);
    });

    it('combines cumulative profit with carry-forward per bot', () => {
      const combined = getCombinedSnapshotSeries([botA, botB]);

      expect(
        combined.map(({ cumulativeGridProfit, date }) => {
          return [date.toISOString(), cumulativeGridProfit];
        })
      ).toEqual([
        ['2026-01-01T00:00:00.000Z', 10],
        ['2026-02-01T00:00:00.000Z', 15],
        ['2026-03-01T00:00:00.000Z', 34]
      ]);
    });

    it('keeps combined equity and true PnL null until a bot reports them', () => {
      const combined = getCombinedSnapshotSeries([botA, botB]);

      expect(combined.map(({ equityValue }) => equityValue)).toEqual([
        1000, 1000, 1600
      ]);
      expect(combined.map(({ truePnl }) => truePnl)).toEqual([
        -100, -100, -40
      ]);

      const withoutEquity = getCombinedSnapshotSeries([
        [seriesSnapshot({ cumulativeGridProfit: 3, date: '2026-01-01T00:00:00.000Z' })]
      ]);

      expect(withoutEquity[0].equityValue).toBeNull();
      expect(withoutEquity[0].truePnl).toBeNull();
      expect(withoutEquity[0].cumulativeGridProfit).toBe(3);
    });

    it('aligns period velocities to the bot’s own check-in dates only', () => {
      const dates = getUnionSnapshotDates([botA, botB]);

      expect(
        getPeriodVelocitiesAtDates({
          dates,
          snapshots: [
            { date: new Date('2026-01-01T00:00:00.000Z'), periodArbitragesPerDay: null },
            { date: new Date('2026-03-01T00:00:00.000Z'), periodArbitragesPerDay: 2.5 }
          ]
        })
      ).toEqual([null, null, 2.5]);
    });
  });
});
