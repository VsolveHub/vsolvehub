import { Button, PALETTE, Text, cn, formatMoney, useConfirm, useT } from "@vsolve/mobile-ui";
import { useServerCountdown } from "@vsolve/query/native";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import {
  Check,
  ChevronDown,
  ChevronUp,
  KeyRound,
  MapPin,
  MapPinCheck,
  Navigation,
  Package,
  PackageCheck,
  Phone,
  RotateCcw,
  Undo2,
  Wallet,
} from "lucide-react-native";
import { useEffect, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Pressable,
  ScrollView,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  amountToCollect,
  buildingLine,
  callUrl,
  canMarkNotPaid,
  collectReason,
  isPinComplete,
  needsDeliveryPin,
  parcelProgress,
  parcelStep,
  type ParcelStep,
} from "../model/parcel-trip";
import { firstName, isOtpComplete } from "../model/trip";
import {
  cancelAsCaptain,
  captainStatusKey,
  currentRideKey,
  deliverParcel,
  markArrived,
  markArrivedAtDrop,
  markPaymentNotReceived,
  markPaymentReceived,
  markReceiverUnavailable,
  returnParcel,
  startTrip,
  useCurrentRide,
  type CaptainRide,
} from "../queries";
import { Disk, Note, Places, StepBar, type Tone } from "./captain-kit";
import { LineClamp } from "./line-clamp";
import {
  CancelLink,
  CancelSheet,
  CodeBoxes,
  ErrorLine,
  LiveMap,
  MoneyBox,
  TitleLine,
  TripHeader,
  TripLinks,
} from "./trip-kit";
import { useCancelReasons, useTripTag } from "./trip-screen";

/** The reason the server gets when the captain refuses the item at the pickup (D16). */
const ITEM_NOT_ALLOWED = "ITEM_NOT_ALLOWED";

type Parcel = NonNullable<CaptainRide["parcel"]>;
type End = NonNullable<Parcel["pickup"]>;

/** The step bar's words: the model names them in English, the screen says them in the captain's language. */
const STEP_WORD: Record<string, string> = {
  Pickup: "rides.parcel.step.pickup",
  Code: "rides.parcel.step.code",
  Drop: "rides.parcel.step.drop",
  "Hand over": "rides.parcel.step.handOver",
  Return: "rides.parcel.step.return",
  Payment: "rides.parcel.step.payment",
  Done: "rides.parcel.step.done",
};

/** What the money is for, from the model's sentence (`collectReason`). */
const REASON_WORD: Record<string, string> = {
  "Cash or UPI to you": "rides.trip.cashToYou",
  "The parcel fare and the return trip": "rides.parcel.reason.both",
  "The return trip": "rides.parcel.reason.return",
};

const STEP_ICON = {
  to_pickup: MapPin,
  pickup_code: KeyRound,
  collect_sender: Wallet,
  to_drop: Navigation,
  collect_receiver: Wallet,
  hand_over: Package,
  returning: RotateCcw,
  done: Package,
} as const;

/**
 * One end of the job, as the preview's contact card: the role and the name, and a call button; open,
 * the address, the building and how to meet. The end the captain is heading to is open at first.
 */
function ContactCard({
  role,
  end,
  address,
  isDrop,
  open,
  onToggle,
}: {
  role: string;
  end: End;
  address: string;
  isDrop: boolean;
  open: boolean;
  onToggle: () => void;
}) {
  const t = useT();
  const building = buildingLine(end);
  const name = firstName(end.name);
  return (
    <View className={cn("rounded-2xl border border-line px-3.5", open ? "bg-canvas py-2.5" : "bg-surface py-1")}>
      <View className="flex-row items-center gap-2">
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          onPress={onToggle}
          className="min-h-touch min-w-0 flex-1 flex-row items-center gap-2 active:opacity-70"
        >
          <View className="min-w-0 flex-1 gap-0.5">
            <View className="flex-row items-center gap-2">
              <View className={cn("rounded-md px-1.5 py-0.5", isDrop ? "bg-action-surface" : "bg-success-surface")}>
                <Text className={cn("text-xs font-bold", isDrop ? "text-signal-700" : "text-success-text")}>{role}</Text>
              </View>
              <LineClamp className="text-base font-extrabold text-text">{end.name}</LineClamp>
            </View>
            {open ? <LineClamp className="text-sm font-semibold text-text-secondary">{address}</LineClamp> : null}
          </View>
          {open ? (
            <ChevronUp size={18} color={PALETTE.warm[500]} />
          ) : (
            <ChevronDown size={18} color={PALETTE.warm[500]} />
          )}
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("rides.home.callRiderNamed", { name })}
          onPress={() => void Linking.openURL(callUrl(end.phone))}
          className="h-11 w-11 items-center justify-center rounded-full bg-info-surface active:opacity-70"
        >
          <Phone size={19} strokeWidth={2.2} color={PALETTE.navy[700]} />
        </Pressable>
      </View>
      {open ? (
        <View className="gap-0.5 pb-1">
          {building ? <Text className="text-sm text-text-muted">{building}</Text> : null}
          <View className="flex-row flex-wrap items-center gap-x-1.5">
            <Text className="text-sm font-bold text-text">{t(`rides.parcel.meet.${end.meet_at === "DOOR" ? "DOOR" : "CURB"}`)}</Text>
            {end.instructions ? (
              <>
                <Text className="text-sm text-text-muted">·</Text>
                <Text className="text-sm text-text-muted">{end.instructions}</Text>
              </>
            ) : null}
          </View>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Both ends. Who is there and how to reach them shows only while the parcel is open: once it is
 * not, the server sends neither, and only the two addresses are left (D20).
 */
function Contacts({ ride, parcel, atDrop }: { ride: CaptainRide; parcel: Parcel; atDrop: boolean }) {
  const t = useT();
  const [opened, setOpened] = useState<Record<number, boolean>>({});
  if (!parcel.pickup || !parcel.drop) return <Places pickup={ride.pickup.address} drop={ride.drop.address} />;
  const ends = [
    { role: t("rides.parcel.sender"), end: parcel.pickup, address: ride.pickup.address, isDrop: false },
    { role: t("rides.parcel.receiver"), end: parcel.drop, address: ride.drop.address, isDrop: true },
  ];
  return (
    <View className="gap-2">
      {ends.map((item, index) => {
        const open = opened[index] ?? item.isDrop === atDrop;
        return (
          <ContactCard
            key={item.role}
            {...item}
            open={open}
            onToggle={() => setOpened((was) => ({ ...was, [index]: !open }))}
          />
        );
      })}
    </View>
  );
}

/** The finished job: delivered, returned or ended, with what was left unpaid said out loud. */
function Finished({ ride, steps, onHome }: { ride: CaptainRide; steps: readonly string[]; onHome: () => void }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const returned = ride.state === "RETURNED";
  const unpaid = ride.payment_status === "UNPAID" || ride.parcel?.return_payment_status === "UNPAID";
  const tone: Tone = unpaid ? "warning" : "positive";
  const title = returned
    ? t("rides.parcel.returned")
    : ride.state === "COMPLETED"
      ? t("rides.parcel.done.delivered")
      : t("rides.parcel.done.finished");
  return (
    <View className="flex-1 bg-surface" style={{ paddingTop: insets.top }}>
      <TripHeader title={t("rides.home.yourParcel")} />
      <StepBar steps={steps} current={steps.length - 1} />
      <View className="flex-1 items-center justify-center gap-3 bg-canvas px-6">
        <Disk icon={returned ? Undo2 : PackageCheck} tone={tone} size="xl" />
        <Text accessibilityRole="header" className="text-center text-2xl font-extrabold text-text">
          {title}
        </Text>
        {unpaid ? <Text className="text-center text-base text-text-secondary">{t("rides.parcel.done.unpaid")}</Text> : null}
      </View>
      <View className="border-t border-line bg-surface px-4 pt-3" style={{ paddingBottom: Math.max(insets.bottom, 12) + 8 }}>
        <Button size="xl" block onPress={onHome}>
          {t("rides.trip.backHome")}
        </Button>
      </View>
    </View>
  );
}

/**
 * The captain's Pick up & Drop job: one screen that follows the server's state (brief §6.3), laid
 * out as the approved preview's parcel trip (Partner-Captain-Premium-V3.html `parcelTrip()`): to
 * the pickup, the pickup code (or "Can't take this item"), the sender's money, the drop, the
 * receiver's money first, then the PIN or Delivered; or, with the receiver not there, back to the
 * pickup with the code and the money.
 */
export function ParcelTripScreen() {
  const t = useT();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const tripTag = useTripTag();
  const cancelReasons = useCancelReasons();
  const current = useCurrentRide();
  const [code, setCode] = useState("");
  const [cancelOpen, setCancelOpen] = useState(false);
  const [collectLater, setCollectLater] = useState(false);
  // Once the last step is done the ride is no longer current, so it is kept here for the summary.
  const [finished, setFinished] = useState<CaptainRide | null>(null);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () => setKeyboardOpen(true));
    const hide = Keyboard.addListener("keyboardDidHide", () => setKeyboardOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  const ride = finished ?? current.data?.ride ?? null;
  const parcel = ride?.parcel ?? null;
  // "Receiver not available" opens on the server's own time, so a wrong phone clock cannot open it.
  const wait = useServerCountdown(parcel?.receiver_unavailable_allowed_at ?? null, 1000);
  const step: ParcelStep = ride ? parcelStep(ride, collectLater) : "done";
  // A typed code belongs to one step: it is cleared when the step changes (adjusted while
  // rendering, as React advises, instead of in an effect).
  const [codeStep, setCodeStep] = useState(step);
  if (codeStep !== step) {
    setCodeStep(step);
    setCode("");
  }

  const refresh = (next: CaptainRide) => {
    queryClient.setQueryData(currentRideKey, { ride: next });
    void queryClient.invalidateQueries({ queryKey: currentRideKey });
    if (parcelStep(next) === "done") setFinished(next);
  };
  const home = () => {
    void queryClient.invalidateQueries({ queryKey: captainStatusKey });
    void queryClient.invalidateQueries({ queryKey: currentRideKey });
    router.replace("/rides");
  };

  const id = ride?.id ?? "";
  const arrived = useMutation({ mutationFn: () => markArrived(id), onSuccess: refresh });
  const picked = useMutation({ mutationFn: () => startTrip(id, code), onSuccess: refresh });
  const atDrop = useMutation({ mutationFn: () => markArrivedAtDrop(id), onSuccess: refresh });
  const paid = useMutation({ mutationFn: () => markPaymentReceived(id), onSuccess: refresh });
  const notPaid = useMutation({ mutationFn: () => markPaymentNotReceived(id), onSuccess: refresh });
  const delivered = useMutation({ mutationFn: () => deliverParcel(id, code || undefined), onSuccess: refresh });
  const unavailable = useMutation({ mutationFn: () => markReceiverUnavailable(id), onSuccess: refresh });
  const returned = useMutation({ mutationFn: () => returnParcel(id, code), onSuccess: refresh });
  const cancel = useMutation({ mutationFn: (reason: string) => cancelAsCaptain(id, reason), onSuccess: home });

  /** Ask first, in the app's own dialog; `then` runs only on yes. */
  const ask = (
    question: { title: string; message: string; confirmLabel: string; cancelLabel: string; destructive?: boolean },
    then: () => void,
  ) =>
    void confirm(question).then((sure) => {
      if (sure) then();
    });

  if (current.isPending && !finished) {
    return (
      <View className="flex-1 items-center justify-center gap-3 bg-canvas">
        <ActivityIndicator color={PALETTE.navy[700]} />
        <Text className="text-sm font-semibold text-text-muted">{t("rides.parcel.loading")}</Text>
      </View>
    );
  }
  if (ride === null || parcel === null) {
    return (
      <View className="flex-1 items-center justify-center gap-4 bg-canvas p-6">
        <Disk icon={Package} tone="warning" size="xl" />
        <Text className="text-center text-lg font-extrabold text-text">{t("rides.parcel.none")}</Text>
        <Button size="lg" onPress={home}>
          {t("rides.trip.backHome")}
        </Button>
      </View>
    );
  }

  const { labels, at } = parcelProgress(ride, step);
  const steps = labels.map((label) => (STEP_WORD[label] ? t(STEP_WORD[label]) : label));
  if (step === "done") return <Finished ride={ride} steps={steps} onHome={home} />;

  const sender = parcel.pickup ? firstName(parcel.pickup.name) : t("rides.parcel.sender");
  const receiver = parcel.drop ? firstName(parcel.drop.name) : t("rides.parcel.receiver");
  // A rental has no destination (Taxi brief D10): its drop has no coordinates, so nothing to map.
  const drop =
    ride.drop.latitude !== null && ride.drop.longitude !== null
      ? { latitude: ride.drop.latitude, longitude: ride.drop.longitude }
      : null;
  const navigateTo =
    step === "to_pickup" || step === "returning" ? ride.pickup : step === "to_drop" || step === "hand_over" ? drop : null;
  // Navigate and SOS while the parcel is on its way; not while collecting from the sender.
  const underWay = step !== "collect_sender";
  const atDropEnd = step === "to_drop" || step === "hand_over" || step === "collect_receiver";
  const canCancel = step === "to_pickup" || step === "pickup_code";
  const reason = collectReason(ride);
  const moneyBox = (
    <MoneyBox
      total={amountToCollect(ride)}
      note={
        ride.state === "COMPLETED"
          ? t("rides.parcel.reason.late")
          : REASON_WORD[reason]
            ? t(REASON_WORD[reason])
            : reason
      }
    />
  );

  let title: string;
  let subtitle: string;
  let fare: number | undefined = ride.fare_paise;
  let panel: ReactNode = null;
  let action: ReactNode;
  let links: ReactNode = null;
  if (step === "to_pickup") {
    title = t("rides.home.step.CAPTAIN_ASSIGNED");
    subtitle = t("rides.parcel.pickUpFrom", { name: sender });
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
  } else if (step === "pickup_code") {
    title = t("rides.parcel.code.title");
    subtitle = t("rides.parcel.code.body", { name: sender });
    panel = <CodeBoxes value={code} onChange={setCode} label={t("rides.parcel.code.label")} invalid={picked.isError} />;
    action = (
      <>
        <ErrorLine error={picked.error} />
        <Button
          size="xl"
          block
          disabled={!isOtpComplete(code)}
          loading={picked.isPending}
          icon={<Check size={20} strokeWidth={2.6} color={isOtpComplete(code) ? PALETTE.navy[900] : PALETTE.warm[500]} />}
          onPress={() => picked.mutate()}
        >
          {t("rides.parcel.pickUp")}
        </Button>
      </>
    );
  } else if (step === "collect_sender") {
    const late = ride.state === "COMPLETED";
    const back = ride.state === "RETURNED";
    title = back ? t("rides.parcel.collect.back") : t("rides.parcel.collect.title");
    subtitle = t("rides.trip.from", { name: sender });
    fare = undefined;
    panel = moneyBox;
    action = (
      <>
        <ErrorLine error={paid.error ?? notPaid.error} />
        <Button
          size="xl"
          block
          loading={paid.isPending}
          icon={<Check size={20} strokeWidth={2.6} color={PALETTE.navy[900]} />}
          onPress={() => paid.mutate()}
        >
          {t("rides.trip.paid")}
        </Button>
        {canMarkNotPaid(ride) ? (
          <CancelLink
            label={t("rides.parcel.notPaid")}
            onPress={() =>
              ask(
                {
                  title: t("rides.parcel.unpaid.title"),
                  message: t("rides.parcel.unpaid.message"),
                  confirmLabel: t("rides.parcel.notPaid"),
                  cancelLabel: t("rides.parcel.unpaid.keep"),
                  destructive: true,
                },
                () => notPaid.mutate(),
              )
            }
          />
        ) : !late && !back ? (
          // Not paid can only be reported once the parcel is back (D14): before that, it explains
          // and offers to collect later.
          <View className="flex-row">
            <CancelLink
              grow
              label={t("rides.parcel.notPaid")}
              onPress={() =>
                ask(
                  {
                    title: t("rides.parcel.unpaid.title"),
                    message: t("rides.parcel.early.message"),
                    confirmLabel: t("rides.parcel.collectLater"),
                    cancelLabel: t("rides.parcel.early.back"),
                  },
                  () => setCollectLater(true),
                )
              }
            />
            <CancelLink grow danger={false} label={t("rides.parcel.collectLater")} onPress={() => setCollectLater(true)} />
          </View>
        ) : null}
      </>
    );
  } else if (step === "to_drop") {
    title = t("rides.home.step.parcelInTrip");
    subtitle = t("rides.parcel.drop.body", { name: receiver });
    if (collectLater) panel = <Note>{t("rides.parcel.drop.later", { name: sender })}</Note>;
    action = (
      <>
        <ErrorLine error={atDrop.error} />
        <Button
          size="xl"
          block
          loading={atDrop.isPending}
          icon={<MapPinCheck size={20} strokeWidth={2.4} color={PALETTE.navy[900]} />}
          onPress={() => atDrop.mutate()}
        >
          {t("rides.parcel.drop.arrived")}
        </Button>
      </>
    );
  } else if (step === "collect_receiver") {
    title = t("rides.parcel.collect.receiver");
    subtitle = t("rides.trip.from", { name: receiver });
    fare = undefined;
    panel = moneyBox;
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
  } else if (step === "hand_over") {
    const withPin = needsDeliveryPin(ride);
    // Take it back opens on the server's time, or at once when the PIN is locked.
    const canLeave = wait !== null && wait.isExpired;
    title = withPin ? t("rides.parcel.pin.title") : t("rides.parcel.hand.title");
    subtitle = withPin ? t("rides.parcel.pin.body", { name: receiver }) : t("rides.parcel.hand.body", { name: receiver });
    panel = withPin ? (
      <CodeBoxes value={code} onChange={setCode} label={t("rides.parcel.pin.label")} invalid={delivered.isError} />
    ) : null;
    action = (
      <>
        <ErrorLine error={delivered.error ?? unavailable.error} codeWord="pin" />
        {withPin ? (
          <Button
            size="xl"
            block
            disabled={!isPinComplete(code)}
            loading={delivered.isPending}
            icon={<Check size={20} strokeWidth={2.6} color={isPinComplete(code) ? PALETTE.navy[900] : PALETTE.warm[500]} />}
            onPress={() => delivered.mutate()}
          >
            {t("rides.parcel.deliver")}
          </Button>
        ) : (
          <Button
            size="xl"
            block
            loading={delivered.isPending}
            icon={<PackageCheck size={20} strokeWidth={2.4} color={PALETTE.navy[900]} />}
            onPress={() =>
              ask(
                {
                  title: t("rides.parcel.delivered.title"),
                  message: t("rides.parcel.delivered.message", { name: receiver }),
                  confirmLabel: t("rides.parcel.delivered"),
                  cancelLabel: t("rides.parcel.unpaid.keep"),
                },
                () => delivered.mutate(),
              )
            }
          >
            {t("rides.parcel.delivered")}
          </Button>
        )}
        {canLeave ? (
          <CancelLink
            danger={false}
            label={t("rides.parcel.takeBack")}
            onPress={() =>
              ask(
                {
                  title: t("rides.parcel.takeBack.title"),
                  message: t("rides.parcel.takeBack.message"),
                  confirmLabel: t("rides.parcel.takeBack"),
                  cancelLabel: t("rides.parcel.unpaid.keep"),
                },
                () => unavailable.mutate(),
              )
            }
          />
        ) : (
          <Button size="lg" block variant="ghost" disabled loading={unavailable.isPending}>
            {wait && !wait.isExpired
              ? t("rides.parcel.unavailableIn", { time: wait.display })
              : t("rides.parcel.unavailable")}
          </Button>
        )}
      </>
    );
  } else {
    title = t("rides.parcel.return.title");
    subtitle =
      parcel.return_fare_paise !== null
        ? `${t("rides.parcel.return.body", { name: sender })} · ${t("rides.parcel.return.fare")} ${formatMoney(parcel.return_fare_paise)}`
        : t("rides.parcel.return.body", { name: sender });
    fare = undefined;
    panel = (
      <View className="gap-2">
        <Text className="text-center text-sm font-bold text-text">{t("rides.parcel.code.label")}</Text>
        <CodeBoxes value={code} onChange={setCode} label={t("rides.parcel.code.label")} invalid={returned.isError} />
      </View>
    );
    action = (
      <>
        <ErrorLine error={returned.error} />
        <Button
          size="xl"
          block
          disabled={!isOtpComplete(code)}
          loading={returned.isPending}
          icon={<Undo2 size={20} strokeWidth={2.4} color={isOtpComplete(code) ? PALETTE.navy[900] : PALETTE.warm[500]} />}
          onPress={() => returned.mutate()}
        >
          {t("rides.parcel.returned")}
        </Button>
      </>
    );
  }
  if (underWay && !keyboardOpen) links = <TripLinks rideId={id} place={navigateTo} />;

  const cancelLink = <CancelLink grow label={t("rides.trip.cancel.parcel")} onPress={() => setCancelOpen(true)} />;
  const places = <Contacts ride={ride} parcel={parcel} atDrop={atDropEnd} />;

  return (
    // "padding" lifts the whole page above the keyboard, as on the Rides trip screen.
    <KeyboardAvoidingView behavior="padding" className="flex-1 bg-surface" style={{ paddingTop: insets.top }}>
      <TripHeader title={t("rides.home.yourParcel")} tag={tripTag(ride)} tone="warning" />
      <StepBar steps={steps} current={at} />

      <View className="flex-1" style={keyboardOpen ? { minHeight: 48 } : { minHeight: 140 }}>
        <LiveMap
          pickup={ride.pickup}
          drop={drop}
          polyline={ride.route_polyline}
          icon={STEP_ICON[step]}
          places={<Places pickup={ride.pickup.address} drop={ride.drop.address} />}
          hideVisual={keyboardOpen}
        />
      </View>

      <View className="-mt-5 rounded-t-3xl bg-surface shadow-lg" style={{ maxHeight: windowHeight * 0.72, elevation: 12 }}>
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
          {keyboardOpen ? null : places}
        </ScrollView>
        <View
          className="gap-2.5 border-t border-line px-4 pt-3"
          style={{ paddingBottom: keyboardOpen ? 12 : Math.max(insets.bottom, 12) + 8 }}
        >
          {links}
          {action}
          {canCancel && !keyboardOpen ? (
            step === "pickup_code" ? (
              <View className="flex-row">
                <CancelLink
                  grow
                  label={t("rides.parcel.refuse.link")}
                  onPress={() =>
                    ask(
                      {
                        title: t("rides.parcel.refuse.title"),
                        message: t("rides.parcel.refuse.message"),
                        confirmLabel: t("rides.parcel.refuse.action"),
                        cancelLabel: t("rides.parcel.refuse.keep"),
                        destructive: true,
                      },
                      () => cancel.mutate(ITEM_NOT_ALLOWED),
                    )
                  }
                />
                {cancelLink}
              </View>
            ) : (
              cancelLink
            )
          ) : null}
          {/* A refused item fails here; an ordinary cancel shows its error in the sheet. */}
          {canCancel && !cancelOpen ? <ErrorLine error={cancel.error} /> : null}
        </View>
      </View>

      <CancelSheet
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        reasons={cancelReasons}
        busy={cancel.isPending}
        error={cancel.error}
        confirmLabel={t("rides.trip.cancel.parcel")}
        keepLabel={t("rides.trip.cancel.keepParcel")}
        onConfirm={(choice) => cancel.mutate(choice)}
      />
    </KeyboardAvoidingView>
  );
}
