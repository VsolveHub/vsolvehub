import { Button, COLOR_TOKENS, Text, formatMoney } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import LottieView from "lottie-react-native";
import { CheckCircle2, Clock, SearchX, Undo2, XCircle } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import paidCheckAnimation from "@/features/bookings/view/paid-check-lottie.json";

import { ART_RATIO, VEHICLE_ART } from "../art";
import { timeLabel, whenLabel } from "../later";
import { CodesCard } from "../parcel/CodesCard";
import { rentalUsageText } from "../rental";
import { parcelCopy, parcelStageLabel } from "../parcel/model";
import { cancelRide, rideKey, useRide, type Ride } from "../queries";
import { sameTripParams } from "../trip-params";
import { canRiderCancel, cancelledText, etaText, rideStage } from "../ride-stage";
import { useReduceMotion } from "../use-reduce-motion";
import { VEHICLES } from "../vehicles";
import { RideMap } from "./RideMap";
import { CancelSheet, CaptainCard, ReviewSheet, StartCode, TripActions, TripSummary } from "./ride-parts";

/** A large soft icon for a finished ride: done, cancelled or nobody found. */
function ResultIcon({
  stage,
  reduceMotion,
}: {
  stage: "booked" | "pay" | "cancelled" | "no_captain" | "returned";
  reduceMotion: boolean;
}) {
  const look = {
    // Booked for later: waiting, not a result yet.
    booked: { Icon: Clock, color: COLOR_TOKENS.textLink, bg: "bg-info-surface" },
    pay: { Icon: CheckCircle2, color: COLOR_TOKENS.success, bg: "bg-success-surface" },
    cancelled: { Icon: XCircle, color: COLOR_TOKENS.danger, bg: "bg-danger-surface" },
    no_captain: { Icon: SearchX, color: COLOR_TOKENS.textMuted, bg: "bg-surface" },
    // A parcel handed back to the sender: not a failure, not a delivery.
    returned: { Icon: Undo2, color: COLOR_TOKENS.textMuted, bg: "bg-surface" },
  }[stage];
  // The finished trip's tick plays once (the booking's own); still icon when animations are off.
  if (stage === "pay" && !reduceMotion) {
    return <LottieView source={paidCheckAnimation} autoPlay loop={false} style={{ width: 120, height: 120 }} />;
  }
  return (
    <View className={`h-24 w-24 items-center justify-center rounded-full ${look.bg}`}>
      <look.Icon size={44} color={look.color} />
    </View>
  );
}

/** While searching, the preview shows what was booked: the vehicle and its fare. */
function BookedVehicle({ ride }: { ride: Ride }) {
  const type = ride.vehicle_type;
  const Icon = VEHICLES[type].icon;
  return (
    <View className="flex-row items-center gap-3 rounded-3xl border border-line bg-surface p-3">
      {type === "TEMPO" ? (
        <View className="h-12 w-16 items-center justify-center">
          <Icon size={34} />
        </View>
      ) : (
        <Image source={VEHICLE_ART[type]} contentFit="contain" style={{ width: 64, aspectRatio: ART_RATIO }} />
      )}
      <Text className="flex-1 text-base font-bold text-text">{VEHICLES[type].name}</Text>
      <Text className="text-base font-extrabold text-text">{formatMoney(ride.fare_paise)}</Text>
    </View>
  );
}

/**
 * The rider's live ride (brief §5.11) in the preview's look (docs/rides-v3/DECISIONS.md V18):
 * searching, the captain moving on the map with the ETA and start code, the trip, then what to pay
 * and the rating. Share trip, Cancel and SOS sit under the sheet while it is live.
 */
export function RideScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const { rideId, from } = useLocalSearchParams<{ rideId: string; from?: string }>();
  // Opened from Your rides: Done goes back to the list, not Home.
  const done = () => (from === "history" ? router.back() : router.replace("/"));
  const ride = useRide(rideId);
  const [choosingReason, setChoosingReason] = useState(false);
  const reduceMotion = useReduceMotion();
  const cancel = useMutation({
    mutationFn: (reason: string) => cancelRide(rideId, reason),
    onSuccess: (cancelled) => queryClient.setQueryData(rideKey(rideId), cancelled),
  });

  if (ride.isPending) {
    return (
      <View className="flex-1 items-center justify-center bg-canvas">
        <ActivityIndicator color={COLOR_TOKENS.action} />
      </View>
    );
  }
  if (ride.isError) {
    return (
      <View className="flex-1 items-center justify-center gap-4 bg-canvas px-4">
        <Text className="text-center text-text-secondary">{describeError(ride.error, "read").message}</Text>
        <Button variant="secondary" onPress={() => void ride.refetch()}>
          Try again
        </Button>
      </View>
    );
  }

  const data = ride.data;
  const stage = rideStage(data.state);
  const captainName = data.captain?.name ?? "Your captain";
  const isParcel = data.kind === "PARCEL";
  const tryAgain = () =>
    router.replace({
      pathname: isParcel ? "/rides/parcel/choose" : "/rides/choose-ride",
      params: sameTripParams(data),
    } as never);

  const live = stage === "coming" || stage === "arrived" || stage === "in_trip" || stage === "returning";
  const onRated = (stars: number) =>
    queryClient.setQueryData<Ride>(rideKey(rideId), (old) => (old ? { ...old, my_rating: stars } : old));

  let headline: string;
  let detail: string | null = null;
  if (stage === "booked") {
    headline = data.pickup_at ? `Booked · ${whenLabel(new Date(data.pickup_at))}` : "Booked";
    detail = data.search_starts_at
      ? `We'll find your captain at ${timeLabel(new Date(data.search_starts_at))}.`
      : null;
  } else if (stage === "searching") {
    headline = data.searching_again ? "Finding another captain…" : "Finding your captain…";
    detail = data.searching_again
      ? "Your captain had to cancel. We're finding you another one."
      : "We're still looking. You can cancel at any time.";
  } else if (stage === "no_captain") {
    headline = "No captain nearby";
    detail = "Every captain near you is busy right now.";
  } else if (stage === "coming") {
    headline = `${captainName} is on the way`;
    detail = etaText(data.captain?.eta_s);
  } else if (stage === "arrived") {
    headline = `${captainName} has arrived`;
    detail = "Meet your captain at the pickup and share your start code.";
  } else if (stage === "in_trip") {
    headline = "On your way";
  } else if (stage === "pay") {
    // What to pay, and the rating, are in the review sheet over this page.
    headline = "Trip complete";
    detail = data.my_rating == null ? "Thanks for riding with VSolve." : "Thanks for rating your ride.";
  } else {
    headline = "Ride cancelled";
    detail = cancelledText(data.cancelled_by);
  }

  if (isParcel) {
    // Pick up & Drop has its own words for every stage (§5.2, item 6).
    const copy = parcelCopy(data, captainName);
    headline = copy.headline;
    detail = copy.detail;
  }

  const showMap = live || stage === "searching";
  // Open the review sheet only for a ride that is still to be rated; it carries its own Done.
  const reviewing = stage === "pay" && data.captain != null && data.my_rating == null;
  const showDone =
    stage === "booked" ||
    stage === "cancelled" ||
    stage === "no_captain" ||
    stage === "returned" ||
    (stage === "pay" && !reviewing);

  const cancelLabel = isParcel ? "Cancel parcel" : "Cancel ride";
  const canCancel = canRiderCancel(stage);
  const cancelSheet = canCancel ? (
    <CancelSheet
      open={choosingReason}
      onOpenChange={setChoosingReason}
      parcel={isParcel}
      pending={cancel.isPending}
      error={cancel.isError ? cancel.error : null}
      onReason={(code) => cancel.mutate(code)}
    />
  ) : null;
  // The preview's header names what is being followed.
  const title = <Stack.Screen options={{ headerTitle: isParcel ? "Track parcel" : "Your ride" }} />;

  if (!showMap) {
    // A finished ride: the result in the middle of the page, the trip and the buttons at the bottom.
    const result =
      stage === "booked" || stage === "pay" || stage === "cancelled" || stage === "no_captain" || stage === "returned"
        ? stage
        : "cancelled";
    return (
      <View className="flex-1 bg-canvas">
        {title}
        <View className="flex-1 items-center justify-center gap-5 px-6">
          <ResultIcon stage={result} reduceMotion={reduceMotion} />
          <View className="items-center gap-1">
            <Text className="text-center text-3xl font-extrabold text-text">{headline}</Text>
            {detail ? <Text className="text-center text-base text-text-muted">{detail}</Text> : null}
          </View>
        </View>
        <View className="gap-3 px-4" style={{ paddingBottom: Math.max(insets.bottom, 16) + 20 }}>
          {data.captain && (stage === "pay" || stage === "returned") ? <CaptainCard ride={data} /> : null}
          <TripSummary ride={data} />
          {stage === "booked" ? (
            <Button variant="outline" block onPress={() => setChoosingReason(true)}>
              {cancelLabel}
            </Button>
          ) : null}
          {stage === "no_captain" ? (
            <Button size="lg" block onPress={tryAgain}>
              Try again
            </Button>
          ) : null}
          {showDone ? (
            <Button size="lg" block variant={stage === "no_captain" ? "ghost" : "primary"} onPress={done}>
              Done
            </Button>
          ) : null}
        </View>
        {cancelSheet}
        {stage === "pay" && data.captain ? (
          <ReviewSheet ride={data} onRated={onRated} onDone={done} parcel={isParcel} />
        ) : null}
      </View>
    );
  }

  return (
    <View className="flex-1 bg-canvas">
      {title}
      <View className="min-h-40 flex-1">
        <RideMap ride={data} />
      </View>
      <View className="-mt-5 max-h-[64%] rounded-t-3xl bg-surface shadow-lg">
        <ScrollView className="shrink" contentContainerStyle={{ padding: 16, paddingTop: 20, gap: 12 }}>
          <View className="gap-1">
            <View className="flex-row items-center gap-2">
              <Text accessibilityRole="header" className="flex-1 text-2xl font-extrabold text-text">
                {headline}
              </Text>
              {stage === "searching" ? <ActivityIndicator color={COLOR_TOKENS.action} /> : null}
            </View>
            {isParcel ? (
              <Text accessibilityLabel="Parcel stage" className="text-xs font-bold uppercase text-action-strong">
                {parcelStageLabel(data)}
              </Text>
            ) : null}
            {detail ? <Text className="text-sm text-text-secondary">{detail}</Text> : null}
            {stage === "in_trip" && data.rental ? (
              <Text accessibilityLabel="Rental use" className="text-sm font-semibold text-text">
                {rentalUsageText(data.rental)}
              </Text>
            ) : null}
          </View>

          {stage === "searching" ? <BookedVehicle ride={data} /> : null}
          {live ? <CaptainCard ride={data} /> : null}
          {isParcel ? (
            <CodesCard ride={data} money={formatMoney(data.final_fare_paise ?? data.fare_paise)} />
          ) : (stage === "coming" || stage === "arrived") && data.otp ? (
            <StartCode code={data.otp} />
          ) : null}

          <TripSummary ride={data} />
        </ScrollView>

        <View style={{ paddingBottom: Math.max(insets.bottom, 12) }} className="border-t border-line px-4 pt-2">
          <TripActions
            ride={data}
            // A parcel shares each code on its own; nothing to share while still searching.
            share={live && !isParcel}
            sos={live}
            cancelLabel={canCancel ? cancelLabel : undefined}
            onCancel={canCancel ? () => setChoosingReason(true) : undefined}
          />
        </View>
      </View>
      {cancelSheet}
    </View>
  );
}
