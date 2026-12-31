import { Spinner } from "@vsolve/mobile-ui";

import { EarningsPanel } from "@/features/earnings/view/earnings-panel";
import { useVehicleHost } from "@/features/vehicles/use-vehicle-host";
import { VehicleEarnings } from "@/features/vehicles/vehicle-earnings";

export default function Screen() {
  const { host, pending } = useVehicleHost();
  if (pending) return <Spinner />;
  return host ? <VehicleEarnings /> : <EarningsPanel />;
}
