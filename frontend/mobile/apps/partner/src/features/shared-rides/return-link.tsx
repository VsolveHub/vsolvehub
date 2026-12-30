import { useT } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { Repeat2 } from "lucide-react-native";

import type { DriverRide } from "./api";
import { loadRide } from "./draft";
import { LinkButton } from "./kit";
import { OWNER } from "./routes";

/** The same road the other way, filled into a new ride; the owner only picks the time and checks it. */
export function ReturnTripLink({ ride }: { ride: DriverRide }) {
  const t = useT();
  const router = useRouter();
  return (
    <LinkButton
      label={t("owner.return.post")}
      icon={Repeat2}
      onPress={() => {
        loadRide(ride, true);
        router.push(OWNER.post as never);
      }}
    />
  );
}
