// D11, every ride the owner has posted.
import { Button, formatMoney, useT } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { CalendarX, CarFront, Check, Plus, Repeat2 } from "lucide-react-native";
import { useState } from "react";

import { fetchDriverRide, useDriverHome, useDriverRides, type DriverRideRow } from "./api";
import { loadRide } from "./draft";
import { Action, Arrow, Empty, ListLoading, Note, Page, Panel, Row, Rows, Segments } from "./kit";
import { dayOf, dayText, postingClosed, routeTitle } from "./model";
import { isUnderWay, NextRideCard, RideCard } from "./ride-card";
import { OWNER, ownerRide } from "./routes";

export function OwnerRidesScreen({ past = false }: { past?: boolean }) {
  const t = useT();
  const router = useRouter();
  const [tab, setTab] = useState<"upcoming" | "past">(past ? "past" : "upcoming");
  const [failed, setFailed] = useState(false);
  const rides = useDriverRides(tab);
  const closed = postingClosed(useDriverHome({ watch: false }).data);
  const go = (path: string) => router.push(path as never);
  const post = () => go(OWNER.post);
  const list = rides.data ?? [];
  // The one under way, else the soonest, leads.
  const next = list.find(isUnderWay) ?? [...list].sort((a, b) => a.departs_at.localeCompare(b.departs_at))[0];

  const postBack = (ride: DriverRideRow) => {
    setFailed(false);
    fetchDriverRide(ride.id)
      .then((full) => {
        loadRide(full, true);
        go(OWNER.post);
      })
      .catch(() => setFailed(true));
  };

  return (
    <Page
      title={t("owner.text.35")}
      backTo={OWNER.home}
      dock="rides"
      refreshing={rides.isRefetching}
      onRefresh={() => void rides.refetch()}
      footer={
        <Action icon={Plus} label={t("owner.text.38")} disabled={closed} onPress={post} />
      }
    >
      <Segments
        label={t("owner.text.35")}
        options={[
          { value: "upcoming", label: t("owner.text.165") },
          { value: "past", label: t("owner.text.166") },
        ]}
        chosen={tab}
        onChoose={setTab}
      />
      {rides.isError ? <Note tone="warning">{t("owner.text.168")}</Note> : null}
      {failed ? <Note tone="warning">{t("owner.text.44")}</Note> : null}
      {rides.isPending ? <ListLoading /> : null}
      {rides.data?.length === 0 ? (
        <Empty icon={CarFront} title={t(tab === "past" ? "owner.text.169" : "owner.text.170")} action={closed ? undefined : t("owner.text.38")} onPress={post} />
      ) : null}
      {tab === "upcoming" && next ? (
        <>
          <NextRideCard ride={next} onOpen={() => go(ownerRide(next.id))} onStart={() => go(ownerRide(next.id, "trip"))} />
          {list
            .filter((ride) => ride.id !== next.id)
            .map((ride) => (
              <RideCard key={ride.id} ride={ride} onPress={() => go(ownerRide(ride.id))} />
            ))}
          <Panel>
            <Row
              icon={Repeat2}
              title={t("owner.v3.returnTrip")}
              detail={routeTitle(next.to_town, next.from_town)}
              end={<Arrow />}
              onPress={() => postBack(next)}
            />
          </Panel>
        </>
      ) : null}
      {tab === "past" ? (
        <Rows>
          {list.map((ride) => {
            const cancelled = ride.status === "CANCELLED";
            return (
              <Row
                key={ride.id}
                icon={cancelled ? CalendarX : Check}
                title={cancelled ? t("owner.rides.cancelled") : routeTitle(ride.from_town, ride.to_town)}
                detail={
                  cancelled
                    ? `${dayText(dayOf(ride.departs_at))} · ${routeTitle(ride.from_town, ride.to_town)}`
                    : `${t("owner.text.137")} · ${formatMoney(ride.earned_paise)}`
                }
                end={<Arrow />}
                onPress={() => go(ownerRide(ride.id, cancelled ? "cancel" : "receipt"))}
              />
            );
          })}
        </Rows>
      ) : null}
      {rides.hasNextPage ? (
        <Button variant="ghost" loading={rides.isFetchingNextPage} onPress={() => void rides.fetchNextPage()}>
          {t("owner.text.167")}
        </Button>
      ) : null}
    </Page>
  );
}
