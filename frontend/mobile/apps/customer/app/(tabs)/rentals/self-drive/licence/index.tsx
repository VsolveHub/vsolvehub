import { rentalFromQuery } from "@vsolve/query/driving-licence";
import { useLocalSearchParams } from "expo-router";

import { withSoftType } from "@/features/pickup-drop/soft";
import { LicenceUploadScreen } from "@/features/self-drive/licence-screens";
import { SelfDriveGate } from "@/features/self-drive/self-drive-gate";

function DrivingLicencePage() {
  const query = useLocalSearchParams<{ vehicle?: string; from?: string; days?: string; change?: string }>();
  return (
    <SelfDriveGate>
      <LicenceUploadScreen rental={rentalFromQuery(query)} changing={query.change === "1"} />
    </SelfDriveGate>
  );
}

export default withSoftType(DrivingLicencePage);
