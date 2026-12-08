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
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  ChartDataset,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  TimeScale,
  Tooltip
} from 'chart.js';
import 'chartjs-adapter-date-fns';

import { registerChartConfiguration } from '../chart';

export interface GridBotTrendsChartSeries {
  borderDash?: number[];
  borderWidth?: number;
  color: string;
  data: (number | null)[];
  hatchDirection?: 'down' | 'up';
  label: string;
}

/**
 * Multi-series chart for the grid bot longitudinal trends (cumulative
 * profit, period velocity, equity & true PnL, monthly fills and
 * fees). One series per bot (plus a combined series where it makes
 * sense), rendered with Chart.js.
 *
 * Colorblind safety: series are never identified by color alone.
 * Every series has a distinct dash pattern (lines) or hatch
 * direction (bars) and a text label; the page renders labeled legend
 * chips with dash / pattern swatches next to the chart, and tooltips
 * repeat the series label. The palette is the colorblind-safe
 * Okabe-Ito palette, shared with the grid bot price chart.
 *
 * A dedicated component is used instead of GfLineChartComponent
 * because the trends need an arbitrary number of series aligned to
 * per-bot snapshot dates with per-series dash patterns, while
 * GfLineChartComponent supports a single series plus one
 * index-aligned benchmark series without dash styling.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'gf-grid-bot-trends-chart',
  styleUrls: ['./grid-bot-trends-chart.component.scss'],
  templateUrl: './grid-bot-trends-chart.component.html'
})
export class GfGridBotTrendsChartComponent
  implements AfterViewInit, OnChanges, OnDestroy
{
  @Input() ariaLabel = 'Grid bot trend chart';
  @Input() chartType: 'bar' | 'line' = 'line';
  @Input() labels: string[] = [];
  @Input() series: GridBotTrendsChartSeries[] = [];
  @Input() spanGaps = false;
  @Input() valuePrefix = '';
  @Input() xAxisType: 'category' | 'time' = 'time';

  @ViewChild('chartCanvas') chartCanvas: ElementRef<HTMLCanvasElement>;

  public chart?: Chart<'bar' | 'line'>;

  public constructor() {
    Chart.register(
      BarController,
      BarElement,
      CategoryScale,
      LineController,
      LineElement,
      LinearScale,
      PointElement,
      TimeScale,
      Tooltip
    );

    registerChartConfiguration();
  }

  public ngAfterViewInit() {
    this.initialize();
  }

  public ngOnChanges() {
    if (this.chartCanvas) {
      this.initialize();
    }
  }

  public ngOnDestroy() {
    this.chart?.destroy();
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
    context.lineWidth = 2;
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
    this.chart?.destroy();

    if (!this.chartCanvas || this.series.length === 0) {
      return;
    }

    const datasets: ChartDataset<'bar' | 'line', (number | null)[]>[] =
      this.series.map((seriesItem) => {
        if (this.chartType === 'bar') {
          return {
            backgroundColor: this.getHatchPattern({
              color: seriesItem.color,
              direction: seriesItem.hatchDirection ?? 'down'
            }),
            borderColor: seriesItem.color,
            borderWidth: 1.5,
            data: seriesItem.data,
            label: seriesItem.label
          } as ChartDataset<'bar', (number | null)[]>;
        }

        return {
          backgroundColor: seriesItem.color,
          borderColor: seriesItem.color,
          borderDash: seriesItem.borderDash,
          borderWidth: seriesItem.borderWidth ?? 2,
          data: seriesItem.data,
          label: seriesItem.label,
          pointRadius: 2.5,
          spanGaps: this.spanGaps,
          tension: 0.1
        } as ChartDataset<'line', (number | null)[]>;
      });

    this.chart = new Chart<'bar' | 'line'>(
      this.chartCanvas.nativeElement,
      {
        data: { datasets, labels: this.labels },
        options: {
          interaction: { intersect: false, mode: 'index' },
          maintainAspectRatio: false,
          plugins: {
            // No color-keyed legend: the page renders labeled legend
            // chips with dash / pattern swatches for every series
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: (context) => {
                  const value = context.parsed.y;

                  if (value === null || value === undefined) {
                    return `${context.dataset.label}: no data`;
                  }

                  return `${context.dataset.label}: ${this.valuePrefix}${value.toLocaleString(
                    'en-US',
                    { maximumFractionDigits: 2 }
                  )}`;
                }
              },
              enabled: true
            }
          },
          scales: {
            x:
              this.xAxisType === 'time'
                ? {
                    ticks: { font: { size: 13 }, maxTicksLimit: 8 },
                    time: { tooltipFormat: 'MMM d, yyyy', unit: 'day' },
                    type: 'time'
                  }
                : {
                    ticks: { font: { size: 13 }, maxTicksLimit: 12 },
                    type: 'category'
                  },
            y: {
              grace: '5%',
              ticks: {
                callback: (tickValue) => {
                  return `${this.valuePrefix}${Number(tickValue).toLocaleString('en-US')}`;
                },
                font: { size: 13 }
              }
            }
          }
        },
        type: this.chartType
      }
    );
  }
}
