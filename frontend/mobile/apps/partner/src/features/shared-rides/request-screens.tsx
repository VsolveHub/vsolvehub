// D15 requests, D16 one request, D17 waiting for its payment.
import { Sheet, Text, formatMoney, useT } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { Armchair, Check, CircleAlert, Inbox, Timer, TimerOff } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { useApprove, useDecline, useDriverHome, useRequests, type DriverRide } from "./api";
import {
  Action, Arrow, Between, ClockPanel, Empty, Heading, Line, LinkButton, ListLoading, Note, Page, Panel, PersonRow, PickRow, Result,
  Rule, Segments, Tag, Title, useCount, useTimeLeft,
} from "./kit";
import { countdownText, routeTitle } from "./model";
import { WithRide } from "./ride-screen";
import { OWNER, ownerRequest, ownerRide } from "./routes";

type Row = NonNullable<ReturnType<typeof useRequests>["data"]>[number];

function RequestCard({ request, missed, minutes, onOpen }: { request: Row; missed: boolean; minutes?: number; onOpen: () => void }) {
  const t = useT();
  const n = useCount();
  const paying = request.status === "TO_PAY";
  const left = useTimeLeft(missed ? null : paying ? request.pay_by : request.reply_by);
  return (
    <Pressable accessibilityRole="button" disabled={missed} onPress={onOpen} className="active:opacity-80">
      <Panel>
        <PersonRow
          person={request.person}
          detail={
            missed && minutes
              ? t("owner.v3.missedDetail", { minutes })
              : `${n(request.seats, "seat")} · ${formatMoney(request.share_paise)}`
          }
          end={
            missed ? (
              <Tag tone="warn" label={t("owner.text.103")} />
            ) : (
              <Tag tone={paying ? "info" : "warn"} label={countdownText(left)} />
            )
          }
        />
        {missed ? (
          <Heading>{routeTitle(request.from_town, request.to_town)}</Heading>
        ) : (
          <Between>
            <Text className="min-w-0 shrink text-sm font-extrabold tracking-[-0.4px] text-text">
              {routeTitle(request.from_town, request.to_town)}
            </Text>
            <Arrow />
          </Between>
        )}
        {!missed && !paying && request.seats_left < request.seats ? (
          <Tag tone="warn" icon={Armchair} label={t("owner.v3.notEnoughSeats")} />
        ) : null}
      </Panel>
    </Pressable>
  );
}

export function OwnerRequestsScreen() {
  const t = useT();
  const router = useRouter();
  const [tab, setTab] = useState<"current" | "missed">("current");
  const requests = useRequests(tab);
  const rules = useDriverHome({ watch: false }).data?.rules;
  return (
    <Page
      title={t("owner.text.104")}
      backTo={OWNER.home}
      dock="requests"
      refreshing={requests.isRefetching}
      onRefresh={() => void requests.refetch()}
    >
      <Segments
        label={t("owner.text.104")}
        options={[
          { value: "current", label: t("owner.text.102") },
          { value: "missed", label: t("owner.text.103") },
        ]}
        chosen={tab}
        onChoose={setTab}
      />
      {requests.isError ? <Note tone="warning">{t("owner.text.128")}</Note> : null}
      {requests.isPending ? <ListLoading /> : null}
      {requests.data?.length === 0 ? <Empty icon={Inbox} title={t("owner.text.105")} action={t("owner.text.35")} onPress={() => router.push(OWNER.rides as never)} /> : null}
      {tab === "current" && requests.data?.length ? (
        <Title detail={rules ? t("owner.v3.replyWithinSentence", { minutes: rules.reply_minutes }) : undefined}>
          {t("owner.v3.requests")}
        </Title>
      ) : null}
      {requests.data?.map((request) => (
        <RequestCard
          key={request.id}
          request={request}
          missed={tab === "missed"}
          minutes={rules?.reply_minutes}
          onOpen={() => router.push(ownerRequest(request.ride_id, request.id) as never)}
        />
      ))}
    </Page>
  );
}

const DECLINE_REASONS = [
  { value: "Seats no longer available", label: "owner.v3.seatsGone" },
  { value: "Route changed", label: "owner.v3.routeChanged" },
  { value: "Timing doesn’t work", label: "owner.v3.timing" },
  { value: "Other", label: "owner.text.147" },
] as const;

function Request({ ride, bookingId }: { ride: DriverRide; bookingId: string }) {
  const t = useT();
  const router = useRouter();
  const n = useCount();
  const approve = useApprove();
  const decline = useDecline();
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState<(typeof DECLINE_REASONS)[number]["value"]>("Seats no longer available");
  const request = ride.requests.find((each) => each.id === bookingId) ?? ride.passengers.find((each) => each.id === bookingId);
  const minutes = useDriverHome({ watch: false }).data?.rules?.payment_minutes;
  // Kept so a hold that runs out while this page is open can still say whose it was.
  const [seen, setSeen] = useState(request);
  if (request && request !== seen) setSeen(request);
  const paying = request?.status === "TO_PAY";
  const left = useTimeLeft(paying ? request?.pay_by : request?.reply_by, ride.server_now);
  const requests = () => router.replace(OWNER.requests as never);
  const back = <Action label={t("owner.v3.backToRequests")} onPress={requests} />;

  if (!request && seen?.status === "TO_PAY" && seen.pay_by && Date.parse(seen.pay_by) <= Date.parse(ride.server_now)) {
    return (
      <Page title={t("owner.text.107")} backTo={OWNER.requests} footer={back}>
        <Result
          icon={Timer}
          tone="warn"
          title={t("owner.request.released")}
          detail={minutes ? t("owner.request.releasedDetail", { minutes }) : t("owner.text.109")}
        />
        <Panel>
          <PersonRow person={seen.person} detail={n(seen.seats, "seat")} end={<Tag label={formatMoney(seen.share_paise)} />} />
          <Heading>{routeTitle(seen.from_town, seen.to_town)}</Heading>
        </Panel>
        <ClockPanel title={t("owner.text.116")} left={0} detail={t("owner.text.117")} />
        <Note>{t("owner.v3.notified")}</Note>
      </Page>
    );
  }
  if (!request) {
    return (
      <Page title={t("owner.text.107")} backTo={OWNER.requests} footer={back}>
        <Result icon={TimerOff} tone="warn" title={t("owner.text.108")} detail={t("owner.text.109")} />
      </Page>
    );
  }
  if (request.status !== "REQUESTED" && !paying) {
    return (
      <Page title={t("owner.text.107")} backTo={OWNER.requests} footer={back}>
        <Result icon={Check} title={t("owner.text.110")} detail={t("owner.text.111")} />
        <Panel>
          <PersonRow person={request.person} detail={n(request.seats, "seat")} end={<Tag label={formatMoney(request.share_paise)} />} />
          <Heading>{routeTitle(request.from_town, request.to_town)}</Heading>
        </Panel>
        <Note>{t("owner.v3.notified")}</Note>
      </Page>
    );
  }
  const room = request.seats_left >= request.seats;

  if (paying) {
    return (
      <Page
        title={t("owner.text.107")}
        backTo={OWNER.requests}
        footer={
          <>
            {request.payment_failed ? null : (
              <LinkButton label={t("owner.text.118")} onPress={() => router.push(ownerRide(ride.id) as never)} />
            )}
            <Action label={t("owner.text.126")} onPress={requests} />
          </>
        }
      >
        {request.payment_failed ? (
          <Result icon={CircleAlert} tone="warn" title={t("owner.v3.paymentFailed")} detail={t("owner.v3.paymentFailedDetail")} />
        ) : (
          <Title>{t("owner.text.129")}</Title>
        )}
        <Panel>
          <PersonRow
            person={request.person}
            detail={n(request.seats, "seat")}
            end={<Tag label={formatMoney(request.share_paise)} />}
          />
          <Heading>{routeTitle(request.from_town, request.to_town)}</Heading>
        </Panel>
        <ClockPanel title={t("owner.text.116")} left={left} detail={t("owner.text.117")} />
        {request.payment_failed ? null : <Note>{t("owner.v3.notified")}</Note>}
      </Page>
    );
  }

  const asked = request.children
    ? `${n(request.seats, "seat")} · ${n(request.seats - request.children, "adult")}, ${n(request.children, "child")}`
    : n(request.seats, "seat");

  return (
    <Page
      title={t("owner.text.122")}
      backTo={OWNER.requests}
      footer={
        room ? (
          <>
            <LinkButton danger label={t("owner.text.123")} onPress={() => setDeclining(true)} />
            <Action icon={Check} label={t("owner.text.127")} busy={approve.isPending} onPress={() => approve.mutate(bookingId)} />
          </>
        ) : (
          <>
            <LinkButton label={t("owner.v3.viewSeats")} onPress={() => router.push(ownerRide(ride.id) as never)} />
            <Action label={t("owner.text.119")} onPress={() => setDeclining(true)} />
          </>
        )
      }
    >
      {approve.isError || decline.isError ? <Note tone="danger">{t("owner.text.131")}</Note> : null}
      <Panel>
        <PersonRow person={request.person} />
        <Rule />
        <Heading>{routeTitle(request.from_town, request.to_town)}</Heading>
        <Line label={t("owner.text.112")} value={request.pickup_point} />
        <Line label={t("owner.text.113")} value={request.drop_point} />
        <Line label={t("owner.text.114")} value={asked} />
        <Line label={t("owner.v3.seatsFree")} value={String(request.seats_left)} />
        <Line strong label={t("owner.text.115")} value={formatMoney(request.share_paise)} />
      </Panel>
      {room ? null : <Note tone="danger" icon={Armchair}>{t("owner.notEnough", { free: n(request.seats_left, "seat"), needed: request.seats, from: request.from_town, to: request.to_town })}</Note>}
      <ClockPanel title={t("owner.text.124")} left={left} detail={t("owner.text.125")} />
      <Sheet
        open={declining}
        onOpenChange={setDeclining}
        title={t("owner.text.119")}
        footer={
          <Action
            danger
            label={t("owner.text.121")}
            busy={decline.isPending}
            onPress={() =>
              decline.mutate(
                { bookingId, reason },
                {
                  onSuccess: requests,
                  onSettled: () => setDeclining(false),
                },
              )
            }
          />
        }
      >
        <View className="gap-2 pb-3">
          {DECLINE_REASONS.map((option) => (
            <PickRow key={option.value} label={t(option.label)} on={reason === option.value} onPress={() => setReason(option.value)} />
          ))}
          <Note>{t("owner.text.120")}</Note>
        </View>
      </Sheet>
    </Page>
  );
}

export function OwnerRequestScreen({ rideId, bookingId }: { rideId: string; bookingId: string }) {
  const t = useT();
  return (
    <WithRide rideId={rideId} title={t("owner.text.122")}>
      {(ride) => <Request ride={ride} bookingId={bookingId} />}
    </WithRide>
  );
}
