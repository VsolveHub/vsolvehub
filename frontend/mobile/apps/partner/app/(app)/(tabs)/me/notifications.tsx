import { PartnerPushPreferencesScreen } from "@/features/notifications/view/partner-push-preferences-screen";
import { useOnlySharing } from "@/features/shared-rides/only-sharing";

export default function Screen() {
  return <PartnerPushPreferencesScreen sharing={useOnlySharing()} />;
}
