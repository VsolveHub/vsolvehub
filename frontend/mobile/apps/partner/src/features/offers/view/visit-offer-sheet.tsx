// Ported from frontend/apps/partner/features/notifications/view/live-booking-alert.tsx (OfferBookingPopup)
import { useServerCountdown } from "@vsolve/query/native";
import { Badge, Button, Sheet, Text, formatMoney, useT, useToast } from "@vsolve/mobile-ui";
import { usePathname, useRouter } from "expo-router";
import { useState } from "react";
import { Vibration, View } from "react-native";

import { cancelJobAlert, hasNativeJobAlerts } from "@/features/job-alerts/native";
import { useOfferRingtone } from "@/features/notifications/use-offer-ringtone";

import { useOfferCommand, usePartnerOffers, type Offer } from "../queries";
import { describeOfferFailure } from "./offer-inbox";

/** Screens that already show the offer with its own one-tap answer, or must not be interrupted. */
function showsOffersAlready(pathname: string): boolean {
  return (
    pathname === "/home" ||
    pathname.startsWith("/work/offers") ||
    pathname.startsWith("/apply") ||
    pathname.startsWith("/job-alerts")
  );
}

/**
 * A new visit offer, popped up over whatever screen the Partner has open, answered in one tap.
 *
 * The website has had this since 1.52.0; the app only had it for crew offers, so a visit offer
 * reached a Partner inside the app only as a card on Home. It reads the same offer list Home and
 * the inbox read (one query, polled every five seconds) and sends the same command.
 *
 * It rings only on a build without the native job alert: there the alert's own sound plays once,
 * so this loops it while the offer is open. With the native alert the phone is already ringing,
 * and a second sound on top would be noise.
 */
export function VisitOfferSheet() {
  const pathname = usePathname();
  const suppressed = showsOffersAlready(pathname);
  const offersQuery = usePartnerOffers(!suppressed);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());

  if (suppressed) return null;
  const offer =
    offersQuery.data?.pages
      .flatMap((page) => page.results)
      .find((candidate) => candidate.status === "OFFERED" && !dismissed.has(candidate.id)) ?? null;
  if (offer === null) return null;

  return (
    <OfferSheet
      key={offer.id}
      offer={offer}
      onClose={() => setDismissed((current) => new Set(current).add(offer.id))}
    />
  );
}

function OfferSheet({ offer, onClose }: { readonly offer: Offer; readonly onClose: () => void }) {
  const t = useT();
  const router = useRouter();
  const { notify } = useToast();
  const command = useOfferCommand();
  const countdown = useServerCountdown(offer.expires_at, 1000);
  const live = countdown === null || !countdown.isExpired;
  const ring = useOfferRingtone(live && !hasNativeJobAlerts());

  if (!live) return null;
  const busy = command.isPending;
  const failure = command.isError ? describeOfferFailure(command.error) : null;
  const service = offer.service_lines.map((line) => line.service_label).join(", ");
  const net = offer.estimated_net?.amount_paise ?? null;

  function answer(action: "accept" | "decline") {
    ring.silence();
    command.mutate(
      { offerId: offer.id, action },
      {
        onSuccess: (answered) => {
          cancelJobAlert(offer.id);
          onClose();
          if (action !== "accept") return;
          Vibration.vibrate(60);
          if (answered.booking_id) router.push(`/work/jobs/${answered.booking_id}` as never);
          else notify(t("home.workHome.liveOffer.yours"), "success");
        },
      },
    );
  }

  return (
    <Sheet
      open
      onOpenChange={(next) => (next ? undefined : onClose())}
      title={t("notifications.offerPopup.title")}
      footer={
        <View className="gap-2">
          <Button
            size="xl"
            loading={busy}
            loadingLabel={t("home.workHome.liveOffer.taking")}
            onPress={() => answer("accept")}
          >
            {t("home.workHome.liveOffer.cta")}
          </Button>
          <Button variant="outline" disabled={busy} onPress={() => answer("decline")}>
            {t("home.workHome.liveOffer.decline")}
          </Button>
        </View>
      }
    >
      <View className="gap-2">
        <View className="flex-row items-center justify-between gap-3">
          <Text className="min-w-0 flex-1 text-xl font-extrabold text-text">{service}</Text>
          {countdown !== null ? (
            <Badge tone={countdown.remainingMs <= 15_000 ? "danger" : "warning"} dot>
              {countdown.display}
            </Badge>
          ) : null}
        </View>
        {offer.approximate_area ? <Text className="text-sm text-text-secondary">{offer.approximate_area}</Text> : null}
        {net !== null ? (
          <Text className="text-2xl font-extrabold text-text">{t("screens.toYou", { formatMoney: formatMoney(net) })}</Text>
        ) : null}
        {failure ? <Text className="text-sm font-semibold text-danger-text">{failure}</Text> : null}
      </View>
    </Sheet>
  );
}
