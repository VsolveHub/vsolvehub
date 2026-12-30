// Ported from frontend/apps/customer/features/self-drive/rental-parts.tsx
import { Text, cn } from "@vsolve/mobile-ui";
import { rupees, vehicleSpecs, type VehicleCard } from "@vsolve/query/self-drive";
import type { PriceRow, RentalIcon, RentalTone } from "@vsolve/query/vehicle-booking";
import { keepTogether } from "@vsolve/query/vehicle-booking";
import { Image } from "expo-image";
import {
  Banknote,
  CarFront,
  Check,
  CircleAlert,
  Clock3,
  CreditCard,
  KeyRound,
  RotateCcw,
  Truck,
  type LucideIcon,
} from "lucide-react-native";
import { View } from "react-native";

import { resolveImageUrl } from "@/features/catalog/category-artwork";

import { IconDisk, Line, Result, pickup } from "@/features/pickup-drop";

export { Line as FactRow, Tag } from "@/features/pickup-drop";

/** What the booking screens share: the vehicle, where the rental stands, and what it costs. */

export const RENTAL_ICONS: Record<RentalIcon, LucideIcon> = {
  clock: Clock3,
  money: Banknote,
  truck: Truck,
  alert: CircleAlert,
  check: Check,
  card: CreditCard,
  refund: RotateCcw,
  key: KeyRound,
};

/** The large answer at the top of a page. */
export function Outcome({
  icon,
  tone,
  title,
  detail,
}: {
  icon: RentalIcon;
  tone: RentalTone;
  title: string;
  detail: string;
}) {
  return <Result icon={RENTAL_ICONS[icon]} tone={tone} title={title} detail={detail} />;
}

export function VehicleLine({
  title,
  coverUrl,
  specs,
  period,
}: {
  title: string;
  coverUrl: string;
  specs?: Pick<VehicleCard, "gearbox" | "fuel" | "seats" | "engine_cc">;
  period?: string;
}) {
  const cover = resolveImageUrl(coverUrl);
  return (
    <View className="flex-row items-center gap-3">
      {cover ? (
        <Image
          source={{ uri: cover }}
          accessible={false}
          contentFit="cover"
          style={{ width: 96, height: 64, borderRadius: pickup.tileRadius }}
        />
      ) : (
        <IconDisk icon={CarFront} />
      )}
      <View className="min-w-0 flex-1">
        <Text className="text-lg font-bold text-text">{title}</Text>
        {specs ? <Text className="text-sm text-text-secondary">{vehicleSpecs(specs)}</Text> : null}
        {period ? <Text className="mt-0.5 text-sm font-medium text-text-secondary">{keepTogether(period)}</Text> : null}
      </View>
    </View>
  );
}

export type StepState = "done" | "now" | "next";

/** Where something stands, step by step: Cancelled → Refund started → Credited. */
export function Progress({ steps }: { steps: readonly { label: string; step: StepState }[] }) {
  return (
    <View className="flex-row justify-between gap-2">
      {steps.map(({ label, step }) => (
        <View
          key={label}
          accessible
          accessibilityLabel={`${label}${step === "next" ? ", not yet" : step === "now" ? ", in progress" : ", done"}`}
          className="flex-1 items-center gap-2"
        >
          <View
            className={cn(
              "size-3.5 rounded-full border-2",
              step === "next" ? "border-line-strong bg-surface" : "border-success-text bg-success-text",
            )}
          />
          <Text
            className={cn("text-center text-xs font-semibold", step === "next" ? "text-text-secondary" : "text-text")}
          >
            {label}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** The steps of a list, with the first `done` ticked and the one after them under way. */
export const stepsAt = (labels: readonly string[], done: number) =>
  labels.map((label, at) => ({
    label,
    step: (at < done ? "done" : at === done ? "now" : "next") as StepState,
  }));

export function PriceList({ rows, total }: { rows: readonly PriceRow[]; total?: PriceRow }) {
  return (
    <View className="gap-3">
      {rows.map((row) => (
        <Line key={row.label} label={row.label} value={rupees(row.paise)} />
      ))}
      {total ? <Line label={total.label} value={rupees(total.paise)} strong /> : null}
    </View>
  );
}
