// Ported from frontend/apps/partner/features/legal/acceptance.ts
import { getApiClient } from "@vsolve/mobile-core";

/**
 * What a partner agrees to by sending an application: the Partner Policy (published at /terms on
 * the partner site), the Terms & Conditions every user accepts, and the Privacy Policy.
 */
export const PARTNER_APPLICATION_DOCUMENTS = ["partner-policy", "terms", "privacy-policy"] as const;

/**
 * Records which versions of the legal documents the partner accepted when they sent their
 * application (`POST /api/v1/legal/acceptances/`, contract 1.139.0). The application's own
 * agreement receipts stay what gates submitting and going online; this adds the exact published
 * version beside them. Sent in the background; it never fails the submission.
 */
export function recordPartnerApplicationAcceptance(): void {
  try {
    void getApiClient()
      .POST("/api/v1/legal/acceptances/", {
        body: { documents: [...PARTNER_APPLICATION_DOCUMENTS], shown_at: "application" },
      })
      .catch(() => undefined);
  } catch {
    // Not even a client to send it with: the application still goes ahead.
  }
}
