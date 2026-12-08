import {
  calculateBollingerBands,
  calculateExponentialMovingAverage,
  calculateRelativeStrengthIndex,
  getGeometricGridLevels
} from '@ghostfolio/common/grid-bot-helper';
import { GridBotCandle } from '@ghostfolio/common/interfaces';

import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Input,
  OnChanges,
  OnDestroy,
  ViewChild
} from '@angular/core';
import {
  Chart,
  ChartDataset,
  Filler,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  TimeScale,
  Tooltip
} from 'chart.js';
import 'chartjs-adapter-date-fns';
import type { AnnotationOptions } from 'chartjs-plugin-annotation';

import { registerChartConfiguration } from '../chart';

/**
 * Price chart of a grid bot: close prices with EMA overlays, optional
 * Bollinger Bands, the geometric grid levels, hatched buy / sell zones
 * split at the current price and a dashed watch trigger line.
 *
 * Colorblind safety: buy vs. sell is never encoded by color alone.
 * The zones use opposite hatch directions and carry text labels, the
 * EMA lines use distinct dash patterns and every line is labeled.
 * The palette is the colorblind-safe Okabe-Ito palette.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'gf-grid-bot-chart',
  styleUrls: ['./grid-bot-chart.component.scss'],
  templateUrl: './grid-bot-chart.component.html'
})
export class GfGridBotChartComponent
  implements AfterViewInit, OnChanges, OnDestroy
{
  @Input() candles: GridBotCandle[] = [];
  @Input() gridCount = 20;
  @Input() lowerPrice: number;
  @Input() showBollinger = false;
  @Input() showEma20 = true;
  @Input() showEma50 = true;
  @Input() showGrids = true;
  @Input() showRsi = true;
  @Input() upperPrice: number;
  @Input() watchTriggerDown?: number | null;

  @ViewChild('priceChartCanvas')
  priceChartCanvas: ElementRef<HTMLCanvasElement>;

  @ViewChild('rsiChartCanvas') rsiChartCanvas: ElementRef<HTMLCanvasElement>;

  public priceChart?: Chart<'line'>;
  public rsiChart?: Chart<'line'>;

  private readonly COLOR_BUY_ZONE = 'rgba(0, 114, 178, 0.6)'; // blue
  private readonly COLOR_CURRENT_PRICE = '#d55e00'; // vermillion
  private readonly COLOR_EMA_20 = '#e69f00'; // orange
  private readonly COLOR_EMA_50 = '#cc79a7'; // reddish purple
  private readonly COLOR_GRID_LEVEL = 'rgba(120, 120, 120, 0.45)';
  private readonly COLOR_PRICE = '#0072b2'; // blue
  private readonly COLOR_SELL_ZONE = 'rgba(213, 94, 0, 0.6)'; // vermillion
  private readonly COLOR_WATCH = '#e69f00'; // orange

  public constructor() {
    Chart.register(
      Filler,
      LineController,
      LineElement,
      PointElement,
      LinearScale,
      TimeScale,
      Tooltip
    );

    registerChartConfiguration();
  }

  public get currentPrice(): number | undefined {
    return this.candles.at(-1)?.close;
  }

  public get priceChartAriaLabel(): string {
    if (!this.currentPrice) {
      return 'Price chart (no data)';
    }

    return (
      `Price chart: current price ${this.formatPrice(this.currentPrice)}, ` +
      `grid range ${this.formatPrice(this.lowerPrice)} to ${this.formatPrice(this.upperPrice)}, ` +
      `${this.candles.length} candles`
    );
  }

  public get rsiChartAriaLabel(): string {
    const rsi = calculateRelativeStrengthIndex(
      this.candles.map(({ close }) => close)
    ).at(-1);

    return `Relative strength index chart: current RSI ${rsi?.toFixed(0) ?? 'unknown'} of 100`;
  }

  public ngAfterViewInit() {
    this.initialize();
  }

  public ngOnChanges() {
    if (this.priceChartCanvas) {
      this.initialize();
    }
  }

  public ngOnDestroy() {
    this.priceChart?.destroy();
    this.rsiChart?.destroy();
  }

  private formatPrice(value: number): string {
    return `$${value.toFixed(value >= 1 ? 2 : 4)}`;
  }

  private getHatchPattern({
    color,
    direction
  }: {
    color: string;
    direction: 'down' | 'up';
  }): CanvasPattern | string {
    const patternCanvas = document.createElement('canvas');

    patternCanvas.height = 8;
    patternCanvas.width = 8;

    const context = patternCanvas.getContext('2d');

    if (!context) {
      return color;
    }

    context.strokeStyle = color;
    context.lineWidth = 1;
    context.beginPath();

    if (direction === 'up') {
      context.moveTo(0, 8);
      context.lineTo(8, 0);
    } else {
      context.moveTo(0, 0);
      context.lineTo(8, 8);
    }

    context.stroke();

    return context.createPattern(patternCanvas, 'repeat') ?? color;
  }

  private initialize() {
    this.priceChart?.destroy();
    this.rsiChart?.destroy();

    if (!this.priceChartCanvas || this.candles.length === 0) {
      return;
    }

    this.initializePriceChart();

    if (this.showRsi && this.rsiChartCanvas) {
      this.initializeRsiChart();
    }
  }

  private initializePriceChart() {
    const closes = this.candles.map(({ close }) => close);
    const currentPrice = this.currentPrice;
    const labels = this.candles.map(({ time }) => time);

    const datasets: ChartDataset<'line', number[]>[] = [
      {
        backgroundColor: this.COLOR_PRICE,
        borderColor: this.COLOR_PRICE,
        borderWidth: 2,
        data: closes,
        label: 'Price',
        pointRadius: 0,
        tension: 0.1
      }
    ];

    if (this.showEma20) {
      datasets.push({
        backgroundColor: this.COLOR_EMA_20,
        borderColor: this.COLOR_EMA_20,
        borderDash: [7, 4],
        borderWidth: 1.5,
        data: calculateExponentialMovingAverage(closes, 20),
        label: 'EMA 20 (dashed)',
        pointRadius: 0,
        tension: 0.1
      });
    }

    if (this.showEma50) {
      datasets.push({
        backgroundColor: this.COLOR_EMA_50,
        borderColor: this.COLOR_EMA_50,
        borderDash: [2, 3],
        borderWidth: 1.5,
        data: calculateExponentialMovingAverage(closes, 50),
        label: 'EMA 50 (dotted)',
        pointRadius: 0,
        tension: 0.1
      });
    }

    if (this.showBollinger) {
      const bollingerBands = calculateBollingerBands(closes, 20, 2);

      datasets.push(
        {
          backgroundColor: 'transparent',
          borderColor: this.COLOR_PRICE,
          borderDash: [1, 2],
          borderWidth: 1,
          data: bollingerBands.upper,
          label: 'Bollinger upper',
          pointRadius: 0,
          tension: 0.1
        },
        {
          backgroundColor: 'transparent',
          borderColor: this.COLOR_PRICE,
          borderDash: [1, 2],
          borderWidth: 1,
          data: bollingerBands.lower,
          label: 'Bollinger lower',
          pointRadius: 0,
          tension: 0.1
        }
      );
    }

    const annotations: { [key: string]: AnnotationOptions } = {};

    if (this.showGrids && currentPrice) {
      annotations['zoneBuy'] = {
        backgroundColor: this.getHatchPattern({
          color: this.COLOR_BUY_ZONE,
          direction: 'down'
        }),
        borderWidth: 0,
        label: {
          content: 'BUY ZONE (below price)',
          display: true,
          font: { size: 13, weight: 'bold' },
          position: { x: 'end', y: 'start' }
        },
        type: 'box',
        xMax: labels.at(-1),
        xMin: labels[0],
        yMax: currentPrice,
        yMin: this.lowerPrice
      };
      annotations['zoneSell'] = {
        backgroundColor: this.getHatchPattern({
          color: this.COLOR_SELL_ZONE,
          direction: 'up'
        }),
        borderWidth: 0,
        label: {
          content: 'SELL ZONE (above price)',
          display: true,
          font: { size: 13, weight: 'bold' },
          position: { x: 'start', y: 'start' }
        },
        type: 'box',
        xMax: labels.at(-1),
        xMin: labels[0],
        yMax: this.upperPrice,
        yMin: currentPrice
      };

      getGeometricGridLevels({
        gridCount: this.gridCount,
        lowerPrice: this.lowerPrice,
        upperPrice: this.upperPrice
      }).forEach((level, index) => {
        annotations[`gridLevel${index}`] = {
          borderColor: this.COLOR_GRID_LEVEL,
          borderWidth: 1,
          scaleID: 'y',
          type: 'line',
          value: level
        };
      });
    }

    annotations['lowerPrice'] = {
      borderColor: this.COLOR_PRICE,
      borderWidth: 2,
      label: {
        backgroundColor: this.COLOR_PRICE,
        content: `Lower ${this.formatPrice(this.lowerPrice)}`,
        display: true,
        font: { size: 13, weight: 'bold' },
        position: 'end'
      },
      scaleID: 'y',
      type: 'line',
      value: this.lowerPrice
    };
    annotations['upperPrice'] = {
      borderColor: this.COLOR_PRICE,
      borderWidth: 2,
      label: {
        backgroundColor: this.COLOR_PRICE,
        content: `Upper ${this.formatPrice(this.upperPrice)}`,
        display: true,
        font: { size: 13, weight: 'bold' },
        position: 'end'
      },
      scaleID: 'y',
      type: 'line',
      value: this.upperPrice
    };

    if (currentPrice) {
      annotations['currentPrice'] = {
        borderColor: this.COLOR_CURRENT_PRICE,
        borderWidth: 2,
        label: {
          backgroundColor: this.COLOR_CURRENT_PRICE,
          content: `Now ${this.formatPrice(currentPrice)}`,
          display: true,
          font: { size: 13, weight: 'bold' },
          position: 'start'
        },
        scaleID: 'y',
        type: 'line',
        value: currentPrice
      };
    }

    if (this.watchTriggerDown) {
      annotations['watchTriggerDown'] = {
        borderColor: this.COLOR_WATCH,
        borderDash: [6, 4],
        borderWidth: 2,
        label: {
          backgroundColor: this.COLOR_WATCH,
          color: '#000000',
          content: `WATCH ${this.formatPrice(this.watchTriggerDown)}`,
          display: true,
          font: { size: 13, weight: 'bold' },
          position: 'start'
        },
        scaleID: 'y',
        type: 'line',
        value: this.watchTriggerDown
      };
    }

    this.priceChart = new Chart<'line'>(this.priceChartCanvas.nativeElement, {
      data: {
        datasets,
        labels
      },
      options: {
        interaction: { intersect: false, mode: 'index' },
        maintainAspectRatio: false,
        plugins: {
          annotation: { annotations },
          // No color-keyed legend: every series is identified by its
          // labeled toggle (with dash pattern) and by direct labels on
          // the chart itself
          legend: { display: false },
          tooltip: { enabled: true }
        },
        scales: {
          x: {
            ticks: { font: { size: 13 }, maxTicksLimit: 6 },
            time: { tooltipFormat: 'MMM d, HH:mm', unit: 'day' },
            type: 'time'
          },
          y: {
            grace: '5%',
            position: 'right',
            ticks: { font: { size: 13 } }
          }
        }
      },
      type: 'line'
    });
  }

  private initializeRsiChart() {
    const rsi = calculateRelativeStrengthIndex(
      this.candles.map(({ close }) => close)
    );

    this.rsiChart = new Chart<'line'>(this.rsiChartCanvas.nativeElement, {
      data: {
        datasets: [
          {
            backgroundColor: this.COLOR_PRICE,
            borderColor: this.COLOR_PRICE,
            borderWidth: 1.5,
            data: rsi,
            label: 'RSI (14)',
            pointRadius: 0,
            tension: 0.1
          }
        ],
        labels: this.candles.map(({ time }) => time)
      },
      options: {
        interaction: { intersect: false, mode: 'index' },
        maintainAspectRatio: false,
        plugins: {
          annotation: {
            annotations: {
              overbought: {
                borderColor: this.COLOR_CURRENT_PRICE,
                borderDash: [6, 4],
                borderWidth: 1,
                label: {
                  backgroundColor: this.COLOR_CURRENT_PRICE,
                  content: '70 overbought',
                  display: true,
                  font: { size: 13 },
                  position: 'end'
                },
                scaleID: 'y',
                type: 'line',
                value: 70
              },
              oversold: {
                borderColor: this.COLOR_CURRENT_PRICE,
                borderDash: [6, 4],
                borderWidth: 1,
                label: {
                  backgroundColor: this.COLOR_CURRENT_PRICE,
                  content: '30 oversold',
                  display: true,
                  font: { size: 13 },
                  position: 'end'
                },
                scaleID: 'y',
                type: 'line',
                value: 30
              }
            }
          },
          legend: { display: false },
          tooltip: { enabled: true }
        },
        scales: {
          x: {
            ticks: { font: { size: 13 }, maxTicksLimit: 6 },
            time: { tooltipFormat: 'MMM d, HH:mm', unit: 'day' },
            type: 'time'
          },
          y: {
            max: 100,
            min: 0,
            position: 'right',
            ticks: { font: { size: 13 }, stepSize: 25 }
          }
        }
      },
      type: 'line'
    });
  }
}
