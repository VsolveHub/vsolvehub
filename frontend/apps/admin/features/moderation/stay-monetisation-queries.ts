"use client";

import { request, type Schemas } from "@vsolve/api-client";

import { getApiClient } from "@/lib/api/browser";

export type OpsContactPlan = Schemas["OpsStayContactPlan"];
export type MonetisationSettings = Schemas["StayMonetizationSettings"];
export type OpsUnlock = Schemas["OpsStayUnlock"];
export type OpsStaySubscription = Schemas["OpsStaySubscription"];

export const CONTACT_PLANS_KEY = ["ops-stay-contact-plans"] as const;
export const SETTINGS_KEY = ["ops-stay-monetisation-settings"] as const;
export const UNLOCKS_KEY = ["ops-stay-unlocks"] as const;
export const SUBSCRIPTIONS_KEY = ["ops-stay-subscriptions"] as const;
export const PRICING_HISTORY_KEY = ["ops-stay-pricing-history"] as const;
export type PricingChange = Schemas["OpsStayPricingChange"];

export function fetchPricingHistoryPage(cursor: string | undefined) {
  return request(() =>
    getApiClient().GET("/api/v1/ops/stays/pricing-history", {
      params: { query: { cursor } },
    }),
  );
}

export function fetchContactPlans() {
  return request(() => getApiClient().GET("/api/v1/ops/stays/contact-plans"));
}

export type ContactPlanBody = Omit<OpsContactPlan, "id">;

export function createContactPlan(body: ContactPlanBody) {
  return request(() =>
    getApiClient().POST("/api/v1/ops/stays/contact-plans", { body }),
  );
}

export function updateContactPlan(
  planId: string,
  body: Partial<ContactPlanBody>,
) {
  return request(() =>
    getApiClient().PATCH("/api/v1/ops/stays/contact-plans/{plan_id}", {
      params: { path: { plan_id: planId } },
      body,
    }),
  );
}

export function fetchSettings() {
  return request(() =>
    getApiClient().GET("/api/v1/ops/stays/monetization-settings"),
  );
}

export function updateSettings(
  body: Partial<Omit<MonetisationSettings, "updated_at">>,
) {
  return request(() =>
    getApiClient().PATCH("/api/v1/ops/stays/monetization-settings", { body }),
  );
}

export function fetchUnlocksPage(cursor: string | undefined, flagged: boolean) {
  return request(() =>
    getApiClient().GET("/api/v1/ops/stays/unlocks", {
      params: { query: { cursor, flagged: flagged || undefined } },
    }),
  );
}

export function replaceUnlockCredit(unlockId: string) {
  return request(() =>
    getApiClient().POST(
      "/api/v1/ops/stays/unlocks/{unlock_id}/replace-credit",
      {
        params: { path: { unlock_id: unlockId } },
      },
    ),
  );
}

export function fetchSubscriptionsPage(cursor: string | undefined) {
  return request(() =>
    getApiClient().GET("/api/v1/ops/stays/subscriptions", {
      params: { query: { cursor } },
    }),
  );
}
