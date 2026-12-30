import { ProfilePanel } from "@/features/profile/view/profile-panel";
import { useOnlySharing } from "@/features/shared-rides/only-sharing";

export default function Screen() {
  return <ProfilePanel sharing={useOnlySharing()} />;
}
