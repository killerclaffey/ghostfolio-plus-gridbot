import { GridBotService } from '@ghostfolio/client/services/grid-bot.service';
import { ConfirmationDialogType } from '@ghostfolio/common/enums';
import {
  GridBotItem,
  GridBotSnapshotWithDeltas,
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

import { GfCreateGridBotSnapshotDialogComponent } from './create-grid-bot-snapshot-dialog/create-grid-bot-snapshot-dialog.component';
import { GfCreateOrUpdateGridBotDialogComponent } from './create-or-update-grid-bot-dialog/create-or-update-grid-bot-dialog.component';
import { GfGridBotCardComponent } from './grid-bot-card/grid-bot-card.component';
import { GfImportExportJsonDialogComponent } from './import-export-json-dialog/import-export-json-dialog.component';
import { GfImportPionexDialogComponent } from './import-pionex-dialog/import-pionex-dialog.component';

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
  protected readonly snapshotsByBotId = signal<{
    [gridBotId: string]: GridBotSnapshotWithDeltas[];
  }>({});
  protected readonly summary = signal<GridBotsSummaryResponse | null>(null);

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
          this.loadSnapshots(gridBotsResponse.gridBots);
        }
      });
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
