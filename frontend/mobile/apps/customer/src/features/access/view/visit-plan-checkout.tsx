// Ported from frontend/apps/customer/features/access/view/visit-plan-checkout.tsx
import { getApiClient, useCompleteOrOpenCheckout } from "@vsolve/mobile-core";
import {
  isPaymentPreviewChanged,
  usePaymentBox,
  visitPlanPhase,
  type PaymentFunding,
  type PaymentReference,
} from "@vsolve/query/native";
import { useState, type ReactNode } from "react";
import { View } from "react-native";

import { useProfileCompletionGate } from "@/features/account/view/profile-completion-dialog";
import { recordLegalAcceptance } from "@/features/legal/acceptance";
import { AcceptanceNotice } from "@/features/legal/acceptance-notice";
import { useBookingTerms } from "@/features/legal/booking-terms";
import { AmountChangedNotice, PayBox } from "@/features/payment/view/pay-box";

import { toPlanCheckoutView, toVisitTrackerView } from "../adapters";
import { useStartVisitPlanCheckout, type VisitPlanState } from "../queries";
import { VisitPaymentDialog } from "./visit-payment-dialog";

/**
 * Owns paying for a visit plan: the per-visit breakdown dialog, the profile gate, the checkout
 * command and the hand-off to payment — and hands its controls to whatever draws the plan.
 */
export interface VisitPlanCheckoutControls {
  openPayment: () => void;
  chargeableLabel: string | null;
  isPending: boolean;
  error: unknown;
  canResumePayment: boolean;
  resumePayment: () => void;
}

export interface VisitPlanCheckoutProps {
  requirementId: string;
  /** The request's category: the payment dialog names its service terms. */
  categorySlug?: string;
  state: VisitPlanState | null;
  /** Re-reads the plan after a hand-off, so the screen shows what the payment did. */
  onSettled?: () => void;
  children: (controls: VisitPlanCheckoutControls) => ReactNode;
}

export function VisitPlanCheckout({
  requirementId,
  state,
  categorySlug,
  onSettled,
  children,
}: VisitPlanCheckoutProps) {
  const profileGate = useProfileCompletionGate("payment");
  const termsDocuments = useBookingTerms(categorySlug ? [categorySlug] : []).data ?? [];
  const checkout = useStartVisitPlanCheckout();
  const completeOrOpenCheckout = useCompleteOrOpenCheckout();
  const [paying, setPaying] = useState(false);
  const [isHandingOff, setIsHandingOff] = useState(false);
  const [handoffError, setHandoffError] = useState<unknown>(null);
  // Priced only while the payment dialog is open.
  const reference: PaymentReference | null = paying
    ? { kind: "VISIT_PLAN", reference_id: requirementId }
    : null;
  const box = usePaymentBox(getApiClient(), reference);
  const amountChanged = isPaymentPreviewChanged(checkout.error);

  const phase = state === null ? null : visitPlanPhase(state);
  const view = state === null ? null : toPlanCheckoutView(state);
  const tracker = state === null ? null : toVisitTrackerView(state);
  const paymentAttemptId = state?.plan?.payment_attempt_id ?? null;
  const canResumePayment = state?.plan?.status === "PENDING" && paymentAttemptId !== null;
  const isPending = checkout.isPending || isHandingOff;

  async function handOffAttempt(attemptId: string) {
    setHandoffError(null);
    setIsHandingOff(true);
    try {
      await completeOrOpenCheckout(String(attemptId));
      onSettled?.();
    } catch (error) {
      setHandoffError(error);
    } finally {
      setIsHandingOff(false);
    }
  }

  function startCheckout(funding: PaymentFunding) {
    if (view === null || phase === null) return;
    checkout.mutate(
      { requirementId, planId: view.planId, isRetryAfterFailure: phase === "failed", funding },
      {
        onSuccess: (started) => {
          // Paying under the terms notice is the acceptance; record exactly what it named.
          recordLegalAcceptance(
            termsDocuments.map((document) => document.slug),
            "booking",
          );
          void handOffAttempt(started.payment_attempt_id);
        },
        onError: (error) => {
          if (!isPaymentPreviewChanged(error)) return;
          // Back to the dialog, which shows the new total.
          void box.refresh();
          setPaying(true);
        },
      },
    );
  }

  const controls: VisitPlanCheckoutControls = {
    openPayment: () => {
      if (view !== null && phase !== null) setPaying(true);
    },
    chargeableLabel: view?.chargeableLabel ?? null,
    isPending,
    error: (amountChanged ? null : checkout.error) ?? handoffError,
    canResumePayment,
    resumePayment: () => {
      if (paymentAttemptId !== null) {
        profileGate.run(() => void handOffAttempt(paymentAttemptId));
      }
    },
  };

  return (
    <>
      {children(controls)}
      {view !== null ? (
        <VisitPaymentDialog
          open={paying}
          onOpenChange={setPaying}
          planSize={view.planSize}
          chargeableLabel={view.chargeableLabel}
          creditLabel={view.creditLabel}
          rows={tracker?.rows ?? []}
          termsNotice={<AcceptanceNotice action="paying" documents={termsDocuments} />}
          payBox={
            reference ? (
              <View>
                {amountChanged ? <AmountChangedNotice /> : null}
                <PayBox box={box} reference={reference} />
              </View>
            ) : null
          }
          toPayPaise={box.preview?.to_pay_paise ?? null}
          payDisabled={box.funding === null}
          isPending={isPending}
          onConfirm={() => {
            const funding = box.funding;
            if (funding === null) return;
            setPaying(false);
            profileGate.run(() => startCheckout(funding));
          }}
        />
      ) : null}
      {profileGate.dialog}
    </>
  );
}
