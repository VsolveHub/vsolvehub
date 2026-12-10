import { PartnerShell } from "@/features/session/partner-shell";
import { DeleteAccountPanel } from "@/features/profile/view/delete-account-panel";

export const dynamic = "force-dynamic";
export default function DeleteAccountPage() {
  return <PartnerShell><DeleteAccountPanel /></PartnerShell>;
}
