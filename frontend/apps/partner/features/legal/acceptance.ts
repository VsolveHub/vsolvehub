"use client";

import { getApiClient } from "@/lib/api/browser";

/**
 * What a partner agrees to by sending an application: the Partner Policy (published at /terms),
 * the Terms & Conditions every user accepts, and the Privacy Policy (published at /privacy).
 */
export const PARTNER_APPLICATION_DOCUMENTS = ["partner-policy", "terms", "privacy-policy"] as const;

/**
 * Records which versions of the legal documents the partner accepted when they sent their
 * application (`POST /api/v1/legal/acceptances/`, contract 1.139.0).
 *
 * The application's own agreement receipts (`PartnerConsent`) stay what gates submitting and
 * going online; this adds the exact published version beside them. It is sent in the background
 * and never fails the submission. Django keeps one receipt per document version, so a resubmitted
 * application records nothing twice.
 */
export function recordPartnerApplicationAcceptance(): void {
  try {
    void getApiClient()
      .POST("/api/v1/legal/acceptances/", {
        body: { documents: [...PARTNER_APPLICATION_DOCUMENTS], shown_at: "application" },
      })
      .catch(() => undefined);
  } catch {
    // No client (server render): nothing to record from here.
  }
}
