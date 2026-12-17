"use client";

import { isPaymentPreviewChanged, usePaymentBox, type PaymentReference } from "@vsolve/query";
import { formatMoney } from "@vsolve/ui";
import type { ReactNode } from "react";

import { PayBox } from "@/features/payment/view/pay-box";
import { getApiClient } from "@/lib/api/browser";
import { payLabel, type HeldOfferMoment } from "../model/held-offer";

/**
 * The pay box for a crew's booking fee, shared by the request page and the booking-fee route.
 *
 * `enabled` while an offer is held: only then is there a fee to price.
 */
export function useFeePayBox(requirementId: string, enabled: boolean) {
  const reference: PaymentReference | null = enabled
    ? { kind: "CREW_BOOKING_FEE", reference_id: requirementId }
    : null;
  const box = usePaymentBox(getApiClient(), reference);
  const toPay = box.preview?.to_pay_paise ?? null;

  return {
    /** `null` until the amount on screen is current. */
    funding: box.funding,
    refresh: box.refresh,
    payBox: reference ? <PayBox box={box} reference={reference} /> : null,
    label: (moment: HeldOfferMoment, feeLabel: string) =>
      toPay === 0 ? "Confirm" : payLabel(moment, toPay === null ? feeLabel : formatMoney(toPay)),
  };
}

/** Said in place of the generic refusal when the total moved under the button. */
export function feeAmountChangedNotice(error: unknown): ReactNode {
  return isPaymentPreviewChanged(error) ? (
    <p className="text-sm text-critical" role="alert">
      The amount changed. Check the new total, then pay. You have not been charged.
    </p>
  ) : null;
}
