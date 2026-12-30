import { Button, COLOR_TOKENS, Skeleton, Text, cn, formatMoney } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import {
  ArrowRight,
  ArrowUpDown,
  Armchair,
  BellRing,
  CalendarDays,
  CarFront,
  Clock3,
  ShieldCheck,
  Users,
  type LucideIcon,
} from "lucide-react-native";
import { useEffect, useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";

import { CustomerLoginSheet } from "@/features/session/customer-login-sheet";
import { LineClamp } from "@/features/rides/line-clamp";
import { useBookedRides, useAvailability, useRideHistory, isOpenRide } from "@/features/rides/queries";
import { Banner, MainButton } from "@/features/pickup-drop";

import { useSharedBookings, useSharedHome, useSignedIn } from "./api";
import { SharedTripCard, PrivateTripCard } from "./booking-cards";
import { DateSeatsSheet } from "./date-sheet";
import { Between, Heading, LinkButton, Note, Node, Panel, Problem, Row, Rows, Segments, Small, Steps, Arrow } from "./kit";
import { clock, longDay, dayOf, routeTitle, seatsText, stopPlace, type Place } from "./model";
import { PlaceSheet } from "./place-sheet";
import { BOOKINGS_PATH, FIND_PATH, PRIVATE_PATH } from "./routes";
import { swapEnds, useOutstation, type PlaceSlot, type TripMode } from "./store";
import { SupportSheet } from "./support-sheet";
import { TimeSheet, type TimeSheetFor } from "./time-sheet";


function PlaceButton({ slot, place, onPress }: { slot: "from" | "to"; place: Place | null; onPress: () => void }) {
  const label = slot === "from" ? "Leaving from" : "Going to";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${place?.name ?? "not chosen"}`}
      onPress={onPress}
      className="min-h-[60px] flex-row items-center gap-4 pr-14 active:opacity-70"
    >
      <Node kind={slot === "from" ? "start" : "end"} />
      <View className="min-w-0 flex-1">
        <Small>{label}</Small>
        <LineClamp className={cn("mt-0.5 text-base font-bold", place ? "text-text" : "text-text-muted")}>
          {place?.name ?? (slot === "from" ? "Choose pickup" : "Choose destination")}
        </LineClamp>
      </View>
    </Pressable>
  );
}

/** Both ends of the trip, with a button between them that swaps them. */
export function PlaceFields({ onChoose }: { onChoose: (slot: PlaceSlot) => void }) {
  const { from, to } = useOutstation();
  return (
    <View>
      <PlaceButton slot="from" place={from} onPress={() => onChoose("from")} />
      <View className="ml-[30px] mr-14 h-px bg-line" />
      <View className="absolute bottom-[34px] left-[6px] top-[34px] border-l border-dashed border-warm-400" pointerEvents="none" />
      <PlaceButton slot="to" place={to} onPress={() => onChoose("to")} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Swap places"
        onPress={swapEnds}
        className="absolute right-0 top-1/2 -mt-[22px] size-11 items-center justify-center rounded-full border border-line bg-surface shadow-sm active:bg-surface-hover"
      >
        <ArrowUpDown size={19} color={COLOR_TOKENS.textLink} />
      </Pressable>
    </View>
  );
}

function SmallField({ icon: Icon, label, value, onPress }: { icon: LucideIcon; label: string; value: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}`}
      onPress={onPress}
      className="min-h-touch-lg min-w-0 flex-1 flex-row items-center gap-2.5 active:opacity-70"
    >
      <Icon size={20} strokeWidth={1.85} color={COLOR_TOKENS.textLink} />
      <View className="min-w-0 flex-1">
        <Small>{label}</Small>
        <Text className="mt-0.5 text-sm font-bold text-text">{value}</Text>
      </View>
    </Pressable>
  );
}

const FIRST_TRIP = [
  { title: "Pick a route and date" },
  { title: "Reserve a seat with a verified driver" },
  { title: "Show your PIN at pickup" },
];

const USUAL_AHEAD_DAYS = 30;
const USUAL_MAX_SEATS = 6;

/** What stands under the search: the trip under way or coming up, or how a first one works. */
function Upcoming({ mode }: { mode: TripMode }) {
  const router = useRouter();
  const signedIn = useSignedIn();
  const shared = useSharedBookings("upcoming", signedIn && mode === "shared");
  const past = useSharedBookings("past", signedIn && mode === "shared" && shared.data?.length === 0);
  const booked = useBookedRides();
  const history = useRideHistory();
  const [loginOpen, setLoginOpen] = useState(false);
  const [introShut, setIntroShut] = useState(false);

  if (!signedIn) {
    return (
      <>
        <Panel>
          <Heading>Sign in to book</Heading>
          <Small>You can look at rides first. Sign in to reserve a seat or cab.</Small>
          <Button variant="outline" size="lg" block onPress={() => setLoginOpen(true)}>
            Sign in
          </Button>
        </Panel>
        <CustomerLoginSheet open={loginOpen} onOpenChange={setLoginOpen} />
      </>
    );
  }

  let card: ReactNode = null;
  if (mode === "shared") {
    const next = shared.data?.[0];
    if (shared.isPending) return <Skeleton className="h-24 w-full rounded-[20px]" />;
    if (next) card = <SharedTripCard row={next} />;
    else if (past.data?.length === 0 && !introShut) {
      return (
        <Panel>
          <Heading>Your first shared trip</Heading>
          <Steps steps={FIRST_TRIP} done={0} />
          <LinkButton label="Got it" onPress={() => setIntroShut(true)} />
        </Panel>
      );
    }
  } else {
    const live = history.data?.results.find((ride) => ride.kind === "OUTSTATION" && isOpenRide(ride.state));
    const next = live ?? booked.data?.results.find((ride) => ride.kind === "OUTSTATION");
    if (next) card = <PrivateTripCard row={next} />;
  }
  if (!card) return null;
  return (
    <>
      <Between className="-mb-1">
        <Heading>Upcoming trip</Heading>
        <LinkButton label="See all" onPress={() => router.push(BOOKINGS_PATH as never)} />
      </Between>
      {card}
    </>
  );
}

/** C1. Outstation: share a ride by the seat, or book a whole cab. */
export function OutstationHome({ pickup }: { pickup?: { latitude: number; longitude: number; label: string } | null }) {
  const router = useRouter();
  const state = useOutstation();
  const home = useSharedHome();
  const [place, setPlace] = useState<PlaceSlot | null>(null);
  const [dates, setDates] = useState(false);
  const [time, setTime] = useState<TimeSheetFor | null>(null);
  const [help, setHelp] = useState(false);
  const [missing, setMissing] = useState(false);
  const availability = useAvailability(state.from);
  const closed = home.data?.open === false;
  const mode: TripMode = closed ? "private" : state.mode;
  const cab = mode === "private";

  // Where the phone is, until the customer says otherwise.
  const { from, set } = state;
  useEffect(() => {
    if (!from && pickup) {
      const name = pickup.label.split(",").slice(0, 2).join(",").trim();
      set({ from: { latitude: pickup.latitude, longitude: pickup.longitude, name, address: pickup.label } });
    }
  }, [from, pickup, set]);

  const go = () => {
    if (!state.from || !state.to) {
      setMissing(true);
      setPlace(state.from ? "to" : "from");
      return;
    }
    router.push((cab ? PRIVATE_PATH : FIND_PATH) as never);
  };
  const popular = home.data?.popular_routes ?? [];

  return (
    <View>
      <Banner kind="outstation" />
      <View className="-mt-8 gap-3 px-4 pb-6">
        <Panel className="gap-2.5 p-3.5 shadow-md">
          {closed ? null : (
            <Segments
              label="Kind of trip"
              options={[
                { value: "shared", label: "Shared trip", icon: Users },
                { value: "private", label: "Private trip", icon: CarFront },
              ]}
              chosen={mode}
              onChoose={(next) => state.set({ mode: next })}
            />
          )}
          <PlaceFields onChoose={setPlace} />
          <View className="mb-1 flex-row gap-3 border-t border-line pt-2">
            {cab ? (
              <>
                <SmallField
                  icon={CalendarDays}
                  label="Departure"
                  value={state.leaveAt === null ? "Today" : longDay(dayOf(state.leaveAt))}
                  onPress={() => setTime("leave")}
                />
                <View className="w-px bg-line" />
                <SmallField
                  icon={Clock3}
                  label="Leave at"
                  value={state.leaveAt === null ? "Now" : clock(state.leaveAt)}
                  onPress={() => setTime("leave")}
                />
              </>
            ) : (
              <>
                <SmallField icon={CalendarDays} label="Travel date" value={longDay(state.day)} onPress={() => setDates(true)} />
                <View className="w-px bg-line" />
                <SmallField icon={Armchair} label="Passengers" value={seatsText(state.seats)} onPress={() => setDates(true)} />
              </>
            )}
          </View>
          <MainButton icon={<ArrowRight size={18} color={COLOR_TOKENS.actionText} />} onPress={go}>
            {cab ? "Plan private trip" : "Search rides"}
          </MainButton>
          {missing && (!state.from || !state.to) ? <Problem>Choose where you are leaving from and going to.</Problem> : null}
        </Panel>
        <View className="flex-row items-center justify-center gap-1.5">
          <ShieldCheck size={17} color={COLOR_TOKENS.successText} />
          <Text className="text-xs font-semibold text-text-secondary">
            {cab ? "Verified captains · Pay after your ride" : "Verified drivers · Pay per seat"}
          </Text>
        </View>
        {home.isError ? (
          <Panel>
            <Note tone="warning">Shared trips didn’t load. Check your internet and try again.</Note>
            <Button variant="outline" loading={home.isFetching} loadingLabel="Loading" onPress={() => void home.refetch()}>
              Try again
            </Button>
          </Panel>
        ) : null}
        <Upcoming mode={mode} />
        <Rows>
          {[
            closed ? null : (
              <Row
                key="alerts"
                icon={BellRing}
                title="Routes & alerts"
                detail="Save a route or get notified"
                end={<Arrow />}
                onPress={() => router.push(`${BOOKINGS_PATH}?tab=alerts` as never)}
              />
            ),
            <Row key="help" icon={ShieldCheck} title="Safety & support" end={<Arrow />} onPress={() => setHelp(true)} />,
          ]}
        </Rows>
        {!cab && popular.length ? (
          <>
            <Heading>Popular routes</Heading>
            <Rows>
              {popular.map((route) => {
                return (
                  <Pressable
                    key={`${route.start.town}-${route.end.town}`}
                    accessibilityRole="button"
                    onPress={() => {
                      state.set({ from: stopPlace(route.start), to: stopPlace(route.end) });
                      router.push(FIND_PATH as never);
                    }}
                    className="min-h-touch flex-row items-center gap-3 active:opacity-70"
                  >
                    <View className="min-w-0 flex-1">
                      <Text className="text-base font-bold text-text">{routeTitle(route.start.town, route.end.town)}</Text>
                      <Small>
                        {route.from_paise === null ? "No rides posted yet" : `From ${formatMoney(route.from_paise)} per seat`}
                      </Small>
                    </View>
                    <Arrow />
                  </Pressable>
                );
              })}
            </Rows>
          </>
        ) : null}
      </View>
      <PlaceSheet slot={place} onClose={() => setPlace(null)} />
      {/* Without the server's limits the usual ones apply; the search itself has the last word. */}
      {closed ? null : (
        <DateSeatsSheet
          open={dates}
          onClose={() => setDates(false)}
          aheadDays={home.data?.book_ahead_days ?? USUAL_AHEAD_DAYS}
          maxSeats={home.data?.max_seats ?? USUAL_MAX_SEATS}
        />
      )}
      <TimeSheet kind={time} ahead={availability.data?.book_ahead} onClose={() => setTime(null)} />
      <SupportSheet open={help} onClose={() => setHelp(false)} />
    </View>
  );
}
