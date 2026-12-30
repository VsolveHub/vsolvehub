import {
  coinsLabel,
  countedPayments,
  duplicateNote,
  fundingRows,
  returnedRows,
  totalRows,
  type MoneyRow,
  type PaymentSummary,
} from "@vsolve/query";

import { Money } from "@/features/checkout/view/money";

function Row({ row, currency }: { row: MoneyRow; currency: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className={row.strong ? "text-base font-bold text-text" : "min-w-0 wrap-anywhere text-text-secondary"}>
        {row.label}
      </dt>
      <dd
        data-numeric
        className={`shrink-0 tabular-nums ${
          row.strong ? "text-lg font-extrabold text-text" : row.minus ? "text-success-text" : "text-text"
        }`}
      >
        {row.minus ? "−" : ""}
        <Money value={{ amount_paise: row.paise, currency }} />
      </dd>
    </div>
  );
}

function Section({ title, rows, currency }: { title: string; rows: MoneyRow[]; currency: string }) {
  if (rows.length === 0) return null;
  return (
    <div className="space-y-2 border-t border-line pt-3">
      <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted">{title}</h3>
      <dl className="space-y-2 text-sm">
        {rows.map((row) => (
          <Row key={row.key} row={row} currency={currency} />
        ))}
      </dl>
    </div>
  );
}

/**
 * Bill total, coupon, Total paid, how it was paid and what came back, for anything a Customer has
 * paid for. Every figure is a field of the server's payment summary.
 *
 * Payments for additional work are named above the total, because the lines a screen lists above
 * this only cover what was booked first.
 */
export function PaymentTotals({
  summary,
  showsReturned = true,
}: {
  summary: PaymentSummary;
  /** False where a refund card on the same screen already says it. */
  showsReturned?: boolean;
}) {
  const { currency } = summary;
  const payments = countedPayments(summary);
  const extra = payments.length > 1 ? payments.slice(1) : [];
  const duplicate = duplicateNote(summary);
  const returned = showsReturned ? returnedRows(summary) : [];
  return (
    <div className="space-y-3">
      <dl className="space-y-2 text-sm">
        {extra.map((payment) => (
          <Row
            key={payment.id}
            row={{ key: payment.id, label: payment.label, paise: payment.bill_paise }}
            currency={currency}
          />
        ))}
        {totalRows(summary).map((row) => (
          <Row key={row.key} row={row} currency={currency} />
        ))}
      </dl>
      <Section title="How you paid" rows={fundingRows(summary)} currency={currency} />
      <Section title="Returned to you" rows={returned} currency={currency} />
      {showsReturned && summary.coins_returned > 0 ? (
        <p className="text-sm text-text-secondary">{coinsLabel(summary.coins_returned)} returned</p>
      ) : null}
      {duplicate !== null ? (
        <p className="rounded-xl bg-info-surface p-3 text-sm text-info-text">{duplicate}</p>
      ) : null}
    </div>
  );
}
