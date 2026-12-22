// The Rides and Parcel tabs of the Pick up & Drop home, as the preview draws them
// (docs/rides-v3/DECISIONS.md V1, V5, V6). It only gathers where and when: the next screens price
// and book with the server, exactly as before.
import type { Schemas } from "@vsolve/api-client";
import { COLOR_TOKENS, PALETTE, Sheet, Text, formatMoney } from "@vsolve/mobile-ui";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { ArrowRight, CalendarDays, ChevronDown, ChevronRight, Clock, LocateFixed, MapPin, Mic, Search } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { PARCEL_ART, PLAN_AHEAD_ART, VEHICLE_ART, ART_RATIO } from "../art";
import { LaterSheet } from "../LaterSheet";
import { whenLabel } from "../later";
import { guidelineLimits } from "../parcel/model";
import type { ParcelMode } from "../parcel/model";
import { useRecentPlaces } from "../queries";
import { VEHICLES } from "../vehicles";
import { laterLimits, parcelTiles, rideTiles } from "./quick-book";

export interface HomePlace {
  latitude: number;
  longitude: number;
  label: string;
}

type Availability = Schemas["Availability"];

interface Props {
  kind: "RIDE" | "PARCEL";
  pickup: HomePlace | null;
  locating: boolean;
  availability: Availability | undefined;
  pickupAt: Date | null;
  onPickupAt: (value: Date | null) => void;
  mode: ParcelMode;
  onMode: (mode: ParcelMode) => void;
  /** The rider's trip still going, to resume. */
  openRideId: string | null;
  openRideIsParcel: boolean;
}

/** "Forum Mall, Koramangala" -> a bold name and the rest. */
function splitLabel(label: string): { title: string; subtitle: string } {
  const [title, ...rest] = label.split(",");
  return { title: (title ?? label).trim(), subtitle: rest.join(",").trim() };
}

function pickupParams(pickup: HomePlace | null): Record<string, string> {
  return pickup
    ? { pickupLat: String(pickup.latitude), pickupLng: String(pickup.longitude), pickupLabel: pickup.label }
    : {};
}

export function QuickBook({
  kind,
  pickup,
  locating,
  availability,
  pickupAt,
  onPickupAt,
  mode,
  onMode,
  openRideId,
  openRideIsParcel,
}: Props) {
  const router = useRouter();
  const parcel = kind === "PARCEL";
  const [whenOpen, setWhenOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const recent = useRecentPlaces(true);
  const limits = parcel ? null : laterLimits(availability);
  const time = limits ? pickupAt : null;
  const later = time ? { pickupAt: time.toISOString() } : {};
  const tiles = parcel ? parcelTiles(availability) : rideTiles(availability);
  // Two recent drops, but not the place the rider is standing at.
  const recents = (recent.data?.results ?? [])
    .filter((place) => !pickup || place.label !== pickup.label)
    .slice(0, 2);

  function search(focus: "pickup" | "drop", extra: Record<string, string> = {}) {
    const params = { focus, ...pickupParams(pickup), ...extra };
    if (parcel) router.push({ pathname: "/rides/parcel", params: { ...params, mode } } as never);
    else router.push({ pathname: "/rides", params: { ...params, ...later } } as never);
  }

  function goTo(drop: { label: string; latitude: string; longitude: string }) {
    if (!pickup) {
      search("pickup");
      return;
    }
    const params = { ...pickupParams(pickup), dropLat: drop.latitude, dropLng: drop.longitude, dropLabel: drop.label };
    if (parcel) router.push({ pathname: "/rides/parcel/choose", params: { ...params, mode } } as never);
    else router.push({ pathname: "/rides/choose-ride", params: { ...params, ...later } } as never);
  }

  const pickupText = pickup?.label ?? (locating ? "Finding your location…" : "Choose pickup");

  return (
    <View className="gap-3 px-4 pb-4">
      {openRideId ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push(`/rides/ride/${openRideId}` as never)}
          className="mt-2 min-h-touch flex-row items-center gap-2 rounded-2xl bg-success-surface px-4 active:opacity-80"
        >
          <LocateFixed size={18} color={COLOR_TOKENS.successText} />
          <Text className="flex-1 text-sm font-bold text-success-text">
            {`Resume your ${openRideIsParcel ? "delivery" : "ride"}`}
          </Text>
          <ChevronRight size={18} color={COLOR_TOKENS.successText} />
        </Pressable>
      ) : null}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Pickup, ${pickupText}. Change pickup`}
        onPress={() => search("pickup")}
        className="min-h-touch flex-row items-center gap-2 active:opacity-80"
      >
        <MapPin size={20} color={COLOR_TOKENS.action} fill={COLOR_TOKENS.action} />
        <Text className="flex-1 text-base font-bold text-text">{pickupText}</Text>
        <ChevronDown size={18} color={COLOR_TOKENS.text} />
      </Pressable>

      {parcel ? (
        <View accessibilityRole="radiogroup" className="flex-row rounded-2xl bg-surface-sunken p-1">
          {(["SEND", "RECEIVE"] as const).map((value) => {
            const chosen = mode === value;
            return (
              <Pressable
                key={value}
                accessibilityRole="radio"
                accessibilityState={{ checked: chosen }}
                onPress={() => onMode(value)}
                className={`min-h-touch flex-1 items-center justify-center rounded-xl ${chosen ? "bg-surface shadow-sm" : ""}`}
              >
                <Text className={`text-sm font-bold ${chosen ? "text-text" : "text-text-secondary"}`}>
                  {value === "SEND" ? "I'm sending" : "I'm receiving"}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      <View className="flex-row items-center gap-1 rounded-3xl border border-line bg-surface py-2 pl-4 pr-2 shadow-md">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={parcel ? "Where should it go?" : "Where to?"}
          onPress={() => search("drop")}
          className="min-h-touch flex-1 flex-row items-center gap-3 active:opacity-80"
        >
          <Search size={22} color={COLOR_TOKENS.text} />
          <Text className="flex-1 text-xl font-extrabold text-text">{parcel ? "Where should it go?" : "Where to?"}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Voice search"
          onPress={() => search("drop", { voice: "1" })}
          className="min-h-touch min-w-touch items-center justify-center rounded-full active:bg-surface-hover"
        >
          <Mic size={20} color={COLOR_TOKENS.text} />
        </Pressable>
        {limits ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={time ? "Change pickup time" : "Book for later"}
            onPress={() => setWhenOpen(true)}
            className="min-h-touch flex-row items-center gap-1.5 rounded-2xl bg-surface-sunken px-3 active:opacity-80"
          >
            <CalendarDays size={16} color={COLOR_TOKENS.text} />
            <Text className="text-sm font-bold text-text">{time ? "Edit" : "Later"}</Text>
          </Pressable>
        ) : null}
      </View>

      {time ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Pickup ${whenLabel(time)}. Change`}
          onPress={() => setWhenOpen(true)}
          className="min-h-touch flex-row items-center gap-2 rounded-xl bg-signal-50 px-3 active:opacity-80"
        >
          <Clock size={16} color={COLOR_TOKENS.warningText} />
          <Text className="flex-1 text-sm font-bold text-warning-text">{whenLabel(time)}</Text>
          <ChevronRight size={16} color={COLOR_TOKENS.warningText} />
        </Pressable>
      ) : null}

      {recents.length > 0 ? (
        <View>
          {recents.map((place, index) => {
            const { title, subtitle } = splitLabel(place.label);
            return (
              <Pressable
                key={`${place.latitude},${place.longitude},${index}`}
                accessibilityRole="button"
                accessibilityLabel={place.label}
                onPress={() => goTo(place)}
                className={`min-h-touch flex-row items-center gap-3 py-3 active:bg-surface-hover ${index > 0 ? "border-t border-line" : ""}`}
              >
                <View className="h-9 w-9 items-center justify-center rounded-full bg-surface-sunken">
                  <Clock size={18} color={COLOR_TOKENS.textMuted} />
                </View>
                <View className="flex-1">
                  <Text className="text-base font-bold text-text">{title}</Text>
                  {subtitle ? <Text className="text-sm text-text-muted">{subtitle}</Text> : null}
                </View>
                <ChevronRight size={18} color={COLOR_TOKENS.textMuted} />
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {tiles.length > 0 ? (
        <View className="gap-3 pt-2">
          <Text className="text-xl font-extrabold text-text">{parcel ? "Send by" : "Choose your ride"}</Text>
          <View className="flex-row gap-2">
            {tiles.map((tile) => (
              <Pressable
                key={tile.type}
                accessibilityRole="button"
                accessibilityLabel={tile.limit ? `${VEHICLES[tile.type].name}, ${tile.limit}` : VEHICLES[tile.type].name}
                onPress={() => search("drop", { vehicle: tile.type })}
                className="flex-1 overflow-hidden rounded-2xl border border-signal-100 active:opacity-80"
              >
                <LinearGradient
                  colors={[PALETTE.signal[50], PALETTE.warm[100]]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={{ alignItems: "center", paddingTop: 6, paddingBottom: 10 }}
                >
                  <Image source={VEHICLE_ART[tile.type]} contentFit="contain" style={{ width: "80%", aspectRatio: ART_RATIO }} />
                  <Text className="text-base font-bold text-text">{VEHICLES[tile.type].name}</Text>
                  {tile.limit ? <Text className="text-xs font-bold text-text-muted">{tile.limit}</Text> : null}
                </LinearGradient>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      {parcel ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Sending a parcel? View package guidelines"
          onPress={() => setGuideOpen(true)}
          className="mt-2 overflow-hidden rounded-2xl active:opacity-90"
        >
          <LinearGradient
            colors={[PALETTE.signal[100], PALETTE.signal[50]]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={{ flexDirection: "row", alignItems: "center", padding: 16, gap: 8 }}
          >
            <View className="flex-1 gap-1">
              <Text className="text-lg font-extrabold text-text">Sending a parcel?</Text>
              <View className="flex-row items-center gap-1">
                <Text className="text-sm text-text-secondary">View package guidelines</Text>
                <ArrowRight size={16} color={COLOR_TOKENS.action} />
              </View>
            </View>
            <Image source={PARCEL_ART} contentFit="contain" style={{ width: "28%", aspectRatio: 307 / 260 }} />
          </LinearGradient>
        </Pressable>
      ) : limits ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Plan ahead. Schedule a ride"
          onPress={() => setWhenOpen(true)}
          className="mt-2 min-h-24 justify-center overflow-hidden rounded-2xl bg-signal-100 active:opacity-90"
        >
          <Image
            source={PLAN_AHEAD_ART}
            contentFit="cover"
            contentPosition="right"
            style={{ position: "absolute", top: 0, bottom: 0, right: 0, width: "100%" }}
          />
          <LinearGradient
            colors={[PALETTE.signal[100], `${PALETTE.signal[100]}00`]}
            start={{ x: 0.15, y: 0 }}
            end={{ x: 0.6, y: 0 }}
            style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0 }}
          />
          <View className="gap-1.5 px-4 py-4">
            <Text className="text-xl font-extrabold text-text">Plan ahead</Text>
            <View className="flex-row items-center gap-1 self-start rounded-full bg-surface px-3 py-1.5">
              <Text className="text-xs font-bold text-text">Schedule a ride</Text>
              <ArrowRight size={14} color={COLOR_TOKENS.text} />
            </View>
          </View>
        </Pressable>
      ) : null}

      {limits ? (
        <LaterSheet open={whenOpen} onOpenChange={setWhenOpen} limits={limits} value={time} onChange={onPickupAt} />
      ) : null}

      <Sheet open={guideOpen} onOpenChange={setGuideOpen} title="Package guidelines">
        {availability && availability.parcel.length > 0 ? (
          <View className="gap-2 py-2">
            {guidelineLimits(availability.parcel, (type) => VEHICLES[type as keyof typeof VEHICLES]?.name ?? type).map((line) => (
              <Text key={line} className="text-base text-text">
                {line}
              </Text>
            ))}
            <Text className="text-base text-text">{`${formatMoney(availability.parcel_rules.value_cap_paise)} or less in value`}</Text>
            <Text className="text-base text-text">Securely sealed and ready for pickup</Text>
            <Text className="pt-2 text-base font-bold text-text">Prohibited items</Text>
            {availability.parcel_rules.prohibited_items.map((item) => (
              <Text key={item} className="text-base text-text">
                {`• ${item}`}
              </Text>
            ))}
          </View>
        ) : (
          <Text className="py-2 text-base text-text-muted">
            The guidelines depend on where it is picked up. Choose your pickup to see them.
          </Text>
        )}
      </Sheet>
    </View>
  );
}
