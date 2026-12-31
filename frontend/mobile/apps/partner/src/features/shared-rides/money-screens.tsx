// D24 earnings, and D26: the partner app's Me page with the owner's car card on top.
import { Sheet, Text, formatMoney, useT } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { Bell, CarTaxiFront, Headset, IdCard, Landmark, ReceiptText, ShieldCheck, Wallet } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { usePartnerPayoutAccount } from "@/features/earnings/queries";
import { MeHome, Section, SettingsRow } from "@/features/session/view/me-home";
import { openSupportCall } from "@/features/support/contact";

import { useDriverHome, useDriverRides, useEarnings, type DriverHome } from "./api";
import {
  Action, Arrow, CarPhoto, CarRow, DarkPanel, Empty, Line, ListLoading, Note, Page, PageState, Panel, PersonRow, Row, Rows, Rule,
  Segments, Small, useCount,
} from "./kit";
import { dayOf, dayText, expiring, longDay, postingClosed, routeTitle, weekday } from "./model";
import { useCarPhoto } from "./papers";
import { OWNER, ownerRide } from "./routes";

/** "Bank account •••• 1234", or nothing while there is none to name. */
function usePayoutLabel(): string | undefined {
  const t = useT();
  const account = usePartnerPayoutAccount().data;
  return account?.account_last4 ? t("owner.v3.accountEnding", { last4: account.account_last4 }) : undefined;
}

const PERIOD_CAPTION = { today: "owner.v3.earnedToday", week: "owner.v3.earnedWeek", month: "owner.v3.earnedMonth" } as const;

export function OwnerEarningsScreen() {
  const t = useT();
  const router = useRouter();
  const n = useCount();
  const [today] = useState(() => dayOf(Date.now()));
  const [period, setPeriod] = useState<"week" | "today" | "month">("week");
  const earnings = useEarnings(period);
  const past = useDriverRides("past");
  const payout = usePayoutLabel();
  const closed = postingClosed(useDriverHome({ watch: false }).data);
  const recent = (past.data ?? []).filter((ride) => ride.status === "COMPLETED").slice(0, 3);
  const data = earnings.data;
  const highest = Math.max(1, ...(data?.bars.map((bar) => bar.earned_paise) ?? []));
  return (
    <Page
      title={t("owner.text.49")}
      backTo={OWNER.home}
      dock="earnings"
      refreshing={earnings.isRefetching}
      onRefresh={() => void earnings.refetch()}
    >
      <Segments
        label={t("owner.text.49")}
        options={[
          { value: "today", label: t("owner.text.46") },
          { value: "week", label: t("owner.v3.week") },
          { value: "month", label: t("owner.v3.month") },
        ]}
        chosen={period}
        onChoose={setPeriod}
      />
      {earnings.isError ? <Note tone="warning">{t("owner.text.56")}</Note> : null}
      {earnings.isPending ? <ListLoading /> : null}
      {data && !data.rides ? <Empty icon={Wallet} title={t("owner.text.50")} action={closed ? undefined : t("owner.text.38")} onPress={() => router.push(OWNER.post as never)} /> : null}
      {data && data.rides ? (
        <>
          <DarkPanel>
            <View className="gap-2">
              <Text className="text-xs font-extrabold uppercase tracking-[1px] text-navy-100">{t(PERIOD_CAPTION[period])}</Text>
              <Text className="text-4xl font-extrabold tracking-[-1.4px] text-white">{formatMoney(data.earned_paise)}</Text>
              <Text className="text-xs font-medium text-navy-100">{`${n(data.rides, "ride")} · ${n(data.passengers, "passenger")}`}</Text>
            </View>
          </DarkPanel>
          <Panel>
            {period === "today" || !data.bars.length ? null : (
              <>
                <View className="h-[120px] flex-row items-end">
                  {data.bars.map((bar) => (
                    <View
                      key={bar.day}
                      accessible
                      accessibilityLabel={`${dayText(bar.day)}: ${formatMoney(bar.earned_paise)}`}
                      className="h-full flex-1 items-center justify-end gap-2"
                    >
                      <View className="w-4 flex-1 justify-end">
                        <View className="w-full rounded-[5px] bg-navy-500" style={{ height: `${Math.max(3, (bar.earned_paise / highest) * 100)}%` }} />
                      </View>
                      <Small>{period === "week" ? weekday(bar.day).charAt(0) : dayText(bar.day)}</Small>
                    </View>
                  ))}
                </View>
                <Rule />
              </>
            )}
            <Line label={t("owner.text.51")} value={formatMoney(data.paid_paise)} />
            <Line label={t("owner.v3.onTheWay")} value={formatMoney(Math.max(0, data.earned_paise - data.paid_paise))} />
          </Panel>
        </>
      ) : null}
      <Rows>
        {[
          ...recent.map((ride) => (
            <Row
              key={ride.id}
              icon={ReceiptText}
              title={routeTitle(ride.from_town, ride.to_town)}
              detail={`${dayOf(ride.departs_at) === today ? t("owner.text.46") : longDay(dayOf(ride.departs_at))} · ${formatMoney(ride.earned_paise)}`}
              end={<Arrow />}
              onPress={() => router.push(ownerRide(ride.id, "receipt") as never)}
            />
          )),
          <Row
            key="payout"
            icon={Landmark}
            title={t("owner.text.52")}
            detail={payout}
            end={<Arrow />}
            onPress={() => router.push(OWNER.payout as never)}
          />,
        ]}
      </Rows>
    </Page>
  );
}

function Profile({ data }: { data: DriverHome }) {
  const t = useT();
  const router = useRouter();
  const payout = usePayoutLabel();
  const n = useCount();
  const past = useDriverRides("past").data;
  const ownPhoto = useCarPhoto();
  const { person, car } = data;
  const photo = data.live_ride?.car_photo_url ?? data.next_ride?.car_photo_url ?? past?.[0]?.car_photo_url ?? ownPhoto;
  const go = (path: string) => () => router.push(path as never);
  const paper = expiring(data.papers);
  const [captain, setCaptain] = useState(false);
  return (
    <Page fill title={t("owner.text.36")} backTo={OWNER.home} dock="me">
      <MeHome
        owner={{
          card: (
            <Panel>
              <PersonRow
                person={person}
                verified
                detail={`${t("owner.v3.verifiedOwner")} · ${person.trips ? n(person.trips, "trip") : t("owner.text.45")}`}
              />
              <CarPhoto full url={photo} />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("owner.text.10")}
                onPress={go("/shared-rides/car")}
                className="min-h-touch-lg justify-center active:opacity-70"
              >
                <CarRow name={car?.make_model ?? t("owner.text.10")} plate={car?.registration_number ?? ""} photoUrl={photo} />
              </Pressable>
            </Panel>
          ),
          rows: (
            <Section title={t("owner.text.26")}>
              <SettingsRow
                icon={IdCard}
                tone="documents"
                title={t("owner.text.53")}
                subtitle={!paper ? undefined : paper.days > 0 ? t("owner.v3.expiresSoon", { paper: t(paper.label) }) : t("owner.text.31")}
                onPress={go(OWNER.documents)}
              />
              <SettingsRow icon={Wallet} tone="profile" title={t("owner.text.52")} subtitle={payout} onPress={go(OWNER.payout)} />
              <SettingsRow icon={Bell} tone="language" title={t("owner.text.54")} onPress={go(OWNER.alerts)} />
              <SettingsRow icon={ShieldCheck} tone="support" title={t("owner.text.19")} onPress={go(OWNER.safety)} />
              <SettingsRow
                last
                icon={CarTaxiFront}
                tone="crew"
                title={t("owner.captain.title")}
                subtitle={t("owner.captain.permit")}
                onPress={() => setCaptain(true)}
              />
            </Section>
          ),
        }}
      />
      {captain ? (
        <Sheet
          open
          onOpenChange={setCaptain}
          title={t("owner.captain.title")}
          footer={<Action icon={Headset} label={t("owner.v3.callSupport")} onPress={openSupportCall} />}
        >
          <View className="pb-3">
            <Note>{t("owner.captain.detail")}</Note>
          </View>
        </Sheet>
      ) : null}
    </Page>
  );
}

export function OwnerMeScreen() {
  const t = useT();
  const home = useDriverHome();
  if (home.isPending) return <PageState title={t("owner.text.36")} backTo={OWNER.home} />;
  if (home.isError) {
    return <PageState title={t("owner.text.36")} backTo={OWNER.home} error={home.error} onRetry={() => void home.refetch()} />;
  }
  return <Profile data={home.data} />;
}
