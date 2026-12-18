"use client";

import { request, type Schemas } from "@vsolve/api-client";

import { getApiClient } from "@vsolve/mobile-core";

export type HostPlanStatus = Schemas["HostSubscriptionStatus"];
export type HostPlan = Schemas["StaySubscriptionPlan"];
export type FeaturedSlot = Schemas["StayFeaturedSlot"];

export const HOST_PLAN_KEY = ["partner-stays", "plan"] as const;
export const FEATURED_SLOTS_KEY = ["partner-stays", "featured-slots"] as const;

/** Returned when a host tries to put one property too many live. */
export const PROPERTY_LIMIT_REACHED = "plan_property_limit_reached";
/** Returned when going live or adding rooms would pass the plan's room limit. */
export const ROOM_LIMIT_REACHED = "plan_room_limit_reached";
/** Returned when a listing is put live before the owner agreed to share their number. */
export const CONSENT_REQUIRED = "contact_consent_required";

export type PlanPeriod = "MONTHLY" | "QUARTERLY" | "ANNUAL";

function newKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random()}`;
}

export function fetchHostPlan() {
  return request(() => getApiClient().GET("/api/v1/partner/stays/subscription"));
}

export function buyHostPlan(planId: string, period: PlanPeriod = "MONTHLY") {
  return request(() =>
    getApiClient().POST("/api/v1/partner/stays/subscription", {
      body: { plan_id: planId, period },
      headers: { "Idempotency-Key": newKey() },
    }),
  );
}

export function fetchFeaturedSlots() {
  return request(() => getApiClient().GET("/api/v1/partner/stays/featured-slots"));
}

export function startHostTrial() {
  return request(() => getApiClient().POST("/api/v1/partner/stays/subscription/trial"));
}

export function buyFeaturedSlot(days?: number) {
  return request(() =>
    getApiClient().POST("/api/v1/partner/stays/featured-slots", {
      body: days ? { days } : {},
      headers: { "Idempotency-Key": newKey() },
    }),
  );
}

export function assignFeaturedSlot(slotId: string, propertyId: string | null) {
  return request(() =>
    getApiClient().POST("/api/v1/partner/stays/featured-slots/{slot_id}/assign", {
      params: { path: { slot_id: slotId } },
      body: { property_id: propertyId },
    }),
  );
}

export type HostPayment = Schemas["HostPayment"];
export const HOST_PAYMENTS_KEY = ["partner-stays", "payments"] as const;

/** What the host has paid: plans and featured slots, newest first. */
export function fetchHostPayments() {
  return request(() => getApiClient().GET("/api/v1/partner/stays/payments"));
}

/** One of the host's own invoices or credit notes as PDF bytes. The server refuses anyone else's. */
export function fetchHostDocumentPdf(documentId: string) {
  return request(() =>
    getApiClient().GET("/api/v1/partner/stays/documents/{document_id}/pdf", {
      params: { path: { document_id: documentId } },
      parseAs: "arrayBuffer",
    }),
  );
}
