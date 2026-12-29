// Ported from frontend/apps/partner/features/listings/use-partner-listing-mutations.ts (`subscribe`)
import { buyFromAppStore, useAppStoreShop, useCompleteOrOpenCheckout } from "@vsolve/mobile-core";
import { useMutation } from "@tanstack/react-query";
import { Alert } from "react-native";

import { purchaseSubscription } from "./queries";

export type PlanPurchaseOutcome = "active" | "submitted" | "preparing" | "cancelled" | "approval" | "processing";

const MESSAGES: Record<Exclude<PlanPurchaseOutcome, "cancelled">, { title: string; body: string }> = {
  active: { title: "Plan active", body: "Your plan is active." },
  submitted: {
    title: "Payment submitted",
    body: "Your plan turns on once Razorpay confirms the payment.",
  },
  preparing: {
    title: "Payment preparing",
    body: "Payment is still preparing. Try again in a moment.",
  },
  approval: {
    title: "Waiting for approval",
    body: "Your plan turns on when the purchase is approved in the App Store.",
  },
  processing: {
    title: "Payment received",
    body: "We are still turning your plan on. It shows here in a few minutes. Do not pay again.",
  },
};

/**
 * Buy a listing plan the way the web does: create the purchase, open Razorpay when it costs
 * money, and say what is true afterwards. A plan is active only once Razorpay confirms the
 * capture, so a closed checkout is never reported as an upgrade.
 *
 * On iPhone a paid plan is bought from Apple instead; Razorpay never opens there.
 *
 * `beforeCheckout` runs before Razorpay opens. Screens close their plan sheet there: iOS cannot
 * show the checkout over another modal.
 */
export function usePlanPurchase(options: { beforeCheckout: () => void; onSettled: () => void }) {
  const completeOrOpenCheckout = useCompleteOrOpenCheckout();
  const shop = useAppStoreShop();
  return useMutation({
    mutationFn: async (planId: string): Promise<PlanPurchaseOutcome> => {
      if (shop.active) {
        const product = shop.find({ kind: "JOB_PLAN", plan_id: planId });
        if (product) {
          const outcome = await buyFromAppStore(product);
          if (outcome === "delivered") return "active";
          return outcome === "pending" ? "approval" : outcome;
        }
      }
      const subscription = await purchaseSubscription(planId);
      if (!subscription.payment_attempt_id) return "active";
      if (shop.active) throw new Error("This plan is not available in the App Store yet.");
      options.beforeCheckout();
      const result = await completeOrOpenCheckout(String(subscription.payment_attempt_id));
      return result.mode === "pending" ? "preparing" : "submitted";
    },
    onSuccess: (outcome) => {
      if (outcome === "cancelled") return;
      Alert.alert(MESSAGES[outcome].title, MESSAGES[outcome].body);
    },
    onError: (error: unknown) => {
      Alert.alert(
        "Subscription error",
        error instanceof Error && error.message ? error.message : "Failed to buy the plan.",
      );
    },
    onSettled: () => options.onSettled(),
  });
}
