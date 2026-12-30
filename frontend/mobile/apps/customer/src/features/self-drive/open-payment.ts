// Ported from frontend/apps/customer/features/self-drive/open-payment.ts
import { useCompleteOrOpenCheckout } from "@vsolve/mobile-core";
import type { Landed } from "@vsolve/query/vehicle-booking";
import { useCallback } from "react";

/** Opens the payment window. "paid" is the window's word; the rental's own page asks the server. */
export function useOpenPayment(): (attemptId: string) => Promise<Landed> {
  const completeOrOpenCheckout = useCompleteOrOpenCheckout();
  return useCallback(
    async (attemptId) => {
      const result = await completeOrOpenCheckout(attemptId);
      if (result.mode === "checkout") return result.ended === "paid" ? "paid" : "closed";
      // A coupon and V Coins can cover the whole amount, with no window to open.
      return result.attempt.status === "CAPTURED" ? "paid" : null;
    },
    [completeOrOpenCheckout],
  );
}
