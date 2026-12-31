import { Spinner } from "@vsolve/mobile-ui";
import { useLocalSearchParams } from "expo-router";

import { usePartnerWorkspaceGrants } from "@/features/workspace/queries";
import { resolveWorkspaces, specialtyShellHome } from "@/features/workspace/registry";
import { WorkHome } from "@/features/work-stack/view/work-home";
import { RentalHome } from "@/features/rentals/view/rental-home";
import { StayHome } from "@/features/stays/view/stay-home";
import { ListingHome } from "@/features/listings/view/listing-home";
import { useVehicleHost } from "@/features/vehicles/use-vehicle-host";
import { VehicleHome } from "@/features/vehicles/vehicle-dashboard";

export default function HomeScreen() {
  const searchParams = useLocalSearchParams<{ specialty?: string }>();
  const grants = usePartnerWorkspaceGrants();
  const resolved = resolveWorkspaces(grants.grants ?? []);
  const specialty = specialtyShellHome(resolved);
  const effectiveSpecialty = searchParams.specialty || specialty;
  const vehicles = useVehicleHost();

  // Avoid mounting the general work dashboard before a host's workspace is known.
  if (grants.isPending && !searchParams.specialty) return <Spinner />;

  if (effectiveSpecialty === "rentals") {
    if (vehicles.pending) return <Spinner />;
    // The vehicles lead; the tools they also rent out follow.
    return vehicles.host ? (
      <VehicleHome>
        <RentalHome embedded />
      </VehicleHome>
    ) : (
      <RentalHome />
    );
  }
  if (effectiveSpecialty === "stays") {
    return <StayHome />;
  }
  if (effectiveSpecialty === "listings") {
    return <ListingHome />;
  }

  return <WorkHome />;
}
