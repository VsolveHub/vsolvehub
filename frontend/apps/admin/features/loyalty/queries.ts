"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { usePagedList } from "@vsolve/query";
import { request, type Schemas } from "@vsolve/api-client";

import { getApiClient } from "@/lib/api/browser";

export type CoinGrantRule = Schemas["CoinGrantRule"];
export type CoinGrantRuleRequest = Schemas["CoinGrantRuleRequest"];
export type CoinEarnTierRequest = Schemas["CoinEarnTierRequest"];
export type CoinEarnTier = Schemas["CoinEarnTier"];
export type OpsReferralAttribution = Schemas["OpsReferralAttribution"];
export type ReferralAttributionStatus = NonNullable<OpsReferralAttribution["status"]>;
export type ReferralProgramVersion = Schemas["ReferralProgramVersion"];
export type ReferralProgramWrite = Schemas["ReferralProgramWriteRequest"];
export type LoyaltySettings = Schemas["LoyaltySettings"];
export type OpsCustomerLedger = Schemas["OpsCustomerLedger"];
export type OpsCoupon = Schemas["OpsCoupon"];
export type OpsCouponDetail = Schemas["OpsCouponDetail"];
export type OpsCouponUse = Schemas["OpsCouponUse"];
export type CouponAction = "activate" | "pause" | "resume" | "end";

export type CoinSummary = Schemas["OperationsCoinSummary"];
export type CoinRow = Schemas["OperationsCoinRow"];
export type ReferralSummary = Schemas["OperationsReferralSummary"];

export const COIN_FILTERS = [
  { key: "all", label: "Everyone with coins" },
  { key: "usable", label: "Can use now" },
  { key: "waiting", label: "Waiting" },
  { key: "expiring", label: "Expiring in 30 days" },
] as const;
export type CoinFilter = (typeof COIN_FILTERS)[number]["key"];

export const loyaltyKeys = {
  settings: ["ops", "loyalty-settings"] as const,
  rules: ["ops", "coin-grant-rules"] as const,
  programs: ["ops", "referral-programs"] as const,
  burnPolicies: ["ops", "burn-policies"] as const,
  walletPolicies: ["ops", "wallet-policies"] as const,
  coins: ["ops", "coins"] as const,
  coinSummary: ["ops", "coins", "summary"] as const,
  coinList: (state: CoinFilter, q: string) => ["ops", "coins", "list", state, q] as const,
  referrals: ["ops", "referrals"] as const,
  referralSummary: ["ops", "referrals", "summary"] as const,
  referralList: (status: string, q: string) => ["ops", "referrals", "list", status, q] as const,
  ledger: (phone: string) => ["ops", "customer-ledger", phone] as const,
  coupons: ["ops", "coupons"] as const,
};

export function useCoupons() {
  return usePagedList(loyaltyKeys.coupons, (cursor) =>
    request(() =>
      getApiClient().GET("/api/v1/ops/coupons/", {
        params: { query: cursor ? { cursor } : {} },
      }),
    ),
  );
}

export function useLoyaltySettings() {
  return useQuery({
    queryKey: loyaltyKeys.settings,
    queryFn: () => request(() => getApiClient().GET("/api/v1/ops/loyalty/settings/")),
  });
}

export function useSaveLoyaltySettings() {
  const queryClient = useQueryClient();
  return useMutation({
    // Only the settings being changed: the coin and referral forms each own their part.
    mutationFn: (body: Schemas["PatchedLoyaltySettingsRequest"]) =>
      request(() => getApiClient().PATCH("/api/v1/ops/loyalty/settings/", { body })),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: loyaltyKeys.settings }),
  });
}

/** The coin value and checkout share in force. Only the newest active one counts. */
export function useBurnPolicy() {
  return useQuery({
    queryKey: loyaltyKeys.burnPolicies,
    queryFn: () => request(() => getApiClient().GET("/api/v1/ops/loyalty/burn-policies/")),
    select: (policies) => policies.find((policy) => policy.is_active) ?? null,
  });
}

export function useSaveBurnPolicy() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { max_burn_percent: number; coin_value_paise: number }) =>
      request(() => getApiClient().POST("/api/v1/ops/loyalty/burn-policies/", { body })),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: loyaltyKeys.burnPolicies });
      // The total's ₹ value follows the coin value.
      void queryClient.invalidateQueries({ queryKey: loyaltyKeys.coinSummary });
    },
  });
}

export function useTopUpLimits() {
  return useQuery({
    queryKey: loyaltyKeys.walletPolicies,
    queryFn: () => request(() => getApiClient().GET("/api/v1/ops/wallet/policies/")),
    select: (policies) => policies.find((policy) => policy.is_active) ?? null,
  });
}

export function useSaveTopUpLimits() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { min_paise: number; max_paise: number }) =>
      request(() => getApiClient().POST("/api/v1/ops/wallet/policies/", { body })),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: loyaltyKeys.walletPolicies }),
  });
}

export function useCoinSummary() {
  return useQuery({
    queryKey: loyaltyKeys.coinSummary,
    queryFn: () => request(() => getApiClient().GET("/api/v1/operations/coins/summary/")),
  });
}

export function useCoinCustomers(state: CoinFilter, q: string) {
  return usePagedList(loyaltyKeys.coinList(state, q), (cursor) =>
    request(() =>
      getApiClient().GET("/api/v1/operations/coins/", {
        params: { query: { state, ...(q ? { q } : {}), ...(cursor ? { cursor } : {}) } },
      }),
    ),
  );
}

export function useReferralSummary() {
  return useQuery({
    queryKey: loyaltyKeys.referralSummary,
    queryFn: () => request(() => getApiClient().GET("/api/v1/operations/referrals/summary/")),
  });
}

export function useCoinGrantRules() {
  return useQuery({
    queryKey: loyaltyKeys.rules,
    queryFn: () => request(() => getApiClient().GET("/api/v1/ops/loyalty/grant-rules/")),
  });
}

export function useCreateCoinGrantRule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CoinGrantRuleRequest) =>
      request(() => getApiClient().POST("/api/v1/ops/loyalty/grant-rules/", { body })),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: loyaltyKeys.rules }),
  });
}

export function useSetCoinGrantRuleActive() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      request(() =>
        getApiClient().PATCH("/api/v1/ops/loyalty/grant-rules/{rule_id}/", {
          params: { path: { rule_id: id } },
          body: { is_active: isActive },
        }),
      ),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: loyaltyKeys.rules }),
  });
}

export function useReferralPrograms() {
  return useQuery({
    queryKey: loyaltyKeys.programs,
    queryFn: () => request(() => getApiClient().GET("/api/v1/ops/referral/programs/")),
  });
}

export function usePublishReferralProgram() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: ReferralProgramWrite) =>
      request(() => getApiClient().POST("/api/v1/ops/referral/programs/", { body })),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: loyaltyKeys.programs }),
  });
}

export function useReferralAttributions(status: string, q: string) {
  return usePagedList(loyaltyKeys.referralList(status, q), (cursor) =>
    request(() =>
      getApiClient().GET("/api/v1/ops/referral/attributions/", {
        params: {
          query: {
            ...(status ? { status } : {}),
            ...(q ? { q } : {}),
            ...(cursor ? { cursor } : {}),
          },
        },
      }),
    ),
  );
}

export function useReviewReferral() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      action,
      reason,
    }: {
      id: string;
      action: "reject" | "reverse";
      reason: string;
    }) =>
      request(() =>
        action === "reject"
          ? getApiClient().POST("/api/v1/ops/referral/attributions/{attribution_id}/reject/", {
              params: { path: { attribution_id: id } },
              body: { reason },
            })
          : getApiClient().POST("/api/v1/ops/referral/attributions/{attribution_id}/reverse/", {
              params: { path: { attribution_id: id } },
              body: { reason },
            }),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: loyaltyKeys.referrals });
      // A reversal takes coins and wallet money back.
      void queryClient.invalidateQueries({ queryKey: loyaltyKeys.coins });
      void queryClient.invalidateQueries({ queryKey: ["ops-wallets"] });
    },
  });
}

export function useCustomerLedger(phone: string) {
  return useQuery({
    queryKey: loyaltyKeys.ledger(phone),
    enabled: phone.length > 0,
    queryFn: () =>
      request(() =>
        getApiClient().GET("/api/v1/ops/loyalty/customer-ledger/", {
          params: { query: { phone_number: phone } },
        }),
      ),
  });
}

export function useAdjustCoins() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { customer_id: string; amount: number; reason: string }) =>
      request(() => getApiClient().POST("/api/v1/ops/loyalty/coin-adjustments/", { body })),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["ops", "customer-ledger"] });
      void queryClient.invalidateQueries({ queryKey: loyaltyKeys.coins });
    },
  });
}

/**
 * Credit or debit a customer's wallet. `idempotencyKey` is minted once per attempt by the form,
 * so a double tap or a retry after a timeout cannot move the money twice.
 */
export function useAdjustWallet() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      customer_id: string;
      amount_paise: number;
      reason: string;
      idempotency_key: string;
    }) => request(() => getApiClient().POST("/api/v1/ops/wallet/adjustments/", { body })),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["ops", "customer-ledger"] });
      void queryClient.invalidateQueries({ queryKey: ["ops-wallets"] });
      void queryClient.invalidateQueries({ queryKey: ["ops-customers"] });
    },
  });
}

/** Signed rupees ("250", "-99.50") → integer paise, or null. Zero is not an adjustment. */
export function signedRupeesToPaise(raw: string): number | null {
  const text = raw.trim();
  if (!/^-?\d+(\.\d{1,2})?$/.test(text)) return null;
  const paise = Math.round(Number(text) * 100);
  return paise === 0 ? null : paise;
}

export function useCouponBookingTypes() {
  return useQuery({
    queryKey: [...loyaltyKeys.coupons, "booking-types"],
    queryFn: () => request(() => getApiClient().GET("/api/v1/ops/coupons/booking-types/")),
  });
}

/** Saves a new coupon as a draft. Needs a recent step-up. */
export function useCreateCoupon() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: Schemas["OpsCouponWriteRequest"]) =>
      request(() => getApiClient().POST("/api/v1/ops/coupons/", { body })),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: loyaltyKeys.coupons }),
  });
}

export function useActivateCoupon() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      request(() =>
        getApiClient().POST("/api/v1/ops/coupons/{coupon_id}/activate/", {
          params: { path: { coupon_id: id } },
        }),
      ),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: loyaltyKeys.coupons }),
  });
}

export function useCoupon(id: string) {
  return useQuery({
    queryKey: [...loyaltyKeys.coupons, "detail", id],
    queryFn: () =>
      request(() =>
        getApiClient().GET("/api/v1/ops/coupons/{coupon_id}/", {
          params: { path: { coupon_id: id } },
        }),
      ),
  });
}

export function useCouponUses(id: string) {
  return usePagedList([...loyaltyKeys.coupons, "uses", id], (cursor) =>
    request(() =>
      getApiClient().GET("/api/v1/ops/coupons/{coupon_id}/uses/", {
        params: { path: { coupon_id: id }, query: cursor ? { cursor } : {} },
      }),
    ),
  );
}

/** Edits only the fields sent. Needs a recent step-up. */
export function useUpdateCoupon() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: Schemas["PatchedOpsCouponWriteRequest"] }) =>
      request(() =>
        getApiClient().PATCH("/api/v1/ops/coupons/{coupon_id}/", {
          params: { path: { coupon_id: id } },
          body,
        }),
      ),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: loyaltyKeys.coupons }),
  });
}

/** Activate and resume need a recent step-up. Pause and end don't, so spending stops at once. */
export function useChangeCouponStatus(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (action: CouponAction) => {
      const params = { path: { coupon_id: id } };
      const client = getApiClient();
      switch (action) {
        case "activate":
          return request(() => client.POST("/api/v1/ops/coupons/{coupon_id}/activate/", { params }));
        case "pause":
          return request(() => client.POST("/api/v1/ops/coupons/{coupon_id}/pause/", { params }));
        case "resume":
          return request(() => client.POST("/api/v1/ops/coupons/{coupon_id}/resume/", { params }));
        case "end":
          return request(() => client.POST("/api/v1/ops/coupons/{coupon_id}/end/", { params }));
      }
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: loyaltyKeys.coupons }),
  });
}

/** "₹1,234" from integer paise. Display only; the server owns every amount. */
export function rupees(paise: number | null | undefined): string {
  const amount = paise ?? 0;
  const digits = amount % 100 === 0 ? 0 : 2;
  return `₹${(amount / 100).toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

/** Whole, non-negative integer from a text input, or null. */
export function wholeNumber(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  return Number(trimmed);
}

/** "1,234 coins", "1 coin". */
export function coinCount(coins: number): string {
  return `${coins.toLocaleString("en-IN")} ${coins === 1 ? "coin" : "coins"}`;
}

export function customerCount(customers: number): string {
  return `${customers.toLocaleString("en-IN")} ${customers === 1 ? "customer" : "customers"}`;
}

/** "3 working days after", or "as soon as" when there is no wait. */
export function afterWorkingDays(days: number): string {
  if (days === 0) return "as soon as";
  return `${days} working ${days === 1 ? "day" : "days"} after`;
}
