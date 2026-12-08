import { GridBotService } from '@ghostfolio/client/services/grid-bot.service';
import {
  CreateGridBotSnapshotDto,
  UpdateGridBotSnapshotDto
} from '@ghostfolio/common/dtos';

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
import {
  FormArray,
  FormBuilder,
  FormGroup,
  ReactiveFormsModule,
  Validators
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef
} from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { forkJoin } from 'rxjs';

import { CreateGridBotSnapshotDialogParams } from './interfaces/interfaces';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'h-100' },
  imports: [
    CommonModule,
    MatButtonModule,
    MatDatepickerModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    ReactiveFormsModule
  ],
  selector: 'gf-create-grid-bot-snapshot-dialog',
  styleUrls: ['./create-grid-bot-snapshot-dialog.scss'],
  templateUrl: 'create-grid-bot-snapshot-dialog.html'
})
export class GfCreateGridBotSnapshotDialogComponent implements OnInit {
  protected readonly data =
    inject<CreateGridBotSnapshotDialogParams>(MAT_DIALOG_DATA);
  protected readonly errorMessage = signal<string | null>(null);
  protected snapshotForm: FormGroup;

  private readonly destroyRef = inject(DestroyRef);
  private readonly dialogRef =
    inject<MatDialogRef<GfCreateGridBotSnapshotDialogComponent>>(MatDialogRef);
  private readonly formBuilder = inject(FormBuilder);
  private readonly gridBotService = inject(GridBotService);

  protected get botsFormArray(): FormArray {
    return this.snapshotForm.get('bots') as FormArray;
  }

  public ngOnInit() {
    if (this.data.snapshot) {
      const snapshot = this.data.snapshot;

      this.snapshotForm = this.formBuilder.group({
        bots: this.formBuilder.array([
          this.createBotGroup({
            cumulativeGridProfit: snapshot.cumulativeGridProfit,
            equityValue: snapshot.equityValue,
            totalArbitrages: snapshot.totalArbitrages,
            truePnl: snapshot.truePnl
          })
        ]),
        date: [new Date(snapshot.date), [Validators.required]],
        notes: [snapshot.notes ?? '']
      });
    } else {
      this.snapshotForm = this.formBuilder.group({
        bots: this.formBuilder.array(
          (this.data.gridBots ?? []).map((gridBot) => {
            return this.createBotGroup({
              cumulativeGridProfit:
                gridBot.latestSnapshot?.cumulativeGridProfit ?? null,
              equityValue: gridBot.latestSnapshot?.equityValue ?? null,
              totalArbitrages: gridBot.latestSnapshot?.totalArbitrages ?? null,
              truePnl: gridBot.latestSnapshot?.truePnl ?? null
            });
          })
        ),
        date: [new Date(), [Validators.required]],
        notes: ['']
      });
    }
  }

  protected onCancel() {
    this.dialogRef.close();
  }

  protected onSubmit() {
    if (this.snapshotForm.invalid) {
      return;
    }

    const { bots, date, notes } = this.snapshotForm.value;
    const trimmedNotes = (notes as string)?.trim() ? notes.trim() : null;

    if (this.data.snapshot) {
      const [botValues] = bots as {
        cumulativeGridProfit: number;
        equityValue: number | null;
        totalArbitrages: number;
        truePnl: number | null;
      }[];

      const data: UpdateGridBotSnapshotDto = {
        cumulativeGridProfit: botValues.cumulativeGridProfit,
        date: (date as Date).toISOString(),
        equityValue: botValues.equityValue ?? null,
        notes: trimmedNotes,
        totalArbitrages: botValues.totalArbitrages,
        truePnl: botValues.truePnl ?? null
      };

      this.gridBotService
        .updateSnapshot({ data, snapshotId: this.data.snapshot.id })
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          error: (error) => {
            this.errorMessage.set(
              error?.error?.message ??
                'Could not save the check-in. Please try again.'
            );
          },
          next: () => {
            this.dialogRef.close(true);
          }
        });

      return;
    }

    const requests = (this.data.gridBots ?? [])
      .map((gridBot, index) => {
        return { gridBot, values: bots[index] };
      })
      .filter(({ values }) => {
        return values?.totalArbitrages != null &&
          values?.cumulativeGridProfit != null
          ? true
          : false;
      })
      .map(({ gridBot, values }) => {
        const data: CreateGridBotSnapshotDto = {
          cumulativeGridProfit: values.cumulativeGridProfit,
          date: (date as Date).toISOString(),
          equityValue: values.equityValue ?? null,
          notes: trimmedNotes,
          totalArbitrages: values.totalArbitrages,
          truePnl: values.truePnl ?? null
        };

        return this.gridBotService.createSnapshot({
          data,
          gridBotId: gridBot.id
        });
      });

    if (requests.length === 0) {
      this.errorMessage.set(
        'Enter the total transactions and the cumulative grid profit for at least one bot.'
      );
      return;
    }

    forkJoin(requests)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        error: (error) => {
          this.errorMessage.set(
            error?.error?.message ??
              'Could not save the check-in. A snapshot may already exist for this date.'
          );
        },
        next: () => {
          this.dialogRef.close(true);
        }
      });
  }

  private createBotGroup({
    cumulativeGridProfit,
    equityValue,
    totalArbitrages,
    truePnl
  }: {
    cumulativeGridProfit: number | null;
    equityValue: number | null;
    totalArbitrages: number | null;
    truePnl: number | null;
  }): FormGroup {
    return this.formBuilder.group({
      cumulativeGridProfit: [cumulativeGridProfit],
      equityValue: [equityValue],
      totalArbitrages: [totalArbitrages, [Validators.min(0)]],
      truePnl: [truePnl]
    });
  }
}
