import { Button, Text, formatMoney } from "@vsolve/mobile-ui";
import { describeError, useServerCountdown } from "@vsolve/query/native";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useRef } from "react";
import { ActivityIndicator, AppState, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { cancelJobAlert } from "@/features/job-alerts/native";
import { shouldRing, useOfferRingtone } from "@/features/notifications/use-offer-ringtone";

import { collectAtText, meetText } from "../model/parcel-trip";
import { vehicleTypeName } from "../model/shell";
import { tripKindLine } from "../model/taxi";
import {
  acceptOffer,
  captainStatusKey,
  currentOfferKey,
  currentRideKey,
  declineOffer,
  useCurrentOffer,
  type RideOffer,
} from "../queries";

function km(metres: number): string {
  return `${(metres / 1000).toFixed(1)} km`;
}

function Place({ label, address, note }: { label: string; address: string; note?: string }) {
  return (
    <View className="gap-0.5">
      <Text className="text-xs font-semibold uppercase text-white/60">{label}</Text>
      <Text className="text-base text-white">{address}</Text>
      {note ? <Text className="text-sm text-white/60">{note}</Text> : null}
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-1 gap-0.5 rounded-2xl bg-white/10 p-3">
      <Text className="text-xs font-semibold uppercase text-white/60">{label}</Text>
      <Text className="text-base font-bold text-white">{value}</Text>
    </View>
  );
}

/** How much of the answer window is left, 0 to 1, from the server's own two timestamps. */
function shareLeft(offer: RideOffer | null, remainingMs: number): number {
  if (!offer) return 0;
  const windowMs = Date.parse(offer.expires_at) - Date.parse(offer.offered_at);
  return windowMs > 0 ? Math.min(1, Math.max(0, remainingMs / windowMs)) : 0;
}

/**
 * A ride request, full screen, with the ringtone and the server's countdown (brief §5.11). The
 * countdown runs on the server clock, so a wrong phone clock cannot stretch it.
 *
 * `action` is the button pressed on the notification (`accept` or `decline`): it is sent once, as
 * soon as the offer is loaded, exactly as the same button here would send it.
 */
export function RideOfferScreen({ offerId, action }: { offerId: string; action?: string }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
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

  return (
    <View className="flex-1 bg-[#00112e]" style={{ paddingTop: insets.top + 12, paddingBottom: insets.bottom + 16 }}>
      {/* The answer window, draining. */}
      <View className="mx-5 h-1.5 overflow-hidden rounded-full bg-white/15">
        {live ? <View className="h-full rounded-full bg-[#f87000]" style={{ width: `${left * 100}%` }} /> : null}
      </View>

      <ScrollView className="flex-1" contentContainerStyle={{ padding: 20, gap: 20 }}>
        <View className="flex-row items-center justify-between">
          <Text className="text-sm font-semibold uppercase tracking-wider text-[#f87000]">
            {offer?.kind === "PARCEL" ? "New parcel request" : "New ride request"}
          </Text>
          {live ? (
            <Text accessibilityLabel={`${seconds} seconds left`} className="text-base font-bold text-white">
              {`${seconds} s`}
            </Text>
          ) : null}
        </View>

        {loading ? (
          <ActivityIndicator color="#ffffff" />
        ) : failed ? (
          <View className="gap-4">
            <Text accessibilityRole="alert" className="text-center text-base text-white">
              {describeError(current.error).message}
            </Text>
            <Button size="lg" block onPress={() => void current.refetch()}>
              Try again
            </Button>
            <Button size="lg" block variant="outline" onPress={() => void leave()}>
              Back
            </Button>
          </View>
        ) : ended ? (
          <View className="gap-4">
            <Text className="text-center text-xl font-bold text-white">
              {accept.isError ? describeError(accept.error, "mutation").message : "This ride request has ended."}
            </Text>
            <Button size="lg" block variant="outline" onPress={() => void leave()}>
              Back
            </Button>
          </View>
        ) : offer ? (
          <>
            <View className="items-center gap-2">
              {offer.parcel ? (
                <View className="rounded-full bg-[#f87000] px-3 py-1">
                  <Text className="text-xs font-bold uppercase tracking-wider text-white">Pick up &amp; Drop</Text>
                </View>
              ) : null}
              <View className="rounded-full bg-white/10 px-3 py-1">
                <Text className="text-xs font-bold uppercase tracking-wider text-white">
                  {vehicleTypeName(offer.vehicle_type)}
                </Text>
              </View>
              {tripKindLine(offer) ? (
                <Text className="text-xs font-bold uppercase tracking-wider text-[#f87000]">{tripKindLine(offer)}</Text>
              ) : null}
              <Text className="text-5xl font-extrabold text-white">{formatMoney(offer.fare_paise)}</Text>
              <Text className="text-sm text-white/60">
                {offer.parcel ? collectAtText(offer.parcel.payment_point) : "Cash or UPI from the rider"}
              </Text>
            </View>

            <View className="flex-row gap-3">
              <Stat label="Pickup" value={`${km(offer.pickup_distance_m)} away`} />
              <Stat
                label="Trip"
                value={
                  offer.kind === "RENTAL"
                    ? `${offer.rental_hours} h · ${Math.round(offer.trip_distance_m / 1000)} km`
                    : `${km(offer.trip_distance_m)} · ${Math.round(offer.trip_duration_s / 60)} min`
                }
              />
            </View>

            <View className="flex-row gap-3 rounded-2xl bg-white/10 p-4">
              {/* Pickup dot, the way, the drop square. */}
              <View className="items-center py-1.5">
                <View className="h-2.5 w-2.5 rounded-full bg-[#22c55e]" />
                <View className="my-1 w-0.5 flex-1 bg-white/25" />
                <View className="h-2.5 w-2.5 bg-white" />
              </View>
              <View className="flex-1 gap-4">
                <Place
                  label="Pickup"
                  address={offer.pickup.address}
                  note={offer.parcel ? meetText(offer.parcel.pickup_meet_at) : undefined}
                />
                <Place
                  label="Drop"
                  address={
                    // A rental has no destination (Taxi brief D10): its package km come from the quote.
                    offer.kind === "RENTAL"
                      ? `Pickup only · ${offer.rental_hours} h / ${Math.round(offer.trip_distance_m / 1000)} km`
                      : offer.drop.address
                  }
                  note={offer.parcel ? meetText(offer.parcel.drop_meet_at) : undefined}
                />
              </View>
            </View>

            {accept.isError ? (
              <Text accessibilityRole="alert" className="text-center text-sm text-[#ffb4a8]">
                {describeError(accept.error, "mutation").message}
              </Text>
            ) : null}
          </>
        ) : null}
      </ScrollView>

      {live ? (
        <View className="gap-1 px-5 pt-2">
          <Button size="lg" block loading={accept.isPending} disabled={busy} onPress={() => accept.mutate()}>
            Accept
          </Button>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => decline.mutate()}
            className="min-h-12 items-center justify-center active:opacity-60"
          >
            <Text className="text-base font-semibold text-white/80">{decline.isPending ? "Declining…" : "Decline"}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}
