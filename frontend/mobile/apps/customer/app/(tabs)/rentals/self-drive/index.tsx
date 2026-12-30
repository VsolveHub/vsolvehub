import { withSoftType } from "@/features/pickup-drop/soft";
import { SelfDriveBrowseScreen } from "@/features/self-drive/browse-screen";
import { SelfDriveGate } from "@/features/self-drive/self-drive-gate";

function SelfDrivePage() {
  return (
    <SelfDriveGate>
      <SelfDriveBrowseScreen />
    </SelfDriveGate>
  );
}

export default withSoftType(SelfDrivePage);
