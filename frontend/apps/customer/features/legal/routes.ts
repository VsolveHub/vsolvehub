/**
 * Where each legal document lives on the website.
 *
 * The three documents customers have always found at short addresses keep them; every other
 * document is under `/legal/<slug>`. Safe for client components (no server-only imports).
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

export function hasCanonicalRoute(slug: string): boolean {
  return slug in CANONICAL;
}
