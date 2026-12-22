// A project stage. The page is `engagement-stage-screen.tsx`, a port of the website's focused stage
// workspace: stage, amount, next step, agreement and payment, change request, history, support. A
// project has no photo or "Submit for review" step; it is closed with "End project" and the code.
// A crew day-hire day is NOT here: that is `features/shift/view/shift-day-screen.tsx`.
import { EngagementStageScreen } from "./engagement-stage-screen";

export function StageScreen({ engagementId, stageId }: { engagementId: string; stageId: string }) {
  return <EngagementStageScreen engagementId={engagementId} stageId={stageId} />;
}
