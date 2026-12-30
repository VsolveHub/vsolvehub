// Ported from frontend/apps/customer/features/self-drive/vehicle-sheets.tsx
import { Text } from "@vsolve/mobile-ui";
import {
  areaName,
  cancelPoints,
  hostLine,
  termRows,
  type PublicVehicle,
  type TermTopic,
} from "@vsolve/query/self-drive";
import { ratingLine } from "@vsolve/query/vehicle-after";
import {
  BadgeCheck,
  CalendarCheck,
  CalendarX,
  Clock,
  Fuel,
  IdCard,
  KeyRound,
  MapPin,
  ReceiptText,
  Route,
  ShieldCheck,
  Star,
  Wallet,
  type LucideIcon,
} from "lucide-react-native";
import { View } from "react-native";

import { MainButton, BottomSheet as Sheet } from "@/features/pickup-drop";

import { Row } from "./kit";

const TERM_ICONS: Record<TermTopic, LucideIcon> = {
  distance: Route,
  fuel: Fuel,
  late: Clock,
  cancel: CalendarX,
  deposit: Wallet,
  driver: IdCard,
  insurance: ShieldCheck,
  fines: ReceiptText,
};

/** The partner's average, and how many gave each number of stars. */
function Breakdown({ score }: { score: PublicVehicle["partner_ratings"] }) {
  return (
    <View
      accessible
      accessibilityLabel={`Partner rating ${ratingLine(score.average, score.count)}`}
      className="flex-row items-center gap-4"
    >
      <View className="items-center">
        <Text className="text-3xl font-extrabold text-text">{score.average?.toFixed(1)}</Text>
        <Text className="text-xs text-text-secondary">{`${score.count} ${score.count === 1 ? "review" : "reviews"}`}</Text>
      </View>
      <View className="min-w-0 flex-1 gap-1">
        {(score.stars ?? []).map((count, at) => (
          <View key={5 - at} className="flex-row items-center gap-2">
            <Text className="w-3 text-xs text-text-secondary">{5 - at}</Text>
            <View className="h-1.5 flex-1 overflow-hidden rounded-full bg-line">
              <View className="h-full rounded-full bg-action" style={{ width: `${Math.round((count / score.count) * 100)}%` }} />
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

/** C17. */
export function HostSheet({ open, vehicle, onClose }: { open: boolean; vehicle: PublicVehicle; onClose: () => void }) {
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()} title="Partner profile">
      <View className="gap-4 pb-3">
        <View>
          <Text className="text-xl font-bold text-text">{vehicle.host.name}</Text>
          {vehicle.host.owner_name ? (
            <Text className="mt-0.5 text-sm font-medium text-text-secondary">{`${vehicle.host.owner_name} · ${areaName(vehicle)}`}</Text>
          ) : null}
          <Text className="mt-0.5 text-sm text-text-secondary">{hostLine(vehicle.host)}</Text>
        </View>
        <Row icon={BadgeCheck} title="Verified partner" detail="V Solve Hub checked this vehicle’s papers." />
        {vehicle.host.rentals_count > 0 ? (
          <Row icon={KeyRound} title={`${vehicle.host.rentals_count} ${vehicle.host.rentals_count === 1 ? "rental" : "rentals"}`} detail="Finished on V Solve Hub" />
        ) : null}
        <Row icon={Clock} title="Open hours" detail={vehicle.hours.summary || "Not set yet"} />
        <Row icon={MapPin} title={areaName(vehicle)} detail="Exact address after payment" />
        {vehicle.partner_ratings.count > 0 ? (
          <Breakdown score={vehicle.partner_ratings} />
        ) : (
          <Row icon={Star} title="No reviews yet" detail="Reviews appear here after the first rentals." />
        )}
        <Reviews reviews={vehicle.reviews} />
      </View>
    </Sheet>
  );
}

export function Reviews({ reviews }: { reviews: PublicVehicle["reviews"] }) {
  return reviews.map((review) => (
    <View key={review.id} className="gap-1 border-t border-line pt-3">
      <Text className="text-sm font-bold text-text">{`${review.name} · ${review.score} of 5`}</Text>
      {review.comment ? <Text className="text-sm text-text-secondary">{review.comment}</Text> : null}
      {review.reply ? <Text className="text-sm text-text-secondary">{`Partner replied: ${review.reply}`}</Text> : null}
    </View>
  ));
}

/** What the customer gets back, opened from the cancellation line. */
export function CancelSheet({
  open,
  vehicle,
  depositPaise = vehicle.deposit_paise,
  onClose,
}: {
  open: boolean;
  vehicle: PublicVehicle;
  /** A booking's own deposit, which the partner may have changed on the vehicle since. */
  depositPaise?: number;
  onClose: () => void;
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title="Cancellation"
      footer={<MainButton onPress={onClose}>Got it</MainButton>}
    >
      <View className="gap-4 pb-3">
        {cancelPoints(vehicle.terms, depositPaise > 0).map((point) => (
          <Row
            key={point.when}
            icon={point.when === "before" ? CalendarCheck : KeyRound}
            title={point.title}
            detail={point.text}
          />
        ))}
      </View>
    </Sheet>
  );
}

/** C18. */
export function TermsSheet({ open, vehicle, onClose }: { open: boolean; vehicle: PublicVehicle; onClose: () => void }) {
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title="Rental terms"
      footer={
        <MainButton onPress={onClose}>
          Understood
        </MainButton>
      }
    >
      <View className="gap-4 pb-3">
        {termRows(vehicle).map((row) => (
          <Row key={row.topic} icon={TERM_ICONS[row.topic]} title={row.title} detail={row.text} />
        ))}
      </View>
    </Sheet>
  );
}
