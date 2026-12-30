// C30 choose the car. Every price, kilometre and toll is the server's.
import { COLOR_TOKENS, Button, Skeleton, Text, cn, formatMoney, useToast } from "@vsolve/mobile-ui";
import { isApiRequestError } from "@vsolve/api-client";
import { describeError } from "@vsolve/query/native";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { CalendarX, Info, RefreshCw, TimerOff, Wallet } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";

import { ART_RATIO, VEHICLE_ART } from "@/features/rides/art";
import { bookRide, useFareQuotes, type FareQuote, type QuoteTrip } from "@/features/rides/queries";
import { VEHICLES, type VehicleType } from "@/features/rides/vehicles";
import { CustomerLoginSheet } from "@/features/session/customer-login-sheet";
import { pickup, MainButton } from "@/features/pickup-drop";

import { useSignedIn } from "./api";
import { Line, Note, Page, Panel, Result, Small, Title, useTimeLeft } from "./kit";
import { countdownText, hoursText, routeTitle, townOf, type Place } from "./model";
import { BOOKINGS_PATH, OUTSTATION_HOME, PRIVATE_PATH, privateTripPath } from "./routes";
import { useOutstation } from "./store";

const point = (place: Place) => ({
  latitude: place.latitude.toFixed(6),
  longitude: place.longitude.toFixed(6),
  address: place.address,
});

const HELD_MS = 5 * 60_000;

const km = (meters: number) => `${Math.round(meters / 1000)} km`;

/** What comes, and who and what fits in it. */
const ABOUT: Partial<Record<VehicleType, { like: string; room: string }>> = {
  CAB: { like: "Swift Dzire or similar", room: "4 seats · 2 bags" },
  EV_CAB: { like: "Electric sedan", room: "4 seats · 2 bags" },
  PREMIUM: { like: "Honda City or similar", room: "4 seats · 2 bags" },
  SUV: { like: "Ertiga or similar", room: "6 seats · 3 bags" },
  INNOVA: { like: "Innova Crysta", room: "6 seats · 4 bags" },
  TEMPO: { like: "For large groups", room: "12 seats · 10 bags" },
};

function Car({ quote, on, onPress }: { quote: FareQuote; on: boolean; onPress: () => void }) {
  const car = VEHICLES[quote.vehicle_type];
  const about = ABOUT[quote.vehicle_type];
  // Shown only when the fare is exactly that rate: a minimum fare is not.
  const perKm = quote.billed_km ? quote.fare_paise / quote.billed_km : 0;
  const rate = perKm && Number.isInteger(perKm / 50) ? `${formatMoney(perKm)}/km` : null;
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={`${car.name}, ${formatMoney(quote.fare_paise)}`}
      accessibilityState={{ checked: on }}
      onPress={onPress}
      className={cn(
        "flex-row items-center gap-3 rounded-[20px] border p-3.5",
        on ? "border-navy-700 bg-info-surface" : pickup.idleCard,
      )}
    >
      <Image source={VEHICLE_ART[quote.vehicle_type]} contentFit="contain" accessible={false} style={{ width: 78, aspectRatio: ART_RATIO }} />
      <View className="min-w-0 flex-1">
        <Text className="text-base font-bold text-text">{car.name}</Text>
        {about ? <Small>{about.like}</Small> : null}
        <Small>{about ? about.room : hoursText(quote.duration_s)}</Small>
      </View>
      <View className="items-end">
        <Text className="text-lg font-extrabold text-text">{formatMoney(quote.fare_paise)}</Text>
        {quote.billed_km ? <Small>{rate ?? `${quote.billed_km} km`}</Small> : null}
      </View>
    </Pressable>
  );
}

export function PrivateCarsScreen() {
  const router = useRouter();
  const toast = useToast();
  const client = useQueryClient();
  const signedIn = useSignedIn();
  const { from, to, stops, leaveAt, roundTrip, returnAt } = useOutstation();
  const [loginOpen, setLoginOpen] = useState(false);
  const [chosenType, setChosenType] = useState<string | null>(null);
  const trip: QuoteTrip | null = from && to ? { pickup: point(from), drop: point(to) } : null;
  const quotes = useFareQuotes(trip, signedIn, "OUTSTATION", {
    ...(leaveAt !== null ? { pickupAt: new Date(leaveAt).toISOString() } : {}),
    stops: stops.map(point),
    roundTrip,
    ...(roundTrip && returnAt !== null ? { returnAt: new Date(returnAt).toISOString() } : {}),
  });
  const list = quotes.data?.quotes ?? [];
  const chosen = list.find((quote) => quote.vehicle_type === chosenType) ?? list[0];
  // Nothing to price without both ends: back to the form.
  useEffect(() => {
    if (!from || !to) router.replace(PRIVATE_PATH as never);
  }, [router, from, to]);

  // The server keeps a price 5 minutes. Counted from when it arrived, on the phone's own clock:
  // a phone a few minutes off would otherwise see every price as already gone.
  const heldUntil = quotes.dataUpdatedAt ? new Date(quotes.dataUpdatedAt + HELD_MS).toISOString() : null;
  const left = useTimeLeft(heldUntil);
  const book = useMutation({
    mutationFn: (quoteId: string) => bookRide(quoteId),
    onSuccess: (ride) => {
      client.setQueryData(["rides", "ride", ride.id], ride);
      void client.invalidateQueries({ queryKey: ["rides", "booked"] });
      void client.invalidateQueries({ queryKey: ["rides", "history"] });
      router.replace(privateTripPath(ride.id) as never);
    },
    onError: (error) => {
      if (isApiRequestError(error) && error.code === "too_many_booked") return;
      toast.notify(describeError(error, "mutation").message, "danger");
    },
  });
  const title = "Choose your car";
  if (!from || !to) return null;

  if (isApiRequestError(book.error) && book.error.code === "too_many_booked") {
    return (
      <Page
        title={title}
        backTo={PRIVATE_PATH}
        footer={
          <MainButton onPress={() => router.replace(BOOKINGS_PATH as never)}>
            Your bookings
          </MainButton>
        }
      >
        <Result icon={CalendarX} tone="warn" title="Booking limit reached" detail={describeError(book.error, "mutation").message} />
      </Page>
    );
  }

  const expired = chosen !== undefined && left === 0;
  if (expired) {
    return (
      <Page
        title={title}
        backTo={PRIVATE_PATH}
        footer={
          <MainButton loading={quotes.isFetching} icon={<RefreshCw size={18} color={COLOR_TOKENS.actionText} />} onPress={() => void quotes.refetch()}>
            Check fares again
          </MainButton>
        }
      >
        <Result icon={TimerOff} tone="warn" title="Price expired" detail="Prices are held for 5 minutes. Check the fares again." />
      </Page>
    );
  }

  const code = isApiRequestError(quotes.error) ? quotes.error.code : null;
  const short = code === "outstation_too_short";

  return (
    <Page
      title={title}
      backTo={PRIVATE_PATH}
      footer={
        short ? (
          <MainButton onPress={() => router.dismissTo({ pathname: "/rides/start", params: { tab: "RIDE" } } as never)}>
            Use Ride
          </MainButton>
        ) : !signedIn ? (
          <MainButton onPress={() => setLoginOpen(true)}>
            Sign in to see fares
          </MainButton>
        ) : chosen ? (
          <MainButton loading={book.isPending} onPress={() => book.mutate(chosen.id)}>
            {`Book ${VEHICLES[chosen.vehicle_type].name} for ${formatMoney(chosen.fare_paise)}`}
          </MainButton>
        ) : (
          <MainButton onPress={() => router.dismissTo(OUTSTATION_HOME as never)}>
            Change trip
          </MainButton>
        )
      }
    >
      <Title
        detail={[chosen ? km(chosen.distance_m) : "", roundTrip ? (chosen?.days ? `Round trip · ${chosen.days} days` : "Round trip") : "One way"]
          .filter(Boolean)
          .join(" · ")}
      >
        {routeTitle(townOf(from.address), townOf(to.address))}
      </Title>
      {short ? (
        <Note tone="warning">For trips under 40 km, use Ride.</Note>
      ) : quotes.isError ? (
        <>
          <Note tone="warning">{describeError(quotes.error, "read").message}</Note>
          <Button variant="outline" onPress={() => void quotes.refetch()}>
            Try again
          </Button>
        </>
      ) : null}
      {signedIn && quotes.isPending ? (
        <View accessibilityLabel="Loading fares" className="gap-3">
          <Skeleton className="h-20 w-full rounded-[20px]" />
          <Skeleton className="h-20 w-full rounded-[20px]" />
        </View>
      ) : null}
      {quotes.data && !list.length ? <Note tone="warning">No car takes this trip right now.</Note> : null}
      {chosen?.round_trip && chosen.billed_km && chosen.min_km_per_day && chosen.days && chosen.billed_km === chosen.min_km_per_day * chosen.days ? (
        <Note icon={Info}>
          {`Round trips are charged for at least ${chosen.min_km_per_day} km a day: ${chosen.billed_km} km for ${chosen.days} days.`}
        </Note>
      ) : null}
      <View accessibilityRole="radiogroup" accessibilityLabel="Cars" className="gap-3">
        {list.map((quote) => (
          <Car key={quote.id} quote={quote} on={quote.id === chosen?.id} onPress={() => setChosenType(quote.vehicle_type)} />
        ))}
      </View>
      {chosen ? (
        <>
          <Panel>
            <Line label="Price held for" value={countdownText(left)} />
            {chosen.toll_estimate_paise !== null ? (
              <Line label="Estimated tolls" value={formatMoney(chosen.toll_estimate_paise)} />
            ) : null}
            <Small>
              {`Tolls, parking and airport entry are paid by you on the way. Pickup waiting is free for ${chosen.free_waiting_minutes} minutes, then ${formatMoney(chosen.waiting_per_minute_paise)} a minute.`}
            </Small>
          </Panel>
          <Note icon={Wallet}>Pay your captain by cash or UPI at the end of the trip.</Note>
        </>
      ) : null}
      <CustomerLoginSheet open={loginOpen} onOpenChange={setLoginOpen} />
    </Page>
  );
}
