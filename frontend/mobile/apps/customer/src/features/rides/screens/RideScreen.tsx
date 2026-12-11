import { Button, Text, formatMoney } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { CheckCircle2, Clock, SearchX, Undo2, XCircle } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { timeLabel, whenLabel } from "../later";
import { CodesCard } from "../parcel/CodesCard";
import { rentalUsageText } from "../rental";
import { parcelCopy, parcelStageLabel } from "../parcel/model";
import { cancelRide, rideKey, useRide, type Ride } from "../queries";
import { RIDER_CANCEL_REASONS, canRiderCancel, cancelledText, etaText, rideStage } from "../ride-stage";
import { RideMap } from "./RideMap";
import { CaptainCard, ReviewSheet, SafetyRow, StartCode, TripSummary } from "./ride-parts";

/** A large soft icon for a finished ride: done, cancelled or nobody found. */
function ResultIcon({ stage }: { stage: "booked" | "pay" | "cancelled" | "no_captain" | "returned" }) {
  const look = {
    // Booked for later: waiting, not a result yet.
    booked: { Icon: Clock, color: "#00246b", bg: "bg-surface" },
    pay: { Icon: CheckCircle2, color: "#16a34a", bg: "bg-green-50" },
    cancelled: { Icon: XCircle, color: "#b3261e", bg: "bg-red-50" },
    no_captain: { Icon: SearchX, color: "#756c5e", bg: "bg-surface" },
    // A parcel handed back to the sender: not a failure, not a delivery.
    returned: { Icon: Undo2, color: "#756c5e", bg: "bg-surface" },
  }[stage];
  return (
    <View className={`h-24 w-24 items-center justify-center rounded-full ${look.bg}`}>
      <look.Icon size={44} color={look.color} />
    </View>
  );
}

/**
 * The rider's live ride (brief §5.11): searching, the captain moving on the map with the ETA and
 * start code, the trip, then what to pay and the rating. Call, Share and SOS while it is live.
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
  const cancel = useMutation({
    mutationFn: (reason: string) => cancelRide(rideId, reason),
    onSuccess: (cancelled) => queryClient.setQueryData(rideKey(rideId), cancelled),
  });

  if (ride.isPending) {
    return (
      <View className="flex-1 items-center justify-center bg-canvas">
        <ActivityIndicator color="#2563EB" />
      </View>
    );
  }
  if (ride.isError) {
    return (
      <View className="flex-1 items-center justify-center gap-4 bg-canvas px-4">
        <Text className="text-center text-slate-700">{describeError(ride.error, "read").message}</Text>
        <Button onPress={() => void ride.refetch()}>Try again</Button>
      </View>
    );
  }

  const data = ride.data;
  const stage = rideStage(data.state);
  const captainName = data.captain?.name ?? "Your captain";
  const isParcel = data.kind === "PARCEL";
  // The same kind of trip again, always for now (a booked time may have passed).
  const pickupParams = { pickupLat: data.pickup.latitude, pickupLng: data.pickup.longitude, pickupLabel: data.pickup.address };
  const dropParams = { dropLat: data.drop.latitude ?? "", dropLng: data.drop.longitude ?? "", dropLabel: data.drop.address };
  const sameTrip =
    data.kind === "RENTAL"
      ? { ...pickupParams, rentalHours: String(data.rental_hours) }
      : data.kind === "OUTSTATION"
        ? {
            ...pickupParams,
            ...dropParams,
            outstation: "1",
            ...(data.round_trip && data.return_at ? { roundTrip: "1", returnAt: data.return_at } : {}),
          }
        : { ...pickupParams, ...dropParams };
  const tryAgain = () =>
    router.replace({
      pathname: isParcel ? "/rides/parcel/choose" : "/rides/choose-ride",
      params: sameTrip,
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

  const cancelControls = canRiderCancel(stage) ? (
    choosingReason ? (
      <View className="gap-2">
        <Text className="text-sm font-semibold text-slate-900">Why are you cancelling?</Text>
        {RIDER_CANCEL_REASONS.map(({ code, label }) => (
          <Button key={code} variant="outline" block disabled={cancel.isPending} onPress={() => cancel.mutate(code)}>
            {label}
          </Button>
        ))}
      </View>
    ) : (
      <Button variant="outline" block onPress={() => setChoosingReason(true)}>
        Cancel ride
      </Button>
    )
  ) : null;
  const cancelError = cancel.isError ? (
    <Text accessibilityRole="alert" className="text-sm text-red-600">
      {describeError(cancel.error, "mutation").message}
    </Text>
  ) : null;

  if (!showMap) {
    // A finished ride: the result in the middle of the page, the trip and the buttons at the bottom.
    const result =
      stage === "booked" || stage === "pay" || stage === "cancelled" || stage === "no_captain" || stage === "returned"
        ? stage
        : "cancelled";
    return (
      <View className="flex-1 bg-canvas">
        <View className="flex-1 items-center justify-center gap-5 px-6">
          <ResultIcon stage={result} />
          <View className="items-center gap-1">
            <Text className="text-center text-3xl font-extrabold text-text">{headline}</Text>
            {detail ? <Text className="text-center text-base text-text-muted">{detail}</Text> : null}
          </View>
        </View>
        <View className="gap-3 px-4" style={{ paddingBottom: Math.max(insets.bottom, 16) + 20 }}>
          <TripSummary ride={data} />
          {stage === "booked" ? cancelError : null}
          {stage === "booked" ? cancelControls : null}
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
        {stage === "pay" && data.captain ? (
          <ReviewSheet ride={data} onRated={onRated} onDone={done} parcel={isParcel} />
        ) : null}
      </View>
    );
  }

  return (
    <View className="flex-1 bg-canvas">
      <View className="mx-4 mt-2 min-h-40 flex-1 overflow-hidden rounded-2xl border border-line">
        <RideMap ride={data} />
      </View>
      <ScrollView
        className="max-h-[58%] grow-0"
        contentContainerStyle={{ padding: 16, paddingBottom: Math.max(insets.bottom, 16), gap: 12 }}
      >
        <View className="gap-1">
          <View className="flex-row items-center gap-2">
            <Text className="flex-1 text-xl font-extrabold text-text">{headline}</Text>
            {stage === "searching" ? <ActivityIndicator color="#2563EB" /> : null}
          </View>
          {isParcel ? (
            <Text accessibilityLabel="Parcel stage" className="text-xs font-semibold uppercase text-[#c25600]">
              {parcelStageLabel(data)}
            </Text>
          ) : null}
          {detail ? <Text className="text-sm text-text-muted">{detail}</Text> : null}
          {stage === "in_trip" && data.rental ? (
            <Text accessibilityLabel="Rental use" className="text-sm font-semibold text-text">
              {rentalUsageText(data.rental)}
            </Text>
          ) : null}
        </View>

        {live ? <CaptainCard ride={data} /> : null}
        {isParcel ? (
          <CodesCard ride={data} money={formatMoney(data.final_fare_paise ?? data.fare_paise)} />
        ) : (stage === "coming" || stage === "arrived") && data.otp ? (
          <StartCode code={data.otp} />
        ) : null}
        {live ? <SafetyRow ride={data} hideShare={isParcel} /> : null}

        <TripSummary ride={data} />

        {cancelError}
        {cancelControls}
      </ScrollView>
    </View>
  );
}
