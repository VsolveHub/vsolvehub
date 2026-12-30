"use client";

import {
  describeError,
  isPaymentPreviewChanged,
  usePaymentBox,
  type PaymentReference,
} from "@vsolve/query";
import { Badge, Button, ErrorState, formatMoney } from "@vsolve/ui";
import { useState } from "react";

import { completeOrOpenCheckout } from "@/features/payment/standalone-handoff";
import { AmountChangedNotice, PayBox } from "@/features/payment/view/pay-box";
import { getApiClient } from "@/lib/api/browser";

import { useApproveAmendment, useDeclineAmendment, type ScopeAmendment } from "../queries";

const BUSINESS_NAME = "Vsolve Hub";

/**
 * Extra work the professional asked for during the visit: what it is, what it costs, and the
 * Customer's yes (which is its own payment) or no. The first payment is never changed.
 *
 * Stays on screen after a yes that was not paid, so the payment can be finished or tried again.
 */
export function ExtraWork({
  amendment,
  bookingId,
  onSettled,
}: {
  amendment: ScopeAmendment;
  bookingId: string;
  /** Read the visit again: the payment may have landed. */
  onSettled: () => void;
}) {
  const approve = useApproveAmendment();
  const decline = useDeclineAmendment();
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState<unknown>(null);
  const busy = approve.isPending || decline.isPending || paying;
  const unpaid = amendment.status === "PROPOSED" || amendment.status === "PAYMENT_PENDING";
  // Also for a change that was approved but not paid: the box then shows what its open payment
  // holds, or prices a new one when the last attempt failed.
  const reference: PaymentReference | null = unpaid
    ? { kind: "SCOPE_AMENDMENT", reference_id: amendment.id }
    : null;
  const box = usePaymentBox(getApiClient(), reference);
  const toPay = box.preview?.to_pay_paise ?? null;

  if (reference === null) return null;

  async function handleApprove() {
    if (box.funding === null) return;
    setPayError(null);
    try {
      const result = await approve.mutateAsync({
        amendmentId: amendment.id,
        bookingId,
        funding: box.funding,
        needsNewPayment: amendment.status === "PAYMENT_PENDING" && !box.locked,
      });
      setPaying(true);
      await completeOrOpenCheckout(String(result.payment_attempt_id), { businessName: BUSINESS_NAME });
    } catch (error) {
      if (!isPaymentPreviewChanged(error)) setPayError(error);
    } finally {
      setPaying(false);
      // Paid, dismissed or refused: the server says where this change stands now.
      void box.refresh();
      onSettled();
    }
  }

  return (
    <section
      aria-labelledby="visit-extra-work"
      className="mt-6 flex flex-col gap-3 rounded-control border border-action/40 bg-action-surface/40 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="visit-extra-work" className="text-sm font-semibold text-text">
          Extra work requested
        </h2>
        <Badge tone="warning">
          {amendment.status === "PAYMENT_PENDING" ? "Payment pending" : "Your approval needed"}
        </Badge>
      </div>

      {amendment.reason ? <p className="text-sm leading-6 text-text-secondary">{amendment.reason}</p> : null}

      <ul className="flex flex-col gap-2 rounded-control border border-line bg-surface p-3 text-sm">
        {amendment.lines.map((line) => (
          <li key={line.id} className="flex justify-between gap-3">
            <span className="min-w-0 text-text">
              {line.label}
              {line.quantity > 1 ? ` × ${line.quantity}` : ""}
            </span>
            <span className="shrink-0 font-semibold tabular-nums text-text">{formatMoney(line.amount_paise)}</span>
          </li>
        ))}
      </ul>

      <p className="flex items-baseline justify-between border-t border-line pt-2 text-sm font-semibold text-text">
        <span>Extra total</span>
        <span className="text-base tabular-nums">{formatMoney(amendment.total_paise)}</span>
      </p>

      <PayBox box={box} reference={reference} />

      {isPaymentPreviewChanged(approve.error) ? (
        <AmountChangedNotice />
      ) : payError !== null || decline.isError ? (
        <ErrorState
          inline
          title="We could not finish this"
          message={describeError(payError ?? decline.error, payError !== null ? "financial" : "mutation").message}
        />
      ) : null}

      <div className="flex flex-wrap gap-3">
        <Button
          loading={approve.isPending || paying}
          loadingLabel={paying ? "Opening payment" : "Approving"}
          disabled={busy || box.funding === null}
          onClick={() => void handleApprove()}
        >
          {amendment.status === "PAYMENT_PENDING"
            ? toPay === null || toPay === 0
              ? "Finish payment"
              : `Pay ${formatMoney(toPay)}`
            : toPay === null
              ? "Approve and pay"
              : toPay === 0
                ? "Approve and confirm"
                : `Approve and pay ${formatMoney(toPay)}`}
        </Button>
        {amendment.status === "PROPOSED" ? (
          <Button
            variant="outline"
            loading={decline.isPending}
            loadingLabel="Declining"
            disabled={busy}
            onClick={() => decline.mutate({ amendmentId: amendment.id, bookingId })}
          >
            Decline
          </Button>
        ) : null}
      </div>
    </section>
  );
}
