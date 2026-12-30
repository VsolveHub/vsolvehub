import { Button, COLOR_TOKENS, Text, formatMoney } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import LottieView from "lottie-react-native";
import { ArrowLeft, ArrowLeftRight, CalendarDays, CheckCircle2, ChevronRight, SearchX, ShieldCheck, Undo2, XCircle } from "lucide-react-native";
import { useCallback, useState } from "react";
import { ActivityIndicator, BackHandler, Linking, Platform, Pressable, ScrollView, Share, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import paidCheckAnimation from "@/features/bookings/view/paid-check-lottie.json";
import { PrivateTripScreen } from "@/features/outstation/private-ride";
import { HeaderButton, MainButton, ResultDisc, pickup } from "@/features/pickup-drop";
import { talkToUsUrl } from "@/lib/support";

import { homeTabFor } from "../after-trip";
import { ART_RATIO, VEHICLE_ART } from "../art";
import { goBackOr } from "../go-back";
import { LineClamp } from "../line-clamp";
import { placeParts } from "../place-parts";
import { timeLabel, whenLabel } from "../later";
import { GuidelinesSheet } from "../parcel/GuidelinesSheet";
import { RentalMeter } from "../rental-meter";
import { handoverCode, parcelCopy, parcelStageLabel } from "../parcel/model";
import { cancelRide, rideKey, useAvailability, useRide, type Ride } from "../queries";
import { returnTripParams, sameTripParams } from "../trip-params";
import { NO_CAPTAIN_TEXT, canRiderCancel, cancelledText, etaText, liveHeadline, rideStage, shareTripText } from "../ride-stage";
import { useReduceMotion } from "../use-reduce-motion";
import { VEHICLES } from "../vehicles";
import { CodeCard, type CodeItem } from "./CodeCard";
import { RideMap } from "./RideMap";
import {
  CancelSheet,
  CaptainCard,
  RatedStars,
  RideDetailsSheet,
  ReviewSheet,
  SafetySheet,
  TextLink,
  TripActions,
  TripStrip,
  TripSummary,
  useAfterClose,
  useRiderSos,
} from "./ride-parts";

type Result = "booked" | "pay" | "cancelled" | "no_captain" | "returned";

/**
 * The preview's medal over a finished trip: a green tick when it is done, a blue calendar when it
 * is booked for later, an orange mark when it did not happen. Each sits on a paler ring.
 */
function ResultIcon({ stage, reduceMotion }: { stage: Result; reduceMotion: boolean }) {
  const look = (
    {
      booked: { icon: CalendarDays, tone: "info" },
      pay: { icon: CheckCircle2, tone: "good" },
      cancelled: { icon: XCircle, tone: "warn" },
      no_captain: { icon: SearchX, tone: "warn" },
      // A parcel handed back to the sender: not a failure, not a delivery.
      returned: { icon: Undo2, tone: "info" },
    } as const
  )[stage];
  // The finished trip's tick plays once (the booking's own); still icon when animations are off.
  if (stage === "pay" && !reduceMotion) {
    return <LottieView source={paidCheckAnimation} autoPlay loop={false} style={{ width: 96, height: 96 }} />;
  }
  return <ResultDisc icon={look.icon} tone={look.tone} />;
}

/** While searching, the preview shows what was booked: the vehicle and its fare. */
function BookedVehicle({ ride }: { ride: Ride }) {
  const type = ride.vehicle_type;
  const Icon = VEHICLES[type].icon;
  return (
    <View className="flex-row items-center gap-3 rounded-[20px] border border-line bg-surface p-3">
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
 * The rider's live ride (brief §5.11) in the preview's look (docs/rides-v3/DECISIONS.md V18, V27):
 * searching, then the time to pickup as the headline, the code bar, the captain and the trip card,
 * then what to pay and the rating. While searching, Cancel sits under the sheet. Once a captain is
 * coming, Safety sits on the map and the trip card opens Ride details, which holds the route, the
 * fare, Share trip status and Cancel (or Get help once the trip has started).
 */
export function RideScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  // A short phone takes the preview's live page for its height (its `max-height: 690px`): a
  // smaller map and headline, so the sheet shows more of the trip (V24).
  const short = useWindowDimensions().height < 690;
  const { rideId, from } = useLocalSearchParams<{ rideId: string; from?: string }>();
  const ride = useRide(rideId);
  const kind = ride.data?.kind;
  // Done, and Back once the trip is over (V28): opened from Your bookings, back to the list;
  // otherwise to the Pick up & Drop home on this trip's tab, with the booking steps behind it closed,
  // so the rider stays in Rides and Back never reopens the finished trip.
  const done = useCallback(() => {
    if (from === "history") goBackOr(router, "/rides/history" as never);
    else router.dismissTo({ pathname: "/rides/start", params: { tab: homeTabFor(kind) } } as never);
  }, [from, kind, router]);
  const pageStage = ride.data ? rideStage(ride.data.state) : null;
  const tripOver =
    pageStage !== null && !["searching", "coming", "arrived", "in_trip", "returning"].includes(pageStage);
  // Android's back button does the same as Done on a finished trip.
  useFocusEffect(
    useCallback(() => {
      // A browser has no back button to listen for; its own Back already works.
      if (!tripOver || Platform.OS === "web") return undefined;
      const back = BackHandler.addEventListener("hardwareBackPress", () => {
        done();
        return true;
      });
      return () => back.remove();
    }, [tripOver, done]),
  );
  const [choosingReason, setChoosingReason] = useState(false);
  // The rating sheet opens by itself when the trip ends; Skip for now closes it, Rate captain reopens it.
  const [rateOpen, setRateOpen] = useState(true);
  const [guideOpen, setGuideOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [safetyOpen, setSafetyOpen] = useState(false);
  const afterDetails = useAfterClose();
  const afterSafety = useAfterClose();
  const reduceMotion = useReduceMotion();
  const cancel = useMutation({
    mutationFn: (reason: string) => cancelRide(rideId, reason),
    onSuccess: (cancelled) => queryClient.setQueryData(rideKey(rideId), cancelled),
  });
  // A parcel the captain could not take links to the package guidelines for its pickup (server's).
  const rejected = ride.data?.kind === "PARCEL" && ride.data.cancel_reason === "ITEM_NOT_ALLOWED";
  const sos = useRiderSos(ride.data);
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
        <MainButton onPress={() => void ride.refetch()}>
          Try again
        </MainButton>
      </View>
    );
  }

  const data = ride.data;
  // A private outstation trip has its own pages; the stack's header makes way for theirs.
  if (data.kind === "OUTSTATION") {
    return (
      <>
        <Stack.Screen options={{ headerShown: false }} />
        <PrivateTripScreen ride={data} onDone={done} />
      </>
    );
  }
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
    detail = "Enjoy the ride. Safety and trip details are one tap away.";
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
  // While the captain comes: the time to the pickup first, who is coming under it (V27).
  const lead = liveHeadline(data);
  if (lead) {
    headline = lead.headline;
    detail = lead.detail;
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
        headerLeft: showMap
          ? undefined
          : () => <HeaderButton label="Back" icon={ArrowLeft} onPress={done} />,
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
    // The way back, for a finished ride (V28): Choose your ride with the ends swapped and the same vehicle.
    const way = stage === "pay" ? returnTripParams(data) : null;
    const bookReturn = way
      ? () =>
          router.replace({
            pathname: "/rides/choose-ride",
            params: { ...way, ...(data.vehicle_type ? { vehicle: data.vehicle_type } : {}) },
          } as never)
      : null;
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
            <View className="flex-row items-center justify-between rounded-[20px] border border-line bg-surface p-3.5">
              <Text className="text-sm font-semibold text-text">Your rating</Text>
              <RatedStars stars={data.my_rating} />
            </View>
          ) : null}
          {bookReturn ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Book return trip, from ${placeParts(data.drop.address).name} to ${placeParts(data.pickup.address).name}`}
              onPress={bookReturn}
              className="flex-row items-center gap-3 rounded-[20px] border border-line bg-surface p-3.5 shadow-sm active:opacity-80"
            >
              <View className="h-11 w-11 items-center justify-center rounded-2xl bg-action-surface">
                <ArrowLeftRight size={20} color={COLOR_TOKENS.actionStrong} />
              </View>
              <View className="flex-1">
                <Text className="text-base font-extrabold text-text">Book return trip</Text>
                <LineClamp className="text-xs text-text-secondary">
                  {`${placeParts(data.drop.address).name} → ${placeParts(data.pickup.address).name}`}
                </LineClamp>
              </View>
              <ChevronRight size={20} color={COLOR_TOKENS.textMuted} />
            </Pressable>
          ) : null}
          {rejected ? <TextLink label="Review package guidelines" onPress={() => setGuideOpen(true)} /> : null}
          {stage === "booked" ? <TextLink label="View upcoming rides" onPress={() => router.push("/rides/history" as never)} /> : null}
        </ScrollView>

        <View style={{ paddingBottom: Math.max(insets.bottom, 12) }} className="gap-1 border-t border-line bg-surface px-4 pt-3">
          {toRate && !rateOpen ? <TextLink label="Rate captain" onPress={() => setRateOpen(true)} /> : null}
          {stage === "no_captain" ? (
            <MainButton onPress={tryAgain}>
              Try again
            </MainButton>
          ) : null}
          {stage === "no_captain" ? (
            <Button variant="outline" size="xl" labelSize="lg" block className={pickup.action} onPress={done}>
              Done
            </Button>
          ) : (
            <MainButton onPress={done}>Done</MainButton>
          )}
          {stage === "booked" ? (
            <TextLink danger label="Cancel scheduled ride" onPress={() => setChoosingReason(true)} />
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

  const searching = stage === "searching";
  const help = () =>
    void Linking.openURL(
      talkToUsUrl(`Hi, I need help with my ${isParcel ? "parcel" : "ride"} (ref ${data.id.slice(0, 8)}).`),
    ).catch(() => undefined);
  // A parcel shares each code on its own, so only a ride shares the trip.
  const shareTrip = isParcel ? undefined : () => void Share.share({ message: shareTripText(data) }).catch(() => undefined);

  return (
    <View className="flex-1 bg-canvas">
      {title}
      <View className={`${short ? "min-h-32" : "min-h-40"} flex-1`}>
        <RideMap ride={data} />
        {live ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Safety tools"
            onPress={() => setSafetyOpen(true)}
            className="absolute left-3 top-3 min-h-touch flex-row items-center gap-1.5 rounded-full bg-surface px-3.5 shadow-lg active:bg-surface-hover"
          >
            <ShieldCheck size={17} color={COLOR_TOKENS.textLink} />
            <Text className="text-sm font-extrabold text-text-link">Safety</Text>
          </Pressable>
        ) : null}
      </View>
      <View style={{ maxHeight: short ? "72%" : "64%" }} className="-mt-5 rounded-t-[26px] bg-surface shadow-lg">
        <ScrollView
          className="shrink"
          contentContainerStyle={{ padding: 16, paddingTop: 20, gap: 12, paddingBottom: searching ? 16 : Math.max(insets.bottom, 16) }}
        >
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
              {searching ? <ActivityIndicator color={COLOR_TOKENS.action} /> : null}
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
              <RentalMeter usage={data.rental} />
            ) : null}
          </View>

          {searching ? <BookedVehicle ride={data} /> : null}
          <CodeCard code={code} />
          {live ? <CaptainCard ride={data} /> : null}
          {live ? <TripStrip ride={data} onPress={() => setDetailsOpen(true)} /> : <TripSummary ride={data} />}
        </ScrollView>

        {searching ? (
          <View style={{ paddingBottom: Math.max(insets.bottom, 12) }} className="border-t border-line px-4 pt-2">
            <TripActions
              ride={data}
              share={false}
              sos={false}
              cancelLabel={canCancel ? cancelLabel : undefined}
              onCancel={canCancel ? () => setChoosingReason(true) : undefined}
            />
          </View>
        ) : null}
      </View>
      {cancelSheet}
      {live ? (
        <>
          <RideDetailsSheet
            ride={data}
            open={detailsOpen}
            onOpenChange={setDetailsOpen}
            onDismiss={afterDetails.onDismiss}
            code={code}
            share={
              shareTrip
                ? () => {
                    setDetailsOpen(false);
                    afterDetails.schedule(shareTrip);
                  }
                : undefined
            }
            cancelLabel={canCancel ? cancelLabel : undefined}
            onCancel={
              canCancel
                ? () => {
                    setDetailsOpen(false);
                    afterDetails.schedule(() => setChoosingReason(true));
                  }
                : undefined
            }
            onHelp={
              canCancel
                ? undefined
                : () => {
                    setDetailsOpen(false);
                    afterDetails.schedule(help);
                  }
            }
          />
          <SafetySheet
            open={safetyOpen}
            onOpenChange={setSafetyOpen}
            onDismiss={afterSafety.onDismiss}
            parcel={isParcel}
            onSos={() => {
              setSafetyOpen(false);
              afterSafety.schedule(() => void sos.ask());
            }}
            share={
              shareTrip
                ? () => {
                    setSafetyOpen(false);
                    afterSafety.schedule(shareTrip);
                  }
                : undefined
            }
          />
          {sos.sheet}
        </>
      ) : null}
    </View>
  );
}
