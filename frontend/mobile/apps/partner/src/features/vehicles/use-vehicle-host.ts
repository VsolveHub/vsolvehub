import { getApiClient } from "@vsolve/mobile-core";
import { useVehicleDashboard } from "@vsolve/query/vehicle-after-api";
import { useSelfDriveAccess } from "@vsolve/query/vehicle-listing-api";

import { usePartnerBusinessProfile } from "@/features/capability/queries";
import { usePartnerProfile } from "@/features/profile/queries";
import { usePartnerWorkspaceGrants } from "@/features/workspace/queries";
import { resolveWorkspaces, specialtyShellHome } from "@/features/workspace/registry";

/**
 * Whether the vehicles are this partner's home: a rentals partner with at least one vehicle. A
 * partner who only rents out tools keeps the home and the Money page they have.
 */
export function useVehicleHost(): { host: boolean; pending: boolean } {
  const grants = usePartnerWorkspaceGrants();
  const rentals = (specialtyShellHome(resolveWorkspaces(grants.grants ?? [])) as string | null) === "rentals";
  const access = useSelfDriveAccess(getApiClient(), "partner", rentals);
  const open = rentals && access === "open";
  const dashboard = useVehicleDashboard(getApiClient(), open);
  return {
    host: open && (dashboard.data?.vehicles ?? 0) > 0,
    pending: rentals && (access === "loading" || (open && dashboard.isLoading)),
  };
}

/** The names the partner goes by: their own, and the shop's when the business has one. */
export function usePartnerNames(): { first: string; shop: string } {
  const name = usePartnerProfile().data?.display_name ?? "";
  const shop = usePartnerBusinessProfile().data?.legal_name ?? "";
  return { first: name.trim().split(/\s+/)[0] ?? "", shop: shop.trim() || name.trim() };
}
