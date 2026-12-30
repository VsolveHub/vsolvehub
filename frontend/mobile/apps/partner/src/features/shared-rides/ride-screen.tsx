// D12 ride details, D14 cancelling, and the frame every one-ride page loads in.
import { useT } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { Check, Clock3, Pencil } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { View } from "react-native";

import { useCancelRide, useDriverRide, type DriverRide } from "./api";
import {
  Action, Heading, Line, LinkButton, Note, Outline, Page, PageState, Panel, PersonRow, PickRow, Result, Title, useCount,
} from "./kit";
import { MessageButton, MessagePassengers } from "./messages";
import { clock, moment, routeTitle } from "./model";
import { ReturnTripLink } from "./return-link";
import { RideSummary, SeatsBySection } from "./ride-summary";
import { OWNER, ownerRide } from "./routes";

export function WithRide({
  rideId,
  title,
  children,
}: {
  rideId: string;
  title: string;
  children: (ride: DriverRide, refetch: () => void, stale: boolean) => ReactNode;
}) {
  const ride = useDriverRide(rideId);
  if (ride.data) return <>{children(ride.data, () => void ride.refetch(), ride.isError)}</>;
  if (ride.isPending) return <PageState title={title} backTo={OWNER.rides} />;
  return <PageState title={title} backTo={OWNER.rides} error={ride.error} onRetry={() => void ride.refetch()} />;
}

export const stopsOf = (ride: DriverRide) =>
  ride.stops.map((stop) => ({
    key: stop.id,
    title: stop.town,
    detail: stop.meeting_point,
    time: clock(stop.planned_at),
    passed: stop.left_at !== null,
  }));

export const carOf = (ride: DriverRide) => ({
  name: ride.car_name,
  plate: ride.car_registration,
  photoUrl: ride.car_photo_url,
});

function Details({ ride, refetch, published }: { ride: DriverRide; refetch: () => void; published: boolean }) {
  const t = useT();
  const router = useRouter();
  const n = useCount();
  const go = (path: string) => () => router.push(path as never);
  const open = ride.status === "OPEN";
  const under = ride.status === "HEADING" || ride.status === "AT_STOP" || ride.status === "ON_ROAD";
  const action = under
    ? { label: t("owner.text.139"), path: ownerRide(ride.id, "trip") }
    : open && ride.can_start && ride.is_booked
      ? { label: t("owner.text.140"), path: ownerRide(ride.id, "trip") }
      : open && ride.is_booked
        ? { label: t("owner.text.126"), path: OWNER.requests }
        : { label: t("owner.text.35"), path: OWNER.rides };
  return (
    <Page
      title={t("owner.text.141")}
      backTo={OWNER.rides}
      refreshing={false}
      onRefresh={refetch}
      footer={
        <Action label={action.label} onPress={go(action.path)} />
      }
    >
      {published && open ? <Note tone="good">{t("owner.published")}</Note> : null}
      {ride.status === "CANCELLED" ? <Note tone="warning">{t("owner.text.156")}</Note> : null}
      <RideSummary departsAt={ride.departs_at} stops={stopsOf(ride)} car={carOf(ride)} />
      {open && !ride.is_booked ? <Note tone="warning">{t("owner.text.157")}</Note> : null}
      {open && ride.is_booked && !ride.can_start ? (
        <Note icon={Clock3}>
          {t("owner.v3.pickupOpensBefore", {
            minutes: Math.round((Date.parse(ride.departs_at) - Date.parse(ride.start_opens_at)) / 60_000),
          })}
        </Note>
      ) : null}
      <SeatsBySection sections={ride.sections} />
      {ride.passengers.length ? (
        <Panel>
          <Heading>{t("owner.v3.passengerList")}</Heading>
          {ride.passengers.map((person) => (
            <PersonRow
              key={person.id}
              person={person.person}
              detail={`${routeTitle(person.from_town, person.to_town)} · ${n(person.seats, "seat")}`}
              end={<MessageButton rideId={ride.id} person={person} />}
            />
          ))}
          <MessagePassengers rideId={ride.id} people={ride.passengers} />
        </Panel>
      ) : null}
      {ride.status === "COMPLETED" ? (
        <View className="gap-1">
          <Outline label={t("owner.receipt.view")} onPress={go(ownerRide(ride.id, "receipt"))} />
          <ReturnTripLink ride={ride} />
        </View>
      ) : null}
      {open ? (
        <View className="flex-row items-center gap-2">
          <Outline grow icon={Pencil} label={t("owner.text.81")} onPress={go(ownerRide(ride.id, "edit"))} />
          <LinkButton danger label={t("owner.text.143")} onPress={go(ownerRide(ride.id, "cancel"))} />
        </View>
      ) : null}
    </Page>
  );
}

export function OwnerRideScreen({ rideId, published = false }: { rideId: string; published?: boolean }) {
  const t = useT();
  return (
    <WithRide rideId={rideId} title={t("owner.text.141")}>
      {(ride, refetch) => <Details ride={ride} refetch={refetch} published={published} />}
    </WithRide>
  );
}

const REASONS = [
  { value: "VEHICLE_PROBLEM", label: "owner.v3.vehicleProblem" },
  { value: "EMERGENCY", label: "owner.v3.personalEmergency" },
  { value: "PLANS_CHANGED", label: "owner.v3.plansChanged" },
  { value: "OTHER", label: "owner.text.147" },
] as const;

function Cancel({ ride }: { ride: DriverRide }) {
  const t = useT();
  const router = useRouter();
  const cancel = useCancelRide(ride.id);
  const [reason, setReason] = useState<(typeof REASONS)[number]["value"]>("VEHICLE_PROBLEM");
  const mine = () => router.replace(OWNER.rides as never);
  if (ride.status === "CANCELLED") {
    return (
      <Page
        title={t("owner.text.143")}
        backTo={OWNER.rides}
        footer={
          <Action label={t("owner.text.35")} onPress={mine} />
        }
      >
        <Result icon={Check} title={t("owner.text.148")} detail={t("owner.text.149")} />
      </Page>
    );
  }
  const seats = ride.passengers.reduce((total, person) => total + person.seats, 0);
  return (
    <Page
      title={t("owner.text.143")}
      backTo={ownerRide(ride.id)}
      footer={
        <>
          <LinkButton label={t("owner.text.150")} onPress={() => router.back()} />
          <Action danger label={t("owner.text.153")} busy={cancel.isPending} onPress={() => cancel.mutate(reason)} />
        </>
      }
    >
      {cancel.isError ? <Note tone="danger">{t("owner.text.159")}</Note> : null}
      <Title detail={moment(ride.departs_at)}>{routeTitle(ride.from_town, ride.to_town)}</Title>
      <Panel>
        <Line label={t("owner.text.151")} value={String(seats)} />
        <Line label={t("owner.text.152")} value={t(seats ? "owner.text.163" : "owner.text.164")} />
      </Panel>
      <Note tone="warning">{t("owner.text.160")}</Note>
      <Panel>
        <Heading>{t("owner.text.161")}</Heading>
        {REASONS.map((option) => (
          <PickRow key={option.value} label={t(option.label)} on={reason === option.value} onPress={() => setReason(option.value)} />
        ))}
      </Panel>
    </Page>
  );
}

export function OwnerCancelScreen({ rideId }: { rideId: string }) {
  const t = useT();
  return (
    <WithRide rideId={rideId} title={t("owner.text.143")}>
      {(ride) => <Cancel ride={ride} />}
    </WithRide>
  );
}
