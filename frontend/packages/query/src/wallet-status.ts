import type { Schemas } from "@vsolve/api-client";

type WalletTransaction = Schemas["WalletTransaction"];

export interface WalletTransactionStatus {
  label: string;
  tone: "success" | "warning" | "neutral";
}

/**
 * What a wallet row's status means to the customer, shared by the website and the app.
 *
 * The same ledger status says different things by direction: a pending top-up is money still on its
 * way in, while a pending booking payment is the customer's own money set aside.
 */
export function walletTransactionStatus(
  transaction: Pick<WalletTransaction, "kind" | "status">,
): WalletTransactionStatus | null {
  const isTopUp = transaction.kind === "TOP_UP";
  switch (transaction.status) {
    case "CAPTURED":
      return { label: "Completed", tone: "success" };
    case "RESERVED":
      return { label: isTopUp ? "Processing" : "On hold", tone: "warning" };
    case "RELEASED":
      return { label: isTopUp ? "Failed" : "Returned", tone: "neutral" };
    default:
      return null;
  }
}
