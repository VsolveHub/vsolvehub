import { Button, PALETTE, Text, formatMoney, useConfirm, useT, useTranslator } from "@vsolve/mobile-ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Bike, Check, Flag, KeyRound, MapPin, MapPinCheck, Navigation, Star, Wallet } from "lucide-react-native";
import { useEffect, useState, type ReactNode } from "react";
import { ActivityIndicator, Keyboard, KeyboardAvoidingView, ScrollView, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CAPTAIN_CANCEL_REASONS, firstName, isOtpComplete, tripStep, type TripStep } from "../model/trip";
import {
  cancelAsCaptain,
  captainStatusKey,
  completeTrip,
  currentRideKey,
  markArrived,
  markPaymentReceived,
  rateRider,
  startTrip,
  useCurrentRide,
  type CaptainRide,
} from "../queries";
import { weekdayTime } from "../when";
import { Disk, Places, StepBar, vehicleLabel } from "./captain-kit";
import {
  CancelLink,
  CancelSheet,
  CodeBoxes,
  ErrorLine,
  LiveMap,
  MoneyBox,
  StarPicker,
  TitleLine,
  TripHeader,
  TripLinks,
} from "./trip-kit";

const STEPS: readonly TripStep[] = ["to_pickup", "otp", "in_trip", "collect", "done"];
const STEP_LABEL: Record<TripStep, string> = {
  to_pickup: "rides.trip.step.pickup",
  otp: "rides.trip.step.code",
  in_trip: "rides.trip.step.trip",
  collect: "rides.trip.step.payment",
  done: "rides.trip.step.rate",
};
const STEP_ICON = { to_pickup: MapPin, otp: KeyRound, in_trip: Navigation, collect: Wallet, done: Star } as const;

/** The reasons a captain may cancel, in the captain's language. */
export function useCancelReasons() {
  const t = useT();
  return CAPTAIN_CANCEL_REASONS.map((reason) => ({ code: reason.code, label: t(`rides.trip.cancelReason.${reason.code}`) }));
}

/** "1 h 30 m of 4 h · 12 of 40 km", from the server's `rental` block while in trip. */
function useRentalUsage() {
  const t = useT();
  return (usage: { hours: number; included_km: number; used_minutes: number; used_km: number }) => {
    const hours = Math.floor(usage.used_minutes / 60);
    const minutes = usage.used_minutes % 60;
    const used =
      hours === 0
        ? t("rides.home.dutyMinutes", { minutes })
        : minutes === 0
          ? t("rides.trip.hours", { hours })
          : t("rides.home.dutyHours", { hours, minutes });
    return t("rides.trip.rentalUsage", { used, hours: usage.hours, usedKm: usage.used_km, km: usage.included_km });
  };
}

/** The header's tag: the vehicle for a ride now, otherwise what kind of trip it is. */
export function useTripTag() {
  const t = useT();
  const { locale } = useTranslator();
  return (ride: Pick<CaptainRide, "kind" | "vehicle_type" | "round_trip" | "pickup_at">) => {
    let base: string;
    if (ride.kind === "PARCEL") base = t("rides.trip.parcel");
    else if (ride.kind === "RENTAL") base = t("rides.offer.kind.rental");
    else if (ride.kind === "OUTSTATION") base = ride.round_trip ? t("rides.offer.kind.roundTrip") : t("rides.offer.kind.oneWay");
    else if (ride.pickup_at) base = t("rides.offer.kind.booked");
    else return vehicleLabel(t, ride.vehicle_type);
    return ride.pickup_at ? `${base} · ${weekdayTime(ride.pickup_at, locale)}` : base;
  };
}

/**
 * The captain's ride, one screen that follows the server's state (brief §5.11, items 6–8), laid
 * out as the approved preview's live trip (Partner-Captain-Premium-V3.html): the step bar, the map,
 * and one sheet whose title, panel and main action change per step: to the pickup, the start
 * code, the trip, collecting the payment, then rating the rider.
 */
export function TripScreen() {
  const t = useT();
  const { locale } = useTranslator();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const tripTag = useTripTag();
  const rentalUsage = useRentalUsage();
  const cancelReasons = useCancelReasons();
  const current = useCurrentRide();
  const [otp, setOtp] = useState("");
  const [cancelOpen, setCancelOpen] = useState(false);
  // After "Payment received" the ride is no longer current, so it is kept here for the rating.
  const [paidRide, setPaidRide] = useState<CaptainRide | null>(null);
  // With the keyboard open (the start code), the sheet keeps only the code and its button.
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () => setKeyboardOpen(true));
    const hide = Keyboard.addListener("keyboardDidHide", () => setKeyboardOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  const refresh = (ride?: CaptainRide) => {
    if (ride) queryClient.setQueryData(currentRideKey, { ride });
    void queryClient.invalidateQueries({ queryKey: currentRideKey });
  };
  const home = () => {
    void queryClient.invalidateQueries({ queryKey: captainStatusKey });
    void queryClient.invalidateQueries({ queryKey: currentRideKey });
    router.replace("/rides");
  };

  const ride = paidRide ?? current.data?.ride ?? null;
  const id = ride?.id ?? "";
  const arrived = useMutation({ mutationFn: () => markArrived(id), onSuccess: refresh });
  const start = useMutation({ mutationFn: () => startTrip(id, otp), onSuccess: refresh });
  const complete = useMutation({ mutationFn: () => completeTrip(id), onSuccess: refresh });
  const paid = useMutation({ mutationFn: () => markPaymentReceived(id), onSuccess: (done) => setPaidRide(done) });
  const cancel = useMutation({ mutationFn: (reason: string) => cancelAsCaptain(id, reason), onSuccess: home });
  const [stars, setStars] = useState(0);
  const rate = useMutation({ mutationFn: () => rateRider(id, stars), onSuccess: home });

  if (current.isPending && !paidRide) {
    return (
      <View className="flex-1 items-center justify-center gap-3 bg-canvas">
        <ActivityIndicator color={PALETTE.navy[700]} />
        <Text className="text-sm font-semibold text-text-muted">{t("rides.trip.loading")}</Text>
      </View>
    );
  }
  if (ride === null) {
    return (
      <View className="flex-1 items-center justify-center gap-4 bg-canvas p-6">
        <Disk icon={Bike} size="xl" />
        <Text className="text-center text-lg font-extrabold text-text">{t("rides.trip.none")}</Text>
        <Button size="lg" onPress={home}>
          {t("rides.wallet.backHome")}
        </Button>
      </View>
    );
  }

  const step = paidRide ? "done" : tripStep(ride);
  const phone = ride.rider.phone_number;
  const name = ride.rider.name.trim() ? firstName(ride.rider.name) : t("rides.details.rider");
  const rental = ride.kind === "RENTAL";
  // A rental has no destination (Taxi brief D10): its drop has no coordinates, so nothing to map.
  const drop =
    ride.drop.latitude !== null && ride.drop.longitude !== null
      ? { latitude: ride.drop.latitude, longitude: ride.drop.longitude }
      : null;
  const navigateTo = step === "to_pickup" ? ride.pickup : step === "in_trip" ? drop : null;
  // Navigate, Call and SOS while the ride is under way; Cancel only until the trip starts.
  const underWay = step === "to_pickup" || step === "otp" || step === "in_trip";
  const canCancel = step === "to_pickup" || step === "otp";

  const places = (
    <Places
      pickup={ride.pickup.address}
      drop={rental ? t("rides.trip.rentalDrop", { hours: ride.rental_hours ?? 0 }) : ride.drop.address}
    />
  );

  // One page from pickup to review. What changes per step is the title, a small panel (the start
  // code, the amount to collect, the stars) and the one main action, pinned at the bottom.
  let title: string;
  let subtitle: string | undefined;
  let fare: number | undefined = ride.fare_paise;
  let panel: ReactNode = null;
  let action: ReactNode;
  if (step === "to_pickup") {
    title = t("rides.home.step.CAPTAIN_ASSIGNED");
    subtitle = ride.pickup_at
      ? t("rides.trip.pickupAt", { when: weekdayTime(ride.pickup_at, locale), name })
      : t("rides.trip.pickUp", { name });
    action = (
      <>
        <ErrorLine error={arrived.error} />
        <Button
          size="xl"
          block
          loading={arrived.isPending}
          icon={<MapPinCheck size={20} strokeWidth={2.4} color={PALETTE.navy[900]} />}
          onPress={() => arrived.mutate()}
        >
          {t("rides.trip.arrived")}
        </Button>
      </>
    );
  } else if (step === "otp") {
    title = t("rides.trip.code.title");
    subtitle = t("rides.trip.code.body", { name });
    panel = (
      <CodeBoxes value={otp} onChange={setOtp} label={t("rides.trip.code.label")} invalid={start.isError} />
    );
    action = (
      <>
        <ErrorLine error={start.error} />
        <Button
          size="xl"
          block
          disabled={!isOtpComplete(otp)}
          loading={start.isPending}
          icon={<Navigation size={20} strokeWidth={2.4} color={isOtpComplete(otp) ? PALETTE.navy[900] : PALETTE.warm[500]} />}
          onPress={() => start.mutate()}
        >
          {t("rides.trip.start")}
        </Button>
      </>
    );
  } else if (step === "in_trip") {
    title = rental ? t("rides.home.step.rentalInTrip") : t("rides.trip.dropRider");
    subtitle =
      rental && ride.rental
        ? rentalUsage(ride.rental)
        : ride.round_trip && ride.return_at
          ? t("rides.trip.withReturn", { name, when: weekdayTime(ride.return_at, locale) })
          : name;
    action = (
      <>
        <ErrorLine error={complete.error} />
        <Button
          size="xl"
          block
          loading={complete.isPending}
          icon={<Flag size={20} strokeWidth={2.4} color={PALETTE.navy[900]} />}
          onPress={() =>
            void confirm({
              title: t("rides.trip.end.title"),
              message: t("rides.trip.end.message", { name }),
              confirmLabel: t("rides.trip.end.action"),
              cancelLabel: t("rides.trip.end.keep"),
            }).then((sure) => {
              if (sure) complete.mutate();
            })
          }
        >
          {t("rides.trip.end.action")}
        </Button>
      </>
    );
  } else if (step === "collect") {
    const lines = ride.fare_lines ?? [];
    title = t("rides.home.step.COMPLETED");
    subtitle = t("rides.trip.from", { name });
    fare = undefined;
    panel = (
      <MoneyBox
        total={ride.final_fare_paise ?? ride.fare_paise}
        note={
          ride.waiting_paise > 0
            ? t("rides.trip.withWaiting", { fare: formatMoney(ride.fare_paise), waiting: formatMoney(ride.waiting_paise) })
            : t("rides.trip.cashToYou")
        }
        // The bill line by line, from the server (Taxi brief §6.4).
        lines={lines}
      />
    );
    action = (
      <>
        <ErrorLine error={paid.error} />
        <Button
          size="xl"
          block
          loading={paid.isPending}
          icon={<Check size={20} strokeWidth={2.6} color={PALETTE.navy[900]} />}
          onPress={() => paid.mutate()}
        >
          {t("rides.trip.paid")}
        </Button>
      </>
    );
  } else {
    title = t("rides.trip.rate.title", { name });
    subtitle = t("rides.trip.rate.done");
    fare = undefined;
    panel = <StarPicker value={stars} onChange={setStars} />;
    action = (
      <>
        <ErrorLine error={rate.error} />
        <Button size="xl" block disabled={stars === 0} loading={rate.isPending} onPress={() => rate.mutate()}>
          {t("rides.trip.rate.submit")}
        </Button>
        <Button size="lg" variant="ghost" block onPress={home}>
          {t("rides.trip.rate.skip")}
        </Button>
      </>
    );
  }

  return (
    // "padding" lifts the whole page above the keyboard; on this phone the screen does not shrink
    // for it, and the sheet and its Start trip button were left underneath.
    <KeyboardAvoidingView behavior="padding" className="flex-1 bg-surface" style={{ paddingTop: insets.top }}>
      <TripHeader title={t("rides.home.yourRide")} tag={tripTag(ride)} />
      <StepBar steps={STEPS.map((item) => t(STEP_LABEL[item]))} current={STEPS.indexOf(step)} />

      <View className="flex-1" style={keyboardOpen ? { minHeight: 48 } : { minHeight: 140 }}>
        <LiveMap
          pickup={ride.pickup}
          drop={drop}
          polyline={ride.route_polyline}
          icon={STEP_ICON[step]}
          places={places}
          hideVisual={keyboardOpen}
        />
      </View>

      {/* One sheet for the whole ride: its contents change per step, the page does not. */}
      <View
        className="-mt-5 rounded-t-3xl bg-surface shadow-lg"
        style={{ maxHeight: windowHeight * 0.72, elevation: 12 }}
      >
        <View className="items-center pb-1 pt-2.5" accessible={false}>
          <View className="h-1 w-10 rounded-full bg-warm-300" />
        </View>
        <ScrollView
          contentContainerStyle={{ gap: 14, paddingHorizontal: 18, paddingTop: 4, paddingBottom: 8 }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <TitleLine title={title} subtitle={subtitle} fare={fare} />
          {panel}
          {/* While the keyboard is open the sheet is just the code and the button: the rest is
              there again as soon as it closes. */}
          {keyboardOpen ? null : places}
        </ScrollView>
        <View
          className="gap-2.5 border-t border-line px-4 pt-3"
          style={{ paddingBottom: keyboardOpen ? 12 : Math.max(insets.bottom, 12) + 8 }}
        >
          {underWay && !keyboardOpen ? (
            <TripLinks
              rideId={id}
              place={navigateTo}
              call={phone ? { label: t("rides.home.callRiderNamed", { name }), phone } : null}
            />
          ) : null}
          {action}
          {canCancel && !keyboardOpen ? (
            <CancelLink label={t("rides.trip.cancel.ride")} onPress={() => setCancelOpen(true)} />
          ) : null}
        </View>
      </View>

      <CancelSheet
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        reasons={cancelReasons}
        busy={cancel.isPending}
        error={cancel.error}
        confirmLabel={t("rides.trip.cancel.ride")}
        keepLabel={t("rides.trip.cancel.keepRide")}
        onConfirm={(reason) => cancel.mutate(reason)}
      />
    </KeyboardAvoidingView>
  );
}
