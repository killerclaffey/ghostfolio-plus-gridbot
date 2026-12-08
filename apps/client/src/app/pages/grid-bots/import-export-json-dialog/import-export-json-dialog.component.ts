import { GridBotService } from '@ghostfolio/client/services/grid-bot.service';
import {
  GridBotJsonImportResponse,
  GridBotLegacyState
} from '@ghostfolio/common/interfaces';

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
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'h-100' },
  imports: [
    CommonModule,
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule
  ],
  selector: 'gf-import-export-json-dialog',
  styleUrls: ['./import-export-json-dialog.scss'],
  templateUrl: 'import-export-json-dialog.html'
})
export class GfImportExportJsonDialogComponent implements OnInit {
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly importResult = signal<GridBotJsonImportResponse | null>(
    null
  );
  protected readonly isBusy = signal(false);
  protected jsonText = '';

  private readonly destroyRef = inject(DestroyRef);
  private readonly dialogRef =
    inject<MatDialogRef<GfImportExportJsonDialogComponent>>(MatDialogRef);
  private readonly gridBotService = inject(GridBotService);

  public ngOnInit() {
    this.isBusy.set(true);

    this.gridBotService
      .exportJson()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        error: () => {
          this.isBusy.set(false);
          this.errorMessage.set('Could not load your current data as JSON.');
        },
        next: (state) => {
          this.isBusy.set(false);
          this.jsonText = JSON.stringify(state, null, 2);
        }
      });
  }

  protected onCancel() {
    this.dialogRef.close(this.importResult() ? true : undefined);
  }

  protected onCopy() {
    navigator.clipboard.writeText(this.jsonText);
  }

  protected onImport() {
    let state: GridBotLegacyState;

    try {
      state = JSON.parse(this.jsonText) as GridBotLegacyState;
    } catch {
      this.errorMessage.set('The text is not valid JSON.');
      return;
    }

    this.isBusy.set(true);
    this.errorMessage.set(null);
    this.importResult.set(null);

    this.gridBotService
      .importJson(state)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        error: (error) => {
          this.isBusy.set(false);
          this.errorMessage.set(
            error?.error?.message ??
              'The import failed. Please check the JSON and try again.'
          );
        },
        next: (result) => {
          this.isBusy.set(false);
          this.importResult.set(result);
        }
      });
  }
}
