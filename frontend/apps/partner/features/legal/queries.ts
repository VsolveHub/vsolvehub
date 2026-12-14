import "server-only";

import type { Schemas } from "@vsolve/api-client";

import { createPublicApi } from "@/lib/api/public";

export type LegalDocumentPayload = Schemas["LegalDocument"];

export type LegalDocumentResult =
  | { kind: "ok"; document: LegalDocumentPayload }
  | { kind: "not-found" }
  | { kind: "unavailable" };

/**
 * One published legal document (contract 1.139.0). The same text the customer site publishes, so a
 * partner and a customer can never be shown two versions of one policy.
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
