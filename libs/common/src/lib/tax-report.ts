import {
  getForm8949Category,
  roundToCents,
  TaxAssetKind
} from './tax-helper';

/**
 * Form 8949 / Schedule D return-prep report builder (INTEGRATION_PLAN.md
 * §T.2 Phase T2, §T.1.5). Pure functions over normalized disposition
 * inputs so the API can build the same report from a persisted
 * computation run or from an in-memory engine run (years without rules
 * tables still get an exact gains/losses report — only the liability
 * estimate needs tables).
 *
 * Categorization is PER FRAGMENT (verification fix): a disposition that
 * consumes both a short-term and a long-term lot produces one 8949 row
 * per fragment, each categorized by that fragment's own term and that
 * lot's own basis-reporting status — never by "any fragment long-term".
 *
 * Coverage default (plan §T.1.5): a lot whose basis-reporting status is
 * genuinely unknown (null — e.g. crypto lots, where no 1099-DA basis
 * reporting is established) defaults to category C/F ("no 1099
 * received") and the row is flagged `coverageAssumed` so the UI and
 * the CSV label the assumption instead of hiding it.
 */

export type Form8949Category = 'A' | 'B' | 'C' | 'D' | 'E' | 'F';

export const FORM_8949_CATEGORIES: Form8949Category[] = [
  'A',
  'B',
  'C',
  'D',
  'E',
  'F'
];

export const FORM_8949_CATEGORY_DESCRIPTIONS: Record<
  Form8949Category,
  string
> = {
  A: 'Short-term — basis reported to the IRS (Form 1099-B/DA received)',
  B: 'Short-term — basis not reported to the IRS (Form 1099-B/DA received)',
  C: 'Short-term — no Form 1099-B/DA received',
  D: 'Long-term — basis reported to the IRS (Form 1099-B/DA received)',
  E: 'Long-term — basis not reported to the IRS (Form 1099-B/DA received)',
  F: 'Long-term — no Form 1099-B/DA received'
};

/**
 * The Form 8949 category of ONE fragment, from that fragment's own
 * term and that lot's own basis-reporting status. This is the single
 * categorization rule for the whole tax feature: the T2 report builder
 * below uses it per row, and the T1 dispositions list uses
 * `getDispositionForm8949Categories` — so the two surfaces can never
 * disagree about a sale.
 */
export function getFragmentForm8949Category(fragment: {
  basisReportedToIrs: boolean | null;
  isLongTerm: boolean;
}): Form8949Category {
  return getForm8949Category({
    basisReportedToIrs: fragment.basisReportedToIrs,
    has1099: fragment.basisReportedToIrs != null,
    isLongTerm: fragment.isLongTerm
  }) as Form8949Category;
}

/**
 * The distinct per-fragment categories of one disposition, in
 * canonical A–F order — e.g. ['A', 'E'] for a sale that consumed a
 * short-term covered lot and a long-term noncovered lot. A
 * disposition with no fragments (nothing matched) yields [].
 */
export function getDispositionForm8949Categories(
  fragments: { basisReportedToIrs: boolean | null; isLongTerm: boolean }[]
): Form8949Category[] {
  const present = new Set(fragments.map(getFragmentForm8949Category));

  return FORM_8949_CATEGORIES.filter((category) => {
    return present.has(category);
  });
}

export interface TaxReportFragmentInput {
  acquiredAt: Date;
  /** Covered vs noncovered for THIS lot; null = genuinely unknown */
  basisReportedToIrs: boolean | null;
  basisUsed: number;
  isLongTerm: boolean;
  lotId: string;
  quantity: number;
  washDisallowed: number;
}

export interface TaxReportDispositionInput {
  accountId: string | null;
  assetKey: string;
  assetKind: TaxAssetKind;
  disposedAt: Date;
  fragments: TaxReportFragmentInput[];
  /** Total matched proceeds of the disposition (net of sell fees) */
  proceeds: number;
  /** Total matched quantity of the disposition */
  quantity: number;
  source: string;
}

export interface TaxForm8949Row {
  /** Positive amount added back via the adjustment code (col. g) */
  adjustmentAmount: number;
  /** Form 8949 adjustment code(s), e.g. "W"; empty when none */
  adjustmentCodes: string;
  basis: number;
  category: Form8949Category;
  /** True when the category rests on the unknown-coverage default */
  coverageAssumed: boolean;
  dateAcquired: Date;
  dateSold: Date;
  description: string;
  gainLoss: number;
  isLongTerm: boolean;
  proceeds: number;
}

export interface TaxForm8949CategoryTotals {
  adjustmentAmount: number;
  basis: number;
  count: number;
  gainLoss: number;
  proceeds: number;
}

export interface TaxForm8949CategoryGroup {
  category: Form8949Category;
  description: string;
  rows: TaxForm8949Row[];
  totals: TaxForm8949CategoryTotals;
}

export interface TaxScheduleDSummary {
  /** Loss carried into next year; null when no rules tables exist */
  carryforwardOut: {
    longTermLoss: number;
    shortTermLoss: number;
  } | null;
  carryforwardIn: { longTermLoss: number; shortTermLoss: number };
  /** §1211(b) amount deducted this year; null without rules tables */
  lossDeductedThisYear: number | null;
  /** Schedule D line 15 — net long-term after carryover in */
  netLongTerm: number;
  /** Schedule D line 7 — net short-term after carryover in */
  netShortTerm: number;
  /** Schedule D line 16 — combined net capital gain / (loss) */
  netCapitalGainLoss: number;
  longTermFromForms: number;
  rulesAvailable: boolean;
  shortTermFromForms: number;
}

export interface TaxForm8949ReportData {
  categories: TaxForm8949CategoryGroup[];
  scheduleD: TaxScheduleDSummary;
  year: number;
}

function formatQuantity(quantity: number): string {
  return Number(quantity.toFixed(8)).toString();
}

function getDescription({
  assetKey,
  assetKind,
  quantity
}: {
  assetKey: string;
  assetKind: TaxAssetKind;
  quantity: number;
}): string {
  return assetKind === 'CRYPTO'
    ? `${formatQuantity(quantity)} ${assetKey}`
    : `${formatQuantity(quantity)} sh. ${assetKey}`;
}

const emptyTotals = (): TaxForm8949CategoryTotals => {
  return {
    adjustmentAmount: 0,
    basis: 0,
    count: 0,
    gainLoss: 0,
    proceeds: 0
  };
};

/**
 * Builds the per-fragment Form 8949 rows grouped by category plus the
 * Schedule D-style rollup. `capitalLossLimit` is the year's §1211(b)
 * limit for the user's filing status, or null when the year has no
 * rules tables — the report then still carries exact gains/losses and
 * the carryforward-in, but the loss-limit application and the
 * carryforward-out are reported as unavailable rather than invented.
 */
export function buildForm8949Report({
  capitalLossLimit,
  carryforwardIn = { longTermLoss: 0, shortTermLoss: 0 },
  dispositions,
  year
}: {
  capitalLossLimit: number | null;
  carryforwardIn?: { longTermLoss: number; shortTermLoss: number };
  dispositions: TaxReportDispositionInput[];
  year: number;
}): TaxForm8949ReportData {
  const groups = {} as Record<
    Form8949Category,
    TaxForm8949CategoryGroup
  >;

  for (const category of FORM_8949_CATEGORIES) {
    groups[category] = {
      category,
      description: FORM_8949_CATEGORY_DESCRIPTIONS[category],
      rows: [],
      totals: emptyTotals()
    };
  }

  const sorted = [...dispositions].sort((a, b) => {
    return a.disposedAt.getTime() - b.disposedAt.getTime();
  });

  for (const disposition of sorted) {
    for (const fragment of disposition.fragments) {
      const proceeds =
        disposition.quantity > 0
          ? roundToCents(
              (disposition.proceeds * fragment.quantity) /
                disposition.quantity
            )
          : 0;
      const basis = roundToCents(fragment.basisUsed);
      const adjustmentAmount = roundToCents(fragment.washDisallowed);
      const category = getFragmentForm8949Category(fragment);

      const row: TaxForm8949Row = {
        adjustmentAmount,
        adjustmentCodes: adjustmentAmount > 0 ? 'W' : '',
        basis,
        category,
        coverageAssumed: fragment.basisReportedToIrs == null,
        dateAcquired: fragment.acquiredAt,
        dateSold: disposition.disposedAt,
        description: getDescription({
          assetKey: disposition.assetKey,
          assetKind: disposition.assetKind,
          quantity: fragment.quantity
        }),
        gainLoss: roundToCents(proceeds - basis + adjustmentAmount),
        isLongTerm: fragment.isLongTerm,
        proceeds
      };

      const group = groups[category];
      group.rows.push(row);
      group.totals.adjustmentAmount = roundToCents(
        group.totals.adjustmentAmount + adjustmentAmount
      );
      group.totals.basis = roundToCents(group.totals.basis + basis);
      group.totals.count++;
      group.totals.gainLoss = roundToCents(
        group.totals.gainLoss + row.gainLoss
      );
      group.totals.proceeds = roundToCents(
        group.totals.proceeds + proceeds
      );
    }
  }

  const categories = FORM_8949_CATEGORIES.map((category) => {
    return groups[category];
  });

  const sumGainLoss = (cats: Form8949Category[]) => {
    return roundToCents(
      cats.reduce((sum, category) => {
        return sum + groups[category].totals.gainLoss;
      }, 0)
    );
  };

  const shortTermFromForms = sumGainLoss(['A', 'B', 'C']);
  const longTermFromForms = sumGainLoss(['D', 'E', 'F']);

  // Schedule D: carryovers enter on line 6 (short-term) and line 14
  // (long-term); lines 7 / 15 are the per-term nets; line 16 combines.
  const netShortTerm = roundToCents(
    shortTermFromForms - carryforwardIn.shortTermLoss
  );
  const netLongTerm = roundToCents(
    longTermFromForms - carryforwardIn.longTermLoss
  );
  const netCapitalGainLoss = roundToCents(netShortTerm + netLongTerm);

  let carryforwardOut: TaxScheduleDSummary['carryforwardOut'] = null;
  let lossDeductedThisYear: number | null = null;

  if (capitalLossLimit != null) {
    if (netCapitalGainLoss < 0) {
      // Same character logic as the T1 estimate (computeTaxEstimate):
      // cross-net first, deduct up to the limit, short-term character
      // is used first, the remainder carries forward. The T2 spec pins
      // this function and the estimate to identical outputs so the
      // report and the estimate can never disagree.
      let netST = netShortTerm;
      let netLT = netLongTerm;

      if (netST > 0 && netLT < 0) {
        const offset = Math.min(netST, -netLT);
        netST -= offset;
        netLT += offset;
      } else if (netLT > 0 && netST < 0) {
        const offset = Math.min(netLT, -netST);
        netLT -= offset;
        netST += offset;
      }

      lossDeductedThisYear = Math.min(
        capitalLossLimit,
        -netCapitalGainLoss
      );

      const shortLoss = Math.max(0, -netST);
      const longLoss = Math.max(0, -netLT);
      const deductedFromShort = Math.min(lossDeductedThisYear, shortLoss);
      const deductedFromLong = lossDeductedThisYear - deductedFromShort;

      carryforwardOut = {
        longTermLoss: roundToCents(longLoss - deductedFromLong),
        shortTermLoss: roundToCents(shortLoss - deductedFromShort)
      };
    } else {
      carryforwardOut = { longTermLoss: 0, shortTermLoss: 0 };
      lossDeductedThisYear = 0;
    }
  }

  return {
    categories,
    scheduleD: {
      carryforwardIn,
      carryforwardOut,
      lossDeductedThisYear,
      longTermFromForms,
      netCapitalGainLoss,
      netLongTerm,
      netShortTerm,
      rulesAvailable: capitalLossLimit != null,
      shortTermFromForms
    },
    year
  };
}

function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function csvEscape(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function csvMoney(value: number): string {
  return value.toFixed(2);
}

/**
 * Form 8949 facsimile as CSV: one row per fragment (the 8949 columns),
 * in category order, followed by per-category total rows and a grand
 * total row. Rows whose category rests on the unknown-coverage default
 * carry a note in the description.
 */
export function buildForm8949Csv(report: TaxForm8949ReportData): string {
  const lines: string[] = [
    [
      'Category',
      'Description',
      'Date Acquired',
      'Date Sold',
      'Proceeds',
      'Cost or Other Basis',
      'Adjustment Code',
      'Adjustment Amount',
      'Gain or (Loss)'
    ].join(',')
  ];

  let grand = emptyTotals();

  for (const group of report.categories) {
    for (const row of group.rows) {
      lines.push(
        [
          row.category,
          csvEscape(
            row.coverageAssumed
              ? `${row.description} (coverage unknown — assumed no 1099-B/DA basis reporting)`
              : row.description
          ),
          toIsoDate(row.dateAcquired),
          toIsoDate(row.dateSold),
          csvMoney(row.proceeds),
          csvMoney(row.basis),
          row.adjustmentCodes,
          csvMoney(row.adjustmentAmount),
          csvMoney(row.gainLoss)
        ].join(',')
      );
    }

    if (group.totals.count > 0) {
      lines.push(
        [
          group.category,
          csvEscape(`TOTAL — Category ${group.category}`),
          '',
          '',
          csvMoney(group.totals.proceeds),
          csvMoney(group.totals.basis),
          '',
          csvMoney(group.totals.adjustmentAmount),
          csvMoney(group.totals.gainLoss)
        ].join(',')
      );

      grand = {
        adjustmentAmount: roundToCents(
          grand.adjustmentAmount + group.totals.adjustmentAmount
        ),
        basis: roundToCents(grand.basis + group.totals.basis),
        count: grand.count + group.totals.count,
        gainLoss: roundToCents(grand.gainLoss + group.totals.gainLoss),
        proceeds: roundToCents(grand.proceeds + group.totals.proceeds)
      };
    }
  }

  lines.push(
    [
      '',
      csvEscape('TOTAL — All categories'),
      '',
      '',
      csvMoney(grand.proceeds),
      csvMoney(grand.basis),
      '',
      csvMoney(grand.adjustmentAmount),
      csvMoney(grand.gainLoss)
    ].join(',')
  );

  const { scheduleD } = report;
  lines.push('');
  lines.push(csvEscape('Schedule D summary'));
  lines.push(
    `Short-term total (categories A–C),${csvMoney(scheduleD.shortTermFromForms)}`
  );
  lines.push(
    `Short-term capital loss carryover in,${csvMoney(-scheduleD.carryforwardIn.shortTermLoss)}`
  );
  lines.push(`Net short-term (line 7),${csvMoney(scheduleD.netShortTerm)}`);
  lines.push(
    `Long-term total (categories D–F),${csvMoney(scheduleD.longTermFromForms)}`
  );
  lines.push(
    `Long-term capital loss carryover in,${csvMoney(-scheduleD.carryforwardIn.longTermLoss)}`
  );
  lines.push(`Net long-term (line 15),${csvMoney(scheduleD.netLongTerm)}`);
  lines.push(
    `Net capital gain or (loss) (line 16),${csvMoney(scheduleD.netCapitalGainLoss)}`
  );

  if (scheduleD.rulesAvailable) {
    lines.push(
      `Capital loss deducted this year (line 21),${csvMoney(-(scheduleD.lossDeductedThisYear ?? 0))}`
    );
    lines.push(
      `Carryforward to ${report.year + 1} — short-term,${csvMoney(scheduleD.carryforwardOut?.shortTermLoss ?? 0)}`
    );
    lines.push(
      `Carryforward to ${report.year + 1} — long-term,${csvMoney(scheduleD.carryforwardOut?.longTermLoss ?? 0)}`
    );
  } else {
    lines.push(
      `Loss limit and carryforward out unavailable — no rules tables configured for ${report.year}`
    );
  }

  return lines.join('\n') + '\n';
}

export interface TaxIncomeCsvEvent {
  accountId: string | null;
  assetKey: string;
  fmvPerUnit: number | null;
  fmvTotal: number | null;
  kind: string;
  occurredAt: Date;
  quantity: number;
}

/**
 * Per-event income schedule (staking / airdrop / mining / dividends /
 * interest) with FMV — the Schedule 1 / 1099 supporting detail.
 * Unpriced events are listed with an empty FMV and a note, never
 * zero-filled.
 */
export function buildIncomeEventsCsv(events: TaxIncomeCsvEvent[]): string {
  const lines: string[] = [
    [
      'Date',
      'Kind',
      'Asset',
      'Quantity',
      'FMV Per Unit (USD)',
      'FMV Total (USD)',
      'Account ID'
    ].join(',')
  ];

  const sorted = [...events].sort((a, b) => {
    return a.occurredAt.getTime() - b.occurredAt.getTime();
  });

  for (const event of sorted) {
    lines.push(
      [
        toIsoDate(event.occurredAt),
        event.kind,
        csvEscape(event.assetKey),
        formatQuantity(event.quantity),
        event.fmvPerUnit != null ? csvMoney(event.fmvPerUnit) : '',
        event.fmvTotal != null
          ? csvMoney(event.fmvTotal)
          : csvEscape('UNPRICED — excluded from totals'),
        event.accountId ?? ''
      ].join(',')
    );
  }

  return lines.join('\n') + '\n';
}
