"use client";

import { useQuery } from "@tanstack/react-query";
import { request, type Schemas } from "@vsolve/api-client";

import { getApiClient } from "@vsolve/mobile-core";

export type StayContact = Schemas["StayContact"];
export type StayUnlockState = Schemas["StayUnlockState"];
export type StayOwnerContact = Schemas["StayOwnerContact"];
export type StayContactPlan = Schemas["StayContactPlan"];
export type MyStayUnlock = Schemas["MyStayUnlock"];
export type ContactPurchase = Schemas["ContactPurchase"];

export const stayContactKey = (propertyId: string) => ["stay-contact", propertyId] as const;
export const CONTACT_BALANCE_KEY = ["stay-contact-balance"] as const;
export const MY_UNLOCKS_KEY = ["my-stay-unlocks"] as const;
export const CONTACT_PACKAGES_KEY = ["stays", "contact-packages"] as const;

/** Server error codes the unlock flow reacts to. */
export const CONTACT_PLAN_REQUIRED = "contact_plan_required";
export const CONTACT_LOCKED = "contact_locked";

export function fetchStayContact(propertyId: string) {
  return request(() =>
    getApiClient().GET("/api/v1/stays/{property_id}/contact", {
      params: { path: { property_id: propertyId } },
    }),
  );
}

export function unlockStayContact(propertyId: string) {
  return request(() =>
    getApiClient().POST("/api/v1/stays/{property_id}/unlock", {
      params: { path: { property_id: propertyId } },
    }),
  );
}

export function fetchContactPlans() {
  return request(() => getApiClient().GET("/api/v1/stays/contact-plans"));
}

export function buyContactPlan(planId: string, propertyId: string, idempotencyKey: string) {
  return request(() =>
    getApiClient().POST("/api/v1/me/stay-contact-plans", {
      body: { plan_id: planId, property_id: propertyId },
      headers: { "Idempotency-Key": idempotencyKey },
    }),
  );
}

export function fetchContactBalance() {
  return request(() => getApiClient().GET("/api/v1/me/stay-contact-balance"));
}

export function fetchMyUnlocksPage(cursor?: string) {
  return request(() =>
    getApiClient().GET("/api/v1/me/stay-unlocks", {
      params: { query: { cursor } },
    }),
  );
}

/** The customer's contact packages with the invoices and credit notes issued for each. */
export function fetchContactPackages() {
  return request(() => getApiClient().GET("/api/v1/me/stays/contact-packages"));
}

/** One of the customer's own Stays documents as PDF bytes. The server refuses anyone else's. */
export function fetchStayDocumentPdf(documentId: string) {
  return request(() =>
    getApiClient().GET("/api/v1/me/stays/documents/{document_id}/pdf", {
      params: { path: { document_id: documentId } },
      parseAs: "arrayBuffer",
    }),
  );
}

export function flagUnlock(unlockId: string, reason: string) {
  return request(() =>
    getApiClient().POST("/api/v1/me/stay-unlocks/{unlock_id}/flag", {
      params: { path: { unlock_id: unlockId } },
      body: { reason },
    }),
  );
}

/** Contact state for one property. Re-read on sign-in: the answer depends on who is asking. */
export function useStayContact(propertyId: string | undefined, signedIn: boolean) {
  return useQuery({
    queryKey: [...stayContactKey(propertyId ?? ""), signedIn],
    queryFn: () => fetchStayContact(propertyId as string),
    enabled: Boolean(propertyId),
  });
}

export function useContactPlans(enabled: boolean) {
  return useQuery({
    queryKey: ["stay-contact-plans"],
    queryFn: fetchContactPlans,
    enabled,
  });
}

export function useContactBalance(enabled: boolean) {
  return useQuery({
    queryKey: CONTACT_BALANCE_KEY,
    queryFn: fetchContactBalance,
    enabled,
  });
}
