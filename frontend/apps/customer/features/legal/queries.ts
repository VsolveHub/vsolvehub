import "server-only";

import { request, type Schemas } from "@vsolve/api-client";

import { createPublicApi } from "@/lib/api/public";

export type PublishedCancellationPolicy = Schemas["PublishedCancellationPolicy"];
export type LegalDocumentPayload = Schemas["LegalDocument"];
export type LegalDocumentList = Schemas["LegalDocumentList"];

/**
 * The cancellation ladder new bookings get today (contract 1.78.0).
 *
 * Read from the API rather than typed into the page, so the public policy can never quote a fee
 * the checkout no longer charges. `null` when it cannot be read: the page then says so and points
 * to the confirm step, which always states the exact fee — it never prints a remembered number.
 */
export async function getPublishedCancellationPolicy(): Promise<PublishedCancellationPolicy | null> {
  try {
    const api = createPublicApi({ revalidate: 300, tags: ["legal:cancellation-policy"] });
    return await request(() => api.GET("/api/v1/legal/cancellation-policy/"));
  } catch {
    return null;
  }
}

/** Every legal document anyone can read today (contract 1.139.0). `null` when the API is down. */
export async function getLegalDocuments(): Promise<LegalDocumentList | null> {
  try {
    const api = createPublicApi({ revalidate: 300, tags: ["legal:documents"] });
    return await request(() => api.GET("/api/v1/legal/documents/"));
  } catch {
    return null;
  }
}

export type LegalDocumentResult =
  | { kind: "ok"; document: LegalDocumentPayload }
  | { kind: "not-found" }
  | { kind: "unavailable" };

/**
 * One document in full. A document the API does not publish (a draft, or the Rides terms before
 * the launch) is `not-found`; an API that cannot be reached is `unavailable`, so the page can say
 * so instead of showing a remembered copy of the text.
 */
export async function getLegalDocument(slug: string): Promise<LegalDocumentResult> {
  try {
    const api = createPublicApi({ revalidate: 300, tags: ["legal:documents", `legal:${slug}`] });
    const { data, response } = await api.GET("/api/v1/legal/documents/{slug}/", {
      params: { path: { slug } },
    });
    if (data) return { kind: "ok", document: data };
    return response.status === 404 ? { kind: "not-found" } : { kind: "unavailable" };
  } catch {
    return { kind: "unavailable" };
  }
}
