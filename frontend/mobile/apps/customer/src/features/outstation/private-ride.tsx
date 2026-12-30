// A private trip's own pages: C31 booked, C32 finding a captain, C33 on the way and live,
// C34 finished, with C35 cancelling. The ride itself is the same ride the server runs for Rides.
import { Field, Select, Text, formatMoney } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { CalendarCheck, CarFront, Check, CircleSlash, Clock3, Phone, Repeat2, Share2, ShieldAlert, ShieldCheck } from "lucide-react-native";
import { useState } from "react";
import { Linking, Share, View } from "react-native";

import { placeParts } from "@/features/rides/place-parts";
import { cancelRide, rateCaptain, rideKey, type Ride } from "@/features/rides/queries";
import { NO_CAPTAIN_TEXT, RIDER_CANCEL_REASONS, canRiderCancel, cancelledText, firstName, liveHeadline, rideStage, shareTripText } from "@/features/rides/ride-stage";
import { CodeCard } from "@/features/rides/screens/CodeCard";
import { RideMap } from "@/features/rides/screens/RideMap";
import { SafetySheet, useAfterClose, useRiderSos } from "@/features/rides/screens/ride-parts";
import { VEHICLES } from "@/features/rides/vehicles";
import { BottomSheet as Sheet, ContactButton, MainButton, RatedStars, StarPicker } from "@/features/pickup-drop";

import {
  Between,
  Line,
  LinkButton,
  Note,
  Page,
  Panel,
  Path,
  PersonRow,
  Result,
  Row,
  Rule,
  Small,
  Steps,
  Tag,
  Title,
  HeaderButton,
  useOpenings,
  type PathStop,
} from "./kit";
import { clock, moment, routeTitle, townOf, type Place } from "./model";
import { BOOKINGS_PATH, CARS_PATH, PRIVATE_PATH } from "./routes";
import { choosePlace, useOutstation } from "./store";

const LEGS = ["Outbound", "Reached", "Waiting", "Return"];
const LEG_AT = { OUTBOUND: 0, REACHED: 1, WAITING: 2, RETURNING: 3 } as const;

function stopsOf(ride: Ride): PathStop[] {
  const places = [ride.pickup.address, ...ride.stops.map((stop) => stop.address), ride.drop.address];
  return places.map((address, at) => {
    const { name, rest } = placeParts(address);
    return {
      key: `${at}`,
      title: name,
      detail: at && at < places.length - 1 ? `Stop ${at}` : rest,
      time: at === 0 && ride.pickup_at ? clock(ride.pickup_at) : undefined,
    };
  });
}

function placeOf(address: string, latitude: string, longitude: string): Place {
  return { name: placeParts(address).name, address, latitude: Number(latitude), longitude: Number(longitude) };
}

function tripRoute(ride: Ride): string {
  return routeTitle(townOf(ride.pickup.address), townOf(ride.drop.address));
}

function receiptText(ride: Ride): string {
  return [
    `VSolve private cab receipt · #${ride.id.slice(0, 8).toUpperCase()}`,
    tripRoute(ride),
    ...ride.fare_lines.map((line) => `${line.text}: ${formatMoney(line.amount_paise)}`),
    `Paid to captain: ${formatMoney(ride.final_fare_paise ?? ride.fare_paise)}`,
  ].join("\n");
}

/** What was booked: the way, the times and the price. */
export function PrivateSummary({ ride }: { ride: Ride }) {
  return (
    <Panel>
      <Between>
        <Tag icon={CarFront} label={ride.round_trip ? "Round trip" : "One way"} />
        <Small>{`#${ride.id.slice(0, 8).toUpperCase()}`}</Small>
      </Between>
      <Path stops={stopsOf(ride)} />
      {ride.pickup_at ? <Line label="Leave" value={moment(ride.pickup_at)} /> : null}
      {ride.round_trip && ride.return_at ? <Line label="Return" value={moment(ride.return_at)} /> : null}
      {ride.toll_estimate_paise !== null ? (
        <Line label="Estimated tolls" value={formatMoney(ride.toll_estimate_paise)} />
      ) : null}
      <Line
        strong
        label={[VEHICLES[ride.vehicle_type]?.name ?? ride.vehicle_type, ride.billed_km ? `${ride.billed_km} km` : ""]
          .filter(Boolean)
          .join(" · ")}
        value={formatMoney(ride.final_fare_paise ?? ride.fare_paise)}
      />
    </Panel>
  );
}

/** Who drives, in what, and how to reach them. */
function Captain({ ride, onSafety }: { ride: Ride; onSafety?: () => void }) {
  const { captain } = ride;
  if (!captain) return null;
  const { vehicle } = captain;
  // The whole plate and the number are the rider's only while the trip runs.
  const live = onSafety !== undefined;
  const plate = live ? vehicle.registration_number : `•••• ${vehicle.registration_number}`;
  return (
    <>
      <PersonRow
        person={{ name: captain.name, photo_url: captain.photo_url, rating: captain.rating ?? null }}
        detail={`${[vehicle.colour, vehicle.make_model].filter(Boolean).join(" ")} · ${plate}`}
      />
      {live ? (
        <View className="flex-row gap-2">
          {captain.phone_number ? (
            <ContactButton outline label="Call" icon={Phone} onPress={() => void Linking.openURL(`tel:${captain.phone_number}`)} />
          ) : null}
          <ContactButton outline label="Safety" icon={ShieldCheck} onPress={onSafety} />
        </View>
      ) : null}
    </>
  );
}

/** C35. Why, before the cab is given up. */
function CancelTripSheet({
  ride,
  open,
  pending,
  error,
  onClose,
  onCancel,
}: {
  ride: Ride;
  open: boolean;
  pending: boolean;
  error: unknown;
  onClose: () => void;
  onCancel: (reason: string) => void;
}) {
  const [reason, setReason] = useState(RIDER_CANCEL_REASONS[0]!.code);
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title="Cancel private trip"
      footer={
        <>
          <LinkButton label="Keep trip" onPress={onClose} />
          <MainButton destructive loading={pending} onPress={() => onCancel(reason)}>
            Cancel trip
          </MainButton>
        </>
      }
    >
      <View className="gap-4 pb-3">
        <PrivateSummary ride={ride} />
        <Field label="Reason" showOptional={false}>
          <Select
            value={reason}
            options={RIDER_CANCEL_REASONS.map(({ code, label }) => ({ value: code, label }))}
            onChange={(event) => setReason(event.target.value)}
          />
        </Field>
        {error ? (
          <Note tone="danger">{describeError(error, "mutation").message}</Note>
        ) : (
          <Note>No cancellation charge applies.</Note>
        )}
      </View>
    </Sheet>
  );
}

/** The captain's trip back to where they were picked up, filled into a new private trip. */
function ReturnTripCard({ ride }: { ride: Ride }) {
  const router = useRouter();
  const set = useOutstation((state) => state.set);
  if (ride.round_trip || !ride.drop.latitude || !ride.drop.longitude) return null;
  const book = () => {
    set({ mode: "private", from: null, to: null, stops: [], leaveAt: null, roundTrip: false, returnAt: null });
    choosePlace("from", placeOf(ride.drop.address, ride.drop.latitude!, ride.drop.longitude!));
    choosePlace("to", placeOf(ride.pickup.address, ride.pickup.latitude, ride.pickup.longitude));
    router.push(PRIVATE_PATH as never);
  };
  return (
    <Panel>
      <Row icon={Repeat2} title="Book return trip" detail={routeTitle(townOf(ride.drop.address), townOf(ride.pickup.address))} onPress={book} />
    </Panel>
  );
}

function words(ride: Ride): { title: string; detail: string } {
  const stage = rideStage(ride.state);
  const name = ride.captain ? firstName(ride.captain.name) : "Your captain";
  if (stage === "coming") return { title: liveHeadline(ride)?.headline ?? "Captain on the way", detail: placeParts(ride.pickup.address).name };
  if (stage === "arrived") return { title: `${name} has arrived`, detail: placeParts(ride.pickup.address).name };
  switch (ride.round_trip_stage) {
    case "REACHED":
      return { title: "Destination reached", detail: tripRoute(ride) };
    case "WAITING":
      return { title: "Waiting for your return", detail: ride.return_at ? moment(ride.return_at) : tripRoute(ride) };
    case "RETURNING":
      return { title: `Returning to ${townOf(ride.pickup.address)}`, detail: tripRoute(ride) };
    default:
      return { title: `On the way to ${townOf(ride.drop.address)}`, detail: tripRoute(ride) };
  }
}

export function PrivateTripScreen({ ride, onDone }: { ride: Ride; onDone: () => void }) {
  const router = useRouter();
  const client = useQueryClient();
  const stage = rideStage(ride.state);
  const [choosingReason, setChoosingReason] = useState(false);
  const [safetyOpen, setSafetyOpen] = useState(false);
  const [stars, setStars] = useState(0);
  const cancelKey = useOpenings(choosingReason);
  const afterSafety = useAfterClose();
  const sos = useRiderSos(ride);
  const cancel = useMutation({
    mutationFn: (reason: string) => cancelRide(ride.id, reason),
    onSuccess: (cancelled) => {
      client.setQueryData(rideKey(ride.id), cancelled);
      void client.invalidateQueries({ queryKey: ["rides", "booked"] });
      void client.invalidateQueries({ queryKey: ["rides", "history"] });
      setChoosingReason(false);
    },
  });
  const rate = useMutation({
    mutationFn: () => rateCaptain(ride.id, stars),
    onSuccess: () => client.setQueryData<Ride>(rideKey(ride.id), (old) => (old ? { ...old, my_rating: stars } : old)),
  });
  const share = () => void Share.share({ message: shareTripText(ride) }).catch(() => undefined);
  const [checking, setChecking] = useState(false);
  const check = async () => {
    setChecking(true);
    await client.invalidateQueries({ queryKey: rideKey(ride.id) });
    setChecking(false);
  };
  const canCancel = canRiderCancel(stage);
  const cancelLink = canCancel ? <LinkButton danger label="Cancel trip" onPress={() => setChoosingReason(true)} /> : null;
  const cancelSheet = canCancel ? (
    <CancelTripSheet
      key={cancelKey}
      ride={ride}
      open={choosingReason}
      pending={cancel.isPending}
      error={cancel.isError ? cancel.error : null}
      onClose={() => setChoosingReason(false)}
      onCancel={(reason) => cancel.mutate(reason)}
    />
  ) : null;
  const failure = cancel.isError && !choosingReason ? describeError(cancel.error, "mutation").message : null;
  const set = useOutstation((state) => state.set);
  // The same trip again, leaving now: back to the cars for fresh prices, or to the form to
  // choose another time.
  const refill = () =>
    set({
      mode: "private",
      from: placeOf(ride.pickup.address, ride.pickup.latitude, ride.pickup.longitude),
      to: placeOf(ride.drop.address, ride.drop.latitude ?? "", ride.drop.longitude ?? ""),
      stops: ride.stops.map((stop) => placeOf(stop.address, stop.latitude, stop.longitude)),
      leaveAt: null,
      roundTrip: ride.round_trip,
      returnAt: ride.round_trip && ride.return_at ? new Date(ride.return_at).getTime() : null,
    });
  const again = () => {
    refill();
    router.replace(CARS_PATH as never);
  };
  const changeDeparture = () => {
    refill();
    router.replace(PRIVATE_PATH as never);
  };
  const done = (
    <MainButton onPress={onDone}>
      Done
    </MainButton>
  );

  if (stage === "booked") {
    return (
      <Page title="Booked for later" backTo={BOOKINGS_PATH} footer={done}>
        <Result icon={CalendarCheck} title="Your cab is booked" detail={ride.pickup_at ? moment(ride.pickup_at) : undefined} />
        <PrivateSummary ride={ride} />
        <Note icon={Clock3}>
          {ride.search_starts_at
            ? `We look for your captain from ${moment(ride.search_starts_at)} and send you their details. Free to cancel until the trip starts.`
            : "We assign your captain before pickup and send you their details. Free to cancel until the trip starts."}
        </Note>
        {failure ? <Note tone="danger">{failure}</Note> : null}
        {cancelLink}
        {cancelSheet}
      </Page>
    );
  }

  if (stage === "searching" || stage === "no_captain") {
    const none = stage === "no_captain";
    return (
      <Page
        title="Captain search"
        backTo={BOOKINGS_PATH}
        map={<View className="h-[300px]"><RideMap ride={ride} /></View>}
        footer={
          none ? (
            <>
              <LinkButton label="Try again" onPress={again} />
              <MainButton onPress={changeDeparture}>
                Change departure
              </MainButton>
            </>
          ) : (
            <>
              {cancelLink}
              <MainButton loading={checking} onPress={() => void check()}>
                Check status
              </MainButton>
            </>
          )
        }
      >
        <Panel className="p-4 shadow-md">
          <Title
            detail={
              none
                ? `${NO_CAPTAIN_TEXT} You haven’t been charged.`
                : ride.searching_again
                  ? "Your captain had to cancel. We’re finding you another one."
                  : "We’ll let you know as soon as a captain accepts."
            }
          >
            {none ? "No captains available" : ride.searching_again ? "Finding another captain" : "Finding your captain"}
          </Title>
          {ride.searching_again ? <Note>{`Your fare stays at ${formatMoney(ride.fare_paise)}. You don’t need to book again.`}</Note> : null}
        </Panel>
        <PrivateSummary ride={ride} />
        {cancelSheet}
      </Page>
    );
  }

  if (stage === "pay") {
    const paid = ride.payment_status === "COLLECTED";
    const captain = ride.captain;
    return (
      <Page
        title="Trip finished"
        backTo={BOOKINGS_PATH}
        footer={
          captain && ride.my_rating === null ? (
            <>
              <LinkButton label="Done" onPress={onDone} />
              <MainButton disabled={!stars} loading={rate.isPending} onPress={() => rate.mutate()}>
                Submit rating
              </MainButton>
            </>
          ) : (
            done
          )
        }
      >
        <Result icon={Check} title={paid ? "Payment recorded" : "You’ve arrived"} detail={tripRoute(ride)} />
        <Panel>
          {ride.fare_lines.map((line) => (
            <Line key={line.code} label={line.text} value={formatMoney(line.amount_paise)} />
          ))}
          <Line
            strong
            label={paid ? "Paid to captain" : "Pay your captain"}
            value={formatMoney(ride.final_fare_paise ?? ride.fare_paise)}
          />
          <Small>{paid ? "Thank you." : "Cash or UPI. Your captain marks it paid."}</Small>
        </Panel>
        {captain ? (
          <Panel>
            <Captain ride={ride} />
            {ride.my_rating === null ? (
              <View className="items-start">
                <StarPicker
                  label="Rate your captain"
                  stars={stars}
                  disabled={rate.isPending}
                  onChange={setStars}
                  describe={(value) => `${value} ${value === 1 ? "star" : "stars"}`}
                />
              </View>
            ) : ride.my_rating ? (
              <RatedStars stars={ride.my_rating} />
            ) : null}
            {rate.isError ? <Note tone="danger">{describeError(rate.error, "mutation").message}</Note> : null}
          </Panel>
        ) : null}
        {paid ? (
          <LinkButton
            label="Share receipt"
            icon={Share2}
            onPress={() => void Share.share({ message: receiptText(ride) }).catch(() => undefined)}
          />
        ) : null}
        <ReturnTripCard ride={ride} />
      </Page>
    );
  }

  if (stage !== "coming" && stage !== "arrived" && stage !== "in_trip") {
    return (
      <Page title="Private trip" backTo={BOOKINGS_PATH} footer={done}>
        <Result icon={CircleSlash} tone="warn" title="Trip cancelled" detail={`${cancelledText(ride.cancelled_by)} No payment was collected.`} />
        <PrivateSummary ride={ride} />
      </Page>
    );
  }

  const { title, detail } = words(ride);
  const pickup = stage !== "in_trip";
  return (
    <Page
      title="Private trip"
      backTo={BOOKINGS_PATH}
      actions={
        <View className="flex-row">
          <HeaderButton label="Share trip" icon={Share2} onPress={share} />
          <HeaderButton danger label="Safety tools" icon={ShieldAlert} onPress={() => setSafetyOpen(true)} />
        </View>
      }
      map={<View className="h-[300px]"><RideMap ride={ride} /></View>}
    >
      <Panel className="gap-3.5 p-4 shadow-md">
        <Title detail={detail}>{title}</Title>
        {pickup ? (
          <CodeCard
            code={ride.otp ? { key: "start", title: "Start code", hint: "Give this code to your captain at pickup.", code: ride.otp } : null}
          />
        ) : null}
        {stage === "arrived" ? <Text className="text-sm text-text-secondary">Waiting beyond the free minutes is added to your fare.</Text> : null}
        <Rule />
        <Captain ride={ride} onSafety={() => setSafetyOpen(true)} />
      </Panel>
      {ride.round_trip ? (
        <Panel>
          <Steps
            steps={LEGS.map((leg) => ({ title: leg }))}
            done={ride.round_trip_stage ? LEG_AT[ride.round_trip_stage] : 0}
          />
        </Panel>
      ) : null}
      <PrivateSummary ride={ride} />
      {failure ? <Note tone="danger">{failure}</Note> : null}
      {cancelLink}
      {cancelSheet}
      <SafetySheet
        open={safetyOpen}
        onOpenChange={setSafetyOpen}
        onDismiss={afterSafety.onDismiss}
        parcel={false}
        onSos={() => {
          setSafetyOpen(false);
          afterSafety.schedule(() => void sos.ask());
        }}
        share={() => {
          setSafetyOpen(false);
          afterSafety.schedule(share);
        }}
      />
      {sos.sheet}
    </Page>
  );
}
