import { useState } from "react";
import type { QuoteCardView } from "../adapters";
import { resolveEstimate } from "../model/estimate-revision";

type Reference = Pick<QuoteCardView, "proposalId" | "siteVisitId" | "revision" | "payableLabel">;

// A poll can remove the original ID while the customer reads or chats.
// Keep only its reference and displayed total. Commands use the current card.
export function useEstimateRevision(cards: readonly QuoteCardView[], requestedId: string, visitId?: string) {
  const [seen, setSeen] = useState<Reference | null>(null);
  const original = seen?.proposalId === requestedId ? seen : null;
  const card = resolveEstimate(cards, requestedId, original ? original.siteVisitId : visitId, original?.revision);
  if (!original && card && card.proposalId === requestedId) {
    const { proposalId, siteVisitId, revision, payableLabel } = card;
    setSeen({ proposalId, siteVisitId, revision, payableLabel });
  }
  return { card, original };
}
