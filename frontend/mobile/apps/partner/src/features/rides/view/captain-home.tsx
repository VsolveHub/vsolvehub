import { request } from "@vsolve/api-client";
import { getApiClient } from "@vsolve/mobile-core";
import { Button, ErrorState, PALETTE, Text, cn, formatMoney, useT, useTranslator } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Location from "expo-location";
import { useRouter } from "expo-router";
import {
  ArrowUpRight,
  BatteryCharging,
  CarFront,
  ChevronRight,
  CloudOff,
  MapPinOff,
  Phone,
  Power,
  Ticket,
  Wallet,
} from "lucide-react-native";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  View,
  useWindowDimensions,
} from "react-native";

import { JobAlertsBanner } from "@/features/job-alerts/view/job-alerts-banner";

import { ART_RATIO, VEHICLE_ART } from "../art";
import { START_FAILED_MESSAGE, goOffDuty, goOnDuty, locationSwitchOn, turnOnLocation } from "../duty";
import { nextSetupStep } from "../model/duty-setup";
import type { CaptainStatus } from "../model/shell";
import type { VehicleType } from "../model/vehicle";
import { captainStatusKey, useCaptainStatus, useCurrentRide, type CaptainRide } from "../queries";
import { readSetup } from "../setup-state";
import { dayText, dutyLength, isYesterday, minutesOnDuty, weekdayTime, whenText } from "../when";
import { BatteryHelpSheet } from "./battery-help";
import { Disk, FailLine, GroupedPanel, NightPanel, Note, Places, Row, Tag, vehicleLabel } from "./captain-kit";
import { Skyline, StreetPlan } from "./home-art";
import { ParcelPreferenceCard } from "./parcel-preference-card";
import { VehicleSheet } from "./vehicle-sheet";

/**
 * The phone's own location switch, looked at every few seconds while on duty: with it off nothing
 * is sent, riders cannot see the captain, and duty ends after 2 minutes.
 */
function useLocationSwitch(onDuty: boolean) {
  return useQuery({
    queryKey: ["rides", "location-switch"],
    queryFn: () => Location.hasServicesEnabledAsync(),
    enabled: onDuty,
    refetchInterval: 4000,
  });
}

function useTodayEarnings() {
  return useQuery({
    queryKey: ["rides", "earnings", "today"],
    queryFn: () =>
      request(() =>
        getApiClient().GET("/api/v1/partner/rides/earnings/", { params: { query: { period: "today" } } }),
      ),
  });
}

/** The server's reason duty is blocked, in the captain's language. */
const BLOCKED_KEY: Record<string, string> = {
  suspended: "rides.blocked.suspended",
  not_approved: "rides.blocked.not_approved",
  vehicle_missing: "rides.blocked.vehicle_missing",
  fee_due: "rides.blocked.fee_due",
};

/** Why the server ended the last duty, when Home should say so. */
const OFF_DUTY_KEY: Record<string, string> = {
  LOCATION_STALE: "rides.offDuty.location",
  PASS_EXPIRED: "rides.offDuty.pass",
  FEE_DUE: "rides.offDuty.fee",
  SUSPENDED: "rides.offDuty.support",
  OPERATIONS: "rides.offDuty.support",
};

/** What the captain owes and why: one day's earnings and its fee, or the total for several days. */
function useFeeText() {
  const t = useT();
  const { locale } = useTranslator();
  return (due: NonNullable<CaptainStatus["fee_due"]>, now: Date): string => {
    const amount = formatMoney(due.total_paise);
    const [day] = due.days;
    if (!day || due.days.length > 1) return t("rides.home.feeDays", { count: due.days.length, amount });
    const earned = formatMoney(day.earned_paise);
    return isYesterday(day.day, now)
      ? t("rides.home.feeYesterday", { earned, amount })
      : t("rides.home.feeOn", { earned, amount, date: dayText(day.day, locale) });
  };
}

/** What the captain does next on the current job, for the job card's tag. */
function stepKey(ride: CaptainRide): string {
  if (ride.state === "IN_TRIP" && ride.kind === "PARCEL") return "rides.home.step.parcelInTrip";
  if (ride.state === "IN_TRIP" && ride.kind === "RENTAL") return "rides.home.step.rentalInTrip";
  return `rides.home.step.${ride.state}`;
}

/** Rides already opened full screen this session, so going back to Home never loops. */
const openedRides = new Set<string>();

/** A light button on the navy job card. */
function NightButton({ label, icon: Icon, onPress }: { label: string; icon: typeof Phone; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="min-h-touch-lg flex-1 flex-row items-center justify-center gap-2 rounded-2xl border border-white/30 bg-white/5 px-3 active:bg-white/10"
    >
      <Icon size={18} strokeWidth={2.3} color={PALETTE.warm[0]} />
      <Text className="text-base font-extrabold text-white">{label}</Text>
    </Pressable>
  );
}

/** The job the captain is on, with the way back into the trip screen (the preview's `.job`). */
function YourRide({ ride }: { ride: CaptainRide }) {
  const t = useT();
  const { locale } = useTranslator();
  const router = useRouter();
  const phone = ride.rider.phone_number;
  const parcel = ride.kind === "PARCEL";
  // Reopening the app mid-ride lands on the ride (brief §7.3, scenario 19).
  useEffect(() => {
    if (openedRides.has(ride.id)) return;
    openedRides.add(ride.id);
    router.push("/rides/trip");
  }, [ride.id, router]);
  return (
    <NightPanel className="gap-3.5">
      <View className="flex-row items-center justify-between gap-3">
        <Text className="text-lg font-extrabold text-white">{parcel ? t("rides.home.yourParcel") : t("rides.home.yourRide")}</Text>
        <View className="rounded-full bg-white/10 px-2.5 py-1">
          <Text className="text-xs font-bold text-white">{t(stepKey(ride))}</Text>
        </View>
      </View>
      {ride.pickup_at ? (
        <Text className="text-sm font-semibold text-signal-300">
          {t("rides.home.pickupAt", { when: weekdayTime(ride.pickup_at, locale) })}
        </Text>
      ) : null}
      <Places
        night
        pickup={ride.pickup.address}
        drop={ride.kind === "RENTAL" ? t("rides.home.pickupOnly", { hours: ride.rental_hours ?? 0 }) : ride.drop.address}
      />
      <View className="flex-row items-center justify-between gap-3">
        <Text className="min-w-0 flex-1 text-base font-extrabold text-white">{ride.rider.name}</Text>
        <Text className="text-2xl font-extrabold text-white">{formatMoney(ride.fare_paise)}</Text>
      </View>
      <View className="flex-row gap-2">
        <Button
          size="lg"
          className="flex-1"
          icon={<ArrowUpRight size={18} strokeWidth={2.4} color={PALETTE.navy[900]} />}
          onPress={() => router.push("/rides/trip")}
        >
          {parcel ? t("rides.home.openParcel") : t("rides.home.openRide")}
        </Button>
        {/* A parcel's people are called from the trip screen: the booker may be neither end. */}
        {phone && !parcel ? (
          <NightButton label={t("rides.home.callRider")} icon={Phone} onPress={() => void Linking.openURL(`tel:${phone}`)} />
        ) : null}
      </View>
      {/* Going off duty stops the GPS, and the job needs it until the end. */}
      <Text className="text-sm text-navy-100">{parcel ? t("rides.home.finishParcel") : t("rides.home.finishRide")}</Text>
    </NightPanel>
  );
}

/** How long the captain has been on duty, by the server's clock, counted on every half minute. */
function useDutyLength(query: ReturnType<typeof useCaptainStatus>) {
  const t = useT();
  const [now, setNow] = useState(() => Date.now());
  const started = query.data?.on_duty ? query.data.duty_started_at : null;
  useEffect(() => {
    if (!started) return;
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, [started]);
  if (!started) return null;
  // The phone's clock may be off: count from the server's now when the status came.
  const serverNow = query.data?.server_now ? Date.parse(query.data.server_now) : NaN;
  const skew = query.dataUpdatedAt && !Number.isNaN(serverNow) ? serverNow - query.dataUpdatedAt : 0;
  const minutes = minutesOnDuty(started, now + skew);
  return minutes === null ? null : dutyLength(minutes, t);
}

/** The top of Home: the city while off duty, the street plan with the ping while on. */
function Hero({ status, subtitle, length }: { status: CaptainStatus; subtitle: string; length: string | null }) {
  const t = useT();
  const { width } = useWindowDimensions();
  const online = status.on_duty;
  const art = status.vehicle ? VEHICLE_ART[status.vehicle.vehicle_type as VehicleType] : undefined;
  const artWidth = width * 0.49;
  return (
    <View className="relative overflow-hidden bg-action-surface" style={{ minHeight: Math.max(176, width * 0.46) }}>
      <View className="absolute inset-0" pointerEvents="none">
        {online ? <StreetPlan /> : <Skyline />}
      </View>
      {!online && art ? (
        <Image
          source={art}
          resizeMode="contain"
          accessibilityIgnoresInvertColors
          style={{ position: "absolute", right: width * 0.02, bottom: 4, width: artWidth, height: artWidth / ART_RATIO }}
        />
      ) : null}
      <View className={cn("gap-2 px-6 py-7", online ? "w-[62%]" : "w-[54%]")}>
        <Text accessibilityRole="header" className="text-3xl font-extrabold tracking-tight text-text">
          {online ? t("rides.home.onDuty") : t("rides.home.offDuty")}
        </Text>
        <Text className="text-sm font-semibold text-text-secondary">{subtitle}</Text>
        {online && length ? (
          <View className="mt-1 flex-row items-center gap-1.5 self-start rounded-full bg-success-surface px-2.5 py-1">
            <View className="h-2 w-2 rounded-full bg-success" />
            <Text className="text-xs font-bold text-success-active">{length}</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** Today's money on the navy card, a tap away from Wallet. */
function TodayCard({ earnings, onOpen }: { earnings: ReturnType<typeof useTodayEarnings>; onOpen: () => void }) {
  const t = useT();
  const data = earnings.data;
  const cells = [
    { label: t("rides.home.earned"), value: data ? formatMoney(data.earned_paise) : "—", grow: 1 },
    { label: t("rides.home.rides"), value: data ? String(data.rides) : "—", grow: 0.8 },
    { label: t("rides.home.cash"), value: data ? formatMoney(data.cash_collected_paise) : "—", grow: 1.2 },
  ];
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={t("rides.home.openToday")} onPress={onOpen} className="active:opacity-90">
      <NightPanel className="gap-3">
        <View className="flex-row items-center justify-between">
          <View className="flex-row items-center gap-2">
            <Wallet size={20} strokeWidth={2} color={PALETTE.signal[300]} />
            <Text className="text-base font-bold text-white">{t("rides.home.today")}</Text>
          </View>
          <ChevronRight size={20} color={PALETTE.navy[100]} />
        </View>
        <View className="flex-row">
          {cells.map((cell, index) => (
            <View
              key={cell.label}
              style={{ flex: cell.grow }}
              className={cn("min-w-0 gap-0.5", index > 0 && "border-l border-white/20 pl-4")}
            >
              <Text className="text-xl font-extrabold text-white">{cell.value}</Text>
              <Text className="text-xs font-medium text-navy-100">{cell.label}</Text>
            </View>
          ))}
        </View>
        {earnings.isError ? (
          <View accessibilityRole="alert" className="flex-row items-center gap-2">
            <CloudOff size={16} color={PALETTE.navy[100]} />
            <Text className="min-w-0 flex-1 text-xs text-navy-100">{t("rides.home.earningsFailed")}</Text>
          </View>
        ) : null}
      </NightPanel>
    </Pressable>
  );
}

/** The captain's Home: their job, where they stand, what blocks duty, today's money, daily fee and vehicle. */
export function CaptainHome() {
  const t = useT();
  const { locale } = useTranslator();
  const feeText = useFeeText();
  const status = useCaptainStatus();
  const earnings = useTodayEarnings();
  const router = useRouter();
  const queryClient = useQueryClient();
  // Set when the captain declined Android's "turn on location" pop-up after tapping Go on duty.
  const [needsLocation, setNeedsLocation] = useState(false);
  const [startingDuty, setStartingDuty] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [batteryOpen, setBatteryOpen] = useState(false);
  const [vehicleOpen, setVehicleOpen] = useState(false);
  const locationSwitch = useLocationSwitch(status.data?.on_duty === true);
  const locationOff = locationSwitch.data === false;
  const currentRide = useCurrentRide();
  const length = useDutyLength(status);
  const offDuty = useMutation({
    mutationFn: goOffDuty,
    onSettled: () => queryClient.invalidateQueries({ queryKey: captainStatusKey }),
  });

  if (status.isPending) {
    return (
      <View className="flex-1 items-center justify-center gap-3 bg-canvas">
        <ActivityIndicator color={PALETTE.navy[700]} />
        <Text className="text-sm font-semibold text-text-muted">{t("rides.home.loading")}</Text>
      </View>
    );
  }
  if (status.isError) {
    return (
      <ErrorState
        title={t("rides.home.loadFailed")}
        message={describeError(status.error).message}
        actionLabel={t("common.tryAgain")}
        onAction={() => void status.refetch()}
      />
    );
  }

  const data = status.data;
  const ride = currentRide.data?.ride ?? null;
  // With the phone's location off, the tap shows Android's own pop-up first. Then, if this phone
  // has already done the one-time setup, duty starts right here, the button showing it is busy;
  // only a missing step opens the setup screen. Declining the pop-up stays here with one line.
  const startDuty = async () => {
    setNeedsLocation(false);
    setStartError(null);
    if (!(await locationSwitchOn())) {
      await turnOnLocation();
      if (!(await locationSwitchOn())) {
        setNeedsLocation(true);
        return;
      }
    }
    if (nextSetupStep(await readSetup()) !== "ready") {
      router.push("/rides/duty-setup");
      return;
    }
    setStartingDuty(true);
    try {
      await goOnDuty();
      await queryClient.invalidateQueries({ queryKey: captainStatusKey });
    } catch (failure) {
      setStartError(
        failure instanceof Error && failure.message === START_FAILED_MESSAGE
          ? START_FAILED_MESSAGE
          : describeError(failure, "mutation").message,
      );
    } finally {
      setStartingDuty(false);
    }
  };

  const now = data.server_now ? new Date(data.server_now) : new Date();
  const feeDue = data.fee_due;
  const blocked = data.blocked_reasons.map((reason) =>
    reason === "fee_due" && feeDue ? feeText(feeDue, now) : t(BLOCKED_KEY[reason] ?? "rides.blocked.other"),
  );
  const feeBlocks = data.blocked_reasons.includes("fee_due");
  const endReason = data.last_duty_end?.reason ?? "";
  // Once the fee is paid, why duty ended last night no longer matters.
  const endedKey = data.on_duty || (endReason === "FEE_DUE" && !feeDue) ? undefined : OFF_DUTY_KEY[endReason];
  const gpsNote =
    data.on_duty && locationOff ? (
      <Note
        tone="negative"
        icon={MapPinOff}
        title={t("rides.home.locationOff")}
        action={t("rides.home.gpsAction")}
        onAction={async () => {
          await turnOnLocation();
          void locationSwitch.refetch();
        }}
      >
        {t("rides.home.gpsBody")}
      </Note>
    ) : null;
  const subtitle = data.on_duty
    ? locationOff
      ? t("rides.home.locationOff")
      : t("rides.home.waiting")
    : blocked.length > 0
      ? t("rides.home.resolve")
      : t("rides.home.ready");
  const vehicle = data.vehicle;
  const pass = data.active_pass;
  const queuedPass = data.queued_pass;

  return (
    <ScrollView
      className="flex-1 bg-canvas"
      contentContainerStyle={{ paddingBottom: 24 }}
      refreshControl={
        <RefreshControl
          refreshing={status.isRefetching}
          onRefresh={() => {
            void status.refetch();
            void earnings.refetch();
          }}
        />
      }
    >
      {/* On a job, Home leads with the job: duty can't change until it ends. */}
      {ride ? null : (
        <>
          <Hero status={data} subtitle={subtitle} length={length} />
          <View className="gap-3 border-b border-line bg-surface px-4 py-3.5">
            {gpsNote}
            {endedKey ? <Note tone="warning">{t(endedKey)}</Note> : null}
            {data.permit && data.permit.status !== "APPROVED" ? (
              <Note
                tone="warning"
                title={t(data.permit.status === "CHECKING" ? "rides.permit.checking" : "rides.permit.title")}
                action={t("rides.permit.action")}
                onAction={() => router.push("/me/documents")}
              >
                {t("rides.permit.body")}
              </Note>
            ) : null}
            {blocked.length > 0 ? (
              <Note
                tone="warning"
                action={feeBlocks ? t("rides.home.openWallet") : undefined}
                onAction={feeBlocks ? () => router.push("/rides/wallet") : undefined}
              >
                <View className="gap-1.5">
                  {blocked.map((line) => (
                    <Text key={line} className="text-sm text-signal-700">
                      {line}
                    </Text>
                  ))}
                </View>
              </Note>
            ) : null}
            {data.on_duty ? (
              <Button
                size="xl"
                block
                variant="secondary"
                loading={offDuty.isPending}
                loadingLabel={t("rides.home.goingOff")}
                icon={<Power size={20} strokeWidth={2.4} color={PALETTE.warm[0]} />}
                onPress={() => offDuty.mutate()}
              >
                {t("rides.home.goOff")}
              </Button>
            ) : (
              <Button
                size="xl"
                block
                disabled={blocked.length > 0}
                loading={startingDuty}
                loadingLabel={t("rides.home.goingOn")}
                icon={<Power size={20} strokeWidth={2.4} color={blocked.length > 0 ? PALETTE.warm[500] : PALETTE.navy[900]} />}
                onPress={() => void startDuty()}
              >
                {t("rides.home.goOn")}
              </Button>
            )}
            {startError ? <FailLine>{startError}</FailLine> : null}
            {needsLocation ? (
              <Note tone="warning" icon={MapPinOff}>
                {t("rides.home.needsLocation")}
              </Note>
            ) : null}
            {offDuty.isError ? <FailLine>{describeError(offDuty.error, "mutation").message}</FailLine> : null}
          </View>
        </>
      )}

      <View className="gap-3 px-4 pt-3.5">
        {ride ? gpsNote : null}
        {ride ? <YourRide ride={ride} /> : null}

        {/* The same silent check as Home's: ride offers ring through the job alert too, so a captain
            who never did its setup (full-screen alerts, alarm volume, battery) is asked here. */}
        <JobAlertsBanner />

        <TodayCard earnings={earnings} onOpen={() => router.push("/rides/wallet")} />

        <GroupedPanel>
          {/* A pass bought before the daily fee still runs, and nothing falls due until it ends. */}
          {pass || queuedPass ? (
            <Row
              lead={<Disk icon={Ticket} tone="warning" />}
              title={t("rides.home.pass")}
              subtitle={
                <View className="gap-0.5">
                  {pass?.ends_at ? (
                    <Text className="text-sm text-text-muted">
                      {t("rides.home.passEnds", { plan: pass.plan.name, when: whenText(pass.ends_at, now, t, locale) })}
                    </Text>
                  ) : null}
                  {queuedPass ? (
                    <Text className="text-sm text-text-muted">{t("rides.home.nextPass", { plan: queuedPass.plan.name })}</Text>
                  ) : null}
                </View>
              }
              onPress={() => router.push("/rides/wallet")}
            />
          ) : null}
          {feeDue || !(pass || queuedPass) ? (
            <Row
              lead={<Disk icon={Wallet} tone="warning" />}
              title={t("rides.home.fee")}
              subtitle={feeDue ? t("rides.home.feeToPay", { amount: formatMoney(feeDue.total_paise) }) : t("rides.wallet.noFee")}
              end={feeDue ? <Tag label={t("rides.home.payFee")} tone="warning" /> : undefined}
              onPress={() => router.push("/rides/wallet")}
            />
          ) : null}
          {vehicle ? (
            <Row
              lead={
                VEHICLE_ART[vehicle.vehicle_type as VehicleType] ? (
                  <Image
                    source={VEHICLE_ART[vehicle.vehicle_type as VehicleType]}
                    resizeMode="contain"
                    // A fixed size, not a class: on the web a bundled picture otherwise keeps its own
                    // size and fills the row.
                    style={{ width: 44, height: 44 / ART_RATIO }}
                    accessibilityIgnoresInvertColors
                  />
                ) : (
                  <Disk icon={CarFront} tone="warning" />
                )
              }
              title={`${vehicleLabel(t, vehicle.vehicle_type)} · ${vehicle.registration_number}`}
              subtitle={`${vehicle.make_model} · ${vehicle.colour}`}
              onPress={() => setVehicleOpen(true)}
            />
          ) : (
            <Row
              lead={<Disk icon={CarFront} tone="warning" />}
              title={t("rides.home.noVehicle")}
              subtitle={t("rides.home.noVehicleHint")}
              end={<Tag label={t("rides.home.support")} tone="warning" />}
            />
          )}
          <ParcelPreferenceCard status={data} />
          <Row
            last
            lead={<Disk icon={BatteryCharging} tone="positive" size="sm" />}
            title={t("rides.home.battery")}
            onPress={() => setBatteryOpen(true)}
          />
        </GroupedPanel>
      </View>

      <BatteryHelpSheet open={batteryOpen} onClose={() => setBatteryOpen(false)} />
      {vehicle ? <VehicleSheet vehicle={vehicle} open={vehicleOpen} onClose={() => setVehicleOpen(false)} /> : null}
    </ScrollView>
  );
}
