import { GridBotService } from '@ghostfolio/client/services/grid-bot.service';
import { CreateGridBotDto, UpdateGridBotDto } from '@ghostfolio/common/dtos';

import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  OnInit
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  FormBuilder,
  FormGroup,
  ReactiveFormsModule,
  Validators
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef
} from '@angular/material/dialog';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';

import { CreateOrUpdateGridBotDialogParams } from './interfaces/interfaces';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'h-100' },
  imports: [
    CommonModule,
    MatButtonModule,
    MatCheckboxModule,
    MatDatepickerModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    ReactiveFormsModule
  ],
  selector: 'gf-create-or-update-grid-bot-dialog',
  styleUrls: ['./create-or-update-grid-bot-dialog.scss'],
  templateUrl: 'create-or-update-grid-bot-dialog.html'
})
export class GfCreateOrUpdateGridBotDialogComponent implements OnInit {
  protected gridBotForm: FormGroup;

  protected readonly data =
    inject<CreateOrUpdateGridBotDialogParams>(MAT_DIALOG_DATA);

  private readonly destroyRef = inject(DestroyRef);
  private readonly dialogRef =
    inject<MatDialogRef<GfCreateOrUpdateGridBotDialogComponent>>(MatDialogRef);
  private readonly formBuilder = inject(FormBuilder);
  private readonly gridBotService = inject(GridBotService);

  public ngOnInit() {
    const gridBot = this.data.gridBot;

    this.gridBotForm = this.formBuilder.group({
      baseSymbol: [
        gridBot?.baseSymbol ?? '',
        [Validators.required, Validators.maxLength(20)]
      ],
      cashInvested: [gridBot?.cashInvested ?? null, [Validators.min(0)]],
      feePerSidePct: [
        gridBot?.feePerSidePct ?? 0.1,
        [Validators.required, Validators.min(0)]
      ],
      gridCount: [
        gridBot?.gridCount ?? 20,
        [Validators.required, Validators.min(1), Validators.max(500)]
      ],
      lowerPrice: [gridBot?.lowerPrice ?? null, [Validators.required]],
      name: [gridBot?.name ?? '', [Validators.required]],
      pair: [gridBot?.pair ?? '', [Validators.required]],
      profitReleased: [gridBot?.profitReleased ?? null, [Validators.min(0)]],
      quoteSymbol: [gridBot?.quoteSymbol ?? 'USDT', [Validators.required]],
      reinvestedProfit: [
        gridBot?.reinvestedProfit ?? null,
        [Validators.min(0)]
      ],
      releaseProfit: [gridBot?.releaseProfit ?? false],
      startedAt: [
        gridBot ? new Date(gridBot.startedAt) : new Date(),
        [Validators.required]
      ],
      status: [gridBot?.status ?? ''],
      upperPrice: [gridBot?.upperPrice ?? null, [Validators.required]],
      watchTriggerDown: [gridBot?.watchTriggerDown ?? null]
    });
  }

  protected onCancel() {
    this.dialogRef.close();
  }

  protected onSubmit() {
    if (this.gridBotForm.invalid) {
      return;
    }

    const formValue = this.gridBotForm.value;

    const data: CreateGridBotDto = {
      baseSymbol: formValue.baseSymbol.trim().toUpperCase(),
      cashInvested: formValue.cashInvested ?? undefined,
      feePerSidePct: formValue.feePerSidePct,
      gridCount: formValue.gridCount,
      lowerPrice: formValue.lowerPrice,
      name: formValue.name.trim(),
      pair: formValue.pair.trim().toUpperCase(),
      profitReleased: formValue.profitReleased ?? undefined,
      quoteSymbol: formValue.quoteSymbol.trim().toUpperCase(),
      reinvestedProfit: formValue.reinvestedProfit ?? undefined,
      releaseProfit: formValue.releaseProfit,
      startedAt: (formValue.startedAt as Date).toISOString(),
      status: formValue.status?.trim() ? formValue.status.trim() : null,
      upperPrice: formValue.upperPrice,
      watchTriggerDown: formValue.watchTriggerDown ?? null
    };

    const request$ = this.data.gridBot
      ? this.gridBotService.updateGridBot({
          data: data as UpdateGridBotDto,
          id: this.data.gridBot.id
        })
      : this.gridBotService.createGridBot(data);

    request$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      complete: () => {
        this.dialogRef.close(true);
      }
    });
  }
}
