import { Redirect } from "expo-router";

import { MeHome } from "@/features/session/view/me-home";
import { useOnlySharing } from "@/features/shared-rides/only-sharing";
import { OWNER } from "@/features/shared-rides/routes";

/** A car owner has the same page among the shared rides tabs. */
export default function Screen() {
  return useOnlySharing() ? <Redirect href={OWNER.me as never} /> : <MeHome />;
}
