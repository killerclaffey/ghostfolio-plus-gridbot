import type { TaxProfile } from './interfaces/tax-profile.interface';
import type { TaxYearRules } from './tax-rules';

/**
 * US tax lot engine — pure functions (INTEGRATION_PLAN.md §T.4).
 *
 * Structural law implemented here (hard-coded, §T.8): §1222 term test,
 * FIFO lot matching within an account pool (per-wallet for crypto,
 * Reg. §1.1012-1(j)), specific-ID elections recorded per disposition,
 * §1091 wash-sale mechanics (61-day window, basis deferral into the
 * replacement lot, holding-period tacking, Rev. Rul. 2008-5 permanent
 * loss when the replacement buy is in a retirement account), Schedule D
 * netting, the $3,000 capital-loss limit with carryforward, §1(h)
 * preferential-rate stacking and the §1411 NIIT test. All rates and
 * thresholds come from the per-year rules config (tax-rules.ts).
 *
 * Documented v1 simplifications (disclosed in the UI, §T.8): wash-sale
 * matching on identical asset only (no options, no cross-ETF
 * "substantially identical" judgment); securities matched FIFO within
 * the selling account; USDT treated as USD 1:1; plain 0/15/20 schedule
 * (no 25%/28% buckets, no AMT); Michigan estimate from a federal-AGI
 * proxy at the flat configured rate.
 */

export type TaxAssetKind = 'CRYPTO' | 'FUND' | 'SECURITY';

export type TaxEventKind = 'BUY' | 'INCOME' | 'SELL';

export interface TaxSourceEvent {
  accountId: string | null;
  accountIsRetirement?: boolean;
  assetKey: string;
  assetKind: TaxAssetKind;
  /** Covered vs noncovered (1099-B/DA); drives the 8949 category */
  basisReportedToIrs?: boolean | null;
  date: Date;
  /** Buy: added to basis. Sell: deducted from proceeds. Income: unused */
  fee?: number;
  kind: TaxEventKind;
  quantity: number;
  source: string;
  sourceRefId: string;
  symbolProfileId?: string | null;
  /**
   * Buy: total purchase amount (quantity × price, before fee).
   * Sell: gross proceeds (quantity × price, before fee).
   * Income: total FMV at receipt.
   */
  totalAmount: number;
}

export interface TaxLotState {
  accountId: string | null;
  accountIsRetirement: boolean;
  acquiredAt: Date;
  assetKey: string;
  assetKind: TaxAssetKind;
  basisReportedToIrs: boolean | null;
  /** Days of holding period tacked on by wash sales (§1223(3)) */
  holdingPeriodTackedDays: number;
  id: string;
  /**
   * Basis at lot creation (event amount + buy fee), never mutated.
   * Wash-sale adjustments change `totalBasis`; `initialBasis` is what
   * a rebuild must feed back as the source event amount so re-running
   * the engine reproduces the run (notably for opening-balance lots,
   * whose source record is the materialized lot row itself).
   */
  initialBasis: number;
  quantityOpen: number;
  quantityTotal: number;
  source: string;
  sourceRefId: string;
  symbolProfileId?: string | null;
  /** Current total basis of the open quantity, incl. wash adjustments */
  totalBasis: number;
}

export interface TaxFragmentResult {
  basisUsed: number;
  isLongTerm: boolean;
  lotId: string;
  quantity: number;
  washDisallowed: number;
}

export interface TaxDispositionResult {
  accountId: string | null;
  assetKey: string;
  assetKind: TaxAssetKind;
  basis: number;
  disposedAt: Date;
  form8949Category: string;
  fragments: TaxFragmentResult[];
  gainLoss: number;
  hasUnmatchedQuantity: boolean;
  proceeds: number;
  quantity: number;
  source: string;
  sourceRefId: string;
  unmatchedQuantity: number;
  washDisallowed: number;
}

export interface TaxWashAdjustmentResult {
  basisAddedToReplacement: number;
  disallowedAmount: number;
  dispositionSourceRefId: string;
  fragmentLotId: string;
  holdingPeriodTackedDays: number;
  isPermanentLoss: boolean;
  replacementAccountId: string | null;
  replacementAccountIsRetirement: boolean;
  replacementLotId: string;
}

export interface TaxEngineResult {
  dispositions: TaxDispositionResult[];
  lots: TaxLotState[];
  washSaleAdjustments: TaxWashAdjustmentResult[];
  /** Crypto loss sales that would be wash sales if §1091 applied */
  wouldBeWashSales: TaxWashAdjustmentResult[];
}

const DAY_IN_MS = 24 * 60 * 60 * 1000;
const EPSILON = 1e-9;

export function getTaxLotId({
  source,
  sourceRefId
}: {
  source: string;
  sourceRefId: string;
}): string {
  return `${source}:${sourceRefId}`;
}

function startOfDayUtc(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

/**
 * §1222 term test at day granularity (acquisition day excluded,
 * disposition day included): long-term iff the disposition date is at
 * least the day after the one-year anniversary of the (tacking-adjusted)
 * acquisition date. Exactly one year is short-term.
 */
export function isLongTermHolding({
  acquiredAt,
  disposedAt,
  holdingPeriodTackedDays = 0
}: {
  acquiredAt: Date;
  disposedAt: Date;
  holdingPeriodTackedDays?: number;
}): boolean {
  const effectiveAcquired = new Date(
    startOfDayUtc(acquiredAt) - holdingPeriodTackedDays * DAY_IN_MS
  );
  const anniversary = Date.UTC(
    effectiveAcquired.getUTCFullYear() + 1,
    effectiveAcquired.getUTCMonth(),
    effectiveAcquired.getUTCDate()
  );

  return startOfDayUtc(disposedAt) > anniversary;
}

/** Calendar date on which an open lot flips to long-term */
export function getLongTermDate({
  acquiredAt,
  holdingPeriodTackedDays = 0
}: {
  acquiredAt: Date;
  holdingPeriodTackedDays?: number;
}): Date {
  const effectiveAcquired = new Date(
    startOfDayUtc(acquiredAt) - holdingPeriodTackedDays * DAY_IN_MS
  );

  return new Date(
    Date.UTC(
      effectiveAcquired.getUTCFullYear() + 1,
      effectiveAcquired.getUTCMonth(),
      effectiveAcquired.getUTCDate()
    ) +
      DAY_IN_MS
  );
}

function getPoolKey({
  accountId,
  assetKey
}: {
  accountId: string | null;
  assetKey: string;
}): string {
  return `${accountId ?? 'unassigned'}|${assetKey}`;
}

function compareEvents(a: TaxSourceEvent, b: TaxSourceEvent): number {
  const byDate = a.date.getTime() - b.date.getTime();

  if (byDate !== 0) {
    return byDate;
  }

  // Acquisitions settle before dispositions at the same timestamp
  const rank = (event: TaxSourceEvent) => {
    return event.kind === 'SELL' ? 1 : 0;
  };
  const byKind = rank(a) - rank(b);

  if (byKind !== 0) {
    return byKind;
  }

  return a.sourceRefId.localeCompare(b.sourceRefId);
}

/**
 * Runs the lot ledger over the full event history (all years — lots
 * carry over). Deterministic: same inputs, same outputs.
 *
 * `elections` maps a disposition's sourceRefId to the lot ids to
 * consume, in order (specific identification). Lots not listed, or any
 * remainder, fall back to FIFO within the pool.
 */
export function runTaxLotEngine({
  cryptoWashSaleAppliesFrom = null,
  elections = {},
  events
}: {
  cryptoWashSaleAppliesFrom?: Date | null;
  elections?: Record<string, string[]>;
  events: TaxSourceEvent[];
}): TaxEngineResult {
  const sortedEvents = [...events].sort(compareEvents);
  const lots: TaxLotState[] = [];
  const lotsById = new Map<string, TaxLotState>();
  const lotsByPool = new Map<string, TaxLotState[]>();
  const dispositions: TaxDispositionResult[] = [];

  const registerLot = (lot: TaxLotState) => {
    lots.push(lot);
    lotsById.set(lot.id, lot);

    const poolKey = getPoolKey(lot);
    const pool = lotsByPool.get(poolKey) ?? [];
    pool.push(lot);
    lotsByPool.set(poolKey, pool);
  };

  for (const event of sortedEvents) {
    if (event.kind === 'BUY' || event.kind === 'INCOME') {
      const lot: TaxLotState = {
        accountId: event.accountId,
        accountIsRetirement: event.accountIsRetirement ?? false,
        acquiredAt: event.date,
        assetKey: event.assetKey,
        assetKind: event.assetKind,
        basisReportedToIrs: event.basisReportedToIrs ?? null,
        holdingPeriodTackedDays: 0,
        id: getTaxLotId(event),
        initialBasis:
          event.kind === 'BUY'
            ? event.totalAmount + (event.fee ?? 0)
            : event.totalAmount,
        quantityOpen: event.quantity,
        quantityTotal: event.quantity,
        source: event.source,
        sourceRefId: event.sourceRefId,
        symbolProfileId: event.symbolProfileId ?? null,
        totalBasis:
          event.kind === 'BUY'
            ? event.totalAmount + (event.fee ?? 0)
            : event.totalAmount
      };

      registerLot(lot);
      continue;
    }

    // SELL
    const proceeds = event.totalAmount - (event.fee ?? 0);
    const pool =
      lotsByPool.get(getPoolKey(event))?.filter((lot) => {
        return lot.quantityOpen > EPSILON;
      }) ?? [];

    const electedIds = elections[event.sourceRefId] ?? [];
    const electedLots = electedIds
      .map((id) => lotsById.get(id))
      .filter((lot): lot is TaxLotState => {
        return (
          !!lot && lot.quantityOpen > EPSILON && pool.includes(lot)
        );
      });
    const orderedLots = [
      ...electedLots,
      ...pool.filter((lot) => {
        return !electedLots.includes(lot);
      })
    ];

    let remaining = event.quantity;
    const fragments: TaxFragmentResult[] = [];

    for (const lot of orderedLots) {
      if (remaining <= EPSILON) {
        break;
      }

      const quantity = Math.min(remaining, lot.quantityOpen);
      const basisUsed =
        lot.quantityOpen > EPSILON
          ? (lot.totalBasis / lot.quantityOpen) * quantity
          : 0;

      lot.quantityOpen -= quantity;
      lot.totalBasis -= basisUsed;
      remaining -= quantity;

      fragments.push({
        basisUsed,
        isLongTerm: isLongTermHolding({
          acquiredAt: lot.acquiredAt,
          disposedAt: event.date,
          holdingPeriodTackedDays: lot.holdingPeriodTackedDays
        }),
        lotId: lot.id,
        quantity,
        washDisallowed: 0
      });
    }

    const matchedQuantity = event.quantity - remaining;
    const basis = fragments.reduce((sum, fragment) => {
      return sum + fragment.basisUsed;
    }, 0);
    const matchedProceeds =
      event.quantity > 0 ? (proceeds * matchedQuantity) / event.quantity : 0;

    dispositions.push({
      accountId: event.accountId,
      assetKey: event.assetKey,
      assetKind: event.assetKind,
      basis,
      disposedAt: event.date,
      form8949Category: getForm8949Category({
        basisReportedToIrs: ((): boolean | null => {
          const flags = fragments.map((fragment) => {
            return lotsById.get(fragment.lotId)?.basisReportedToIrs ?? null;
          });

          if (flags.length === 0) {
            return event.basisReportedToIrs ?? null;
          }

          if (flags.some((flag) => flag === false)) {
            return false;
          }

          return flags.every((flag) => flag === true) ? true : null;
        })(),
        has1099:
          fragments.length > 0
            ? fragments.some((fragment) => {
                return (
                  lotsById.get(fragment.lotId)?.basisReportedToIrs != null
                );
              })
            : event.basisReportedToIrs != null,
        isLongTerm: fragments.some((fragment) => fragment.isLongTerm)
      }),
      fragments,
      gainLoss: matchedProceeds - basis,
      hasUnmatchedQuantity: remaining > EPSILON,
      proceeds: matchedProceeds,
      quantity: matchedQuantity,
      source: event.source,
      sourceRefId: event.sourceRefId,
      unmatchedQuantity: Math.max(0, remaining),
      washDisallowed: 0
    });
  }

  // Wash-sale pass (§1091). Runs after matching because replacement
  // shares can be acquired up to 30 days after the sale.
  const washSaleAdjustments: TaxWashAdjustmentResult[] = [];
  const wouldBeWashSales: TaxWashAdjustmentResult[] = [];
  const replacementUsedByLotId = new Map<string, number>();

  for (let dispositionIndex = 0; dispositionIndex < dispositions.length; dispositionIndex++) {
    const disposition = dispositions[dispositionIndex];

    // §1091 applies per share, not per disposition: a disposition with
    // a net gain can still contain a loss fragment that is washed, so
    // there is deliberately no disposition-level gain gate here — the
    // fragment-level loss test below decides.
    const isCrypto = disposition.assetKind === 'CRYPTO';
    const washApplies =
      !isCrypto ||
      (cryptoWashSaleAppliesFrom !== null &&
        startOfDayUtc(disposition.disposedAt) >=
          startOfDayUtc(cryptoWashSaleAppliesFrom));

    const windowStart = disposition.disposedAt.getTime() - 30 * DAY_IN_MS;
    const windowEnd = disposition.disposedAt.getTime() + 30 * DAY_IN_MS;

    const candidates = lots
      .filter((lot) => {
        return (
          lot.assetKey === disposition.assetKey &&
          lot.acquiredAt.getTime() >= windowStart &&
          lot.acquiredAt.getTime() <= windowEnd
        );
      })
      .sort((a, b) => {
        return a.acquiredAt.getTime() - b.acquiredAt.getTime();
      });

    for (const fragment of disposition.fragments) {
      const fragmentProceeds =
        disposition.quantity > 0
          ? (disposition.proceeds * fragment.quantity) / disposition.quantity
          : 0;
      const fragmentLoss = fragmentProceeds - fragment.basisUsed;

      if (fragmentLoss >= 0) {
        continue;
      }

      let lossSharesRemaining = fragment.quantity;
      const lossPerShare = -fragmentLoss / fragment.quantity;
      const soldLot = lotsById.get(fragment.lotId);

      for (const candidate of candidates) {
        if (lossSharesRemaining <= EPSILON) {
          break;
        }

        let available = candidate.quantityTotal;
        available -= replacementUsedByLotId.get(candidate.id) ?? 0;

        // The shares sold in this very disposition cannot replace
        // themselves
        if (candidate.id === fragment.lotId) {
          available -= fragment.quantity;
        }

        if (available <= EPSILON) {
          continue;
        }

        const matchedShares = Math.min(lossSharesRemaining, available);
        const disallowed = matchedShares * lossPerShare;
        const isPermanentLoss = candidate.accountIsRetirement;
        const tackedDays =
          soldLot != null
            ? Math.max(
                0,
                Math.floor(
                  (startOfDayUtc(disposition.disposedAt) -
                    startOfDayUtc(soldLot.acquiredAt)) /
                    DAY_IN_MS
                )
              )
            : 0;

        replacementUsedByLotId.set(
          candidate.id,
          (replacementUsedByLotId.get(candidate.id) ?? 0) + matchedShares
        );

        const adjustment: TaxWashAdjustmentResult = {
          basisAddedToReplacement: isPermanentLoss ? 0 : disallowed,
          disallowedAmount: disallowed,
          dispositionSourceRefId: disposition.sourceRefId,
          fragmentLotId: fragment.lotId,
          holdingPeriodTackedDays: isPermanentLoss ? 0 : tackedDays,
          isPermanentLoss,
          replacementAccountId: candidate.accountId,
          replacementAccountIsRetirement: candidate.accountIsRetirement,
          replacementLotId: candidate.id
        };

        if (washApplies) {
          washSaleAdjustments.push(adjustment);
          fragment.washDisallowed += disallowed;
          disposition.washDisallowed += disallowed;

          if (!isPermanentLoss) {
            // The disallowed basis attaches to the matched replacement
            // shares (§1091(d)). Shares of the replacement lot that were
            // already sold in a later disposition carry their portion
            // into that disposition's basis (and term, via tacking);
            // the remainder stays with the shares still open. Without
            // this, a later sale of the replacement lot would report a
            // gain overstated by the full disallowed amount.
            const perShare =
              matchedShares > 0 ? disallowed / matchedShares : 0;
            let sharesToPlace = matchedShares;
            let basisToPlace = disallowed;

            for (
              let laterIndex = dispositionIndex + 1;
              laterIndex < dispositions.length;
              laterIndex++
            ) {
              if (basisToPlace <= EPSILON || sharesToPlace <= EPSILON) {
                break;
              }

              const later = dispositions[laterIndex];

              for (const laterFragment of later.fragments) {
                if (laterFragment.lotId !== candidate.id) {
                  continue;
                }

                const shares = Math.min(
                  laterFragment.quantity,
                  sharesToPlace
                );

                if (shares <= EPSILON) {
                  continue;
                }

                const basisPortion = perShare * shares;
                laterFragment.basisUsed += basisPortion;
                later.basis += basisPortion;
                later.gainLoss -= basisPortion;

                if (shares >= laterFragment.quantity - EPSILON) {
                  laterFragment.isLongTerm = isLongTermHolding({
                    acquiredAt: candidate.acquiredAt,
                    disposedAt: later.disposedAt,
                    holdingPeriodTackedDays:
                      candidate.holdingPeriodTackedDays + tackedDays
                  });
                }

                sharesToPlace -= shares;
                basisToPlace -= basisPortion;
              }
            }

            candidate.totalBasis += basisToPlace;
            candidate.holdingPeriodTackedDays += tackedDays;
          }
        } else {
          wouldBeWashSales.push(adjustment);
        }

        lossSharesRemaining -= matchedShares;
      }
    }

    if (washApplies) {
      disposition.gainLoss += disposition.washDisallowed;
    }
  }

  return { dispositions, lots, washSaleAdjustments, wouldBeWashSales };
}

export function getForm8949Category({
  basisReportedToIrs,
  has1099,
  isLongTerm
}: {
  basisReportedToIrs: boolean | null;
  has1099: boolean;
  isLongTerm: boolean;
}): string {
  if (!has1099) {
    return isLongTerm ? 'F' : 'C';
  }

  if (basisReportedToIrs) {
    return isLongTerm ? 'D' : 'A';
  }

  return isLongTerm ? 'E' : 'B';
}

export interface TaxEstimateInput {
  carryforwardIn?: { longTermLoss: number; shortTermLoss: number };
  dividendIncome?: number;
  interestIncome?: number;
  longTermGainLoss: number;
  profile: TaxProfile;
  rules: TaxYearRules;
  shortTermGainLoss: number;
  stakingIncome?: number;
}

export interface TaxEstimateLine {
  amount: number;
  key: string;
  label: string;
}

export interface TaxEstimateResult {
  carryforwardIn: { longTermLoss: number; shortTermLoss: number };
  carryforwardOut: { longTermLoss: number; shortTermLoss: number };
  estimatedFederalTax: number;
  estimatedNiit: number;
  estimatedStateTax: number;
  estimatedTotalTax: number;
  lines: TaxEstimateLine[];
  lossDeductedThisYear: number;
  netLongTerm: number;
  netShortTerm: number;
  niitApplied: boolean;
  profileComplete: boolean;
  taxableIncome: number;
}

function getOrdinaryTax({
  brackets,
  taxableIncome
}: {
  brackets: TaxYearRules['ordinaryBrackets']['SINGLE'];
  taxableIncome: number;
}): number {
  let tax = 0;
  let lowerBound = 0;

  for (const band of brackets) {
    if (taxableIncome <= lowerBound) {
      break;
    }

    tax += (Math.min(taxableIncome, band.upTo) - lowerBound) * band.rate;
    lowerBound = band.upTo;
  }

  return tax;
}

/**
 * §1(h) stacking: preferential-rate gain sits on top of ordinary
 * taxable income; the 0% band fills first, then 15%, then 20%.
 */
export function getPreferentialTax({
  filingStatus,
  ordinaryTaxableIncome,
  preferentialAmount,
  rules
}: {
  filingStatus: keyof TaxYearRules['capitalGainThresholds'];
  ordinaryTaxableIncome: number;
  preferentialAmount: number;
  rules: TaxYearRules;
}): number {
  if (preferentialAmount <= 0) {
    return 0;
  }

  const thresholds = rules.capitalGainThresholds[filingStatus];
  let position = Math.max(0, ordinaryTaxableIncome);
  let remaining = preferentialAmount;
  let tax = 0;

  const zeroBand = Math.max(0, thresholds.zeroPercentUpTo - position);
  const inZero = Math.min(zeroBand, remaining);
  position += inZero;
  remaining -= inZero;

  const fifteenBand = Math.max(0, thresholds.fifteenPercentUpTo - position);
  const inFifteen = Math.min(fifteenBand, remaining);
  tax += inFifteen * 0.15;
  position += inFifteen;
  remaining -= inFifteen;

  tax += remaining * 0.2;

  return tax;
}

export function computeTaxEstimate(input: TaxEstimateInput): TaxEstimateResult {
  const { profile, rules } = input;
  const filingStatus = profile.filingStatus ?? 'SINGLE';
  const brackets = rules.ordinaryBrackets[filingStatus];
  const carryforwardIn = input.carryforwardIn ?? {
    longTermLoss: 0,
    shortTermLoss: 0
  };

  // Apply prior-year carryforwards, then Schedule D netting
  let netShortTerm = input.shortTermGainLoss - carryforwardIn.shortTermLoss;
  let netLongTerm = input.longTermGainLoss - carryforwardIn.longTermLoss;

  if (netShortTerm > 0 && netLongTerm < 0) {
    const offset = Math.min(netShortTerm, -netLongTerm);
    netShortTerm -= offset;
    netLongTerm += offset;
  } else if (netLongTerm > 0 && netShortTerm < 0) {
    const offset = Math.min(netLongTerm, -netShortTerm);
    netLongTerm -= offset;
    netShortTerm += offset;
  }

  const stakingIncome = input.stakingIncome ?? 0;
  const dividendIncome = input.dividendIncome ?? 0;
  const interestIncome = input.interestIncome ?? 0;
  const appIncome = stakingIncome + dividendIncome + interestIncome;

  const profileComplete =
    profile.filingStatus != null &&
    profile.estimatedOtherTaxableIncome != null;
  const otherIncome = profile.estimatedOtherTaxableIncome ?? 0;

  const lines: TaxEstimateLine[] = [];
  let lossDeductedThisYear = 0;
  let carryforwardOut = { longTermLoss: 0, shortTermLoss: 0 };
  let federalTax = 0;
  let taxableIncome = 0;

  const netCapital = netShortTerm + netLongTerm;

  if (netCapital < 0) {
    // Net capital loss: deduct up to the §1211(b) limit against other
    // income; the rest carries forward, short-term character first
    const limit = rules.capitalLossLimit[filingStatus];
    lossDeductedThisYear = Math.min(limit, -netCapital);

    const shortLoss = Math.max(0, -netShortTerm);
    const longLoss = Math.max(0, -netLongTerm);
    const deductedFromShort = Math.min(lossDeductedThisYear, shortLoss);
    const deductedFromLong = lossDeductedThisYear - deductedFromShort;
    carryforwardOut = {
      longTermLoss: longLoss - deductedFromLong,
      shortTermLoss: shortLoss - deductedFromShort
    };

    taxableIncome = Math.max(
      0,
      otherIncome + appIncome - lossDeductedThisYear
    );
    federalTax = profileComplete
      ? getOrdinaryTax({ brackets, taxableIncome })
      : 0;

    lines.push({
      amount: netCapital,
      key: 'netCapitalLoss',
      label: 'Net capital loss'
    });
    lines.push({
      amount: -lossDeductedThisYear,
      key: 'lossDeduction',
      label: `Capital loss deducted this year (limit $${limit.toLocaleString('en-US')})`
    });
  } else {
    const ordinaryBase = Math.max(0, otherIncome + appIncome + netShortTerm);
    const preferentialAmount = Math.max(0, netLongTerm);
    taxableIncome = ordinaryBase + preferentialAmount;

    if (profileComplete) {
      federalTax =
        getOrdinaryTax({ brackets, taxableIncome: ordinaryBase }) +
        getPreferentialTax({
          filingStatus,
          ordinaryTaxableIncome: ordinaryBase,
          preferentialAmount,
          rules
        });
    }

    lines.push({
      amount: netShortTerm,
      key: 'netShortTerm',
      label: 'Net short-term gain / loss (ordinary rates)'
    });
    lines.push({
      amount: netLongTerm,
      key: 'netLongTerm',
      label: 'Net long-term gain / loss (preferential rates)'
    });
  }

  if (stakingIncome !== 0) {
    lines.push({
      amount: stakingIncome,
      key: 'stakingIncome',
      label: 'Staking income (ordinary)'
    });
  }

  if (dividendIncome !== 0 || interestIncome !== 0) {
    lines.push({
      amount: dividendIncome + interestIncome,
      key: 'otherInvestmentIncome',
      label: 'Dividend and interest income (ordinary, provisional)'
    });
  }

  // NIIT (§1411): 3.8% on the lesser of net investment income or the
  // MAGI excess over the threshold. Staking excluded in v1 (disclosed).
  const magi =
    profile.estimatedMagi ?? otherIncome + appIncome + Math.max(0, netCapital);
  const niitThreshold = rules.niitThresholds[filingStatus];
  const netInvestmentIncome =
    Math.max(0, netCapital) + dividendIncome + interestIncome;
  const niitApplied = profileComplete && magi > niitThreshold;
  const estimatedNiit = niitApplied
    ? rules.niitRate *
      Math.min(netInvestmentIncome, magi - niitThreshold)
    : 0;

  if (niitApplied && estimatedNiit > 0) {
    lines.push({
      amount: estimatedNiit,
      key: 'niit',
      label: 'Net investment income tax (3.8%)'
    });
  }

  // Michigan: flat rate on a federal-AGI proxy (disclosed
  // simplification), plus the configurable city rate.
  let estimatedStateTax = 0;

  if (profile.includeStateEstimate) {
    const stateBase = Math.max(
      0,
      otherIncome + appIncome + netCapital
    );
    const ratePct =
      rules.michiganRatePct + (profile.cityTaxRatePct ?? 0);
    estimatedStateTax = (stateBase * ratePct) / 100;

    lines.push({
      amount: estimatedStateTax,
      key: 'state',
      label: `Michigan estimate (${ratePct.toFixed(2)}% flat, AGI proxy)`
    });
  }

  lines.push({
    amount: federalTax,
    key: 'federal',
    label: 'Estimated federal tax on tracked activity'
  });

  return {
    carryforwardIn,
    carryforwardOut,
    estimatedFederalTax: federalTax,
    estimatedNiit,
    estimatedStateTax,
    estimatedTotalTax: federalTax + estimatedNiit + estimatedStateTax,
    lines,
    lossDeductedThisYear,
    netLongTerm,
    netShortTerm,
    niitApplied,
    profileComplete,
    taxableIncome
  };
}

export function roundToCents(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Realized gain/loss split by term for one tax year, computed at
 * fragment level (a single disposition routinely mixes both terms).
 * Wash-disallowed amounts are added back per fragment, so a fully
 * washed loss contributes 0.
 */
export function getRealizedGainLossByTerm({
  dispositions,
  year
}: {
  dispositions: TaxDispositionResult[];
  year: number;
}): { longTerm: number; shortTerm: number } {
  let longTerm = 0;
  let shortTerm = 0;

  for (const disposition of dispositions) {
    if (disposition.disposedAt.getUTCFullYear() !== year) {
      continue;
    }

    for (const fragment of disposition.fragments) {
      const allocatedProceeds =
        disposition.quantity > 0
          ? (disposition.proceeds * fragment.quantity) /
            disposition.quantity
          : 0;
      const gainLoss =
        allocatedProceeds - fragment.basisUsed + fragment.washDisallowed;

      if (fragment.isLongTerm) {
        longTerm += gainLoss;
      } else {
        shortTerm += gainLoss;
      }
    }
  }

  return { longTerm, shortTerm };
}
