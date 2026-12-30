// C8 and C9: one ride, and the person driving it.
import { Button, Text, formatMoney } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { CigaretteOff, Cigarette, PawPrint, Users, Zap, Clock3, ShieldCheck } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { CustomerLoginSheet } from "@/features/session/customer-login-sheet";
import { pickup, MainButton } from "@/features/pickup-drop";

import { useDriverProfile, useSharedRide, useSignedIn } from "./api";
import {
  Avatar,
  Between,
  CarPhoto,
  CarRow,
  Counter,
  Heading,
  Line,
  Note,
  Page,
  PageState,
  Panel,
  Path,
  PersonRow,
  Rating,
  Rule,
  Small,
  Tag,
  Title,
  type PathStop,
} from "./kit";
import {
  awayFromYou,
  clock,
  comfortText,
  dayOf,
  dayText,
  routeTitle,
  seatsText,
  type SharedStop,
} from "./model";
import { bookingPath, driverPath, passengersPath, ridePath, FIND_PATH } from "./routes";
import { useOutstation } from "./store";

interface Section {
  rideId: string;
  from: string;
  to: string;
}

/** The stops of a ride as a path, with their times and what each is for. */
export function pathOf(stops: readonly SharedStop[]): PathStop[] {
  return stops.map((stop, at) => ({
    key: stop.id,
    title: stop.town,
    detail: [
      stop.meeting_point,
      at > 0 && at < stops.length - 1 && stop.use !== "BOTH" ? (stop.use === "PICKUP" ? "Pickup only" : "Drop-off only") : "",
    ]
      .filter(Boolean)
      .join(" · "),
    time: clock(stop.planned_at),
    passed: stop.left_at !== null,
  }));
}

export function RideScreen({ rideId, from, to }: Section) {
  const router = useRouter();
  const signedIn = useSignedIn();
  const { seats, set } = useOutstation();
  const ride = useSharedRide(rideId, from, to);
  const [loginOpen, setLoginOpen] = useState(false);

  if (ride.isPending) return <PageState title="Ride details" backTo={FIND_PATH} />;
  if (ride.isError) return <PageState title="Ride details" backTo={FIND_PATH} error={ride.error} onRetry={() => void ride.refetch()} />;
  const data = ride.data;
  const wanted = Math.min(seats, Math.max(1, data.seats_left));
  const mine = data.my_booking_id;
  const next = () => {
    set({ seats: wanted });
    // A ride opened from an alert carries no stops: the server answered for the whole trip.
    router.push(passengersPath({ rideId, from: data.start.id, to: data.end.id }) as never);
  };

  return (
    <Page
      title="Ride details"
      backTo={FIND_PATH}
      refreshing={ride.isRefetching}
      onRefresh={() => void ride.refetch()}
      footer={
        mine ? (
          <MainButton onPress={() => router.push(bookingPath(mine) as never)}>
            View your booking
          </MainButton>
        ) : !data.can_book ? (
          <MainButton onPress={() => router.replace(FIND_PATH as never)}>
            {data.seats_left > 0 ? "Booking has closed · Find another ride" : "Fully booked · Find another ride"}
          </MainButton>
        ) : (
          <Between>
            <View className="shrink">
              <Text className="text-2xl font-extrabold tabular-nums text-text">
                {formatMoney(data.seat_price_paise)}
                <Text className="text-xs font-bold text-text"> / seat</Text>
              </Text>
              <Small>{`+ ${formatMoney(data.platform_fee_paise)} platform fee`}</Small>
            </View>
            <Button size="lg" className={pickup.action} onPress={() => (signedIn ? next() : setLoginOpen(true))}>
              {signedIn ? "Continue" : "Sign in to book"}
            </Button>
          </Between>
        )
      }
    >
      <Between>
        <View className="min-w-0 flex-1">
          <Title detail={routeTitle(data.start.town, data.end.town)}>
            {`${dayText(dayOf(data.start.planned_at))} · ${clock(data.start.planned_at)}`}
          </Title>
        </View>
        <Tag tone="good" icon={data.instant ? Zap : Clock3} label={data.instant ? "Instant" : "By request"} />
      </Between>
      <Panel>
        <Path stops={pathOf(data.stops)} />
        {data.is_part ? <Note>Part of a longer trip. Pay only for your section.</Note> : null}
        <Rule />
        {data.pickup_away_m !== null ? <Line label="Pickup distance" value={awayFromYou(data.pickup_away_m)} /> : null}
        <PersonRow
          person={data.driver}
          onPress={signedIn ? () => router.push(driverPath({ rideId, from, to }) as never) : undefined}
        />
      </Panel>
      {!data.instant && !mine ? (
        <Note icon={Clock3}>{`The driver replies within ${data.reply_minutes} minutes. You pay only if they accept.`}</Note>
      ) : null}
      <Panel>
        <CarRow car={data.car} detail={comfortText(data)} />
        <View className="flex-row flex-wrap justify-between gap-2">
          <Tag icon={data.smoking ? Cigarette : CigaretteOff} label={data.smoking ? "Smoking allowed" : "No smoking"} />
          {data.women_only ? (
            <Tag tone="women" icon={Users} label="Women only" />
          ) : null}
          <Tag icon={PawPrint} label={data.pets ? "Pets allowed" : "No pets"} />
        </View>
        {mine ? null : data.can_book ? (
          <>
            <Rule />
            <Between>
              <View className="min-w-0 flex-1">
                <Text className="text-base font-bold text-text">Seats</Text>
                <Small>{`${seatsText(data.seats_left)} available`}</Small>
              </View>
              <Counter label="seats" value={wanted} max={data.seats_left} onChange={(value) => set({ seats: value })} />
            </Between>
          </>
        ) : null}
      </Panel>
      <CustomerLoginSheet open={loginOpen} onOpenChange={setLoginOpen} onSuccess={next} />
    </Page>
  );
}

export function DriverScreen({ rideId, from, to }: Section) {
  const router = useRouter();
  const profile = useDriverProfile(rideId, true);
  const back = ridePath({ rideId, from, to });
  if (profile.isPending) return <PageState title="Driver profile" backTo={back} />;
  if (profile.isError) {
    return <PageState title="Driver profile" backTo={back} error={profile.error} onRetry={() => void profile.refetch()} />;
  }
  const { driver, car, smoking, pets, reviews, member_since: since } = profile.data;
  return (
    <Page
      title="Driver profile"
      backTo={back}
      footer={
        <MainButton onPress={() => router.back()}>
          View ride
        </MainButton>
      }
    >
      <Panel>
        <PersonRow person={driver} />
        <Line
          label="Member since"
          value={new Date(since).toLocaleDateString("en-IN", { month: "long", year: "numeric" })}
        />
        <Tag tone="good" icon={ShieldCheck} label="ID & licence verified" />
      </Panel>
      <Panel>
        <CarPhoto url={car.photo_url} width="100%" height={180} />
        <Heading>{[car.colour, car.name].filter(Boolean).join(" ")}</Heading>
        <Line label="Passenger seats" value={String(car.seats)} />
        <Line label="Comfort" value={`${car.has_ac ? "AC" : "No AC"} · ${smoking ? "Smoking allowed" : "No smoking"}`} />
        <Line label="Pets" value={pets ? "Allowed" : "Not allowed"} />
      </Panel>
      <Heading>Recent reviews</Heading>
      {reviews.length === 0 ? (
        <Panel>
          <Small>No written reviews yet.</Small>
        </Panel>
      ) : (
        <Panel>
          {reviews.map((review, at) => (
            <View key={`${review.created_at}-${at}`} className="gap-1.5">
              {at > 0 ? <Rule /> : null}
              <Between>
                <Avatar name={review.name} photoUrl={null} size={44} />
                <View className="min-w-0 flex-1">
                  <Text className="text-base font-bold text-text">{review.name}</Text>
                  <Small>{dayText(dayOf(review.created_at))}</Small>
                </View>
                <Rating value={review.stars} />
              </Between>
              <Text className="text-sm text-text">{review.comment}</Text>
            </View>
          ))}
        </Panel>
      )}
    </Page>
  );
}
