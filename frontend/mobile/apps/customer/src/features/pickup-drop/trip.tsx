import { COLOR_TOKENS, PALETTE, Text, cn, useCompactLayout } from "@vsolve/mobile-ui";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { CarFront, Star } from "lucide-react-native";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { Tag } from "./states";
import { pickup } from "./styles";
import { Panel } from "./surfaces";

/** One fact: its name, and its value on the right. The last line of a price is `strong`. */
export function Line({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <View className={cn("flex-row items-baseline justify-between gap-4", strong && "border-t border-line pt-3")}>
      <Text className={cn("min-w-0 flex-1", strong ? "text-base font-bold text-text" : pickup.secondary)}>{label}</Text>
      <Text
        className={cn(
          "max-w-[60%] shrink text-right tabular-nums text-text",
          strong ? "text-lg font-extrabold" : "text-sm font-semibold",
        )}
      >
        {value}
      </Text>
    </View>
  );
}

export function Avatar({ name, photoUrl, size = 46 }: { name: string; photoUrl: string | null; size?: number }) {
  if (photoUrl) {
    return (
      <Image
        source={{ uri: photoUrl }}
        accessible={false}
        contentFit="cover"
        style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: COLOR_TOKENS.infoSurface }}
      />
    );
  }
  const letters = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2 }} className="shrink-0 items-center justify-center bg-info-surface">
      <Text className="text-base font-extrabold text-text-link">{letters}</Text>
    </View>
  );
}

/** "★ 4.9", or nothing for somebody nobody has rated: a rating is never made up. */
export function Rating({ value }: { value: number | null }) {
  if (value === null) return <Tag tone="plain" label="New" />;
  return (
    <View accessible accessibilityLabel={`Rated ${value.toFixed(1)} out of 5`} className="shrink-0 flex-row items-center gap-1">
      <Star size={16} color={COLOR_TOKENS.action} fill={COLOR_TOKENS.action} />
      <Text className="text-sm font-bold tabular-nums text-text">{value.toFixed(1)}</Text>
    </View>
  );
}

export function CarPhoto({ url, width = 72, height = 52 }: { url: string | null; width?: number | "100%"; height?: number }) {
  if (url) {
    return (
      <Image source={{ uri: url }} accessible={false} contentFit="cover" style={{ width, height, borderRadius: pickup.tileRadius }} />
    );
  }
  return (
    <View style={{ width, height }} className={cn("shrink-0 items-center justify-center bg-info-surface", pickup.tile)}>
      <CarFront size={26} strokeWidth={1.85} color={COLOR_TOKENS.textLink} />
    </View>
  );
}

export function Plate({ number }: { number: string }) {
  return (
    <View
      accessible
      accessibilityLabel={`Number plate ${number.split("").join(" ")}`}
      className="max-w-full shrink rounded-lg border border-warning-line bg-warning-surface px-2.5 py-1"
    >
      <Text className="text-sm font-extrabold tracking-wider text-text">{number}</Text>
    </View>
  );
}

/** The mark of a stop on a route: where it starts, passes and ends. `navy` is Outstation's start. */
export function Node({ kind, navy = false }: { kind: "start" | "mid" | "end"; navy?: boolean }) {
  return (
    <View
      className={cn(
        "size-3.5 shrink-0 items-center justify-center border-2 bg-surface",
        kind === "end" ? "rounded border-action" : "rounded-full",
        kind === "start" && (navy ? "border-navy-700" : "border-success"),
        kind === "mid" && "border-warm-400",
      )}
    >
      <View className={cn("size-1 rounded-full", { start: navy ? "bg-navy-700" : "bg-success", mid: "bg-warm-400", end: "bg-action" }[kind])} />
    </View>
  );
}

export interface PathStop {
  key: string;
  title: string;
  detail?: string;
  time?: string;
  /** Already passed on this trip. */
  passed?: boolean;
}

/** A route, top to bottom, its marks joined by a dashed line. */
export function Path({ stops, compact = false, navy = false }: { stops: readonly PathStop[]; compact?: boolean; navy?: boolean }) {
  const last = stops.length - 1;
  const narrow = useCompactLayout();
  return (
    <View>
      {stops.map((stop, at) => (
        <View key={stop.key} className="flex-row gap-3">
          <View className="w-3.5 items-center">
            <View className="pt-1">
              <Node navy={navy} kind={at === 0 ? "start" : at === last ? "end" : "mid"} />
            </View>
            {at < last ? <View className="my-1 flex-1 border-l border-dashed border-warm-400" /> : null}
          </View>
          <View className={cn("min-w-0 flex-1 items-start", narrow ? "gap-1" : "flex-row gap-3", at < last && (compact ? "pb-2.5" : "pb-4"))}>
            <View className={narrow ? "w-full" : "min-w-0 flex-1"}>
              <Text className={cn("text-base font-bold", stop.passed ? "text-text-muted" : "text-text")}>{stop.title}</Text>
              {stop.detail ? <Text className="text-xs text-text-secondary">{stop.detail}</Text> : null}
            </View>
            {stop.time ? (
              <Text className="max-w-full pt-0.5 text-sm font-bold tabular-nums text-text">{stop.time}</Text>
            ) : null}
          </View>
        </View>
      ))}
    </View>
  );
}


export function DriverCard({ children, contacts }: { children: ReactNode; contacts?: ReactNode }) {
  return (
    <Panel padding="sm">
      {children}
      {contacts ? <View className="flex-row flex-wrap items-center gap-2">{contacts}</View> : null}
    </Panel>
  );
}

export function VehicleOption({
  label, selected, onPress, disabled, image, title, detail, fare,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
  image: ReactNode;
  title: string;
  detail?: ReactNode;
  fare?: string;
}) {
  const stack = useCompactLayout();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      className={cn(
        pickup.touch, pickup.tile, "flex-row items-center gap-3 border p-3",
        selected ? pickup.selectedCard : pickup.idleCard, disabled && "opacity-50",
      )}
    >
      {image}
      <View className="min-w-0 flex-1 gap-1">
        <Text className="text-base font-bold text-text">{title}</Text>
        {typeof detail === "string" ? <Text className={pickup.secondary}>{detail}</Text> : detail}
        {stack && fare ? <Text className="text-base font-extrabold tabular-nums text-text">{fare}</Text> : null}
      </View>
      {!stack && fare ? <Text className="max-w-[40%] shrink text-right text-base font-extrabold tabular-nums text-text">{fare}</Text> : null}
    </Pressable>
  );
}

export function DarkPanel({ children, delivery = false }: { children: ReactNode; delivery?: boolean }) {
  return (
    <LinearGradient
      colors={delivery ? [PALETTE.navy[600], PALETTE.navy[800]] : [PALETTE.navy[800], PALETTE.navy[900]]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{ borderRadius: pickup.cardRadius, paddingHorizontal: 16, paddingVertical: 14 }}
    >
      {children}
    </LinearGradient>
  );
}

export function CodePanel({
  title, detail, code, icon, delivery, children, accessibilityLabel,
}: {
  title: string;
  detail: string;
  code: string;
  icon?: ReactNode;
  delivery?: boolean;
  accessibilityLabel?: string;
  children?: ReactNode;
}) {
  const stack = useCompactLayout();
  return (
    <DarkPanel delivery={delivery}>
      <View
        accessible
        accessibilityLabel={accessibilityLabel ?? `${title} ${code.split("").join(" ")}. ${detail}`}
        className={stack ? "gap-2" : "flex-row items-center gap-3"}
      >
        <View className={cn("flex-row items-center gap-3", !stack && "min-w-0 flex-1")}>
          {icon}
          <View className="min-w-0 flex-1">
            <Text className="text-base font-bold text-text-inverse">{title}</Text>
            <Text className="text-xs text-text-inverse">{detail}</Text>
          </View>
        </View>
        <Text className="text-3xl font-extrabold text-text-inverse" style={{ letterSpacing: 4, fontVariant: ["tabular-nums"] }}>
          {code}
        </Text>
      </View>
      {children}
    </DarkPanel>
  );
}
