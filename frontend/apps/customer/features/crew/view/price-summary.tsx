import { cn } from "@vsolve/ui";

/**
 * What a crew booking costs, in three lines: the total, the booking fee, and the crew's money for
 * each day.
 *
 * The rate screen used to print the per-person-per-day rate and, for an event, call it "for the
 * whole event" — "₹900 for the whole event" on a 6-person, 2-day wedding that costs ₹10,800 — and
 * no screen before the receipt said what the whole booking costs. Every figure here is the
 * server's (`total_customer_paise`, `booking_fee_paise`, `lead_day_receipt_paise`); nothing is
 * added up on the client. The longer explanation — the per-person rate, refunds, paying the crew
 * directly, overtime — stays in Rate & terms.
 */

export interface PriceSummaryProps {
  totalLabel: string;
  bookingFeeLabel: string;
  /** The whole crew's money for one day. */
  leadDayReceiptLabel: string;
  headcount: number;
  days: number;
  /** "Booking fee" before booking; "Pay now" on the screen where it is paid. */
  feeLabel?: string;
  /** "6 people · 2 days" under the total, where nothing above already says it. */
  showSize?: boolean;
  /** The divider's colour: `line` on a plain card, `success-line` on the held offer. */
  tone?: "plain" | "success";
}

export function PriceSummary({
  totalLabel,
  bookingFeeLabel,
  leadDayReceiptLabel,
  headcount,
  days,
  feeLabel = "Booking fee",
  showSize = false,
  tone = "plain",
}: PriceSummaryProps) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm font-semibold text-text">Total</p>
        <p data-numeric className="text-xl font-extrabold text-text">
          {totalLabel}
        </p>
      </div>
      {showSize ? (
        <p className="mt-0.5 text-sm text-text-secondary">{crewSize(headcount, days)}</p>
      ) : null}

      <div className={cn("my-3 border-t", tone === "success" ? "border-success-line" : "border-line")} />

      <dl className="flex flex-col gap-1.5">
        <PriceRow label={feeLabel} value={bookingFeeLabel} />
        <PriceRow label={days === 1 ? "To the crew" : "To the crew, each day"} value={leadDayReceiptLabel} />
      </dl>
    </div>
  );
}

function PriceRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <dt className="text-text-secondary">{label}</dt>
      <dd data-numeric className="font-semibold text-text">
        {value}
      </dd>
    </div>
  );
}

/** "6 people · 2 days". */
export function crewSize(headcount: number, days: number): string {
  return `${headcount} ${headcount === 1 ? "person" : "people"} · ${days} ${days === 1 ? "day" : "days"}`;
}
