import { Button, COLOR_TOKENS, Text, formatMoney } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import LottieView from "lottie-react-native";
import { CalendarDays, CheckCircle2, SearchX, Undo2, XCircle } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Linking, ScrollView, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import paidCheckAnimation from "@/features/bookings/view/paid-check-lottie.json";
import { talkToUsUrl } from "@/lib/support";

import { ART_RATIO, VEHICLE_ART } from "../art";
import { goBackOr } from "../go-back";
import { timeLabel, whenLabel } from "../later";
import { GuidelinesSheet } from "../parcel/GuidelinesSheet";
import { rentalUsageText } from "../rental";
import { handoverCode, parcelCopy, parcelStageLabel } from "../parcel/model";
import { cancelRide, rideKey, useAvailability, useRide, type Ride } from "../queries";
import { sameTripParams } from "../trip-params";
import { NO_CAPTAIN_TEXT, canRiderCancel, cancelledText, etaText, rideStage } from "../ride-stage";
import { useReduceMotion } from "../use-reduce-motion";
import { VEHICLES } from "../vehicles";
import { CodeCard, type CodeItem } from "./CodeCard";
import { RideMap } from "./RideMap";
import { CancelSheet, CaptainCard, RatedStars, ReviewSheet, TextLink, TripActions, TripSummary } from "./ride-parts";

type Result = "booked" | "pay" | "cancelled" | "no_captain" | "returned";

/**
 * The preview's medal over a finished trip: a green tick when it is done, a blue calendar when it
 * is booked for later, an orange mark when it did not happen. Each sits on a paler ring.
 */
function ResultIcon({ stage, reduceMotion }: { stage: Result; reduceMotion: boolean }) {
  const look = {
    booked: { Icon: CalendarDays, color: COLOR_TOKENS.textLink, disc: "bg-info-surface" },
    pay: { Icon: CheckCircle2, color: COLOR_TOKENS.success, disc: "bg-success-surface" },
    cancelled: { Icon: XCircle, color: COLOR_TOKENS.actionStrong, disc: "bg-action-surface" },
    no_captain: { Icon: SearchX, color: COLOR_TOKENS.actionStrong, disc: "bg-action-surface" },
    // A parcel handed back to the sender: not a failure, not a delivery.
    returned: { Icon: Undo2, color: COLOR_TOKENS.textLink, disc: "bg-info-surface" },
  }[stage];
  // The finished trip's tick plays once (the booking's own); still icon when animations are off.
  if (stage === "pay" && !reduceMotion) {
    return <LottieView source={paidCheckAnimation} autoPlay loop={false} style={{ width: 96, height: 96 }} />;
  }
  return (
    <View className="h-24 w-24 items-center justify-center rounded-full bg-surface">
      <View className={`h-[70px] w-[70px] items-center justify-center rounded-full ${look.disc}`}>
        <look.Icon size={32} color={look.color} />
      </View>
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
  // A short phone takes the preview's live page for its height (its `max-height: 690px`): a
  // smaller map and headline, so the sheet shows more of the trip (V24).
  const short = useWindowDimensions().height < 690;
  const { rideId, from } = useLocalSearchParams<{ rideId: string; from?: string }>();
  // Opened from Your rides: Done goes back to the list, not Home.
  const done = () => (from === "history" ? goBackOr(router, "/rides/history" as never) : router.replace("/"));
  const ride = useRide(rideId);
  const [choosingReason, setChoosingReason] = useState(false);
  // The rating sheet opens by itself when the trip ends; Skip for now closes it, Rate captain reopens it.
  const [rateOpen, setRateOpen] = useState(true);
  const [guideOpen, setGuideOpen] = useState(false);
  const reduceMotion = useReduceMotion();
  const cancel = useMutation({
    mutationFn: (reason: string) => cancelRide(rideId, reason),
    onSuccess: (cancelled) => queryClient.setQueryData(rideKey(rideId), cancelled),
  });
  // A parcel the captain could not take links to the package guidelines for its pickup (server's).
  const rejected = ride.data?.kind === "PARCEL" && ride.data.cancel_reason === "ITEM_NOT_ALLOWED";
  const availability = useAvailability(
    rejected && ride.data
      ? { latitude: Number(ride.data.pickup.latitude), longitude: Number(ride.data.pickup.longitude) }
      : null,
  );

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
    detail = NO_CAPTAIN_TEXT;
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
  // A finished trip with a captain that has no rating yet: the sheet asks, Rate captain asks again.
  const toRate = stage === "pay" && data.captain != null && data.my_rating == null;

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
  // The preview's header names what is being followed, then what the page sums up.
  const title = (
    <Stack.Screen
      options={{
        headerTitle: showMap
          ? isParcel
            ? "Track parcel"
            : "Your ride"
          : stage === "booked"
            ? "Upcoming ride"
            : isParcel
              ? "Parcel summary"
              : "Ride summary",
      }}
    />
  );

  if (!showMap) {
    // A finished ride, as the preview's summary page: the medal and what happened at the top, the
    // captain and the trip under it, and the buttons at the bottom.
    const result: Result =
      stage === "booked" || stage === "pay" || stage === "cancelled" || stage === "no_captain" || stage === "returned"
        ? stage
        : "cancelled";
    const tripDetails = () => router.push({ pathname: "/rides/trip/[rideId]", params: { rideId: data.id } } as never);
    return (
      <View className="flex-1 bg-canvas">
        {title}
        <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
          <View className="items-center gap-2 py-3">
            <ResultIcon stage={result} reduceMotion={reduceMotion} />
            {/* Balanced lines: a headline on two lines never leaves one word alone (V24). */}
            <Text
              accessibilityRole="header"
              lineBreakStrategyIOS="standard"
              textBreakStrategy="balanced"
              className="text-center text-2xl font-extrabold text-text"
            >
              {headline}
            </Text>
            {detail ? <Text className="max-w-[320px] text-center text-sm text-text-secondary">{detail}</Text> : null}
          </View>
          {/* Whoever was assigned, as in the preview: also on a cancelled or refused trip. */}
          <CaptainCard ride={data} />
          <TripSummary ride={data} />
          {stage === "pay" && data.my_rating != null ? (
            <View className="flex-row items-center justify-between rounded-3xl border border-line bg-surface p-3.5">
              <Text className="text-sm font-semibold text-text">Your rating</Text>
              <RatedStars stars={data.my_rating} />
            </View>
          ) : null}
          {rejected ? <TextLink label="Review package guidelines" onPress={() => setGuideOpen(true)} /> : null}
          {stage === "booked" ? <TextLink label="View upcoming rides" onPress={() => router.push("/rides/history" as never)} /> : null}
        </ScrollView>

        <View style={{ paddingBottom: Math.max(insets.bottom, 12) }} className="gap-1 border-t border-line bg-surface px-4 pt-3">
          {toRate && !rateOpen ? <TextLink label="Rate captain" onPress={() => setRateOpen(true)} /> : null}
          {stage === "no_captain" ? (
            <Button variant="secondary" size="xl" labelSize="lg" block className="rounded-2xl" onPress={tryAgain}>
              Try again
            </Button>
          ) : null}
          <Button
            variant={stage === "no_captain" ? "outline" : "secondary"}
            size="xl"
            labelSize="lg"
            block
            className="rounded-2xl"
            onPress={done}
          >
            Done
          </Button>
          {stage === "booked" ? (
            <TextLink label="Cancel scheduled ride" onPress={() => setChoosingReason(true)} />
          ) : (
            <TextLink label="View trip details" onPress={tripDetails} />
          )}
        </View>
        {cancelSheet}
        {rejected ? <GuidelinesSheet open={guideOpen} onOpenChange={setGuideOpen} availability={availability.data} /> : null}
        {stage === "pay" && data.captain ? (
          <ReviewSheet ride={data} open={rateOpen} onOpenChange={setRateOpen} onRated={onRated} parcel={isParcel} />
        ) : null}
      </View>
    );
  }

  // A parcel shows the one code it hands on now (with Share); a ride, its start code until the trip
  // starts. Either way only what the server sent is shown.
  const code: CodeItem | null = isParcel
    ? handoverCode(data, formatMoney(data.final_fare_paise ?? data.fare_paise))
    : (stage === "coming" || stage === "arrived") && data.otp
      ? { key: "start", title: "Start code", hint: "Give this code to your captain at pickup.", code: data.otp }
      : null;

  return (
    <View className="flex-1 bg-canvas">
      {title}
      <View className={`${short ? "min-h-32" : "min-h-40"} flex-1`}>
        <RideMap ride={data} />
      </View>
      <View style={{ maxHeight: short ? "72%" : "64%" }} className="-mt-5 rounded-t-3xl bg-surface shadow-lg">
        <ScrollView className="shrink" contentContainerStyle={{ padding: 16, paddingTop: 20, gap: 12 }}>
          <View className="gap-1">
            <View className="flex-row items-center gap-2">
              <Text
                accessibilityRole="header"
                lineBreakStrategyIOS="standard"
                textBreakStrategy="balanced"
                className={`flex-1 font-extrabold text-text ${short ? "text-xl" : "text-2xl"}`}
              >
                {headline}
              </Text>
              {stage === "searching" ? <ActivityIndicator color={COLOR_TOKENS.action} /> : null}
            </View>
            {isParcel ? (
              <Text
                accessibilityLabel={`Parcel stage: ${parcelStageLabel(data)}`}
                className="text-xs font-bold uppercase text-action-strong"
              >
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
          <CodeCard code={code} />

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
            // Once the trip has started, the preview offers help instead. Only the reference goes to support.
            onHelp={
              live && !canCancel
                ? () =>
                    void Linking.openURL(
                      talkToUsUrl(`Hi, I need help with my ${isParcel ? "parcel" : "ride"} (ref ${data.id.slice(0, 8)}).`),
                    ).catch(() => undefined)
                : undefined
            }
          />
        </View>
      </View>
      {cancelSheet}
    </View>
  );
}
