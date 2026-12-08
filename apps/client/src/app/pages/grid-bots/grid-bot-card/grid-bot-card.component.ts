import { GridBotService } from '@ghostfolio/client/services/grid-bot.service';
import {
  calculateAverageTrueRange,
  calculateRelativeStrengthIndex,
  getDaysActive,
  getDownBufferPercent,
  getGeometricGridLevels,
  getGridStepPercent,
  getNetGridStepPercent,
  getPeriodChangePercent,
  getRangePositionPercent
} from '@ghostfolio/common/grid-bot-helper';
import {
  GridBotCandle,
  GridBotItem
} from '@ghostfolio/common/interfaces';
import { GfGridBotChartComponent } from '@ghostfolio/ui/grid-bot-chart';

import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  Input,
  OnInit,
  output,
  signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule,
    GfGridBotChartComponent,
    MatButtonModule,
    MatCardModule,
    MatCheckboxModule
  ],
  selector: 'gf-grid-bot-card',
  styleUrls: ['./grid-bot-card.component.scss'],
  templateUrl: './grid-bot-card.component.html'
})
export class GfGridBotCardComponent implements OnInit {
  @Input({ required: true }) gridBot: GridBotItem;

  public readonly deleted = output<void>();
  public readonly edited = output<void>();

  protected readonly candles = signal<GridBotCandle[]>([]);
  protected readonly hasCandleError = signal(false);
  protected readonly isLoadingCandles = signal(true);
  protected readonly showBollinger = signal(false);
  protected readonly showEma20 = signal(true);
  protected readonly showEma50 = signal(true);
  protected readonly showGrids = signal(true);
  protected readonly showLevels = signal(false);
  protected readonly showRsi = signal(true);

  private readonly destroyRef = inject(DestroyRef);
  private readonly gridBotService = inject(GridBotService);

  protected readonly atr = computed(() => {
    return calculateAverageTrueRange(this.candles(), 14);
  });

  protected readonly atrPercent = computed(() => {
    const currentPrice = this.currentPrice();

    return currentPrice ? (this.atr() / currentPrice) * 100 : 0;
  });

  protected readonly changePercent7d = computed(() => {
    const candles = this.candles();

    if (candles.length < 2) {
      return 0;
    }

    return getPeriodChangePercent({
      endPrice: candles.at(-1)!.close,
      startPrice: candles[0].close
    });
  });

  protected readonly currentPrice = computed(() => {
    return this.candles().at(-1)?.close;
  });

  protected readonly daysActive = computed(() => {
    return getDaysActive({ startedAt: new Date(this.gridBot.startedAt) });
  });

  protected readonly downBufferPercent = computed(() => {
    const currentPrice = this.currentPrice();

    return currentPrice
      ? getDownBufferPercent({
          currentPrice,
          lowerPrice: this.gridBot.lowerPrice
        })
      : 0;
  });

  protected readonly gridLevels = computed(() => {
    return getGeometricGridLevels({
      gridCount: this.gridBot.gridCount,
      lowerPrice: this.gridBot.lowerPrice,
      upperPrice: this.gridBot.upperPrice
    });
  });

  protected readonly grossStepPercent = computed(() => {
    return getGridStepPercent({
      gridCount: this.gridBot.gridCount,
      lowerPrice: this.gridBot.lowerPrice,
      upperPrice: this.gridBot.upperPrice
    });
  });

  protected readonly lifetimeArbitragesPerDay = computed(() => {
    const latestSnapshot = this.gridBot.latestSnapshot;
    const daysActive = this.daysActive();

    return latestSnapshot && daysActive > 0
      ? latestSnapshot.totalArbitrages / daysActive
      : null;
  });

  protected readonly netStepPercent = computed(() => {
    return getNetGridStepPercent({
      feePerSidePercent: this.gridBot.feePerSidePct,
      gridCount: this.gridBot.gridCount,
      lowerPrice: this.gridBot.lowerPrice,
      upperPrice: this.gridBot.upperPrice
    });
  });

  protected readonly rangePositionPercent = computed(() => {
    const currentPrice = this.currentPrice();

    return currentPrice
      ? getRangePositionPercent({
          currentPrice,
          lowerPrice: this.gridBot.lowerPrice,
          upperPrice: this.gridBot.upperPrice
        })
      : 0;
  });

  protected readonly rsi = computed(() => {
    return calculateRelativeStrengthIndex(
      this.candles().map(({ close }) => close),
      14
    ).at(-1);
  });

  public ngOnInit() {
    this.fetchCandles();
  }

  protected formatMoney(value: number): string {
    return `$${value.toLocaleString('en-US', {
      maximumFractionDigits: 2,
      minimumFractionDigits: 2
    })}`;
  }

  protected formatPrice(value: number): string {
    return `$${value.toFixed(value >= 1 ? 2 : 4)}`;
  }

  protected onDelete() {
    this.deleted.emit();
  }

  protected onEdit() {
    this.edited.emit();
  }

  protected onRefresh() {
    this.fetchCandles();
  }

  protected onToggleLevels() {
    this.showLevels.update((value) => !value);
  }

  private fetchCandles() {
    this.isLoadingCandles.set(true);
    this.hasCandleError.set(false);

    this.gridBotService
      .fetchCandles(this.gridBot.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        error: () => {
          this.candles.set([]);
          this.hasCandleError.set(true);
          this.isLoadingCandles.set(false);
        },
        next: ({ candles }) => {
          this.candles.set(candles);
          this.isLoadingCandles.set(false);
        }
      });
  }
}
