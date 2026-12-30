import { Text, formatMoney } from "@vsolve/mobile-ui";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { Pressable, View } from "react-native";

import { ART_RATIO, VEHICLE_ART } from "@/features/rides/art";
import { LineClamp } from "@/features/rides/line-clamp";
import type { RideHistoryRow } from "@/features/rides/queries";
import { rideStatus } from "@/features/rides/ride-status";

import { Arrow, CarPhoto, Tag } from "./kit";
import { dayOf, dayText, moment, routeTitle, rowStatus, townOf, type SharedBookingRow } from "./model";
import { bookingPath, privateDetailsPath, privateTripPath } from "./routes";

function Card({ label, onPress, children }: { label: string; onPress: () => void; children: React.ReactNode }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={label}
      onPress={onPress}
      className="gap-3 rounded-[20px] border border-line bg-surface p-3.5 active:opacity-80"
    >
      {children}
    </Pressable>
  );
}

export function SharedTripCard({ row }: { row: SharedBookingRow }) {
  const router = useRouter();
  const status = rowStatus(row);
  // A confirmed seat needs no label: only what is waiting, moving or over does.
  const settled = row.status === "BOOKED" && row.ride_status === "OPEN" && !row.has_change;
  const over = !["REQUESTED", "TO_PAY", "BOOKED", "ON_BOARD"].includes(row.status);
  const open = () => router.push(bookingPath(row.id) as never);
  return (
    <Card label="Opens this booking" onPress={open}>
      <View className="flex-row items-center gap-3">
        <CarPhoto url={row.car_photo_url} width={84} height={62} />
        <View className="min-w-0 flex-1">
          <Text className="text-base font-bold text-text">{routeTitle(row.from_town, row.to_town)}</Text>
          <Text className="mt-0.5 text-xs text-text-secondary">
            {["Shared", moment(row.pickup_at), over && row.paid_paise ? formatMoney(row.paid_paise) : ""].filter(Boolean).join(" · ")}
          </Text>
        </View>
        <Arrow />
      </View>
      {settled ? null : <Tag tone={status.tone} label={status.label} />}
    </Card>
  );
}

export function PrivateTripCard({ row, past = false }: { row: RideHistoryRow; past?: boolean }) {
  const router = useRouter();
  const at = row.pickup_at ?? row.completed_at ?? row.created_at;
  const status = rideStatus(row);
  const amount = row.final_fare_paise ?? row.fare_paise;
  return (
    <Card
      label="Opens this trip"
      onPress={() => router.push((past ? privateDetailsPath(row.id) : privateTripPath(row.id)) as never)}
    >
      <View className="flex-row items-center gap-3">
        <View className="h-[62px] w-[84px] items-center justify-center rounded-[16px] bg-info-surface">
          <Image
            source={VEHICLE_ART[row.vehicle_type]}
            accessible={false}
            contentFit="contain"
            style={{ width: 66, aspectRatio: ART_RATIO }}
          />
        </View>
        <View className="min-w-0 flex-1">
          <LineClamp className="text-base font-bold text-text">
            {routeTitle(townOf(row.pickup_address), townOf(row.drop_address))}
          </LineClamp>
          <Text className="mt-0.5 text-xs text-text-secondary">
            {past ? `Private · ${dayText(dayOf(at))} · ${formatMoney(amount)}` : `Private · ${moment(at)}`}
          </Text>
        </View>
        <Arrow />
      </View>
      {row.state === "BOOKED" ? null : <Tag tone={past ? "plain" : "good"} label={status.label} />}
    </Card>
  );
}
