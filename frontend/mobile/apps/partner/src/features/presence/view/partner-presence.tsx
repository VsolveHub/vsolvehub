// Ported from frontend/apps/partner/features/presence/view/partner-presence.tsx
import { serverClock } from "@vsolve/api-client";
import { Text, useT } from "@vsolve/mobile-ui";
import { View } from "react-native";

import { usePartnerApplication } from "@/features/application/queries";
import { useApplicationReference } from "@/features/application/reference-queries";
import { usePartnerProfile } from "@/features/profile/queries";

import { PresencePanel } from "./presence-panel";

export function PartnerPresence({ variant = "default" }: { variant?: "default" | "driver" }) {
  const t = useT();
  const application = usePartnerApplication();
  const reference = useApplicationReference();

  if (application.isPending) {
    return <Text className="text-text-secondary">{t("presence.account.loading")}</Text>;
  }

  const accepted =
    application.data?.consents.find(
      (consent) =>
        consent.withdrawn_at === null &&
        reference.requiredConsents.some(
          (document) =>
            document.purpose === consent.purpose && document.document_version === consent.document_version,
        ),
    ) ?? null;

  // An approved service Partner adds PIN codes themselves (contract 1.162.0); captains ask on
  // WhatsApp. Decided by the track, never by the layout: Home uses the "driver" look for everyone.
  const canAddPins = application.data?.track === "SERVICES" && application.data.status === "APPROVED";
  return (
    <View className="gap-3">
      <InstantPauseNotice />
      <PresencePanel consentVersion={accepted?.document_version ?? null} variant={variant} canAddPins={canAddPins} />
    </View>
  );
}

/**
 * Why instant offers have stopped, and until when. Set after missed visits
 * (`fulfilment.visit_clock`); scheduled work still comes. Judged on the server's clock.
 */
function InstantPauseNotice() {
  const t = useT();
  const pausedUntil = usePartnerProfile().data?.instant_paused_until ?? null;
  if (pausedUntil === null || new Date(pausedUntil).getTime() <= serverClock.now()) return null;
  const date = new Date(pausedUntil).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  return (
    <View className="rounded-card border border-warning-line bg-warning-surface p-3">
      <Text className="text-sm font-bold text-warning-text">{t("presence.paused.title", { date })}</Text>
      <Text className="mt-1 text-xs leading-relaxed text-warning-text">{t("presence.paused.body")}</Text>
    </View>
  );
}
