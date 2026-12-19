// Ported from frontend/apps/partner/app/work/jobs/[id]/days/[stageId]/crew/page.tsx
import { useLocalSearchParams } from "expo-router";

import { ShiftDayScreen } from "@/features/shift/view/shift-day-screen";

export default function CrewSelectionRoute() {
  const { id, stageId } = useLocalSearchParams<{ id: string; stageId: string }>();
  return <ShiftDayScreen engagementId={id} stageId={stageId} crewOnly />;
}
