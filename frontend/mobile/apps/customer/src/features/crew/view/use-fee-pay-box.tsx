// Ported from frontend/apps/customer/features/crew/view/use-fee-pay-box.tsx
import { getApiClient } from "@vsolve/mobile-core";
import { formatMoney } from "@vsolve/mobile-ui";
import { isPaymentPreviewChanged, usePaymentBox, type PaymentReference } from "@vsolve/query/native";
import type { ReactNode } from "react";

import { AmountChangedNotice, PayBox } from "@/features/payment/view/pay-box";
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
  return isPaymentPreviewChanged(error) ? <AmountChangedNotice /> : null;
}
