import { useQuery } from "@tanstack/react-query";
import { request, type Schemas } from "@vsolve/api-client";
import { usePagedList, walletTransactionStatus } from "@vsolve/query";

import { getApiClient } from "@/lib/api/browser";
import { PUBLIC_API_BASE_URL } from "@/lib/api/config";

export type WalletSummary = Schemas["OperationsWalletSummary"];
export type WalletRow = Schemas["OperationsWalletRow"];
export type WalletEntry = Schemas["OperationsWalletEntry"];

export const WALLET_FILTERS = [
  { key: "all", label: "All wallets" },
  { key: "positive", label: "Has money" },
  { key: "zero", label: "Zero balance" },
  { key: "on_hold", label: "On hold" },
  { key: "pending", label: "Pending payments" },
  { key: "failed", label: "Failed payments" },
  { key: "attention", label: "Needs attention" },
] as const;
export type WalletFilter = (typeof WALLET_FILTERS)[number]["key"];

export const walletKeys = {
  all: ["ops-wallets"] as const,
  summary: ["ops-wallets", "summary"] as const,
  list: (state: WalletFilter, q: string) => ["ops-wallets", "list", state, q] as const,
  history: (customerId: string) => ["ops-wallets", "history", customerId] as const,
};

export function useWalletSummary() {
  return useQuery({
    queryKey: walletKeys.summary,
    queryFn: () => request(() => getApiClient().GET("/api/v1/operations/wallets/summary/")),
  });
}

export function useWallets(state: WalletFilter, q: string) {
  return usePagedList(walletKeys.list(state, q), (cursor) =>
    request(() =>
      getApiClient().GET("/api/v1/operations/wallets/", {
        params: { query: { state, ...(q ? { q } : {}), ...(cursor ? { cursor } : {}) } },
      }),
    ),
  );
}

export function useWalletHistory(customerId: string) {
  return usePagedList(walletKeys.history(customerId), (cursor) =>
    request(() =>
      getApiClient().GET("/api/v1/operations/customers/{customer_id}/wallet/", {
        params: { path: { customer_id: customerId }, query: cursor ? { cursor } : {} },
      }),
    ),
  );
}

/** The spreadsheet of exactly the list on screen. */
export function walletExportUrl(state: WalletFilter, q: string): string {
  const query = new URLSearchParams({ state, ...(q ? { q } : {}) });
  return `${PUBLIC_API_BASE_URL}/api/v1/operations/wallets/export.xlsx?${query.toString()}`;
}

export const ENTRY_LABEL: Record<WalletEntry["kind"], string> = {
  TOP_UP: "Wallet top-up",
  CHECKOUT_DEBIT: "Booking payment",
  CHECKOUT_RELEASE: "Hold released",
  REFUND_CREDIT: "Booking refund",
  REFERRAL_CREDIT: "Referral reward",
  ADJUSTMENT: "Manual change",
};

/** The customer's own status words, plus the one only Operations needs to see. */
export function entryStatus(entry: Pick<WalletEntry, "kind" | "status" | "needs_attention">) {
  if (entry.needs_attention) return { label: "Needs attention", tone: "danger" as const };
  return walletTransactionStatus(entry);
}
