// Ported from frontend/apps/partner/features/notifications/view/live-booking-alert.tsx (OfferBookingPopup)
import { useServerCountdown } from "@vsolve/query/native";
import { Text, formatMoney, useT, useToast } from "@vsolve/mobile-ui";
import { usePathname, useRouter } from "expo-router";
import { useState } from "react";
import { Vibration, View } from "react-native";

import { cancelJobAlert, hasNativeJobAlerts } from "@/features/job-alerts/native";
import { useOfferRingtone } from "@/features/notifications/use-offer-ringtone";
import { OfferAlertSheet } from "@/features/notifications/view/offer-alert-sheet";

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
    <OfferAlertSheet
      title={t("notifications.offerPopup.title")}
      description={t("notifications.offerPopup.description")}
      deadlineIso={offer.expires_at}
      alert={{
        title: t("notifications.offerPopup.actionNeeded.title"),
        message: t("notifications.offerPopup.actionNeeded.message"),
      }}
      dismissable={!busy}
      onDismiss={() => {
        if (!busy) onClose();
      }}
      decline={{
        label: t("home.workHome.liveOffer.decline"),
        disabled: busy,
        onPress: () => answer("decline"),
      }}
      accept={{
        label: t("home.workHome.liveOffer.cta"),
        loadingLabel: t("home.workHome.liveOffer.taking"),
        loading: busy,
        onPress: () => answer("accept"),
      }}
      error={failure === null ? null : { title: t("notifications.offerPopup.updateError"), message: failure }}
    >
      <View className="gap-1">
        <Text className="text-xl font-extrabold text-text">{service}</Text>
        {offer.approximate_area ? <Text className="text-sm text-text-secondary">{offer.approximate_area}</Text> : null}
        {net !== null ? (
          <Text className="mt-1 text-2xl font-extrabold text-text">{t("screens.toYou", { formatMoney: formatMoney(net) })}</Text>
        ) : null}
      </View>
    </OfferAlertSheet>
  );
}
