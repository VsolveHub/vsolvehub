import { Platform } from "react-native";

import { isCaptainShell } from "@/features/rides/model/shell";
import { useCaptainStatus } from "@/features/rides/queries";
import { usePartnerWorkspaceGrants } from "@/features/workspace/queries";

import { useDriverHome } from "./api";

/** An approved car owner with no other work: shared rides are their whole app. */
export function useOnlySharing(): boolean {
  const isCaptain = isCaptainShell(useCaptainStatus().data, Platform.OS);
  const enabled = usePartnerWorkspaceGrants().grants?.length === 0 && !isCaptain;
  const home = useDriverHome({ enabled, watch: false }).data;
  return enabled && home?.is_approved === true;
}
