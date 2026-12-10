import { useLocalSearchParams } from "expo-router";

import { ShiftDayScreen } from "@/features/shift/view/shift-day-screen";

export default function Screen() {
  const { id, stageId } = useLocalSearchParams<{ id: string; stageId: string }>();
  return <ShiftDayScreen engagementId={id} stageId={stageId} />;
}
