// The day of the trip: D18 going to the pickup, D19 boarding, D20 on the road, D21 at a stop,
// D23 finished. The ride's own status says which of them this is.
import { COLOR_TOKENS, FluidTextInput, Sheet, cn, formatMoney, useT } from "@vsolve/mobile-ui";
import { isApiRequestError } from "@vsolve/api-client";
import { describeError } from "@vsolve/query/native";
import { useRouter } from "expo-router";
import {
  Armchair, ArrowRight, Check, Headset, Lock, MapPin, Navigation, RotateCw, Share2, ShieldAlert, ShieldCheck, Timer,
  UserRoundX, WifiOff,
} from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { View } from "react-native";

import { openSupportCall } from "@/features/support/contact";

import {
  useArrive, useBoard, useCompleteRide, useDropOff, useLeaveStop, useNoShow, useDriverHome, useRatePassenger, useSetOff,
  type DriverRide, type Passenger,
} from "./api";
import {
  Action, Between, Caption, Counter, Entry, Heading, HeaderButton, INPUT, Line, LinkButton, Note, Outline, Page, Pair, Panel,
  PersonRow, Result, Rule, Small, StarRow, Tag, Title, useCount, useTimeLeft,
} from "./kit";
import { MessageButton, MessagePassengers } from "./messages";
import { awayText, countdownText, moment, routeTitle } from "./model";
import { OwnerMap, RouteSheet } from "./owner-map";
import { ReportSheet } from "./report-sheet";
import { ReturnTripLink } from "./return-link";
import { carOf, stopsOf, WithRide } from "./ride-screen";
import { RideSummary } from "./ride-summary";
import { OWNER, ownerRide } from "./routes";
import { ShareSheet, SosSheet } from "./safety-sheets";
import { allowLocation, currentPlace, useTripPosition } from "./use-trip-position";

/** One person waiting here: their PIN, how many got in, or a no-show once the wait is over. */
function Boarding({ ride, person }: { ride: DriverRide; person: Passenger }) {
  const t = useT();
  const n = useCount();
  const [asking, setAsking] = useState(false);
  const board = useBoard();
  const noShow = useNoShow();
  const rules = useDriverHome({ watch: false }).data?.rules;
  const [pin, setPin] = useState("");
  const [seats, setSeats] = useState(person.seats);
  const wait = useTimeLeft(person.no_show_from, ride.server_now);
  const locked = person.pin_tries_left <= 0;
  const waiting = person.status === "BOOKED";

  return (
    <Panel>
      <PersonRow
        person={person.person}
        detail={`${person.to_town} · ${n(person.seats, "seat")}`}
        end={<MessageButton soft rideId={ride.id} person={person} />}
      />
      {person.status === "ON_BOARD" ? (
        <Tag
          tone="good"
          icon={Check}
          label={
            person.seats > 1
              ? t("owner.v3.aboardOf", { here: person.boarded_seats ?? person.seats, seats: person.seats })
              : t("owner.v3.aboard")
          }
        />
      ) : null}
      {person.status === "NO_SHOW" ? <Tag tone="warn" label={t("owner.v3.noShow")} /> : null}
      {waiting && person.seats > 1 && !locked ? (
        <Between>
          <Pair title={t("owner.v3.howMany")} detail={t("owner.v3.onePin")} />
          <Counter label={t("owner.text.174")} value={seats} min={1} max={person.seats} onChange={setSeats} />
        </Between>
      ) : null}
      {waiting && locked ? (
        <>
          <Note tone="danger" icon={Lock}>{t("owner.text.192")}</Note>
          <Outline icon={Headset} label={t("owner.v3.callSupport")} onPress={openSupportCall} />
        </>
      ) : null}
      {waiting && !locked ? (
        <>
          <Entry label={t("owner.text.175")}>
            <FluidTextInput
              value={pin}
              onChangeText={(next) => setPin(next.replace(/\D/g, "").slice(0, 4))}
              keyboardType="number-pad"
              placeholder="– – – –"
              placeholderTextColor={COLOR_TOKENS.textMuted}
              className={cn(INPUT, "text-center text-xl font-extrabold")}
              style={{ letterSpacing: 8 }}
            />
          </Entry>
          {board.isError ? <Note tone="danger">{describeError(board.error, "mutation").message}</Note> : null}
          <Action
            icon={ShieldCheck}
            label={t("owner.v3.verifyPin")}
            disabled={pin.length < 4}
            busy={board.isPending}
            onPress={() => board.mutate({ bookingId: person.id, pin, seats }, { onSettled: () => setPin("") })}
          />
        </>
      ) : null}
      {waiting && person.no_show_from ? (
        wait === 0 ? (
          <LinkButton danger icon={UserRoundX} label={t("owner.text.176")} onPress={() => setAsking(true)} />
        ) : (
          <Between>
            <Small>{t("owner.v3.noShowAvailable")}</Small>
            <Tag tone="warn" icon={Timer} label={countdownText(wait)} />
          </Between>
        )
      ) : null}
      {asking ? (
        <Sheet
          open
          onOpenChange={setAsking}
          title={t("owner.text.171")}
          footer={
            <Action
              danger
              label={t("owner.text.173")}
              busy={noShow.isPending}
              onPress={() => noShow.mutate(person.id, { onSettled: () => setAsking(false) })}
            />
          }
        >
          <View className="gap-3 pb-3">
            <PersonRow
              person={person.person}
              detail={rules ? t("owner.trip.waited", { minutes: rules.wait_minutes }) : n(person.seats, "seat")}
              end={null}
            />
            <Note tone="warning">{t("owner.text.172")}</Note>
          </View>
        </Sheet>
      ) : null}
      {noShow.isError ? <Note tone="danger">{describeError(noShow.error, "mutation").message}</Note> : null}
    </Panel>
  );
}

/** D23: stars for everyone who travelled, saved together. */
function Completed({ ride }: { ride: DriverRide }) {
  const t = useT();
  const router = useRouter();
  const rate = useRatePassenger();
  const [stars, setStars] = useState<Record<string, number>>({});
  const [reporting, setReporting] = useState<Passenger | null>(null);
  const travelled = ride.passengers.filter((person) => person.status === "DROPPED");
  const picked = travelled.filter((person) => !person.rated && stars[person.id]);

  const [saved, setSaved] = useState(false);
  const [asked, setAsked] = useState(false);
  const left = saved ? [] : travelled.filter((person) => !person.rated);

  const save = async () => {
    setAsked(true);
    if (!picked.length) return;
    for (const person of picked) {
      try {
        await rate.mutateAsync({ bookingId: person.id, stars: stars[person.id]! });
      } catch {
        return;
      }
    }
    setStars({});
    setSaved(true);
  };

  return (
    <Page
      title={t("owner.text.182")}
      backTo={OWNER.rides}
      footer={
        left.length ? (
          <Action label={t("owner.v3.saveRatings")} busy={rate.isPending} onPress={() => void save()} />
        ) : (
          <Action label={t("owner.text.189")} onPress={() => router.replace(OWNER.home as never)} />
        )
      }
    >
      <Result icon={Check} title={t(travelled.length && !left.length ? "owner.v3.ratingsSaved" : "owner.text.183")} detail={routeTitle(ride.from_town, ride.to_town)} />
      <Panel>
        <Line strong alone label={t("owner.text.184")} value={formatMoney(ride.earned_paise)} />
        <LinkButton label={t("owner.receipt.view")} onPress={() => router.push(ownerRide(ride.id, "receipt") as never)} />
      </Panel>
      {rate.isError ? <Note tone="danger">{describeError(rate.error, "mutation").message}</Note> : null}
      {left.length ? <Heading>{t("owner.v3.ratePassengers")}</Heading> : null}
      {asked && left.length && !picked.length ? <Note tone="warning">{t("owner.trip.starFirst")}</Note> : null}
      {left.map((person) => (
        <Panel key={person.id}>
          <PersonRow person={person.person} end={null} />
          <Between className="flex-wrap">
            <StarRow value={stars[person.id] ?? 0} onChange={(value) => setStars((all) => ({ ...all, [person.id]: value }))} />
            <LinkButton danger label={t("owner.v3.report")} onPress={() => setReporting(person)} />
          </Between>
        </Panel>
      ))}
      <ReturnTripLink ride={ride} />
      <ReportSheet people={reporting ? [reporting] : null} onClose={() => setReporting(null)} />
    </Page>
  );
}

/** Set down whoever is still in the car, then finish. */
function FinalDrop({
  town,
  people,
  open,
  onClose,
  onDrop,
  onComplete,
  busy,
  children,
}: {
  town: string;
  people: readonly Passenger[];
  open: boolean;
  onClose: () => void;
  onDrop: (id: string) => void;
  onComplete: () => void;
  busy: boolean;
  /** What went wrong, if anything did. */
  children: ReactNode;
}) {
  const t = useT();
  if (!open) return null;
  return (
    <Sheet
      open
      onOpenChange={(next) => !next && onClose()}
      title={t("owner.v3.finalDrop")}
      footer={
        <Action
          label={t("owner.text.186")}
          busy={busy}
          disabled={people.some((person) => person.status === "ON_BOARD")}
          onPress={onComplete}
        />
      }
    >
      <View className="gap-3 pb-3">
        <Title>{town}</Title>
        {children}
        {people.length ? <DropRows people={people} onDrop={onDrop} /> : <Note>{t("owner.trip.noneAboard")}</Note>}
      </View>
    </Sheet>
  );
}

function DropRows({ people, onDrop }: { people: readonly Passenger[]; onDrop: (id: string) => void }) {
  const t = useT();
  const n = useCount();
  return people.map((person) => (
    <PersonRow
      key={person.id}
      person={person.person}
      detail={n(person.boarded_seats ?? person.seats, "seat")}
      end={
        person.status === "DROPPED" ? (
          <Tag tone="good" icon={Check} label={t("owner.v3.dropped")} />
        ) : (
          <LinkButton label={t("owner.text.191")} onPress={() => onDrop(person.id)} />
        )
      }
    />
  ));
}

function Trip({ ride, refetch, stale }: { ride: DriverRide; refetch: () => void; stale: boolean }) {
  const t = useT();
  const router = useRouter();
  const n = useCount();
  const setOff = useSetOff(ride.id);
  const arrive = useArrive(ride.id);
  const leave = useLeaveStop(ride.id);
  const complete = useCompleteRide(ride.id);
  const drop = useDropOff();
  const [locationOff, setLocationOff] = useState(false);
  const [sheet, setSheet] = useState<"sos" | "share" | "route" | null>(null);
  const [checking, setChecking] = useState(false);
  const [finishing, setFinishing] = useState(true);
  const wait = useTimeLeft(ride.passengers.find((person) => person.status === "BOOKED" && person.no_show_from)?.no_show_from, ride.server_now);
  const moving = ride.status === "HEADING" || ride.status === "ON_ROAD";
  const tracking = useTripPosition(ride);
  const failure = setOff.error ?? arrive.error ?? leave.error ?? complete.error ?? drop.error;

  if (ride.status === "COMPLETED") return <Completed ride={ride} />;

  const atStop = ride.status === "AT_STOP";
  const next = ride.status === "ON_ROAD" ? ride.current_stop + 1 : ride.current_stop;
  const index = Math.min(next, ride.stops.length - 1);
  const stop = ride.stops[index]!;
  const last = next >= ride.stops.length - 1;
  // The live trip stays up at the last stop, with the final drop-off over it.
  const final = atStop && last;
  const onRoad = ride.status === "ON_ROAD" || final;

  const off = ride.passengers.filter((person) => person.to_stop_id === stop.id && (person.status === "ON_BOARD" || person.status === "DROPPED"));
  const stillOn = off.filter((person) => person.status === "ON_BOARD");
  const here = ride.passengers.filter(
    (person) => person.from_stop_id === stop.id && ["BOOKED", "ON_BOARD", "NO_SHOW"].includes(person.status),
  );
  const on = here.filter((person) => person.status === "BOOKED");
  // Just arrived: nobody has been checked in yet, and the wait is running.
  const arrivedNow = atStop && ride.current_stop === 0 && !checking && on.length > 0 && on.length === here.length;
  const boarding = atStop && ride.current_stop === 0 && !arrivedNow;
  const pickup = ride.status === "OPEN" || ride.status === "HEADING" || arrivedNow;
  const aboard = ride.passengers.filter((person) => person.status === "ON_BOARD");

  // Nobody gets on or off at the next stop: reach it and go straight on.
  const passing = onRoad && !last && !stillOn.length && !on.length;
  const turnOnLocation = async () => {
    await allowLocation().catch(() => undefined);
    setLocationOff(false);
    tracking.retry();
  };
  const arrived = async () => {
    const place = await currentPlace().catch(() => null);
    setLocationOff(!place);
    if (place) arrive.mutate(place, passing ? { onSuccess: () => leave.mutate(stop.position ?? next) } : undefined);
  };

  const empty =
    atStop &&
    !on.length &&
    !stillOn.length &&
    !aboard.length &&
    here.some((person) => person.status === "NO_SHOW");
  const later = ride.passengers.filter((person) => person.status === "BOOKED");
  const waitingLater = later.length > 0;
  const nobody = waitingLater
    ? t("owner.empty.later", { seats: n(later.reduce((sum, each) => sum + each.seats, 0), "seat"), town: later[0]!.from_town })
    : t("owner.empty.none");
  const offline = stale && ride.status === "ON_ROAD";

  const step = () => {
    if (offline) return { label: t("owner.trip.reconnect"), icon: RotateCw, busy: false, run: refetch, off: false };
    if (arrivedNow) return { label: t("owner.v3.boardPassengers"), icon: ArrowRight, busy: false, run: () => setChecking(true), off: false };
    if (final) return { label: t("owner.v3.arriveDestination"), icon: MapPin, busy: complete.isPending, run: () => setFinishing(true), off: false };
    if (ride.status === "OPEN") {
      return {
        label: t("owner.text.140"),
        icon: ArrowRight,
        busy: setOff.isPending,
        run: () => void currentPlace().catch(() => null).then(() => setOff.mutate(undefined)),
        off: !ride.can_start,
      };
    }
    if (moving) {
      return {
        label: t(!onRoad ? "owner.text.185" : last ? "owner.v3.arriveDestination" : passing ? "owner.v3.continuePast" : "owner.v3.arriveStop"),
        icon: onRoad ? MapPin : ArrowRight,
        busy: arrive.isPending || leave.isPending,
        run: () => void arrived(),
        off: false,
      };
    }
    return {
      label: t(empty ? (waitingLater ? "owner.empty.onward" : "owner.empty.end") : boarding ? "owner.v3.startTrip" : "owner.text.139"),
      icon: boarding ? Navigation : ArrowRight,
      busy: leave.isPending,
      run: () => leave.mutate(stop.position ?? next),
      off: stillOn.length > 0 || on.length > 0,
    };
  };
  const action = step();

  const sos = <HeaderButton danger label={t("owner.text.179")} icon={ShieldAlert} onPress={() => setSheet("sos")} />;
  const Icon = action.icon;
  const eta = ride.next_eta_seconds;

  const notes = (
    <>
      {stale ? <Note tone="warning" icon={WifiOff}>{t("owner.text.194")}</Note> : null}
      {locationOff || tracking.off ? (
        <>
          <Note tone="warning">{t(locationOff ? "owner.text.195" : "owner.track.off")}</Note>
          <Outline icon={MapPin} label={t("owner.track.turnOn")} onPress={() => void turnOnLocation()} />
        </>
      ) : null}
      {failure && isApiRequestError(failure) ? <Note tone="danger">{describeError(failure, "mutation").message}</Note> : null}
    </>
  );

  return (
    <Page
      title={t(boarding ? "owner.v3.boardPassengers" : atStop ? "owner.text.135" : onRoad ? "owner.text.201" : "owner.text.112")}
      backTo={ownerRide(ride.id)}
      actions={onRoad ? <View className="flex-row"><HeaderButton label={t("owner.v3.shareTrip")} icon={Share2} onPress={() => setSheet("share")} />{sos}</View> : pickup ? sos : undefined}
      map={
        pickup || onRoad ? (
          <OwnerMap
            ride={ride}
            onExpand={() => setSheet("route")}
            label={arrivedNow ? t("owner.trip.atPickup") : eta === null || final ? null : t(!onRoad ? "owner.v3.away" : last ? "owner.v3.left" : "owner.v3.toStop", { time: awayText(eta) })}
          />
        ) : undefined
      }
      refreshing={false}
      onRefresh={refetch}
      footer={
        <Action icon={Icon} label={action.label} busy={action.busy} disabled={action.off} onPress={action.run} />
      }
    >
      {pickup ? (
        <>
          <Panel>
            <Caption>{moment(stop.planned_at)}</Caption>
            <Title detail={stop.town}>{arrivedNow ? t("owner.text.183") : stop.meeting_point}</Title>
            {arrivedNow && on.some((person) => person.no_show_from) ? <Line label={t("owner.trip.waitNoShow")} value={countdownText(wait)} /> : null}
            {notes}
            <Rule />
            {here.map((person) => (
              <PersonRow
                key={person.id}
                person={person.person}
                detail={`${n(person.seats, "seat")} · ${person.to_town}`}
                end={<MessageButton rideId={ride.id} person={person} />}
              />
            ))}
            <MessagePassengers rideId={ride.id} people={here} />
            <LinkButton icon={Navigation} label={t("owner.text.190")} onPress={() => setSheet("route")} />
          </Panel>
        </>
      ) : null}

      {boarding ? (
        <>
          <Title detail={moment(stop.planned_at)}>{stop.meeting_point}</Title>
          <Note icon={ShieldCheck}>{t("owner.text.198")}</Note>
          {notes}
          {empty ? <Note tone="warning" icon={UserRoundX}>{nobody}</Note> : null}
          {here.map((person) => (
            <Boarding key={person.id} ride={ride} person={person} />
          ))}
          {empty ? null : <LinkButton icon={Headset} label={t("owner.v3.cantGetPin")} onPress={openSupportCall} />}
        </>
      ) : null}

      {onRoad ? (
        <>
          <Panel>
            <Caption>{last ? t("owner.v3.finalDrop") : t("owner.v3.stopOf", { at: index, of: ride.stops.length - 2 })}</Caption>
            <Title detail={stop.meeting_point}>{stop.town}</Title>
            {notes}
            {off.length || on.length ? (
              <>
                <Line label={t("owner.text.196")} value={n(off.reduce((sum, each) => sum + (each.boarded_seats ?? each.seats), 0), "seat")} />
                {last ? null : <Line label={t("owner.v3.gettingOn")} value={n(on.reduce((sum, each) => sum + each.seats, 0), "seat")} />}
              </>
            ) : (
              <Note>{t("owner.v3.nobodyHere")}</Note>
            )}
            <View className="flex-row gap-2">
              <MessagePassengers button rideId={ride.id} people={[...aboard, ...on]} />
              <Outline grow icon={ShieldCheck} label={t("owner.v3.safety")} onPress={() => router.push(`${OWNER.safety}?ride=${ride.id}` as never)} />
            </View>
          </Panel>
          <RideSummary departsAt={ride.departs_at} stops={stopsOf(ride)} car={carOf(ride)} />
        </>
      ) : null}

      {atStop && !final && ride.current_stop > 0 ? (
        <>
          <Title detail={t("owner.v3.dropFirst")}>{stop.town}</Title>
          {notes}
          <Heading>{t("owner.text.196")}</Heading>
          {off.length ? (
            <Panel>
              <DropRows people={off} onDrop={(id) => drop.mutate(id)} />
            </Panel>
          ) : (
            <Note>{t("owner.v3.nobodyOff")}</Note>
          )}
          <Heading>{t("owner.v3.gettingOn")}</Heading>
          {!here.length ? <Note>{t("owner.v3.nobodyOn")}</Note> : null}
          {stillOn.length ? (
            <>
              {on.length ? (
                <Panel>
                  {on.map((person) => (
                    <PersonRow key={person.id} person={person.person} detail={t("owner.v3.waitingSeat")} end={null} />
                  ))}
                </Panel>
              ) : null}
              <Note icon={Armchair}>{t("owner.text.197")}</Note>
            </>
          ) : (
            <>
              {here.map((person) => (
                <Boarding key={person.id} ride={ride} person={person} />
              ))}
              {here.length ? <LinkButton icon={Headset} label={t("owner.v3.cantGetPin")} onPress={openSupportCall} /> : null}
            </>
          )}
          {empty ? <Note tone="warning" icon={UserRoundX}>{nobody}</Note> : null}
        </>
      ) : null}
      <FinalDrop
        town={stop.town}
        people={off}
        open={final && finishing && sheet === null}
        onClose={() => setFinishing(false)}
        onDrop={(id) => drop.mutate(id)}
        onComplete={() => complete.mutate(undefined)}
        busy={complete.isPending}
      >
        {notes}
      </FinalDrop>
      <RouteSheet ride={ride} stops={stopsOf(ride)} to={stop} open={sheet === "route"} onClose={() => setSheet(null)} />
      <SosSheet ride={ride} open={sheet === "sos"} onClose={() => setSheet(null)} />
      <ShareSheet ride={ride} open={sheet === "share"} onClose={() => setSheet(null)} />
    </Page>
  );
}

export function OwnerTripScreen({ rideId }: { rideId: string }) {
  const t = useT();
  return (
    <WithRide rideId={rideId} title={t("owner.text.187")}>
      {(ride, refetch, stale) => <Trip ride={ride} refetch={refetch} stale={stale} />}
    </WithRide>
  );
}
