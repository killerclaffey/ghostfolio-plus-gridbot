import { TaxService } from '@ghostfolio/client/services/tax.service';
import {
  TaxDispositionView,
  TaxLotView,
  TaxSummaryResponse,
  TaxWashSalesResponse
} from '@ghostfolio/common/interfaces';
import { DataService } from '@ghostfolio/ui/services';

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
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { forkJoin } from 'rxjs';

interface AccountFlagDraft {
  id: string;
  isRetirement: boolean;
  name: string;
  taxAccountKind: string;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'page' },
  imports: [
    CommonModule,
    FormsModule,
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule
  ],
  selector: 'gf-tax-page',
  styleUrls: ['./tax-page.scss'],
  templateUrl: './tax-page.html'
})
export class GfTaxPageComponent implements OnInit {
  protected readonly accountDrafts = signal<AccountFlagDraft[]>([]);
  protected readonly dispositions = signal<TaxDispositionView[]>([]);
  protected readonly electionCandidates = signal<TaxLotView[]>([]);
  protected readonly electionDisposition = signal<TaxDispositionView | null>(
    null
  );
  protected readonly electionSelected = signal<Set<string>>(new Set());
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly isLoading = signal(true);
  protected readonly lots = signal<TaxLotView[]>([]);
  protected readonly showSetup = signal(false);
  protected readonly summary = signal<TaxSummaryResponse | null>(null);
  protected readonly washSales = signal<TaxWashSalesResponse | null>(null);
  protected readonly year = signal(2026);

  // Tax profile form (bound with ngModel)
  protected cityTaxRatePct = 0;
  protected cryptoWashSaleWarnings = true;
  protected estimatedMagi: number | null = null;
  protected estimatedOtherTaxableIncome: number | null = null;
  protected filingStatus = 'SINGLE';
  protected includeStateEstimate = true;

  protected readonly boundaryLots = computed(() => {
    return this.lots().filter((lot) => {
      return (
        !lot.isLongTerm &&
        lot.daysToLongTerm !== null &&
        lot.daysToLongTerm <= 90 &&
        lot.unrealizedGainLoss !== null &&
        lot.unrealizedGainLoss > 0
      );
    });
  });

  protected readonly needsSetup = computed(() => {
    const current = this.summary();

    return (
      current !== null &&
      (!current.profileComplete || !current.allAccountsFlagged)
    );
  });

  private readonly dataService = inject(DataService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly taxService = inject(TaxService);

  public ngOnInit() {
    this.load();
  }

  protected load() {
    this.isLoading.set(true);
    this.errorMessage.set(null);

    forkJoin({
      dispositions: this.taxService.fetchDispositions(this.year()),
      lots: this.taxService.fetchLots(),
      summary: this.taxService.fetchSummary(this.year()),
      washSales: this.taxService.fetchWashSales(this.year())
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        error: (error) => {
          this.isLoading.set(false);
          this.errorMessage.set(
            error?.error?.message ??
              'Could not load the tax estimate. If this is a new tax year, only 2026 rules are configured so far.'
          );
        },
        next: ({ dispositions, lots, summary, washSales }) => {
          this.dispositions.set(dispositions.dispositions);
          this.lots.set(lots.lots);
          this.summary.set(summary);
          this.washSales.set(washSales);
          this.isLoading.set(false);

          const profile = summary.profile;

          if (profile) {
            this.cityTaxRatePct = profile.cityTaxRatePct ?? 0;
            this.cryptoWashSaleWarnings =
              profile.cryptoWashSaleWarnings !== false;
            this.estimatedMagi = profile.estimatedMagi ?? null;
            this.estimatedOtherTaxableIncome =
              profile.estimatedOtherTaxableIncome ?? null;
            this.filingStatus = profile.filingStatus ?? 'SINGLE';
            this.includeStateEstimate =
              profile.includeStateEstimate !== false;
          }

          this.accountDrafts.set(
            summary.accounts.map((account) => {
              return {
                id: account.id,
                isRetirement: account.isRetirement,
                name: account.name ?? account.id,
                taxAccountKind: account.taxAccountKind ?? ''
              };
            })
          );

          if (!summary.profileComplete || !summary.allAccountsFlagged) {
            this.showSetup.set(true);
          }
        }
      });
  }

  protected onRecompute() {
    this.taxService
      .recompute({ year: this.year() })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        error: () => {
          this.errorMessage.set('Recompute failed.');
        },
        next: () => {
          this.load();
        }
      });
  }

  protected onSaveProfile() {
    this.dataService
      .putUserSetting({
        taxProfile: {
          cityTaxRatePct: this.cityTaxRatePct,
          cryptoWashSaleWarnings: this.cryptoWashSaleWarnings,
          defaultCostBasisMethod: 'FIFO',
          estimatedMagi: this.estimatedMagi ?? undefined,
          estimatedOtherTaxableIncome:
            this.estimatedOtherTaxableIncome ?? undefined,
          filingStatus: this.filingStatus as never,
          includeStateEstimate: this.includeStateEstimate,
          stateOfResidence: 'MI'
        }
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        error: () => {
          this.errorMessage.set('Could not save the tax profile.');
        },
        next: () => {
          this.onRecompute();
        }
      });
  }

  protected onSaveAccountFlags(draft: AccountFlagDraft) {
    const isRetirement =
      draft.taxAccountKind === 'IRA' || draft.taxAccountKind === 'ROTH_IRA';

    this.taxService
      .updateAccountFlags({
        accountId: draft.id,
        data: {
          isRetirement,
          taxAccountKind: draft.taxAccountKind || undefined
        }
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        error: () => {
          this.errorMessage.set('Could not save the account flags.');
        },
        next: () => {
          this.onRecompute();
        }
      });
  }

  protected onToggleElection(disposition: TaxDispositionView) {
    if (this.electionDisposition()?.id === disposition.id) {
      this.electionDisposition.set(null);

      return;
    }

    const candidateIds = new Set<string>();

    for (const other of this.dispositions()) {
      if (other.assetKey !== disposition.assetKey) {
        continue;
      }

      for (const fragment of other.fragments) {
        candidateIds.add(fragment.lotId);
      }
    }

    for (const lot of this.lots()) {
      if (lot.assetKey === disposition.assetKey) {
        candidateIds.add(lot.id);
      }
    }

    this.electionCandidates.set(
      [...candidateIds].map((id) => {
        const open = this.lots().find((lot) => {
          return lot.id === id;
        });

        return (
          open ?? {
            accountId: disposition.accountId,
            acquiredAt: '',
            assetKey: disposition.assetKey,
            assetKind: disposition.assetKind,
            currentPrice: null,
            daysToLongTerm: null,
            id,
            isLongTerm: false,
            longTermDate: '',
            quantityOpen: 0,
            quantityTotal: 0,
            source: '',
            totalBasis: 0,
            unitBasis: 0,
            unrealizedGainLoss: null
          }
        );
      })
    );
    this.electionSelected.set(new Set());
    this.electionDisposition.set(disposition);
  }

  protected onToggleElectionLot(lotId: string, checked: boolean) {
    const selected = new Set(this.electionSelected());

    if (checked) {
      selected.add(lotId);
    } else {
      selected.delete(lotId);
    }

    this.electionSelected.set(selected);
  }

  protected onApplyElection() {
    const disposition = this.electionDisposition();

    if (!disposition?.sourceRefId || this.electionSelected().size === 0) {
      return;
    }

    this.taxService
      .recompute({
        elections: [
          {
            dispositionRefId: disposition.sourceRefId,
            lotIds: [...this.electionSelected()]
          }
        ],
        year: this.year()
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        error: () => {
          this.errorMessage.set('Could not apply the lot election.');
        },
        next: () => {
          this.electionDisposition.set(null);
          this.load();
        }
      });
  }

  protected formatMoney(value: number | null | undefined): string {
    if (value === null || value === undefined) {
      return '—';
    }

    const sign = value < 0 ? '−' : '';

    return `${sign}$${Math.abs(value).toLocaleString('en-US', {
      maximumFractionDigits: 2,
      minimumFractionDigits: 2
    })}`;
  }

  protected formatSigned(value: number): string {
    if (value > 0) {
      return `+${this.formatMoney(value)} gain`;
    }

    if (value < 0) {
      return `${this.formatMoney(value)} loss`;
    }

    return `${this.formatMoney(0)} (no gain or loss)`;
  }

  protected formatDate(value: string): string {
    if (!value) {
      return '—';
    }

    return new Date(value).toLocaleDateString('en-US', {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
      year: 'numeric'
    });
  }
}
