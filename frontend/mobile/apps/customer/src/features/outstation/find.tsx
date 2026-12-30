import { Button, COLOR_TOKENS, ErrorState, Text, formatMoney, useToast } from "@vsolve/mobile-ui";
import { addDays } from "@vsolve/query/day-calendar";
import { describeError } from "@vsolve/query/native";
import { useRouter } from "expo-router";
import {
  BellRing,
  Bookmark,
  CarFront,
  Clock3,
  MapPin,
  Pencil,
  SearchX,
  SlidersHorizontal,
  Zap,
} from "lucide-react-native";
import { useToday } from "./today";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { CustomerLoginSheet } from "@/features/session/customer-login-sheet";
import { MainButton, BottomSheet as Sheet } from "@/features/pickup-drop";

import { useCreateAlert, useRideSearch, useSaveRoute, useSharedHome, useSignedIn } from "./api";
import { DateStrip } from "./date-parts";
import {
  Arrow,
  Between,
  Empty,
  Heading,
  Line,
  LinkButton,
  Note,
  Page,
  PageState,
  Panel,
  PersonRow,
  PickRow,
  Result,
  Row,
  Rows,
  Rule,
  Small,
  Tag,
  Title,
  Toggle,
  Path,
  useOpenings,
} from "./kit";
import {
  awayFromYou,
  clock,
  count,
  dayText,
  routeTitle,
  seatsText,
  stopPlace,
  type SharedRideMatch,
} from "./model";
import { BOOKINGS_PATH, OUTSTATION_HOME, PRIVATE_PATH, ridePath } from "./routes";
import { NO_FILTERS, useOutstation, type RideFilters, type RideSort } from "./store";

export function RideCard({ match, seats, onPress }: { match: SharedRideMatch; seats: number; onPress: () => void }) {
  const total = match.seat_price_paise * seats + match.platform_fee_paise;
  const stops = match.towns_between;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${match.driver.name}, ${clock(match.start.planned_at)}, ${formatMoney(match.seat_price_paise)} per seat`}
      onPress={onPress}
      className="gap-3 rounded-[20px] border border-line bg-surface p-4 active:border-navy-200"
    >
      <View className="flex-row items-start gap-3">
        <View className="min-w-0 flex-1">
          <Path
            compact
            stops={[
              { key: "from", title: match.start.town, detail: clock(match.start.planned_at) },
              { key: "to", title: match.end.town, detail: clock(match.end.planned_at) },
            ]}
          />
        </View>
        <View className="shrink-0 items-end">
          <Text className="text-2xl font-extrabold tabular-nums text-text">{formatMoney(match.seat_price_paise)}</Text>
          <Small>per seat</Small>
          <Small>{`${formatMoney(total)} total`}</Small>
        </View>
      </View>
      {match.is_part ? <Small>{`Part of ${routeTitle(match.trip_from, match.trip_to)}`}</Small> : null}
      <Rule />
      <PersonRow
        person={match.driver}
        detail={[
          [match.car.name, `${seatsText(match.seats_left)} left`].filter(Boolean).join(" · "),
          match.pickup_away_m === null ? "" : `Pickup ${awayFromYou(match.pickup_away_m)}`,
        ]
          .filter(Boolean)
          .join("\n")}
      />
      <View className="flex-row items-center justify-between gap-2">
        <Tag
          tone={match.instant ? "good" : "info"}
          icon={match.instant ? Zap : Clock3}
          label={match.instant ? "Instant booking" : "By request"}
        />
        <View className="min-w-0 flex-1 items-end">
          {match.women_only ? <Tag tone="women" label="Women only" /> : <Small>{stops.length ? `Via ${stops.join(", ")}` : "No stops"}</Small>}
        </View>
        <Arrow />
      </View>
    </Pressable>
  );
}

const SORTS: { value: RideSort; label: string }[] = [
  { value: "earliest", label: "Earliest departure" },
  { value: "price", label: "Lowest price" },
  { value: "rating", label: "Highest rating" },
  { value: "nearest", label: "Nearest pickup" },
];

const PREFERENCES = [
  ["women_only", "Women only"],
  ["instant", "Instant booking"],
  ["large_bags", "Large luggage"],
  ["pets", "Pets allowed"],
] as const;

interface SheetProps {
  open: boolean;
  onClose: () => void;
}

/** C5. Kept to the side until Show rides, so the list does not move under the customer's finger. */
function FilterChoice({ open, onClose }: SheetProps) {
  const { filters, set } = useOutstation();
  const [draft, setDraft] = useState<RideFilters>(filters);
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title="Filters & sort"
      footer={
        <>
          <LinkButton label="Clear all" onPress={() => setDraft(NO_FILTERS)} />
          <MainButton
            onPress={() => {
              set({ filters: draft });
              onClose();
            }}
          >
            Show rides
          </MainButton>
        </>
      }
    >
    <View className="gap-4 pb-3">
      <Heading>Sort by</Heading>
      <Panel className="gap-1">
        {SORTS.map((sort) => (
          <PickRow
            key={sort.value}
            label={sort.label}
            on={draft.sort === sort.value}
            onPress={() => setDraft({ ...draft, sort: sort.value })}
          />
        ))}
      </Panel>
      <Heading>Preferences</Heading>
      {PREFERENCES.map(([key, label]) => (
        <Toggle key={key} label={label} on={draft[key]} onChange={(on) => setDraft({ ...draft, [key]: on })} />
      ))}
    </View>
    </Sheet>
  );
}

/** C7. "We'll tell you when a ride is posted." */
function AlertChoice({ open, onClose }: SheetProps) {
  const router = useRouter();
  const { from, to, day, seats } = useOutstation();
  const create = useCreateAlert();
  const [womenOnly, setWomenOnly] = useState(false);
  if (!from || !to) return null;
  const done = create.isSuccess;
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title="Ride alert"
      footer={
        done ? (
          <MainButton
            onPress={() => {
              onClose();
              router.push(`${BOOKINGS_PATH}?tab=alerts` as never);
            }}
          >
            View routes & alerts
          </MainButton>
        ) : (
          <MainButton loading={create.isPending} onPress={() => create.mutate({ from, to, day, seats, womenOnly })}>
            Create alert
          </MainButton>
        )
      }
    >
    {done ? (
      <View className="pb-3">
        <Result icon={BellRing} title="Alert created" detail="We’ll notify you when a matching ride is posted." />
      </View>
    ) : (
    <View className="gap-4 pb-3">
      <Title detail="We’ll let you know when seats open up.">Get notified</Title>
      <Panel>
        <Heading>{routeTitle(from.name, to.name)}</Heading>
        <Line label={dayText(day)} value={seatsText(seats)} />
      </Panel>
      <Toggle label="Women only" on={womenOnly} onChange={setWomenOnly} />
      {create.isError ? <Note tone="danger">{describeError(create.error, "mutation").message}</Note> : null}
    </View>
    )}
    </Sheet>
  );
}

/** C4 and C6. The rides that pass both places on the day. */
export function FindScreen() {
  const router = useRouter();
  const toast = useToast();
  const state = useOutstation();
  const { from, to, day, seats, filters, set } = state;
  const home = useSharedHome();
  const signedIn = useSignedIn();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [alertOpen, setAlertOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const filtersKey = useOpenings(filtersOpen);
  const alertKey = useOpenings(alertOpen);
  const rides = useRideSearch(from && to ? { from, to, day, seats, filters } : null);
  const save = useSaveRoute();
  const today = useToday();

  const back = OUTSTATION_HOME;
  if (!from || !to) {
    return (
      <Page title="Available rides" backTo={back}>
        <Empty
          icon={MapPin}
          title="Choose your route first"
          action={<Button variant="outline" onPress={() => router.replace(back as never)}>Back to Outstation</Button>}
        />
      </Page>
    );
  }
  if (rides.isPending) return <PageState title="Available rides" backTo={back} />;

  const last = addDays(today, home.data?.book_ahead_days ?? 30);
  const filtered = PREFERENCES.some(([key]) => filters[key]);
  const list = rides.data ?? [];
  // C6: nothing runs that day. With filters on, the list says so instead.
  const nothing = !rides.isError && list.length === 0 && !filtered;
  // Another town with rides to the same place.
  const nearby = home.data?.popular_routes.find(
    (route) =>
      route.from_paise !== null && !from.name.includes(route.start.town) && (to.name.includes(route.end.town) || to.address.includes(route.end.town)),
  );
  const chooseDay = (next: string) => set({ day: next });
  const needAccount = (then: () => void) => () => (signedIn ? then() : setLoginOpen(true));
  const alert = needAccount(() => setAlertOpen(true));
  const saveRoute = needAccount(() =>
    save.mutate(
      { from, to },
      {
        onSuccess: () => toast.notify("Route saved. Find it under Routes & alerts."),
        onError: (error) => toast.notify(describeError(error, "mutation").message, "danger"),
      },
    ),
  );

  return (
    <Page
      title="Available rides"
      backTo={back}
      refreshing={rides.isRefetching}
      onRefresh={() => void rides.refetch()}
      footer={
        nothing ? (
          <MainButton icon={<BellRing size={18} color={COLOR_TOKENS.actionText} />} onPress={alert}>
            Set a ride alert
          </MainButton>
        ) : undefined
      }
    >
      {nothing ? (
        <>
          <Result
            icon={SearchX}
            tone="info"
            title={day === today ? "No more rides today" : "No rides found"}
            detail={`${routeTitle(from.name, to.name)} · ${dayText(day)}`}
          />
          <Heading>Try another day</Heading>
          <DateStrip day={day} first={today} last={last} onChoose={chooseDay} />
          <Rows>
            {[
              nearby ? (
                <Row
                  key="nearby"
                  icon={MapPin}
                  title={`Try boarding at ${nearby.start.town}`}
                  detail={`From ${formatMoney(nearby.from_paise!)} per seat`}
                  end={<Arrow />}
                  onPress={() => set({ from: stopPlace(nearby.start) })}
                />
              ) : null,
              <Row
                key="cab"
                icon={CarFront}
                title="Book a private cab"
                detail="Get the whole car"
                end={<Arrow />}
                onPress={() => {
                  set({ mode: "private" });
                  router.push(PRIVATE_PATH as never);
                }}
              />,
            ]}
          </Rows>
        </>
      ) : (
        <>
          <Between>
            <View className="min-w-0 flex-1">
              <Title detail={`${seatsText(seats)} · One way`}>{routeTitle(from.name, to.name)}</Title>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Change search"
              onPress={() => router.replace(back as never)}
              className="size-11 items-center justify-center rounded-full border border-line bg-surface shadow-sm active:bg-surface-hover"
            >
              <Pencil size={19} strokeWidth={1.85} color={COLOR_TOKENS.textLink} />
            </Pressable>
          </Between>
          <DateStrip day={day} first={today} last={last} onChoose={chooseDay} />
        </>
      )}
      {rides.isError ? (
        <ErrorState
          title="Rides didn’t load"
          message={describeError(rides.error, "read").message}
          actionLabel="Try again"
          onAction={() => void rides.refetch()}
        />
      ) : nothing ? null : (
        <>
          <Between>
            <Heading>{count(list.length, "ride")}</Heading>
            <LinkButton label="Sort & filters" icon={SlidersHorizontal} onPress={() => setFiltersOpen(true)} />
          </Between>
          {list.map((match) => (
            <RideCard
              key={match.ride_id}
              match={match}
              seats={seats}
              onPress={() => router.push(ridePath({ rideId: match.ride_id, from: match.start.id, to: match.end.id }) as never)}
            />
          ))}
          {list.length ? (
            <Small>{`Each total includes one ${formatMoney(list[0]!.platform_fee_paise)} platform fee.`}</Small>
          ) : (
            <Empty
              icon={SearchX}
              title="No matching rides"
              detail="Try fewer filters."
              action={
                <Button variant="outline" onPress={() => set({ filters: { ...NO_FILTERS, sort: filters.sort } })}>
                  Clear filters
                </Button>
              }
            />
          )}
          <Rows>
            {[
              <Row key="alert" icon={BellRing} title="Set a ride alert" end={<Arrow />} onPress={alert} />,
              <Row
                key="save"
                icon={Bookmark}
                title={save.isSuccess ? "Route saved" : "Save route"}
                end={save.isSuccess ? null : <Arrow />}
                disabled={save.isPending || save.isSuccess}
                onPress={saveRoute}
              />,
            ]}
          </Rows>
        </>
      )}
      <FilterChoice key={`filters-${filtersKey}`} open={filtersOpen} onClose={() => setFiltersOpen(false)} />
      <AlertChoice key={`alert-${alertKey}`} open={alertOpen} onClose={() => setAlertOpen(false)} />
      <CustomerLoginSheet open={loginOpen} onOpenChange={setLoginOpen} />
    </Page>
  );
}
