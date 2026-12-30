// The captain's private outstation trip (approved V3 previews): P4 the booked pickup, P5 going there
// and the start code, P6 one way, P7 a round trip, P8 the payment, P9 safety and cancelling. The
// ride's own state says which of them this is; every step is the server's, as for any other ride.
import { COLOR_TOKENS, FluidTextInput, Sheet, cn, formatMoney, useT } from "@vsolve/mobile-ui";
import { describeError, useServerCountdown } from "@vsolve/query/native";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import {
  ArrowRight, CarFront, Check, CircleX, Flag, Headset, MapPinCheck, Navigation, Phone, Share2, ShieldAlert, ShieldCheck, Wallet,
} from "lucide-react-native";
import { useEffect, useState, type ReactNode } from "react";
import { BackHandler, KeyboardAvoidingView, Linking, Share, View } from "react-native";

import {
  Action, Arrow, Between, Caption, Empty, Entry, HeaderButton, Heading, INPUT, Line, LinkButton, Note, Outline, Page, Panel,
  PickRow, Result, Row, Rows, Rule, Small, StarRow, Steps, Tag, Title,
} from "@/features/shared-rides/kit";
import { countdownText, moment, plateText, routeTitle } from "@/features/shared-rides/model";
import { OwnerMap, RouteSheet } from "@/features/shared-rides/owner-map";
import { openSupportCall, openSupportWhatsApp } from "@/features/support/contact";

import { firstName, isOtpComplete, navigationUrl, tripStep } from "../model/trip";
import {
  cancelAsCaptain, captainStatusKey, completeTrip, currentRideKey, markArrived, markPaymentReceived, rateRider,
  setRoundTripStage, startTrip, useCaptainStatus, useCurrentRide, type CaptainRide,
} from "../queries";
import { CaptainHelp, placeParts, reaches, RiderRow, TripPath, useMapRoute, useTripStops } from "./outstation-parts";
import { useErrorText, useSos } from "./trip-kit";
import { useCancelReasons } from "./trip-screen";

type Stage = "REACHED" | "WAITING" | "RETURNING";

const BACK = "/rides";
const ROUND_STEPS = ["rides.trip.round.atDestination", "rides.trip.round.waiting", "rides.trip.round.started"] as const;

const codeOf = (ride: CaptainRide) => ride.id.slice(0, 8).toUpperCase();
const titleOf = (ride: CaptainRide) => routeTitle(placeParts(ride.pickup.address).name, placeParts(ride.drop.address).name);

function useShareTrip(ride: CaptainRide) {
  const vehicle = useCaptainStatus().data?.vehicle;
  const text = [
    `#${codeOf(ride)}`,
    titleOf(ride),
    ...(ride.pickup_at ? [moment(ride.pickup_at)] : []),
    ...(vehicle ? [vehicle.make_model, plateText(vehicle.registration_number)] : []),
  ].join(" · ");
  return () => void Share.share({ message: text }).catch(() => undefined);
}

/** The minutes the rider has left before waiting is charged, and what comes after. */
function FreeWait({ until, perMinute }: { until: string; perMinute: number }) {
  const t = useT();
  const left = useServerCountdown(until)?.remainingMs ?? 0;
  const price = formatMoney(perMinute);
  if (left <= 0) return perMinute ? <Note tone="warning">{t("rides.out.waitingCharged", { price })}</Note> : null;
  return (
    <View className="gap-1">
      <Line label={t("rides.out.freeWait")} value={countdownText(left)} />
      {perMinute ? <Small>{t("rides.out.thenWait", { price })}</Small> : null}
    </View>
  );
}

/** P9: getting help, and giving the trip up while it has not started. */
function Safety({ ride, sos, onCancel, onBack }: { ride: CaptainRide; sos: ReturnType<typeof useSos>; onCancel?: () => void; onBack: () => void }) {
  const t = useT();
  const share = useShareTrip(ride);
  const { emergency_number: number } = ride;
  return (
    <Page
      title={t("rides.out.safety")}
      backTo={BACK}
      onBack={onBack}
      actions={<CaptainHelp />}
      footer={<Action label={t("rides.out.backToTrip")} onPress={onBack} />}
    >
      <View className="gap-3 overflow-hidden rounded-[18px] border border-danger-line/50 bg-surface p-4">
        <View pointerEvents="none" className="absolute inset-0 bg-danger-surface/40" />
        <Heading>{t("rides.out.emergency")}</Heading>
        <Action danger label={t("owner.text.180")} busy={sos.busy} onPress={sos.ask} />
        <Outline
          icon={Phone}
          label={t("rides.trip.sosSent.call", { number: number || "112" })}
          onPress={() => void Linking.openURL(`tel:${number || "112"}`)}
        />
        {sos.failure ? <Note tone="danger">{sos.failure}</Note> : null}
      </View>
      <Rows>
        {[
          <Row key="share" icon={Share2} title={t("owner.v3.shareTrip")} end={<Arrow />} onPress={share} />,
          <Row key="support" icon={Headset} title={t("owner.v3.callSupport")} end={<Arrow />} onPress={openSupportCall} />,
          <Row
            key="report"
            icon={Flag}
            title={t("rides.out.report")}
            end={<Arrow />}
            onPress={() => openSupportWhatsApp(`Hi, I want to report a rider. Trip #${codeOf(ride)}.`)}
          />,
          onCancel ? <Row key="cancel" icon={CircleX} title={t("rides.out.cancel")} end={<Arrow />} onPress={onCancel} /> : null,
        ]}
      </Rows>
      <TripPath trip={ride} />
    </Page>
  );
}

function CancelTrip({ busy, error, onBack, onCancel }: { busy: boolean; error: unknown; onBack: () => void; onCancel: (reason: string) => void }) {
  const t = useT();
  const reasons = useCancelReasons();
  const [reason, setReason] = useState("");
  return (
    <Page
      title={t("rides.out.safety")}
      backTo={BACK}
      onBack={onBack}
      actions={<CaptainHelp />}
      footer={<Action danger label={t("owner.text.153")} busy={busy} disabled={!reason} onPress={() => onCancel(reason)} />}
    >
      <Panel>
        <Heading>{t("rides.trip.cancel.title")}</Heading>
        {reasons.map(({ code, label }) => (
          <PickRow key={code} label={label} on={reason === code} onPress={() => setReason(code)} />
        ))}
      </Panel>
      {error ? <Note tone="danger">{describeError(error, "mutation").message}</Note> : null}
      <Note tone="warning">{t("rides.out.cancelNote")}</Note>
    </Page>
  );
}

/** P8: what to collect, then the stars for the rider. */
function Payment({
  ride,
  paid,
  busy,
  error,
  rating,
  onPaid,
  onRate,
  onHome,
}: {
  ride: CaptainRide;
  paid: boolean;
  busy: boolean;
  error: unknown;
  rating: { busy: boolean; done: boolean; error: unknown };
  /** With the stars already picked, or 0. */
  onPaid: (stars: number) => void;
  onRate: (stars: number) => void;
  onHome: () => void;
}) {
  const t = useT();
  const [stars, setStars] = useState(0);
  const name = ride.rider.name.trim() ? firstName(ride.rider.name) : t("rides.details.rider");
  const total = formatMoney(ride.final_fare_paise ?? ride.fare_paise);
  const unrated = !rating.done && ride.my_rating == null;
  const toRate = paid && unrated && stars > 0;
  return (
    <Page
      title={t("rides.out.collectTitle")}
      backTo={BACK}
      actions={<CaptainHelp />}
      footer={
        !paid ? (
          <Action label={t("rides.out.confirmPayment")} busy={busy} onPress={() => onPaid(stars)} />
        ) : toRate ? (
          <>
            <LinkButton label={t("rides.trip.rate.skip")} onPress={onHome} />
            <Action label={t("rides.trip.rate.submit")} busy={rating.busy} onPress={() => onRate(stars)} />
          </>
        ) : (
          <Action label={t("rides.out.finish")} onPress={onHome} />
        )
      }
    >
      <Result
        icon={paid ? Check : Wallet}
        tone={paid ? "good" : "info"}
        title={total}
        detail={paid ? t("rides.out.collected") : t("rides.out.collectFrom", { name })}
      />
      {error || rating.error ? <Note tone="danger">{describeError(error || rating.error, "mutation").message}</Note> : null}
      <Panel>
        {(ride.fare_lines ?? []).map((line) => (
          <Line key={line.code} label={line.text} value={formatMoney(line.amount_paise)} />
        ))}
        <Line label={t("rides.out.payment")} value={t("rides.out.cashOrUpi")} />
      </Panel>
      {unrated ? (
        <Panel>
          <RiderRow rider={{ ...ride.rider, phone_number: null }} />
          <Between className="flex-wrap">
            <StarRow value={stars} onChange={setStars} />
            <LinkButton
              danger
              label={t("owner.v3.report")}
              onPress={() => openSupportWhatsApp(`Hi, I want to report a rider. Trip #${codeOf(ride)}.`)}
            />
          </Between>
        </Panel>
      ) : null}
    </Page>
  );
}

/** P5, P6 and P7: under a map, with one main action. */
function Live({
  ride,
  busy,
  error,
  onArrived,
  onStart,
  onStage,
  onComplete,
  onSafety,
  onCancel,
  sos,
}: {
  ride: CaptainRide;
  busy: boolean;
  error: unknown;
  onArrived: () => void;
  onStart: (code: string) => void;
  onStage: (stage: Stage) => void;
  onComplete: () => void;
  onSafety: () => void;
  onCancel: () => void;
  sos: ReturnType<typeof useSos>;
}) {
  const t = useT();
  const errorText = useErrorText();
  const share = useShareTrip(ride);
  const route = useMapRoute(ride, ride.route_polyline);
  const stops = useTripStops(ride);
  const [open, setOpen] = useState(false);
  const [ending, setEnding] = useState(false);
  const [code, setCode] = useState("");

  const step = tripStep(ride);
  const pickup = placeParts(ride.pickup.address).name;
  const drop = placeParts(ride.drop.address).name;
  const name = ride.rider.name.trim() ? firstName(ride.rider.name) : t("rides.details.rider");
  const stage = ride.round_trip ? (ride.round_trip_stage ?? "OUTBOUND") : null;
  const returning = stage === "RETURNING";
  const away = stage === "REACHED" || stage === "WAITING" || returning;
  // Where the car goes next: to the rider, then to the far end, then back.
  const next = step === "in_trip" && !returning ? ride.drop : ride.pickup;
  const target = { latitude: Number(next.latitude), longitude: Number(next.longitude) };
  const directions = () => void Linking.openURL(navigationUrl(target.latitude, target.longitude));

  const problem = error ? <Note tone="danger">{errorText(error)}</Note> : null;
  const sosProblem = sos.failure ? <Note tone="danger">{sos.failure}</Note> : null;
  const emergency = <HeaderButton danger label={t("owner.text.180")} icon={ShieldAlert} onPress={sos.ask} />;

  let title = t(away ? "rides.out.roundTrip" : "owner.text.201");
  let label: string | null;
  let card: ReactNode;
  let action: ReactNode;
  if (step === "to_pickup") {
    title = t("owner.text.112");
    label = null;
    card = (
      <>
        <Caption>{t("rides.out.goingToPickup")}</Caption>
        <Title detail={ride.pickup_at ? moment(ride.pickup_at) : undefined}>{pickup}</Title>
        {problem}
        {sosProblem}
        <Rule />
        <RiderRow rider={ride.rider} />
        <LinkButton icon={Navigation} label={t("owner.text.190")} onPress={directions} />
      </>
    );
    action = <Action icon={MapPinCheck} label={t("owner.text.185")} busy={busy} onPress={onArrived} />;
  } else if (step === "otp") {
    title = t("rides.out.atPickup");
    label = t("rides.out.pickupPoint");
    card = (
      <>
        <Title detail={pickup}>{t("rides.out.startTrip")}</Title>
        <RiderRow rider={ride.rider} />
        {ride.free_waiting_ends_at ? <FreeWait until={ride.free_waiting_ends_at} perMinute={ride.waiting_per_minute_paise ?? 0} /> : null}
        <Entry label={t("rides.trip.code.label")}>
          <FluidTextInput
            value={code}
            onChangeText={(typed) => setCode(typed.replace(/\D/g, "").slice(0, 4))}
            accessibilityLabel={t("rides.trip.code.label")}
            keyboardType="number-pad"
            placeholder="– – – –"
            placeholderTextColor={COLOR_TOKENS.textMuted}
            className={cn(INPUT, "text-center text-xl font-extrabold")}
            style={{ letterSpacing: 8 }}
          />
        </Entry>
        {problem}
        {sosProblem}
        <LinkButton icon={Headset} label={t("rides.out.noCode")} onPress={openSupportCall} />
      </>
    );
    action = (
      <Action icon={ShieldCheck} label={t("rides.out.verify")} busy={busy} disabled={!isOtpComplete(code)} onPress={() => onStart(code)} />
    );
  } else {
    const via = ride.stops?.length ? t("rides.out.via", { place: placeParts(ride.stops[0]!.address).name }) : "";
    const arrival = ride.started_at ? t("rides.out.arrival", { time: reaches(ride.started_at, ride.trip_duration_s) }) : "";
    const back = ride.return_at ? moment(ride.return_at) : undefined;
    label = t(
      returning ? "rides.state.RETURNING" : stage === "WAITING" ? "rides.trip.round.waiting" : stage === "REACHED" ? "rides.out.arrived" : "owner.text.136",
    );
    card = (
      <>
        <Caption>{t(away ? "rides.out.roundTrip" : "owner.text.113")}</Caption>
        <Title detail={(returning ? ride.pickup.address : away ? back : [via, arrival].filter(Boolean).join(" · ")) || undefined}>
          {returning
            ? t("rides.out.returningTo", { place: pickup })
            : stage === "WAITING"
              ? t("rides.trip.round.waitingRider")
              : stage === "REACHED"
                ? t("rides.trip.round.atDestination")
                : drop}
        </Title>
        {away ? <Steps steps={ROUND_STEPS.map((key) => ({ title: t(key) }))} done={returning ? 2 : stage === "WAITING" ? 1 : 0} /> : null}
        {problem}
        {sosProblem}
        <Rule />
        <RiderRow rider={ride.rider} />
        <View className="flex-row gap-2">
          <Outline grow icon={Navigation} label={t("rides.out.directions")} onPress={directions} />
          <Outline grow icon={ShieldCheck} label={t("owner.v3.safety")} onPress={onSafety} />
        </View>
      </>
    );
    const then: Stage | null = stage === "OUTBOUND" ? "REACHED" : stage === "REACHED" ? "WAITING" : stage === "WAITING" ? "RETURNING" : null;
    action = then ? (
      <Action
        icon={ArrowRight}
        label={t(then === "REACHED" ? "rides.trip.round.reach" : then === "WAITING" ? "rides.trip.round.wait" : "rides.trip.round.return")}
        busy={busy}
        onPress={() => onStage(then)}
      />
    ) : (
      <Action icon={ArrowRight} label={t(returning ? "rides.out.finishReturn" : "rides.out.finishTrip")} busy={busy} onPress={() => setEnding(true)} />
    );
  }

  return (
    // "padding" lifts the start code and its button above the keyboard.
    <KeyboardAvoidingView behavior="padding" className="flex-1">
      <Page
        title={title}
        backTo={BACK}
        actions={
          <View className="flex-row">
            {step === "in_trip" ? <HeaderButton label={t("owner.v3.shareTrip")} icon={Share2} onPress={share} /> : null}
            {emergency}
          </View>
        }
        map={<OwnerMap me ride={route} label={label} onExpand={() => setOpen(true)} />}
        footer={action}
      >
        <Panel>{card}</Panel>
        {step === "otp" ? null : <TripPath trip={ride} />}
        {/* Only until the trip starts, as the server allows. */}
        {step === "in_trip" ? null : <LinkButton danger label={t("rides.out.cancel")} onPress={onCancel} />}
        <RouteSheet ride={route} stops={stops} to={target} open={open} onClose={() => setOpen(false)} />
        <Sheet
          open={ending}
          onOpenChange={setEnding}
          title={t("rides.trip.end.title")}
          footer={
            <View className="gap-[5px]">
              <LinkButton label={t("rides.trip.end.keep")} onPress={() => setEnding(false)} />
              <Action
                icon={MapPinCheck}
                label={t("rides.trip.end.action")}
                onPress={() => {
                  setEnding(false);
                  onComplete();
                }}
              />
            </View>
          }
        >
          <View className="gap-3 pb-3">
            <Title detail={t("rides.trip.end.message", { name })}>{t("rides.out.atDrop")}</Title>
            <Line label={t(returning ? "rides.out.returnDrop" : "owner.text.113")} value={returning ? pickup : drop} />
          </View>
        </Sheet>
      </Page>
    </KeyboardAvoidingView>
  );
}

/** P4: a trip booked for later, before the captain sets off. */
function Booked({ ride, onGo, onSafety }: { ride: CaptainRide; onGo: () => void; onSafety: () => void }) {
  const t = useT();
  const { pickup } = ride;
  return (
    <Page
      title={t("rides.out.booked")}
      backTo={BACK}
      actions={<CaptainHelp />}
      footer={<Action icon={Navigation} label={t("owner.text.140")} onPress={onGo} />}
    >
      <Panel>
        <Tag tone="good" icon={ShieldCheck} label={t("owner.v3.confirmed")} />
        <Title detail={ride.pickup_at ? moment(ride.pickup_at) : undefined}>{placeParts(pickup.address).name}</Title>
        <Rule />
        <RiderRow rider={ride.rider} />
      </Panel>
      <TripPath trip={ride} />
      <View className="flex-row gap-2">
        <Outline
          grow
          icon={Navigation}
          label={t("rides.out.directions")}
          onPress={() => void Linking.openURL(navigationUrl(pickup.latitude, pickup.longitude))}
        />
        <Outline grow icon={ShieldCheck} label={t("rides.out.help")} onPress={onSafety} />
      </View>
    </Page>
  );
}

export function OutstationTripScreen() {
  const t = useT();
  const router = useRouter();
  const queryClient = useQueryClient();
  const current = useCurrentRide();
  // Paid, the ride is no longer the current one, so it is kept here for the stars.
  const [paidRide, setPaidRide] = useState<CaptainRide | null>(null);
  const [page, setPage] = useState<"trip" | "safety" | "cancel">("trip");
  const [going, setGoing] = useState(false);
  const ride = paidRide ?? current.data?.ride ?? null;
  const id = ride?.id ?? "";
  const sos = useSos(id);

  const refresh = (next?: CaptainRide) => {
    if (next) queryClient.setQueryData(currentRideKey, { ride: next });
    void queryClient.invalidateQueries({ queryKey: currentRideKey });
  };
  const home = () => {
    void queryClient.invalidateQueries({ queryKey: captainStatusKey });
    void queryClient.invalidateQueries({ queryKey: currentRideKey });
    router.replace(BACK);
  };
  const arrived = useMutation({ mutationFn: () => markArrived(id), onSuccess: refresh });
  const start = useMutation({ mutationFn: (code: string) => startTrip(id, code), onSuccess: refresh });
  const stage = useMutation({ mutationFn: (next: Stage) => setRoundTripStage(id, next), onSuccess: refresh });
  const complete = useMutation({ mutationFn: () => completeTrip(id), onSuccess: refresh });
  const cancel = useMutation({ mutationFn: (reason: string) => cancelAsCaptain(id, reason) });
  const rate = useMutation({ mutationFn: (stars: number) => rateRider(id, stars) });
  const paid = useMutation<CaptainRide, Error, number>({
    mutationFn: () => markPaymentReceived(id),
    onSuccess: (done, stars) => {
      setPaidRide(done);
      if (stars) rate.mutate(stars);
    },
  });

  // The phone's own Back leaves the safety pages first, then the trip.
  useEffect(() => {
    if (page === "trip" || cancel.isSuccess) return;
    const listener = BackHandler.addEventListener("hardwareBackPress", () => {
      setPage("trip");
      return true;
    });
    return () => listener.remove();
  }, [page, cancel.isSuccess]);

  if (cancel.isSuccess) {
    return (
      <Page title={t("rides.out.safety")} backTo={BACK} onBack={home} actions={<CaptainHelp />} footer={<Action label={t("rides.out.backToDuty")} onPress={home} />}>
        <Result icon={Check} title={t("rides.out.cancelled")} detail={t("rides.out.cancelledDetail")} />
      </Page>
    );
  }
  if (!ride) {
    return (
      <Page title={t("rides.home.yourRide")} backTo={BACK} actions={<CaptainHelp />}>
        <Empty icon={CarFront} title={t("rides.trip.none")} action={t("rides.out.backToDuty")} onPress={home} />
      </Page>
    );
  }

  const step = paidRide ? "done" : tripStep(ride);
  const beforeStart = step === "to_pickup" || step === "otp";
  if (step === "collect" || step === "done") {
    return (
      <Payment
        ride={ride}
        paid={step === "done"}
        busy={paid.isPending}
        error={paid.error}
        rating={{ busy: rate.isPending, done: rate.isPending || rate.isSuccess, error: rate.error }}
        onPaid={(stars) => paid.mutate(stars)}
        onRate={(stars) => rate.mutate(stars)}
        onHome={home}
      />
    );
  }
  if (page === "cancel" && beforeStart) {
    return <CancelTrip busy={cancel.isPending} error={cancel.error} onBack={() => setPage("trip")} onCancel={(reason) => cancel.mutate(reason)} />;
  }
  if (page !== "trip") {
    return <Safety ride={ride} sos={sos} onBack={() => setPage("trip")} onCancel={beforeStart ? () => setPage("cancel") : undefined} />;
  }
  if (step === "to_pickup" && ride.pickup_at && !going) {
    return <Booked ride={ride} onGo={() => setGoing(true)} onSafety={() => setPage("safety")} />;
  }
  return (
    <Live
      ride={ride}
      sos={sos}
      busy={arrived.isPending || start.isPending || stage.isPending || complete.isPending}
      error={step === "to_pickup" ? arrived.error : step === "otp" ? start.error : (complete.error ?? stage.error)}
      onArrived={() => arrived.mutate()}
      onStart={(code) => start.mutate(code)}
      onStage={(next) => stage.mutate(next)}
      onComplete={() => complete.mutate()}
      onSafety={() => setPage("safety")}
      onCancel={() => setPage("cancel")}
    />
  );
}
