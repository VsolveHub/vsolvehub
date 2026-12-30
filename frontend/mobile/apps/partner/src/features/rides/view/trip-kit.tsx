// The live trip's building blocks, shared by the ride and the parcel screens
// (Partner-Captain-Premium-V3.html `live()`): the header with the trip's tag, the map, the step
// title with the fare, Navigate / Call / SOS, the code boxes, the money box, the stars and the
// cancel sheet.
import { isApiRequestError } from "@vsolve/api-client";
import { Button, COLOR_TOKENS, PALETTE, Sheet, Text, cn, formatMoney, useConfirm, useT } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import {
  ArrowLeft,
  Banknote,
  ChevronDown,
  ChevronUp,
  Maximize2,
  Navigation,
  Phone,
  ShieldAlert,
  Star,
  type LucideIcon,
} from "lucide-react-native";
import { useMemo, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Linking, Platform, Pressable, TextInput, View } from "react-native";
import MapView, { Marker, PROVIDER_DEFAULT, PROVIDER_GOOGLE, Polyline } from "react-native-maps";

import { isInAppMapAvailable } from "@/features/work/route";

import mapStyle from "../map-style.json";
import { navigationUrl } from "../model/trip";
import { decodePolyline, routeRegion, type LatLng } from "../polyline";
import { raiseCaptainSos } from "../queries";
import { FailLine, NightPanel, Tag, type Tone } from "./captain-kit";
import { DropMark, PickupMark } from "./places-map";

/** The server's reason a step failed; a wrong code says how many tries are left. */
export function useErrorText() {
  const t = useT();
  return (error: unknown, codeWord: "code" | "pin" = "code"): string => {
    if (isApiRequestError(error) && (error.code === "otp_invalid" || error.code === "pin_invalid")) {
      const left = (error.details as { attempts_left?: number } | null)?.attempts_left;
      return typeof left === "number"
        ? t(codeWord === "pin" ? "rides.trip.wrongPin" : "rides.trip.wrongCode", { count: left })
        : error.message;
    }
    return describeError(error, "mutation").message;
  };
}

export function ErrorLine({ error, codeWord }: { error: unknown; codeWord?: "code" | "pin" }) {
  const errorText = useErrorText();
  if (!error) return null;
  return <FailLine>{errorText(error, codeWord)}</FailLine>;
}

/** The trip's header: back to Home, "Your ride" or "Your parcel", and the trip's tag. */
export function TripHeader({ title, tag, tone = "info" }: { title: string; tag?: string; tone?: Tone }) {
  const t = useT();
  const router = useRouter();
  return (
    <View className="min-h-14 flex-row items-center gap-1 bg-surface px-2 py-1.5">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("rides.trip.backHome")}
        onPress={() => router.replace("/rides")}
        className="h-11 w-11 items-center justify-center rounded-full active:bg-surface-hover"
      >
        <ArrowLeft size={22} color={PALETTE.navy[900]} />
      </Pressable>
      <Text accessibilityRole="header" className="min-w-0 flex-1 text-lg font-extrabold text-text">
        {title}
      </Text>
      {tag ? (
        <View className="max-w-[58%] pr-2">
          <Tag label={tag} tone={tone} />
        </View>
      ) : null}
    </View>
  );
}

type Place = { latitude: string | null; longitude: string | null };

function point(place: Place | null | undefined): LatLng | null {
  if (!place || place.latitude == null || place.longitude == null) return null;
  const latitude = Number(place.latitude);
  const longitude = Number(place.longitude);
  return Number.isFinite(latitude) && Number.isFinite(longitude) ? { latitude, longitude } : null;
}

function MapBody({ pickup, drop, polyline }: { pickup: Place; drop: Place | null; polyline: string }) {
  const route = useMemo(() => decodePolyline(polyline), [polyline]);
  const start = point(pickup);
  const end = point(drop);
  const region = routeRegion([start, end, ...route].filter((p): p is LatLng => p !== null));
  return (
    <MapView
      style={{ flex: 1 }}
      provider={Platform.OS === "android" ? PROVIDER_GOOGLE : PROVIDER_DEFAULT}
      initialRegion={region ?? undefined}
      customMapStyle={mapStyle}
      toolbarEnabled={false}
      showsUserLocation
    >
      {route.length > 1 ? <Polyline coordinates={route} strokeColor={PALETTE.navy[700]} strokeWidth={5} /> : null}
      {start ? (
        <Marker coordinate={start} anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges={false}>
          <PickupMark />
        </Marker>
      ) : null}
      {end ? (
        <Marker coordinate={end} anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges={false}>
          <DropMark />
        </Marker>
      ) : null}
    </MapView>
  );
}

/**
 * The top of the trip: the route on the map with the captain's own dot, and a button that opens it
 * bigger. A build that cannot draw maps (`isInAppMapAvailable`: an Android build without the Maps
 * key) shows the step's icon instead of an empty grey square.
 */
export function LiveMap({
  pickup,
  drop,
  polyline,
  icon: Icon,
  places,
  hideVisual = false,
}: {
  pickup: Place;
  drop: Place | null;
  polyline: string;
  icon: LucideIcon;
  places: ReactNode;
  hideVisual?: boolean;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (!isInAppMapAvailable()) {
    return (
      <View className="flex-1 items-center justify-center bg-info-surface">
        {hideVisual ? null : (
          <View testID="step-visual" className="h-24 w-24 items-center justify-center rounded-full bg-surface shadow-sm">
            <Icon size={42} strokeWidth={1.6} color={PALETTE.navy[700]} />
          </View>
        )}
      </View>
    );
  }
  return (
    <View className="flex-1 bg-surface-sunken">
      <MapBody pickup={pickup} drop={drop} polyline={polyline} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("rides.trip.expandMap")}
        onPress={() => setOpen(true)}
        className="absolute bottom-8 right-3 h-11 w-11 items-center justify-center rounded-full bg-surface shadow-md active:bg-info-surface"
      >
        <Maximize2 size={18} color={PALETTE.navy[700]} />
      </Pressable>
      <Sheet
        open={open}
        onOpenChange={setOpen}
        title={t("rides.trip.map")}
        footer={
          <Button size="lg" block onPress={() => setOpen(false)}>
            {t("common.done")}
          </Button>
        }
      >
        <View className="gap-4">
          <View className="h-72 overflow-hidden rounded-2xl">
            <MapBody pickup={pickup} drop={drop} polyline={polyline} />
          </View>
          {places}
        </View>
      </Sheet>
    </View>
  );
}

/** The step's big title, who it is about, and the fare on the right: the preview's `.titleline`. */
export function TitleLine({ title, subtitle, fare }: { title: string; subtitle?: string; fare?: number }) {
  return (
    <View className="flex-row items-center gap-3">
      <View className="min-w-0 flex-1 gap-1">
        <Text accessibilityRole="header" className="text-2xl font-extrabold tracking-tight text-text">
          {title}
        </Text>
        {subtitle ? <Text className="text-sm text-text-muted">{subtitle}</Text> : null}
      </View>
      {fare !== undefined ? (
        <View className="rounded-xl bg-action-surface px-3 py-2">
          <Text className="text-lg font-extrabold text-text">{formatMoney(fare)}</Text>
        </View>
      ) : null}
    </View>
  );
}

function LinkButton({
  label,
  icon: Icon,
  onPress,
  danger = false,
  disabled = false,
  grow = 1,
}: {
  label: string;
  icon: LucideIcon;
  onPress: () => void;
  danger?: boolean;
  disabled?: boolean;
  grow?: number;
}) {
  const colour = disabled ? PALETTE.warm[500] : danger ? COLOR_TOKENS.dangerText : PALETTE.navy[700];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{ flex: grow }}
      className={cn(
        "min-h-touch-lg flex-row items-center justify-center gap-1.5 rounded-2xl px-2",
        disabled ? "bg-surface-sunken" : danger ? "bg-danger-surface active:opacity-80" : "bg-info-surface active:opacity-80",
      )}
    >
      <Icon size={18} strokeWidth={2.2} color={colour} />
      <Text className={cn("text-sm font-bold", disabled ? "text-warm-500" : danger ? "text-danger-text" : "text-navy-700")}>
        {label}
      </Text>
    </Pressable>
  );
}

/** SOS asks first, and once sent says who to call. */
export function useSos(rideId: string): { ask: () => void; busy: boolean; failure: string | null } {
  const t = useT();
  const confirm = useConfirm();
  const sos = useMutation({
    mutationFn: () => raiseCaptainSos(rideId),
    onSuccess: async (answer) => {
      const callNow = await confirm({
        title: t("rides.trip.sosSent.title"),
        message: t("rides.trip.sosSent.message"),
        confirmLabel: t("rides.trip.sosSent.call", { number: answer.emergency_number }),
        cancelLabel: t("common.done"),
      });
      if (callNow) void Linking.openURL(`tel:${answer.emergency_number}`);
    },
  });
  const ask = async () => {
    const sure = await confirm({
      title: t("rides.trip.sos.title"),
      message: t("rides.trip.sos.message"),
      confirmLabel: t("rides.trip.sos.action"),
      cancelLabel: t("common.cancel"),
      destructive: true,
    });
    if (sure) sos.mutate();
  };
  return {
    ask: () => void ask(),
    busy: sos.isPending,
    failure: sos.isError ? t("rides.trip.sosFailed", { reason: describeError(sos.error, "mutation").message }) : null,
  };
}

/**
 * Navigate, Call and SOS, while the trip is under way (as in the build: not at a parcel's
 * collect step, not once it is done). SOS asks first, and once sent says who to call.
 */
export function TripLinks({
  rideId,
  place,
  call,
}: {
  rideId: string;
  /** Where Navigate goes; none (at the start code) leaves it out. */
  place: { latitude: string; longitude: string } | null;
  call?: { label: string; phone: string } | null;
}) {
  const t = useT();
  const sos = useSos(rideId);
  return (
    <View className="gap-2">
      <View className="flex-row gap-2">
        {place ? (
          <LinkButton
            grow={1.2}
            label={t("rides.trip.navigate")}
            icon={Navigation}
            onPress={() => void Linking.openURL(navigationUrl(place.latitude, place.longitude))}
          />
        ) : null}
        {call ? (
          <LinkButton label={call.label} icon={Phone} onPress={() => void Linking.openURL(`tel:${call.phone}`)} />
        ) : null}
        <LinkButton grow={0.7} danger label={t("rides.trip.sos.short")} icon={ShieldAlert} onPress={sos.ask} />
      </View>
      {sos.failure ? <FailLine>{sos.failure}</FailLine> : null}
    </View>
  );
}

/** Four boxes for a 4-digit code, typed into one hidden field: the preview's `.digits`. */
export function CodeBoxes({
  value,
  onChange,
  label,
  invalid = false,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  invalid?: boolean;
}) {
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const [focused, setFocused] = useState(false);
  return (
    <Pressable onPress={() => input.current?.focus()} className="flex-row justify-center gap-2.5" accessible={false}>
      {[0, 1, 2, 3].map((index) => {
        const at = focused && index === Math.min(3, value.length);
        return (
          <View
            key={index}
            className={cn(
              "h-14 w-14 items-center justify-center rounded-xl border bg-canvas",
              invalid ? "border-danger" : at ? "border-navy-700" : "border-warm-300",
            )}
          >
            <Text className="text-2xl font-extrabold text-text">{value[index] ?? ""}</Text>
          </View>
        );
      })}
      <TextInput
        ref={input}
        value={value}
        onChangeText={(next) => onChange(next.replace(/\D/g, "").slice(0, 4))}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        keyboardType="number-pad"
        maxLength={4}
        accessibilityLabel={label}
        caretHidden
        className="absolute inset-0 opacity-0"
      />
    </Pressable>
  );
}

/** The amount to collect, with the fare's lines under it when the server gives more than one. */
export function MoneyBox({
  total,
  note,
  lines = [],
}: {
  total: number;
  note: string;
  lines?: readonly { code: string; text: string; amount_paise: number }[];
}) {
  const t = useT();
  const [open, setOpen] = useState(true);
  return (
    <View className="gap-2">
      <NightPanel className="gap-1">
        <View className="flex-row items-center justify-between">
          <Text className="text-4xl font-extrabold text-white">{formatMoney(total)}</Text>
          <Banknote size={26} color={PALETTE.signal[300]} />
        </View>
        <Text className="text-sm text-navy-100">{note}</Text>
      </NightPanel>
      {lines.length > 1 ? (
        <View className="gap-1 px-1">
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            onPress={() => setOpen((was) => !was)}
            className="min-h-touch flex-row items-center gap-1"
          >
            <Text className="text-sm font-bold text-navy-700">{t("rides.trip.fareBreakdown")}</Text>
            {open ? <ChevronUp size={16} color={PALETTE.navy[700]} /> : <ChevronDown size={16} color={PALETTE.navy[700]} />}
          </Pressable>
          {open
            ? lines.map((line) => (
                <View key={line.code} className="flex-row justify-between py-0.5">
                  <Text className="text-sm text-text-secondary">{line.text}</Text>
                  <Text className="text-sm font-bold text-text">{formatMoney(line.amount_paise)}</Text>
                </View>
              ))
            : null}
        </View>
      ) : null}
    </View>
  );
}

const STAR_WORDS = ["rides.trip.star.0", "rides.trip.star.1", "rides.trip.star.2", "rides.trip.star.3", "rides.trip.star.4", "rides.trip.star.5"];

/** Five stars to rate the rider, with the word for the choice under them. */
export function StarPicker({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const t = useT();
  return (
    <View className="items-center gap-2 py-1">
      <View className="flex-row justify-center gap-1">
        {[1, 2, 3, 4, 5].map((stars) => {
          const lit = stars <= value;
          return (
            <Pressable
              key={stars}
              accessibilityRole="button"
              accessibilityLabel={t("rides.trip.starButton", { count: stars })}
              accessibilityState={{ selected: stars === value }}
              onPress={() => onChange(stars)}
              className="h-14 w-14 items-center justify-center rounded-full active:bg-action-surface"
            >
              <Star
                size={36}
                strokeWidth={1.5}
                color={lit ? PALETTE.signal[500] : PALETTE.warm[300]}
                fill={lit ? PALETTE.signal[500] : PALETTE.warm[50]}
              />
            </Pressable>
          );
        })}
      </View>
      <Text className="text-base font-extrabold text-text">{t(STAR_WORDS[value] ?? STAR_WORDS[0]!)}</Text>
    </View>
  );
}

/**
 * Cancelling, in two taps: pick the reason, then confirm (owner default, 2026-12-28). Nothing is
 * sent until the second tap.
 */
export function CancelSheet({
  open,
  onClose,
  reasons,
  busy,
  error,
  confirmLabel,
  keepLabel,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  reasons: readonly { code: string; label: string }[];
  busy: boolean;
  error: unknown;
  confirmLabel: string;
  keepLabel: string;
  onConfirm: (reason: string) => void;
}) {
  const t = useT();
  const [reason, setReason] = useState("");
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={t("rides.trip.cancel.title")}
      footer={
        <View className="gap-1">
          <Button size="lg" block variant="danger" disabled={!reason} loading={busy} onPress={() => onConfirm(reason)}>
            {confirmLabel}
          </Button>
          <Button size="lg" block variant="ghost" onPress={onClose}>
            {keepLabel}
          </Button>
        </View>
      }
    >
      <View accessibilityRole="radiogroup" className="gap-2">
        {reasons.map((choice) => {
          const on = reason === choice.code;
          return (
            <Pressable
              key={choice.code}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              onPress={() => setReason(choice.code)}
              className={cn(
                "min-h-[52px] flex-row items-center gap-3 rounded-xl border px-3.5",
                on ? "border-navy-700 bg-info-surface" : "border-line bg-surface",
              )}
            >
              <View
                className={cn(
                  "h-5 w-5 rounded-full",
                  on ? "border-[5px] border-navy-700 bg-surface" : "border border-warm-400",
                )}
              />
              <Text className={cn("text-base", on ? "font-bold text-text" : "text-text")}>{choice.label}</Text>
            </Pressable>
          );
        })}
        <ErrorLine error={error} />
      </View>
    </Sheet>
  );
}

/**
 * A text link under the main action: "Cancel ride" and "Cancel parcel" in red, and the quieter
 * ones ("Collect later", "Take it back") in navy. Two of them side by side share the row.
 */
export function CancelLink({
  label,
  onPress,
  danger = true,
  grow = false,
}: {
  label: string;
  onPress: () => void;
  danger?: boolean;
  grow?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className={cn("min-h-touch items-center justify-center px-2 active:opacity-60", grow && "flex-1")}
    >
      <Text className={cn("text-center text-base font-bold", danger ? "text-danger-text" : "text-navy-700")}>{label}</Text>
    </Pressable>
  );
}

