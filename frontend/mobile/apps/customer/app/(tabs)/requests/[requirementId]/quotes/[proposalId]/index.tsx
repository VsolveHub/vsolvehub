import { useLocalSearchParams } from "expo-router";

import { EstimateDetail } from "@/features/quotes/view/estimate-detail";

export default function Screen() {
  const { requirementId, proposalId, visitId } = useLocalSearchParams<{ requirementId: string; proposalId: string; visitId?: string }>();
  return <EstimateDetail requirementId={requirementId} proposalId={proposalId} visitId={visitId} />;
}
