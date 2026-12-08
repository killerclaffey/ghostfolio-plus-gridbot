import { GridBotService } from '@ghostfolio/client/services/grid-bot.service';
import { ConfirmationDialogType } from '@ghostfolio/common/enums';
import {
  GridBotItem,
  GridBotsSummaryResponse
} from '@ghostfolio/common/interfaces';
import { NotificationService } from '@ghostfolio/ui/notifications';

import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  OnInit,
  signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { forkJoin } from 'rxjs';

import { GfCreateOrUpdateGridBotDialogComponent } from './create-or-update-grid-bot-dialog/create-or-update-grid-bot-dialog.component';
import { GfGridBotCardComponent } from './grid-bot-card/grid-bot-card.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'page' },
  imports: [CommonModule, GfGridBotCardComponent, MatButtonModule],
  selector: 'gf-grid-bots-page',
  styleUrls: ['./grid-bots-page.scss'],
  templateUrl: './grid-bots-page.html'
})
export class GfGridBotsPageComponent implements OnInit {
  protected readonly gridBots = signal<GridBotItem[]>([]);
  protected readonly isLoading = signal(true);
  protected readonly summary = signal<GridBotsSummaryResponse | null>(null);

  private readonly destroyRef = inject(DestroyRef);
  private readonly gridBotService = inject(GridBotService);
  private readonly matDialog = inject(MatDialog);
  private readonly notificationService = inject(NotificationService);

  public ngOnInit() {
    this.load();
  }

  protected formatMoney(value: number): string {
    return `$${value.toLocaleString('en-US', {
      maximumFractionDigits: 2,
      minimumFractionDigits: 2
    })}`;
  }

  protected onAddGridBot() {
    this.openDialog();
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

  private load() {
    this.isLoading.set(true);

    forkJoin({
      gridBotsResponse: this.gridBotService.fetchGridBots(),
      summary: this.gridBotService.fetchSummary()
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        error: () => {
          this.isLoading.set(false);
        },
        next: ({ gridBotsResponse, summary }) => {
          this.gridBots.set(gridBotsResponse.gridBots);
          this.summary.set(summary);
          this.isLoading.set(false);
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
