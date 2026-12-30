import { isPaid } from "@vsolve/query";
import { formatMoney } from "@vsolve/ui";

import { PaymentTotals } from "@/features/payment/view/payment-totals";
import type { RentalBooking } from "../model";

/** The bill of one rental, line by line, and once it is paid what was really paid and returned. */
export function RentalMoney({ booking }: { booking: RentalBooking }) {
  const summary = booking.payment_summary;
  return (
    <section
      aria-label="Payment"
      className="mt-4 space-y-2 rounded-control border border-line/60 bg-surface-sunken p-3.5 text-sm"
    >
      {booking.price_lines.map((line) => (
        <div key={line.code} className="flex justify-between gap-3">
          <span className="text-text-secondary">{line.label}</span>
          <span className="tabular-nums text-text">{formatMoney(line.amount_paise)}</span>
        </div>
      ))}
      {isPaid(summary) ? (
        <PaymentTotals summary={summary} />
      ) : (
        <div className="flex justify-between gap-3 border-t border-line pt-2 font-bold text-text">
          <span>
            {booking.status === "AWAITING_TRANSPORT_QUOTE" ? "Total before transport" : "Total"}
          </span>
          <span className="tabular-nums">{formatMoney(booking.amount_due_paise)}</span>
        </div>
      )}
    </section>
  );
}
