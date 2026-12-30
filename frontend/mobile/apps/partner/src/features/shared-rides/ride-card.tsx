// D6 and D11's ride cards: the next one large, the others with their car and seats.
import { COLOR_TOKENS, Text, useT } from "@vsolve/mobile-ui";
import { ArrowRight, Armchair } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { LineClamp } from "@/features/rides/view/line-clamp";

import type { DriverRideRow } from "./api";
import { Arrow, Between, Caption, CarPhoto, Panel, Rule, Small, Tag } from "./kit";
import { moment, routeTitle } from "./model";

export const isUnderWay = (ride: Pick<DriverRideRow, "status">) =>
  ride.status === "HEADING" || ride.status === "AT_STOP" || ride.status === "ON_ROAD";

function statusOf(ride: DriverRideRow) {
  if (isUnderWay(ride)) return { label: "owner.v3.live", tone: "good" as const };
  return ride.seats_booked
    ? { label: "owner.v3.confirmed", tone: "good" as const }
    : { label: "owner.text.133", tone: "warn" as const };
}

function Summary({ ride, onPress }: { ride: DriverRideRow; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} className="min-h-touch-lg flex-row items-center gap-2.5 active:opacity-70">
      <CarPhoto url={ride.car_photo_url} />
      <View className="min-w-0 flex-1">
        <LineClamp className="text-base font-extrabold leading-5 tracking-[-0.5px] text-text">{routeTitle(ride.from_town, ride.to_town)}</LineClamp>
        <Small>{moment(ride.departs_at)}</Small>
      </View>
      <Arrow />
    </Pressable>
  );
}

function Booked({ ride }: { ride: DriverRideRow }) {
  const t = useT();
  return (
    <View className="shrink flex-row items-center gap-2">
      <Armchair size={18} strokeWidth={1.85} color={COLOR_TOKENS.text} />
      <Text className="shrink text-sm font-bold text-text">
        {t("owner.v3.booked", { booked: ride.seats_booked, offered: ride.seats_offered })}
      </Text>
    </View>
  );
}

export function NextRideCard({
  ride,
  onOpen,
  onStart,
}: {
  ride: DriverRideRow;
  onOpen: () => void;
  /** To the trip itself: under way, or near enough to set off. */
  onStart: () => void;
}) {
  const t = useT();
  const status = statusOf(ride);
  const live = isUnderWay(ride);
  const ready = !live && ride.can_start && ride.seats_booked > 0;
  const label = t(live ? "owner.v3.resume" : ready ? "owner.text.140" : "owner.text.118");
  return (
    <Panel className="gap-2.5 px-4 pb-2 pt-3.5">
      <Between>
        <Caption>{t(live ? "owner.v3.nowDriving" : "owner.text.42")}</Caption>
        <Tag tone={status.tone} label={t(status.label)} />
      </Between>
      <Summary ride={ride} onPress={onOpen} />
      <Rule />
      <Between className="flex-wrap">
        <Booked ride={ride} />
        <Pressable
          accessibilityRole="button"
          onPress={live || ready ? onStart : onOpen}
          className="min-h-touch flex-row items-center gap-1.5 active:opacity-70"
        >
          <Text className="text-sm font-bold text-text-link">{label}</Text>
          <ArrowRight size={18} strokeWidth={1.85} color={COLOR_TOKENS.textLink} />
        </Pressable>
      </Between>
    </Panel>
  );
}

export function RideCard({ ride, onPress }: { ride: DriverRideRow; onPress: () => void }) {
  const t = useT();
  const status = statusOf(ride);
  return (
    <Panel className="gap-2.5 px-4 pb-2 pt-3.5">
      <Summary ride={ride} onPress={onPress} />
      <Rule />
      <Between className="min-h-touch flex-wrap">
        <Booked ride={ride} />
        <Tag tone={status.tone} label={t(status.label)} />
      </Between>
    </Panel>
  );
}
