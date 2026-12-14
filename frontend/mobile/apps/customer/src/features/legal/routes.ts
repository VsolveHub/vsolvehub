// Ported from frontend/apps/customer/features/legal/routes.ts
/**
 * Where each legal document lives on the website. The apps open these pages there, so a phone
 * always shows exactly the text the website publishes.
 */
export const LEGAL_HUB_HREF = "/legal";

const CANONICAL: Record<string, string> = {
  terms: "/terms",
  "privacy-policy": "/privacy",
  "cancellation-refund-policy": "/refund-policy",
};

export function legalDocumentHref(slug: string): string {
  return CANONICAL[slug] ?? `${LEGAL_HUB_HREF}/${slug}`;
}
