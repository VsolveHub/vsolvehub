import type { QuoteCardView } from "../adapters";

// A site visit belongs to one professional and survives a new proposal ID.
// Only resolve within the entitled list for this request. Never pick by name or price.
export function resolveEstimate<T extends Pick<QuoteCardView, "proposalId" | "siteVisitId" | "revision">>(
  cards: readonly T[], proposalId: string, visitId?: string | null, previousRevision?: number,
): T | null {
  const exact = cards.find((entry) => entry.proposalId === proposalId);
  if (exact) return exact;
  if (!visitId) return null;
  const matches = cards.filter((entry) => entry.siteVisitId === visitId);
  const next = matches.length === 1 ? matches[0] : undefined;
  if (!next || next.revision <= (previousRevision ?? 1)) return null;
  return next;
}
