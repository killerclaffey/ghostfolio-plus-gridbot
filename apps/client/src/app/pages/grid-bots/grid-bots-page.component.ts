import { GridBotService } from '@ghostfolio/client/services/grid-bot.service';
import { ConfirmationDialogType } from '@ghostfolio/common/enums';
import {
  getCarriedForwardSnapshotValues,
  getCombinedSnapshotSeries,
  getMonthlyFeesByAsset,
  getPeriodVelocitiesAtDates,
  getUnionSnapshotDates
} from '@ghostfolio/common/grid-bot-helper';
import {
  GridBotItem,
  GridBotSnapshotWithDeltas,
  GridBotsSummaryResponse,
  GridBotsTrendsResponse
} from '@ghostfolio/common/interfaces';
import {
  GfGridBotTrendsChartComponent,
  GridBotTrendsChartSeries
} from '@ghostfolio/ui/grid-bot-trends-chart';
import { NotificationService } from '@ghostfolio/ui/notifications';

import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  OnInit,
  signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { forkJoin } from 'rxjs';

import { GfCreateGridBotSnapshotDialogComponent } from './create-grid-bot-snapshot-dialog/create-grid-bot-snapshot-dialog.component';
import { GfCreateOrUpdateGridBotDialogComponent } from './create-or-update-grid-bot-dialog/create-or-update-grid-bot-dialog.component';
import { GfGridBotCardComponent } from './grid-bot-card/grid-bot-card.component';
import { GfImportExportJsonDialogComponent } from './import-export-json-dialog/import-export-json-dialog.component';
import { GfImportPionexDialogComponent } from './import-pionex-dialog/import-pionex-dialog.component';

type TrendChartKey = 'equity' | 'fees' | 'fills' | 'profit' | 'velocity';

interface TrendChartView {
  ariaLabel: string;
  caption: string | null;
  chartType: 'bar' | 'line';
  emptyMessage: string | null;
  labels: string[];
  series: GridBotTrendsChartSeries[];
  spanGaps: boolean;
  valuePrefix: string;
  xAxisType: 'category' | 'time';
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'page' },
  imports: [
    CommonModule,
    GfGridBotCardComponent,
    GfGridBotTrendsChartComponent,
    MatButtonModule
  ],
  selector: 'gf-grid-bots-page',
  styleUrls: ['./grid-bots-page.scss'],
  templateUrl: './grid-bots-page.html'
})
export class GfGridBotsPageComponent implements OnInit {
  protected readonly gridBots = signal<GridBotItem[]>([]);
  protected readonly isLoading = signal(true);
  protected readonly snapshotsByBotId = signal<{
    [gridBotId: string]: GridBotSnapshotWithDeltas[];
  }>({});
  protected readonly summary = signal<GridBotsSummaryResponse | null>(null);
  protected readonly trendChart = signal<TrendChartKey>('profit');
  protected readonly trends = signal<GridBotsTrendsResponse | null>(null);

  protected readonly trendChartView = computed<TrendChartView>(() => {
    return this.buildTrendChartView(this.trendChart());
  });

  // Okabe-Ito palette (colorblind-safe), shared with the bot price
  // chart. Series are additionally distinguished by dash pattern
  // (lines) or hatch direction (bars) and by text label, never by
  // color alone.
  private readonly SERIES_COLORS = [
    '#0072b2', // blue
    '#009e73', // bluish green
    '#cc79a7', // reddish purple
    '#e69f00', // orange
    '#56b4e9', // sky blue
    '#f0e442' // yellow
  ];

  private readonly SERIES_DASHES: (number[] | undefined)[] = [
    [7, 4],
    [2, 3],
    [10, 4, 2, 4],
    [4, 4],
    [12, 4],
    [1, 2]
  ];

  private readonly destroyRef = inject(DestroyRef);
  private readonly gridBotService = inject(GridBotService);
  private readonly matDialog = inject(MatDialog);
  private readonly notificationService = inject(NotificationService);

  public ngOnInit() {
    this.load();
  }

  protected formatFee(value: number): string {
    return value.toLocaleString('en-US', {
      maximumFractionDigits: 8,
      minimumFractionDigits: 2
    });
  }

  protected formatMoney(value: number): string {
    return `$${value.toLocaleString('en-US', {
      maximumFractionDigits: 2,
      minimumFractionDigits: 2
    })}`;
  }

  protected formatSignedMoney(value: number | null): string {
    if (value === null) {
      return '—';
    }

    return `${value >= 0 ? '+' : '−'}$${Math.abs(value).toLocaleString(
      'en-US',
      { maximumFractionDigits: 2, minimumFractionDigits: 2 }
    )}`;
  }

  protected formatSignedNumber(value: number | null): string {
    if (value === null) {
      return '—';
    }

    return `${value >= 0 ? '+' : '−'}${Math.abs(value).toLocaleString(
      'en-US'
    )}`;
  }

  protected onAddGridBot() {
    this.openDialog();
  }

  protected onDeleteSnapshot({
    gridBot,
    snapshot
  }: {
    gridBot: GridBotItem;
    snapshot: GridBotSnapshotWithDeltas;
  }) {
    this.notificationService.confirm({
      confirmFn: () => {
        this.gridBotService
          .deleteSnapshot(snapshot.id)
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe({
            complete: () => {
              this.load();
            }
          });
      },
      confirmType: ConfirmationDialogType.Warn,
      message: `Delete the ${gridBot.name} check-in of ${new Date(
        snapshot.date
      ).toLocaleDateString('en-US')}?`,
      title: 'Delete check-in'
    });
  }

  protected onEditSnapshot({
    gridBot,
    snapshot
  }: {
    gridBot: GridBotItem;
    snapshot: GridBotSnapshotWithDeltas;
  }) {
    const dialogRef = this.matDialog.open(
      GfCreateGridBotSnapshotDialogComponent,
      {
        autoFocus: false,
        data: { gridBot, snapshot },
        width: '42rem'
      }
    );

    dialogRef
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          if (result) {
            this.load();
          }
        }
      });
  }

  protected onImportExportJson() {
    const dialogRef = this.matDialog.open(GfImportExportJsonDialogComponent, {
      autoFocus: false,
      width: '48rem'
    });

    dialogRef
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          if (result) {
            this.load();
          }
        }
      });
  }

  protected onImportPionex() {
    const dialogRef = this.matDialog.open(GfImportPionexDialogComponent, {
      autoFocus: false,
      width: '42rem'
    });

    dialogRef
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          if (result) {
            this.load();
          }
        }
      });
  }

  protected onLogCheckIn() {
    const dialogRef = this.matDialog.open(
      GfCreateGridBotSnapshotDialogComponent,
      {
        autoFocus: false,
        data: { gridBots: this.gridBots() },
        width: '42rem'
      }
    );

    dialogRef
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          if (result) {
            this.load();
          }
        }
      });
  }

  protected onDeleteGridBot(gridBot: GridBotItem) {
    this.notificationService.confirm({
      confirmFn: () => {
        this.gridBotService
          .deleteGridBot(gridBot.id)
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe({
            complete: () => {
              this.load();
            }
          });
      },
      confirmType: ConfirmationDialogType.Warn,
      message: `Delete ${gridBot.name}? Its check-in snapshots are deleted with it. Imported fills are kept and unassigned.`,
      title: 'Delete grid bot'
    });
  }

  protected onEditGridBot(gridBot: GridBotItem) {
    this.openDialog(gridBot);
  }

  protected onSelectTrendChart(trendChart: TrendChartKey) {
    this.trendChart.set(trendChart);
  }

  /**
   * Legend swatch for a series: a dash sample for lines, a hatch
   * sample for bars — the series identity never rests on color
   * alone, and the text label next to the swatch names the series.
   */
  protected getLegendSwatchStyle(
    seriesItem: GridBotTrendsChartSeries,
    chartType: 'bar' | 'line'
  ): { [key: string]: string } {
    if (chartType === 'bar') {
      const angle = seriesItem.hatchDirection === 'up' ? '45deg' : '-45deg';

      return {
        background: `repeating-linear-gradient(${angle}, ${seriesItem.color} 0 2px, transparent 2px 6px)`,
        border: `1px solid ${seriesItem.color}`
      };
    }

    if (!seriesItem.borderDash) {
      return {
        background: seriesItem.color,
        borderTop: 'none',
        height: '3px'
      };
    }

    // Reproduce the series' exact dash pattern as a repeating
    // gradient, so the swatch distinguishes patterns that CSS border
    // styles (dashed vs. dotted) would blur together
    const dash = seriesItem.borderDash[0];
    const gap = seriesItem.borderDash[1] ?? 3;

    return {
      background: `repeating-linear-gradient(90deg, ${seriesItem.color} 0 ${dash}px, transparent ${dash}px ${dash + gap}px)`,
      borderTop: 'none',
      height: '3px'
    };
  }

  private load() {
    this.isLoading.set(true);

    forkJoin({
      gridBotsResponse: this.gridBotService.fetchGridBots(),
      summary: this.gridBotService.fetchSummary(),
      trends: this.gridBotService.fetchTrends()
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        error: () => {
          this.isLoading.set(false);
        },
        next: ({ gridBotsResponse, summary, trends }) => {
          this.gridBots.set(gridBotsResponse.gridBots);
          this.summary.set(summary);
          this.trends.set(trends);
          this.isLoading.set(false);
          this.loadSnapshots(gridBotsResponse.gridBots);
        }
      });
  }

  private buildTrendChartView(trendChart: TrendChartKey): TrendChartView {
    switch (trendChart) {
      case 'equity':
        return this.buildSnapshotMetricView('equity');
      case 'fees':
        return this.buildMonthlyFeesView();
      case 'fills':
        return this.buildMonthlyFillsView();
      case 'velocity':
        return this.buildSnapshotMetricView('velocity');
      case 'profit':
      default:
        return this.buildSnapshotMetricView('profit');
    }
  }

  private buildSnapshotMetricView(
    metric: 'equity' | 'profit' | 'velocity'
  ): TrendChartView {
    const bots = (this.trends()?.bots ?? [])
      .filter(({ gridBotId }) => {
        return gridBotId !== null;
      })
      .map((bot) => {
        return {
          ...bot,
          snapshots: bot.snapshots.map((snapshot) => {
            return { ...snapshot, date: new Date(snapshot.date) };
          })
        };
      });

    const dates = getUnionSnapshotDates(
      bots.map(({ snapshots }) => {
        return snapshots;
      })
    );
    const labels = dates.map((date) => {
      return date.toISOString();
    });

    const baseView: TrendChartView = {
      ariaLabel: '',
      caption: null,
      chartType: 'line',
      emptyMessage: null,
      labels,
      series: [],
      spanGaps: false,
      valuePrefix: '',
      xAxisType: 'time'
    };

    if (metric === 'velocity') {
      const series = bots
        .map((bot, index) => {
          return {
            ...this.getSeriesStyle(index),
            data: getPeriodVelocitiesAtDates({
              dates,
              snapshots: bot.snapshots
            }),
            label: `${bot.pair} period tx/day`
          };
        })
        .filter(({ data }) => {
          return data.some((value) => {
            return value !== null;
          });
        });

      return {
        ...baseView,
        ariaLabel: 'Tx per day velocity over time, per bot',
        caption:
          'Period velocity: arbitrages per day between consecutive check-ins of the same bot. ' +
          'This is not the lifetime average shown on the bot cards.',
        emptyMessage:
          series.length === 0
            ? 'Velocity needs at least two check-ins per bot — log a second monthly check-in to see period velocity.'
            : null,
        series,
        spanGaps: true
      };
    }

    if (metric === 'equity') {
      const series: GridBotTrendsChartSeries[] = [];

      bots.forEach((bot, index) => {
        const style = this.getSeriesStyle(index);

        const equityData = getCarriedForwardSnapshotValues({
          dates,
          select: ({ equityValue }) => {
            return equityValue;
          },
          snapshots: bot.snapshots
        });

        if (
          equityData.some((value) => {
            return value !== null;
          })
        ) {
          series.push({
            ...style,
            data: equityData,
            label: `${bot.pair} equity`
          });
        }

        const truePnlData = getCarriedForwardSnapshotValues({
          dates,
          select: ({ truePnl }) => {
            return truePnl;
          },
          snapshots: bot.snapshots
        });

        if (
          truePnlData.some((value) => {
            return value !== null;
          })
        ) {
          series.push({
            ...style,
            // Same color as the bot's equity line, but a clearly
            // different dash pattern (and its own text label)
            borderDash:
              this.SERIES_DASHES[
                (index + 3) % this.SERIES_DASHES.length
              ],
            data: truePnlData,
            label: `${bot.pair} true PnL`
          });
        }
      });

      if (bots.length > 1) {
        const combined = getCombinedSnapshotSeries(
          bots.map(({ snapshots }) => {
            return snapshots;
          })
        );

        if (
          combined.some(({ truePnl }) => {
            return truePnl !== null;
          })
        ) {
          series.push({
            borderWidth: 3,
            color: '#d55e00',
            data: combined.map(({ truePnl }) => {
              return truePnl;
            }),
            label: 'Combined true PnL (all bots)'
          });
        }
      }

      return {
        ...baseView,
        ariaLabel: 'Equity and true out-of-pocket PnL over time, per bot',
        emptyMessage:
          series.length === 0
            ? 'No equity or true PnL values recorded yet. Add them when logging a check-in and this chart will show them — nothing is estimated or zero-filled here.'
            : null,
        series,
        valuePrefix: '$'
      };
    }

    const series: GridBotTrendsChartSeries[] = bots.map((bot, index) => {
      return {
        ...this.getSeriesStyle(index),
        data: getCarriedForwardSnapshotValues({
          dates,
          select: ({ cumulativeGridProfit }) => {
            return cumulativeGridProfit;
          },
          snapshots: bot.snapshots
        }),
        label: `${bot.pair} cumulative grid profit`
      };
    });

    if (bots.length > 1) {
      const combined = getCombinedSnapshotSeries(
        bots.map(({ snapshots }) => {
          return snapshots;
        })
      );

      series.push({
        borderWidth: 3,
        color: '#d55e00',
        data: combined.map(({ cumulativeGridProfit }) => {
          return cumulativeGridProfit;
        }),
        label: 'Combined (all bots)'
      });
    }

    return {
      ...baseView,
      ariaLabel: 'Cumulative grid profit over time, per bot and combined',
      emptyMessage:
        dates.length === 0
          ? 'No check-ins yet — log a monthly check-in to start the profit history.'
          : null,
      series,
      valuePrefix: '$'
    };
  }

  private buildMonthlyFillsView(): TrendChartView {
    const groups = this.trends()?.bots ?? [];
    const months = [
      ...new Set(
        groups.flatMap(({ monthlyFills }) => {
          return monthlyFills.map(({ month }) => {
            return month;
          });
        })
      )
    ].sort();

    return {
      ariaLabel: 'Monthly transactions (imported fills) per bot',
      caption:
        'Imported fills per month (UTC), counted from the Pionex exports — not from check-ins.',
      chartType: 'bar',
      emptyMessage:
        months.length === 0
          ? 'No imported fills yet — import a Pionex export to see monthly transactions.'
          : null,
      labels: months.map((month) => {
        return this.formatMonthLabel(month);
      }),
      series: groups.map((group, index) => {
        const fillsByMonth = new Map(
          group.monthlyFills.map(({ fills, month }) => {
            return [month, fills];
          })
        );

        return {
          color: this.SERIES_COLORS[index % this.SERIES_COLORS.length],
          data: months.map((month) => {
            return fillsByMonth.get(month) ?? null;
          }),
          hatchDirection: (index % 2 === 0 ? 'down' : 'up') as 'down' | 'up',
          label: group.pair ?? group.name
        };
      }),
      spanGaps: false,
      valuePrefix: '',
      xAxisType: 'category'
    };
  }

  private buildMonthlyFeesView(): TrendChartView {
    const groups = this.trends()?.bots ?? [];
    const feesByAsset = getMonthlyFeesByAsset(
      groups.map(({ monthlyFills }) => {
        return monthlyFills;
      })
    );
    const months = feesByAsset[0]?.months ?? [];

    return {
      ariaLabel: 'Monthly fees paid per fee currency',
      caption:
        'One line per fee currency. Fees paid in different currencies are never added together.',
      chartType: 'line',
      emptyMessage:
        feesByAsset.length === 0
          ? 'No imported fills yet — import a Pionex export to track fees paid.'
          : null,
      labels: months.map((month) => {
        return this.formatMonthLabel(month);
      }),
      series: feesByAsset.map(({ feeAsset, totalFees }, index) => {
        return {
          ...this.getSeriesStyle(index),
          data: totalFees,
          label: `Fees paid in ${feeAsset ?? 'unknown asset'}`
        };
      }),
      spanGaps: false,
      valuePrefix: '',
      xAxisType: 'category'
    };
  }

  private formatMonthLabel(month: string): string {
    const [year, monthNumber] = month.split('-').map(Number);

    return new Date(Date.UTC(year, monthNumber - 1, 1)).toLocaleDateString(
      'en-US',
      { month: 'short', timeZone: 'UTC', year: 'numeric' }
    );
  }

  private getSeriesStyle(index: number): {
    borderDash?: number[];
    color: string;
  } {
    return {
      borderDash: this.SERIES_DASHES[index % this.SERIES_DASHES.length],
      color: this.SERIES_COLORS[index % this.SERIES_COLORS.length]
    };
  }

  private loadSnapshots(gridBots: GridBotItem[]) {
    if (gridBots.length === 0) {
      this.snapshotsByBotId.set({});
      return;
    }

    forkJoin(
      gridBots.map((gridBot) => {
        return this.gridBotService.fetchSnapshots(gridBot.id);
      })
    )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        error: () => {},
        next: (responses) => {
          const snapshotsByBotId: {
            [gridBotId: string]: GridBotSnapshotWithDeltas[];
          } = {};

          gridBots.forEach((gridBot, index) => {
            snapshotsByBotId[gridBot.id] = responses[index].snapshots;
          });

          this.snapshotsByBotId.set(snapshotsByBotId);
        }
      });
  }

  private openDialog(gridBot?: GridBotItem) {
    const dialogRef = this.matDialog.open(
      GfCreateOrUpdateGridBotDialogComponent,
      {
        autoFocus: false,
        data: { gridBot },
        width: '36rem'
      }
    );

    dialogRef
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          if (result) {
            this.load();
          }
        }
      });
  }
}
