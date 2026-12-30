// D6, the car owner's day: the week so far, the ride under way or coming, and what is waiting.
// Somebody not approved yet sees D1, the way in.
import { COLOR_TOKENS, Logo, Text, cn, formatMoney, useT } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import {
  ArrowRight, Bell, BellRing, CarFront, ChevronRight, FileWarning, IdCard, Inbox, Plus, Repeat2, Route, ShieldCheck,
  TriangleAlert, Wallet,
} from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { useUnreadNotificationCount } from "@/features/notifications/queries";

import { fetchDriverRide, useDriverHome, useEarnings, type DriverHome, type DriverRideRow } from "./api";
import { loadRide } from "./draft";
import { Hero } from "./hero";
import {
  Action, Arrow, Avatar, Between, DarkPanel, Heading, HeaderButton, HelpButton, LinkButton, Links, Note, Page, PageState,
  Panel, Row, Rows, Small, Title,
} from "./kit";
import { expiring, postingClosed, routeTitle } from "./model";
import { isUnderWay, NextRideCard } from "./ride-card";
import { OWNER, ownerRide } from "./routes";
import { useTripPosition } from "./use-trip-position";

function BrandHeader() {
  const t = useT();
  const router = useRouter();
  const count = useUnreadNotificationCount(true);
  const unread = count.isSuccess ? (count.data?.unread ?? null) : null;
  return (
    <View className="min-h-14 flex-row items-center gap-1 pl-4 pr-2.5">
      {/* Somebody with other work too goes back to the Partner home from here. */}
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={t("owner.v3.home")}
        onPress={() => router.replace("/home")}
        className="min-h-touch flex-row items-center active:opacity-80"
      >
        <Logo />
      </Pressable>
      <View className="ml-1 mr-1.5 h-4 w-px bg-line" />
      <Text className="min-w-0 flex-1 text-xs font-bold text-text-secondary">{t("owner.v3.partner")}</Text>
      <View>
        <HeaderButton label={t("owner.text.54")} icon={Bell} onPress={() => router.push(OWNER.alerts as never)} />
        {unread ? <View pointerEvents="none" className="absolute right-2.5 top-2 size-2 rounded-full bg-action" /> : null}
      </View>
      <HelpButton />
    </View>
  );
}

function Stat({ value, label, onPress, wide = false }: { value: string; label: string; onPress: () => void; wide?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}`}
      onPress={onPress}
      className={cn("min-h-touch-lg min-w-0 items-center justify-center gap-0.5 active:opacity-70", wide ? "flex-[1.35]" : "flex-1")}
    >
      {/* A lakh or more is set smaller, so it fits on one line on a narrow phone. */}
      <Text
        className={cn(
          "text-center font-extrabold leading-7 tracking-[-0.7px] text-white",
          value.length > 7 ? "text-lg" : "text-2xl",
        )}
      >
        {value}
      </Text>
      <Text className="text-center text-xs font-medium text-navy-100">{label}</Text>
    </Pressable>
  );
}

function Week({ data }: { data: DriverHome }) {
  const t = useT();
  const router = useRouter();
  const week = useEarnings("week");
  const go = (path: string) => () => router.push(path as never);
  return (
    <DarkPanel lined>
      <Between>
        <Text className="text-base font-extrabold tracking-[-0.5px] text-white">{t("owner.text.47")}</Text>
        <Pressable accessibilityRole="button" onPress={go(OWNER.earnings)} className="min-h-touch flex-row items-center gap-1 active:opacity-70">
          <Text className="text-sm font-bold text-navy-100">{t("owner.text.49")}</Text>
          <ChevronRight size={18} color={COLOR_TOKENS.white} />
        </Pressable>
      </Between>
      <View className="flex-row items-center">
        <Stat wide value={formatMoney(data.week_earned_paise)} label={t("owner.v3.earned")} onPress={go(OWNER.earnings)} />
        <View className="h-12 w-px bg-white/20" />
        <Stat value={week.data ? String(week.data.rides) : "–"} label={t("owner.v3.rides")} onPress={go(`${OWNER.rides}?tab=past`)} />
        <View className="h-12 w-px bg-white/20" />
        <Stat value={data.person.rating?.toFixed(1) ?? t("owner.text.45")} label={t("owner.v3.rating")} onPress={go(OWNER.me)} />
      </View>
    </DarkPanel>
  );
}

/** A paper that ran out, is running out, or was sent back. */
function PaperWarning({ papers }: { papers: DriverHome["papers"] }) {
  const t = useT();
  const router = useRouter();
  const next = expiring(papers);
  const soonest = next ? next.days : null;
  if (soonest === null && papers.every((paper) => paper.status === "APPROVED")) return null;
  const label = next && next.days > 0 ? t(next.days === 1 ? "owner.v3.expiresInOne" : "owner.v3.expiresIn", { days: next.days, paper: t(next.label) }) : t("owner.text.31");
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push(OWNER.documents as never)}
      className="min-h-touch-lg flex-row items-center gap-2.5 rounded-[14px] bg-warning-surface p-[13px] active:opacity-70"
    >
      {soonest === null ? <FileWarning size={20} color={COLOR_TOKENS.warningText} /> : <TriangleAlert size={20} color={COLOR_TOKENS.warningText} />}
      <Text className="min-w-0 flex-1 text-sm font-bold text-warning-text">{label}</Text>
      <ChevronRight size={20} color={COLOR_TOKENS.warningText} />
    </Pressable>
  );
}

/** The requests, the riders waiting and the journey back, in one card. */
function Waiting({ data, ride }: { data: DriverHome; ride: DriverRideRow | null }) {
  const t = useT();
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const route = ride ? routeTitle(ride.from_town, ride.to_town) : undefined;
  const postBack = () => {
    if (!ride || loading) return;
    setLoading(true);
    setFailed(false);
    fetchDriverRide(ride.id)
      .then((full) => {
        loadRide(full, true);
        router.push(OWNER.post as never);
      })
      .catch(() => setFailed(true))
      .finally(() => setLoading(false));
  };
  return (
    <>
      <Rows>
        {[
          <Row
            key="requests"
            icon={Inbox}
            tone={data.requests_waiting ? "warn" : "info"}
            title={t(data.requests_waiting === 1 ? "owner.v3.requestsOne" : "owner.home.requests", { count: data.requests_waiting })}
            detail={data.rules ? t("owner.v3.replyWithin", { minutes: data.rules.reply_minutes }) : undefined}
            end={<Arrow />}
            onPress={() => router.push(OWNER.requests as never)}
          />,
          data.waiting_people ? (
            <Row
              key="alerts"
              icon={BellRing}
              title={t(data.waiting_people === 1 ? "owner.v3.ridersAlertsOne" : "owner.v3.ridersAlerts", { count: data.waiting_people })}
              detail={route}
              end={<Arrow />}
              onPress={() => router.push(OWNER.post as never)}
            />
          ) : null,
          ride ? (
            <Row
              key="return"
              icon={Repeat2}
              title={t("owner.v3.returnTrip")}
              detail={routeTitle(ride.to_town, ride.from_town)}
              end={<Arrow />}
              onPress={postBack}
            />
          ) : null,
        ]}
      </Rows>
      {failed ? <Note tone="warning">{t("owner.text.44")}</Note> : null}
    </>
  );
}

function Intro() {
  const t = useT();
  const router = useRouter();
  return (
    <Page
      title={t("owner.text.26")}
      backTo="/home"
      footer={
        <Action icon={ArrowRight} label={t("owner.text.37")} onPress={() => router.push(OWNER.join as never)} />
      }
    >
      <Hero caption={t("owner.v3.outstation")} title={t("owner.v3.heroTitle")} />
      <Panel className="-mt-[52px]">
        <Heading>{t("owner.v3.driveOwn")}</Heading>
        <Small>{t("owner.text.28")}</Small>
        <Links>
          {[
            <Row key="verify" icon={IdCard} title={t("owner.intro.verify")} detail={t("owner.intro.verifyDetail")} />,
            <Row key="post" icon={Route} title={t("owner.intro.post")} detail={t("owner.intro.postDetail")} />,
            <Row key="paid" icon={Wallet} title={t("owner.intro.paid")} detail={t("owner.intro.paidDetail")} />,
          ]}
        </Links>
      </Panel>
      <Note icon={ShieldCheck}>{t("owner.intro.taxi")}</Note>
    </Page>
  );
}

export function OwnerHomeScreen() {
  const t = useT();
  const router = useRouter();
  const home = useDriverHome();
  // The app may have been closed during a trip: carry on showing passengers the car.
  useTripPosition(home.data?.live_ride);
  const go = (path: string) => () => router.push(path as never);

  if (home.isPending) return <PageState title={t("owner.text.26")} backTo="/home" />;
  if (home.isError) {
    return <PageState title={t("owner.text.26")} backTo="/home" error={home.error} onRetry={() => void home.refetch()} />;
  }
  const data = home.data;
  if (!data.is_approved) return <Intro />;
  const ride = data.live_ride ?? data.next_ride;
  const total = data.upcoming_rides + (data.live_ride ? 1 : 0);
  const post = data.car ? OWNER.post : OWNER.join;
  const unset = !data.car || !data.has_payout_account;
  const first = !ride && !data.rides_done;
  return (
    <Page
      title={t("owner.text.26")}
      backTo="/home"
      header={<BrandHeader />}
      dock="home"
      tight
      refreshing={home.isRefetching}
      onRefresh={() => void home.refetch()}
      footer={
        <Action icon={Plus} label={t("owner.text.38")} disabled={postingClosed(data)} onPress={go(post)} />
      }
    >
      <Between>
        <View className="min-w-0 flex-1">
          <Title detail={t("owner.v3.subtitle")}>{t("owner.v3.hello", { name: data.person.name.split(" ")[0] ?? "" })}</Title>
        </View>
        <Avatar name={data.person.name} photoUrl={data.person.photo_url} />
      </Between>
      {data.is_suspended ? <Note tone="danger">{t("owner.text.39")}</Note> : null}
      {!data.open ? <Note tone="warning">{t("owner.text.40")}</Note> : null}
      <Week data={data} />
      <PaperWarning papers={data.papers} />
      {!data.has_payout_account && !first ? (
        <Panel>
          <Row icon={Wallet} title={t("owner.text.29")} detail={t("owner.text.30")} end={<Arrow />} onPress={go(OWNER.payout)} />
        </Panel>
      ) : null}
      {ride ? (
        <>
          <NextRideCard ride={ride} onOpen={go(ownerRide(ride.id))} onStart={go(ownerRide(ride.id, "trip"))} />
          {total > 1 ? <LinkButton icon={CarFront} label={t("owner.v3.seeAll", { count: total })} onPress={go(OWNER.rides)} /> : null}
        </>
      ) : (
        <Panel>
          <Heading>{t(first ? "owner.v3.firstRide" : "owner.text.170")}</Heading>
          <Small>{t(first ? "owner.v3.firstRideDetail" : "owner.v3.planNext")}</Small>
          {first && unset ? <LinkButton icon={ArrowRight} label={t("owner.home.setup")} onPress={go(data.car ? OWNER.payout : OWNER.join)} /> : null}
        </Panel>
      )}
      {ride && !isUnderWay(ride) && !ride.seats_booked ? <Note tone="warning">{t("owner.v3.noBookings")}</Note> : null}
      <Waiting data={data} ride={ride} />
      <Panel>
        <Row icon={ShieldCheck} title={t("owner.v3.safetySupport")} end={<Arrow />} onPress={go(OWNER.safety)} />
      </Panel>
    </Page>
  );
}
