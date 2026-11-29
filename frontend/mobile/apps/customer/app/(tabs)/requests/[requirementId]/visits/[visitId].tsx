import { useLocalSearchParams } from "expo-router";

import { VisitDetailScreen } from "@/features/access/view/visit-detail-screen";

export default function Screen() {
  const { requirementId, visitId } = useLocalSearchParams<{ requirementId: string; visitId: string }>();
  return <VisitDetailScreen requirementId={requirementId} siteVisitId={visitId} />;
}
