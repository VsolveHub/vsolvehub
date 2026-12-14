// Ported from frontend/apps/customer/features/access/view/visit-plan-checkout.tsx
import { useCompleteOrOpenCheckout } from "@vsolve/mobile-core";
import { visitPlanPhase } from "@vsolve/query/native";
import { useState, type ReactNode } from "react";

import { useProfileCompletionGate } from "@/features/account/view/profile-completion-dialog";
import { recordLegalAcceptance } from "@/features/legal/acceptance";
import { AcceptanceNotice } from "@/features/legal/acceptance-notice";
import { useBookingTerms } from "@/features/legal/booking-terms";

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

  function startCheckout() {
    if (view === null || phase === null) return;
    checkout.mutate(
      { requirementId, planId: view.planId, isRetryAfterFailure: phase === "failed" },
      {
        onSuccess: (started) => {
          // Paying under the terms notice is the acceptance; record exactly what it named.
          recordLegalAcceptance(
            termsDocuments.map((document) => document.slug),
            "booking",
          );
          void handOffAttempt(started.payment_attempt_id);
        },
        onSettled: () => setPaying(false),
      },
    );
  }

  const controls: VisitPlanCheckoutControls = {
    openPayment: () => {
      if (view !== null && phase !== null) setPaying(true);
    },
    chargeableLabel: view?.chargeableLabel ?? null,
    isPending,
    error: checkout.error ?? handoffError,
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
          isPending={isPending}
          onConfirm={() => {
            setPaying(false);
            profileGate.run(startCheckout);
          }}
        />
      ) : null}
      {profileGate.dialog}
    </>
  );
}
