import { Button, PALETTE, Text, cn, formatMoney, useT, useTranslator } from "@vsolve/mobile-ui";
import { describeError, useServerCountdown } from "@vsolve/query/native";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import {
  BellRing,
  CalendarClock,
  Check,
  CircleAlert,
  CloudOff,
  MapPin,
  Package,
  Route,
  TimerOff,
  type LucideIcon,
} from "lucide-react-native";
import { useEffect, useRef, type ReactNode } from "react";
import { ActivityIndicator, AppState, Image, Pressable, ScrollView, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { cancelJobAlert } from "@/features/job-alerts/native";
import { shouldRing, useOfferRingtone } from "@/features/notifications/use-offer-ringtone";

import { ART_RATIO, tripArt } from "../art";
import {
  acceptOffer,
  captainStatusKey,
  currentOfferKey,
  currentRideKey,
  declineOffer,
  useCurrentOffer,
  type RideOffer,
} from "../queries";
import { weekdayTime } from "../when";
import { Disk, Note, Places, Tag, vehicleLabel } from "./captain-kit";
import { PlacesMap } from "./places-map";

function km(metres: number): string {
  return `${(metres / 1000).toFixed(1)} km`;
}

/** How much of the answer window is left, 0 to 1, from the server's own two timestamps. */
function shareLeft(offer: RideOffer | null, remainingMs: number): number {
  if (!offer) return 0;
  const windowMs = Date.parse(offer.expires_at) - Date.parse(offer.offered_at);
  return windowMs > 0 ? Math.min(1, Math.max(0, remainingMs / windowMs)) : 0;
}

/** "Ride", "Booked ride · Sat 6:00 AM", "Rental", "Outstation · Round trip" and so on. */
function useKindLabel() {
  const t = useT();
  const { locale } = useTranslator();
  return (offer: RideOffer) => {
    let base: string;
    if (offer.kind === "RENTAL") base = t("rides.offer.kind.rental");
    else if (offer.kind === "OUTSTATION")
      base = offer.round_trip ? t("rides.offer.kind.roundTrip") : t("rides.offer.kind.oneWay");
    else base = offer.pickup_at ? t("rides.offer.kind.booked") : t("rides.offer.kind.ride");
    return offer.pickup_at ? `${base} · ${weekdayTime(offer.pickup_at, locale)}` : base;
  };
}

function Stat({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value: string }) {
  return (
    <View className="min-w-0 flex-1 flex-row items-center gap-2.5 rounded-2xl bg-canvas px-3 py-2.5">
      <Icon size={19} strokeWidth={2.1} color={PALETTE.navy[700]} />
      <View className="min-w-0 flex-1">
        <Text className="text-xs text-text-muted">{label}</Text>
        <Text className="text-base font-extrabold text-text">{value}</Text>
      </View>
    </View>
  );
}

/** A request that is not on screen any more, or could not be checked. */
function Ended({
  icon,
  title,
  body,
  children,
}: {
  icon: LucideIcon;
  title: string;
  body?: string;
  children: ReactNode;
}) {
  return (
    <View className="flex-1 items-center justify-center gap-3 px-6 py-10">
      <Disk icon={icon} tone="warning" size="xl" />
      <Text accessibilityRole="header" className="mt-2 text-center text-xl font-extrabold text-text">
        {title}
      </Text>
      {body ? <Text className="text-center text-base text-text-secondary">{body}</Text> : null}
      <View className="mt-3 w-full gap-2">{children}</View>
    </View>
  );
}

/**
 * A ride request, full screen, with the ringtone and the server's countdown (brief §5.11), laid
 * out as the approved preview's request (Partner-Captain-Premium-V3.html). The countdown runs on
 * the server clock, so a wrong phone clock cannot stretch it.
 *
 * `action` is the button pressed on the notification (`accept` or `decline`): it is sent once, as
 * soon as the offer is loaded, exactly as the same button here would send it.
 */
export function RideOfferScreen({ offerId, action }: { offerId: string; action?: string }) {
  const t = useT();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const queryClient = useQueryClient();
  const kindLabel = useKindLabel();
  const { locale } = useTranslator();
  const current = useCurrentOffer(true);
  const offer: RideOffer | null = current.data?.offer?.id === offerId ? current.data.offer : null;
  const countdown = useServerCountdown(offer?.expires_at ?? null, 250);
  const seconds = countdown ? Math.ceil(countdown.remainingMs / 1000) : 0;
  const left = shareLeft(offer, countdown?.remainingMs ?? 0);
  useOfferRingtone(offer !== null && shouldRing("PENDING", seconds));

  // Forget the request before leaving, so the screen behind cannot open it again.
  const leave = async (to: "/rides" | "/rides/trip" = "/rides") => {
    queryClient.setQueryData(currentOfferKey, (data: unknown) =>
      data && typeof data === "object" ? { ...data, offer: null } : data,
    );
    await queryClient.invalidateQueries({ queryKey: captainStatusKey });
    await queryClient.invalidateQueries({ queryKey: currentRideKey });
    router.replace(to);
  };
  const accept = useMutation({
    mutationFn: () => acceptOffer(offerId),
    onSuccess: () => {
      cancelJobAlert(offerId);
      return leave("/rides/trip");
    },
  });
  const decline = useMutation({
    mutationFn: () => declineOffer(offerId),
    onSettled: () => {
      cancelJobAlert(offerId);
      return leave();
    },
  });
  const busy = accept.isPending || decline.isPending || accept.isSuccess;

  // Opened from a notification, an old "no offer" may be cached: wait for a fresh answer.
  const loading = current.isPending || (offer === null && current.isFetchedAfterMount === false);
  // A check that failed says nothing about the request: offer a retry, not "ended".
  const failed = !busy && !loading && offer === null && current.isError;
  const ended = !busy && !loading && !failed && (offer === null || seconds <= 0);

  const live = offer !== null && !ended && !loading;

  // This screen does the ringing, so the phone's own alert is stopped: again on each check, for a
  // push that lands later. Not in the background, where that alert is all the captain can hear.
  useEffect(() => {
    if (ended || (offer !== null && AppState.currentState !== "background")) cancelJobAlert(offerId);
  }, [ended, offer, offerId, current.dataUpdatedAt]);

  const answered = useRef(false);
  const { mutate: sendAccept } = accept;
  const { mutate: sendDecline } = decline;
  useEffect(() => {
    if (!live || answered.current || (action !== "accept" && action !== "decline")) return;
    answered.current = true;
    if (action === "accept") sendAccept();
    else sendDecline();
  }, [live, action, sendAccept, sendDecline]);

  const parcel = offer?.kind === "PARCEL";
  const rental = offer?.kind === "RENTAL";
  const title = parcel ? t("rides.offer.parcelTitle") : t("rides.offer.title");

  let body: ReactNode;
  if (loading) {
    body = (
      <View className="flex-1 items-center justify-center gap-3">
        <ActivityIndicator color={PALETTE.navy[700]} />
        <Text className="text-base font-semibold text-text">{t("rides.offer.checking")}</Text>
      </View>
    );
  } else if (failed) {
    body = (
      <Ended icon={CloudOff} title={t("rides.offer.checkFailed")} body={describeError(current.error).message}>
        <Button size="lg" block onPress={() => void current.refetch()}>
          {t("common.tryAgain")}
        </Button>
        <Button size="lg" block variant="ghost" onPress={() => void leave()}>
          {t("rides.setup.back")}
        </Button>
      </Ended>
    );
  } else if (ended) {
    body = accept.isError ? (
      <Ended icon={CircleAlert} title={t("rides.offer.acceptFailed")} body={describeError(accept.error, "mutation").message}>
        <Button size="lg" block onPress={() => void leave()}>
          {t("rides.wallet.backHome")}
        </Button>
      </Ended>
    ) : (
      <Ended icon={TimerOff} title={t("rides.offer.ended")} body={t("rides.offer.endedHint")}>
        <Button size="lg" block onPress={() => void leave()}>
          {t("rides.wallet.backHome")}
        </Button>
      </Ended>
    );
  } else if (offer) {
    const artWidth = Math.min(130, width * 0.28);
    body = (
      <ScrollView className="flex-1" contentContainerStyle={{ flexGrow: 1 }} bounces={false}>
        <View style={{ height: Math.max(150, width * 0.42) }}>
          <PlacesMap pickup={offer.pickup} drop={rental ? null : offer.drop} />
        </View>
        <View className="-mt-6 flex-1 gap-4 rounded-t-3xl bg-surface px-5 pb-4 pt-5 shadow-md">
          <View className="flex-row items-center justify-between gap-3">
            <View className="min-w-0 flex-1 gap-1">
              <View className="flex-row flex-wrap items-center gap-1.5">
                {parcel ? (
                  <Tag label={t("rides.trip.parcel")} tone="warning" icon={Package} />
                ) : (
                  <Text className="text-sm font-extrabold text-signal-700">{kindLabel(offer)}</Text>
                )}
                <Text className="text-sm font-extrabold text-signal-700">·</Text>
                <Text className="text-sm font-extrabold text-signal-700">{vehicleLabel(t, offer.vehicle_type)}</Text>
              </View>
              <Text className="text-5xl font-extrabold tracking-tight text-text">{formatMoney(offer.fare_paise)}</Text>
              <Text className="text-sm font-semibold text-text-secondary">
                {offer.parcel
                  ? t(offer.parcel.payment_point === "DROP" ? "rides.offer.collectDrop" : "rides.offer.collectPickup")
                  : t("rides.offer.cash")}
              </Text>
            </View>
            <Image
              source={tripArt(offer)}
              resizeMode="contain"
              style={{ width: artWidth, height: artWidth / ART_RATIO }}
              accessibilityIgnoresInvertColors
            />
          </View>
          {offer.round_trip && offer.return_at ? (
            <Note icon={CalendarClock}>{t("rides.offer.return", { when: weekdayTime(offer.return_at, locale) })}</Note>
          ) : null}
          <View className="flex-row gap-2.5">
            <Stat icon={MapPin} label={t("rides.places.pickup")} value={t("rides.offer.away", { distance: km(offer.pickup_distance_m) })} />
            <Stat
              icon={Route}
              label={rental ? t("rides.offer.package") : t("rides.offer.trip")}
              value={
                rental
                  ? `${offer.rental_hours} h · ${Math.round(offer.trip_distance_m / 1000)} km`
                  : `${km(offer.trip_distance_m)} · ${Math.round(offer.trip_duration_s / 60)} min`
              }
            />
          </View>
          <Places
            pickup={offer.pickup.address}
            drop={
              // A rental has no destination (Taxi brief D10): its package km come from the quote.
              rental
                ? t("rides.offer.pickupOnly", {
                    hours: offer.rental_hours ?? 0,
                    km: Math.round(offer.trip_distance_m / 1000),
                  })
                : offer.drop.address
            }
            pickupNote={offer.parcel ? t(offer.parcel.pickup_meet_at === "DOOR" ? "rides.offer.door" : "rides.offer.curb") : undefined}
            dropNote={offer.parcel ? t(offer.parcel.drop_meet_at === "DOOR" ? "rides.offer.door" : "rides.offer.curb") : undefined}
          />
          {accept.isError ? (
            <Text accessibilityRole="alert" className="text-center text-sm font-semibold text-danger-text">
              {describeError(accept.error, "mutation").message}
            </Text>
          ) : null}
        </View>
      </ScrollView>
    );
  }

  return (
    <View className="flex-1 bg-surface" style={{ paddingTop: insets.top }}>
      <View className="px-5 pb-3.5 pt-3">
        <View className="flex-row items-center justify-between gap-3">
          <View className="min-w-0 flex-1 flex-row items-center gap-2.5">
            <View className="h-9 w-9 items-center justify-center rounded-full bg-action-surface">
              <BellRing size={18} strokeWidth={2.2} color={PALETTE.signal[700]} />
            </View>
            <Text accessibilityRole="header" className="min-w-0 flex-1 text-xl font-extrabold text-text">
              {title}
            </Text>
          </View>
          {live ? (
            <Text
              accessibilityLabel={t("rides.offer.secondsLeft", { count: seconds })}
              className="text-lg font-extrabold text-text"
            >
              {`${seconds} s`}
            </Text>
          ) : null}
        </View>
        {/* The answer window, draining. */}
        <View className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-sunken">
          {live ? <View className="h-full rounded-full bg-action" style={{ width: `${left * 100}%` }} /> : null}
        </View>
      </View>

      {body}

      {live ? (
        <View
          className="flex-row gap-2.5 border-t border-line bg-surface px-4 pt-3"
          style={{ paddingBottom: Math.max(12, insets.bottom) }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: busy, busy: decline.isPending }}
            disabled={busy}
            onPress={() => decline.mutate()}
            className={cn(
              "min-h-cta flex-1 items-center justify-center rounded-2xl border border-danger-line bg-surface px-3 active:bg-danger-surface",
              busy && "opacity-60",
            )}
          >
            <Text className="text-base font-extrabold text-danger-text">
              {decline.isPending ? t("rides.offer.declining") : t("rides.offer.decline")}
            </Text>
          </Pressable>
          <Button
            size="xl"
            className="flex-[1.5]"
            loading={accept.isPending}
            loadingLabel={t("rides.offer.accepting")}
            disabled={busy}
            icon={<Check size={20} strokeWidth={2.6} color={PALETTE.navy[900]} />}
            onPress={() => accept.mutate()}
          >
            {t("rides.offer.accept")}
          </Button>
        </View>
      ) : null}
    </View>
  );
}
