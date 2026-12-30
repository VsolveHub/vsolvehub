import { rentalFromQuery } from "@vsolve/query/driving-licence";
import { useLocalSearchParams } from "expo-router";

import { withSoftType } from "@/features/pickup-drop/soft";
import { HandoverScreen } from "@/features/self-drive/handover-screen";
import { SelfDriveGate } from "@/features/self-drive/self-drive-gate";

function HandoverPage() {
  const query = useLocalSearchParams<{ vehicle?: string; from?: string; days?: string }>();
  return (
    <SelfDriveGate>
      <HandoverScreen rental={rentalFromQuery(query)} />
    </SelfDriveGate>
  );
}

export default withSoftType(HandoverPage);
