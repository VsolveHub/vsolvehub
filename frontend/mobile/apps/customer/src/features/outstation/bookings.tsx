// C36: every outstation booking, shared and private, and the routes and alerts kept for later.
import { COLOR_TOKENS, Button } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { useRouter } from "expo-router";
import { useState } from "react";
import { BellRing, Bookmark, CalendarDays, Plus, Trash2, UserRound } from "lucide-react-native";

import { isOpenRide, useBookedRides, useRideHistory } from "@/features/rides/queries";
import { CustomerLoginSheet } from "@/features/session/customer-login-sheet";
import { MainButton } from "@/features/pickup-drop";

import { useAlerts, useForgetRoute, useRemoveAlert, useSavedRoutes, useSharedBookings, useSignedIn } from "./api";
import { PrivateTripCard, SharedTripCard } from "./booking-cards";
import { Empty, Heading, HeaderButton, Note, Page, Panel, Row, Segments } from "./kit";
import { dayOf, dayText, routeTitle, seatsText, type SavedRoute, type SharedAlert } from "./model";
import { FIND_PATH, OUTSTATION_HOME } from "./routes";
import { useOutstation } from "./store";

export type BookingsTab = "upcoming" | "past" | "alerts";

const TABS = [
  { value: "upcoming", label: "Upcoming" },
  { value: "past", label: "Past" },
  { value: "alerts", label: "Alerts" },
] as const;

type Kept = SavedRoute | SharedAlert;

const end = (town: string, latitude: number, longitude: number) => ({ name: town, address: town, latitude, longitude });

function Trips({ tab }: { tab: "upcoming" | "past" }) {
  const router = useRouter();
  const past = tab === "past";
  const shared = useSharedBookings(tab);
  const booked = useBookedRides();
  const history = useRideHistory();
  // The history list holds the trip running now; "booked" holds those for later.
  const rides = (history.data?.results ?? []).filter((ride) => ride.kind === "OUTSTATION");
  const cabs = past
    ? rides.filter((ride) => !isOpenRide(ride.state) && ride.state !== "BOOKED")
    : [
        ...rides.filter((ride) => isOpenRide(ride.state)),
        ...(booked.data?.results ?? []).filter((ride) => ride.kind === "OUTSTATION"),
      ];
  const rows = shared.data ?? [];
  const error = shared.error ?? history.error ?? (past ? null : booked.error);
  const loading = shared.isPending || history.isPending;

  if (!loading && !error && !rows.length && !cabs.length) {
    return (
      <Empty
        icon={CalendarDays}
        title={past ? "No past trips" : "No bookings yet"}
        action={<Button variant="outline" onPress={() => router.replace(OUTSTATION_HOME as never)}>Find a ride</Button>}
      />
    );
  }
  return (
    <>
      {error ? <Note tone="warning">{describeError(error, "read").message}</Note> : null}
      {rows.length ? <Heading>Shared trip</Heading> : null}
      {rows.map((row) => (
        <SharedTripCard key={row.id} row={row} />
      ))}
      {shared.hasNextPage ? (
        <Button variant="ghost" loading={shared.isFetchingNextPage} onPress={() => void shared.fetchNextPage()}>
          Show more
        </Button>
      ) : null}
      {cabs.length ? <Heading>Private cab</Heading> : null}
      {cabs.map((row) => (
        <PrivateTripCard key={row.id} row={row} past={past} />
      ))}
    </>
  );
}

function KeptList() {
  const router = useRouter();
  const set = useOutstation((state) => state.set);
  const alerts = useAlerts(true);
  const routes = useSavedRoutes(true);
  const removeAlert = useRemoveAlert();
  const forget = useForgetRoute();
  const failure = alerts.error ?? routes.error ?? removeAlert.error ?? forget.error;

  const open = (kept: Kept, day?: string) => {
    set({
      mode: "shared",
      from: end(kept.from_town, kept.from_latitude, kept.from_longitude),
      to: end(kept.to_town, kept.to_latitude, kept.to_longitude),
      ...(day ? { day } : {}),
    });
    router.push(FIND_PATH as never);
  };
  const remove = (label: string, onPress: () => void) => <HeaderButton label={label} icon={Trash2} onPress={onPress} />;
  const none = !alerts.isPending && !routes.isPending && !alerts.data?.length && !routes.data?.length;

  return (
    <>
      {failure ? <Note tone="warning">{describeError(failure, "read").message}</Note> : null}
      {none && !failure ? (
        <Empty icon={BellRing} title="No routes or alerts" detail="Save a route or ask to be told about rides from a search." />
      ) : null}
      {alerts.data?.map((alert) => (
        <Panel key={alert.id}>
          <Row
            icon={BellRing}
            title={routeTitle(alert.from_town, alert.to_town)}
            detail={`Alert active · ${dayText(alert.travel_on)} · ${seatsText(alert.seats)}${alert.women_only ? " · Women only" : ""}`}
            onPress={() => open(alert, alert.travel_on)}
            end={remove(`Remove alert, ${routeTitle(alert.from_town, alert.to_town)}`, () => removeAlert.mutate(alert.id))}
          />
        </Panel>
      ))}
      {routes.data?.map((route) => (
        <Panel key={route.id}>
          <Row
            icon={Bookmark}
            title={routeTitle(route.from_town, route.to_town)}
            detail="Saved route"
            onPress={() => open(route, dayOf(Date.now() + 86_400_000))}
            end={remove(`Remove saved route, ${routeTitle(route.from_town, route.to_town)}`, () => forget.mutate(route.id))}
          />
        </Panel>
      ))}
    </>
  );
}

export function BookingsScreen({ tab }: { tab: BookingsTab }) {
  const router = useRouter();
  const signedIn = useSignedIn();
  const [loginOpen, setLoginOpen] = useState(false);
  return (
    <Page
      title="Your bookings"
      backTo={OUTSTATION_HOME}
      footer={
        <MainButton icon={<Plus size={18} color={COLOR_TOKENS.actionText} />} onPress={() => router.replace(OUTSTATION_HOME as never)}>
          Plan a trip
        </MainButton>
      }
    >
      <Segments
        label="Bookings"
        options={TABS}
        chosen={tab}
        onChoose={(next) => router.setParams({ tab: next === "upcoming" ? undefined : next } as never)}
      />
      {!signedIn ? (
        <Empty
          icon={UserRound}
          title="Sign in to see your bookings"
          action={<Button variant="outline" onPress={() => setLoginOpen(true)}>Sign in</Button>}
        />
      ) : tab === "alerts" ? (
        <KeptList />
      ) : (
        <Trips key={tab} tab={tab} />
      )}
      <CustomerLoginSheet open={loginOpen} onOpenChange={setLoginOpen} />
    </Page>
  );
}
