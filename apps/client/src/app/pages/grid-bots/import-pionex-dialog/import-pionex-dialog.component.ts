import { GridBotService } from '@ghostfolio/client/services/grid-bot.service';
import { PionexImportResponse } from '@ghostfolio/common/interfaces';
import { GfFileDropAreaComponent } from '@ghostfolio/ui/file-drop-area';
import type { FileFormat } from '@ghostfolio/ui/file-drop-area';

import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'h-100' },
  imports: [CommonModule, GfFileDropAreaComponent, MatButtonModule, MatDialogModule],
  selector: 'gf-import-pionex-dialog',
  styleUrls: ['./import-pionex-dialog.scss'],
  templateUrl: 'import-pionex-dialog.html'
})
export class GfImportPionexDialogComponent {
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly fileFormats: FileFormat[] = [
    { extensions: ['zip'], name: 'ZIP' },
    { extensions: ['csv'], name: 'CSV' }
  ];
  protected readonly files = signal<File[]>([]);
  protected readonly isImporting = signal(false);
  protected readonly result = signal<PionexImportResponse | null>(null);

  private readonly destroyRef = inject(DestroyRef);
  private readonly dialogRef =
    inject<MatDialogRef<GfImportPionexDialogComponent>>(MatDialogRef);
  private readonly gridBotService = inject(GridBotService);

  protected formatFee(value: number): string {
    return value.toLocaleString('en-US', {
      maximumFractionDigits: 8,
      minimumFractionDigits: 2
    });
  }

  protected onCancel() {
    this.dialogRef.close(this.result() ? true : undefined);
  }

  protected onFileSelected(file: File) {
    this.files.update((files) => {
      const exists = files.some((existing) => {
        return existing.name === file.name && existing.size === file.size;
      });

      return exists ? files : [...files, file];
    });
    this.result.set(null);
    this.errorMessage.set(null);
  }

  protected onImport() {
    if (this.files().length === 0 || this.isImporting()) {
      return;
    }

    this.isImporting.set(true);
    this.errorMessage.set(null);

    this.gridBotService
      .importPionex(this.files())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        error: (error) => {
          this.isImporting.set(false);
          this.errorMessage.set(
            error?.error?.message ??
              'The import failed. Please check the file and try again.'
          );
        },
        next: (result) => {
          this.isImporting.set(false);
          this.result.set(result);
        }
      });
  }

  protected onRemoveFile(file: File) {
    this.files.update((files) => {
      return files.filter((existing) => {
        return existing !== file;
      });
    });
  }
}
