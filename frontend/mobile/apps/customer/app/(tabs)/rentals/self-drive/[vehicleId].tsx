import { useLocalSearchParams } from "expo-router";

import { withSoftType } from "@/features/pickup-drop/soft";
import { SelfDriveGate } from "@/features/self-drive/self-drive-gate";
import { SelfDriveVehicleScreen } from "@/features/self-drive/vehicle-screen";

function SelfDriveVehiclePage() {
  const { vehicleId } = useLocalSearchParams<{ vehicleId: string }>();
  return (
    <SelfDriveGate>
      <SelfDriveVehicleScreen key={vehicleId} vehicleId={vehicleId} />
    </SelfDriveGate>
  );
}

export default withSoftType(SelfDriveVehiclePage);
