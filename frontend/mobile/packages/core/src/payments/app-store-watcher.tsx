import { useEffect } from "react";
import { AppState } from "react-native";

import { useQueryClient } from "@tanstack/react-query";
import { storeKit } from "@vsolve/mobile-store-kit";

import { useAuthStore } from "../auth/auth-store";
import { deliverQuietly, deliverUnfinishedPurchases, usesAppStore } from "./app-store";

/**
 * Mounted once at the app root. Finishes purchases that did not complete on their screen: the app
 * closed, the connection dropped, or a parent approved it later. Does nothing off iPhone.
 */
export function AppStorePurchaseWatcher() {
  const signedIn = useAuthStore((state) => state.status === "signedIn");
  const queryClient = useQueryClient();

  useEffect(() => {
    const store = usesAppStore() && signedIn ? storeKit() : null;
    if (!store) return;
    const sweep = () => {
      deliverUnfinishedPurchases().then(
        (count) => (count > 0 ? queryClient.invalidateQueries() : undefined),
        () => undefined, // Apple did not answer; the next time the app opens tries again.
      );
    };
    const arrivals = store.addListener("onTransaction", (transaction) => {
      // Refresh after a refund too: it is accepted, but takes the plan away.
      void deliverQuietly(transaction).then(() => queryClient.invalidateQueries());
    });
    const foreground = AppState.addEventListener("change", (state) => {
      if (state === "active") sweep();
    });
    sweep();
    return () => {
      arrivals.remove();
      foreground.remove();
    };
  }, [signedIn, queryClient]);

  return null;
}
