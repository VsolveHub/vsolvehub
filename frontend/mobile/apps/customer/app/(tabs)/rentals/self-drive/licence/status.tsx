import { rentalFromQuery } from "@vsolve/query/driving-licence";
import { useLocalSearchParams } from "expo-router";

import { withSoftType } from "@/features/pickup-drop/soft";
import { LicenceStatusScreen } from "@/features/self-drive/licence-screens";
import { SelfDriveGate } from "@/features/self-drive/self-drive-gate";

function LicenceStatusPage() {
  const query = useLocalSearchParams<{ vehicle?: string; from?: string; days?: string }>();
  return (
    <SelfDriveGate>
      <LicenceStatusScreen rental={rentalFromQuery(query)} />
    </SelfDriveGate>
  );
}

export default withSoftType(LicenceStatusPage);
