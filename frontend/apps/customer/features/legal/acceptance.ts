"use client";

import type { Schemas } from "@vsolve/api-client";

import { getApiClient } from "@/lib/api/browser";

export type LegalShownAt = Schemas["ShownAtEnum"];

/** What the sign-in screens name: "By continuing, you agree to our Terms & Conditions and Privacy Policy". */
export const SIGN_IN_DOCUMENTS = ["terms", "privacy-policy"] as const;

/**
 * Records that the signed-in customer accepted the documents a screen showed them
 * (`POST /api/v1/legal/acceptances/`, contract 1.139.0).
 *
 * There is no checkbox: the line beside the button is the notice, and pressing the button is the
 * acceptance. The record is the evidence of it, so it is sent in the background and never blocks
 * or fails the sign-in or the payment it belongs to. Django keeps one receipt per document version
 * (it is idempotent), so sending it again on every sign-in or payment is safe; a lost request is
 * written again the next time.
 */
export function recordLegalAcceptance(documents: readonly string[], shownAt: LegalShownAt): void {
  if (documents.length === 0) return;
  try {
    void getApiClient()
      .POST("/api/v1/legal/acceptances/", {
        body: { documents: [...new Set(documents)], shown_at: shownAt },
      })
      .catch(() => undefined);
  } catch {
    // Not even a client to send it with: the sign-in or payment still goes ahead.
  }
}
