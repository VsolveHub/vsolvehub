// P11: the vehicle rentals at a glance, and the home of a partner who has vehicles.
import { getApiClient } from "@vsolve/mobile-core";
import { COLOR_TOKENS, Logo, Text, cn, formatMoney, useT, useTranslator } from "@vsolve/mobile-ui";
import { shortDay } from "@vsolve/query/day-calendar";
import {
  PARTNER_BOOKINGS_PATH,
  callNumber,
  partnerMoment,
} from "@vsolve/query/partner-vehicle-booking";
import { usePartnerRental } from "@vsolve/query/partner-vehicle-booking-api";
import { attentionPath, type DashboardItem, type VehicleDashboard } from "@vsolve/query/vehicle-after";
import { useVehicleDashboard } from "@vsolve/query/vehicle-after-api";
import { HOURS_PATH, VEHICLES_PATH, calendarPath } from "@vsolve/query/vehicle-listing";
import { usePartnerVehicles } from "@vsolve/query/vehicle-listing-api";
import { useRouter } from "expo-router";
import {
  CalendarDays,
  CalendarPlus,
  ChevronRight,
  ClipboardCheck,
  FileText,
  Phone,
  Plus,
  Settings,
  TimerOff,
  Truck,
  Wallet,
  type LucideIcon,
} from "lucide-react-native";
import type { ReactNode } from "react";
import { Linking, Pressable, View } from "react-native";

import { usePartnerNames } from "./use-vehicle-host";
import {
  Action,
  Between,
  CarPhoto,
  DarkPanel,
  HeaderButton,
  HelpButton,
  InfoRow,
  Note,
  Pair,
  Panel,
  PanelTitle,
  RoundButton,
  Rule,
  Small,
  Tag,
  TextAction,
  Title,
  VehicleScreen,
} from "./vehicle-kit";

const HOUR = 3_600_000;

function FleetOverview({ data }: { data: VehicleDashboard }) {
  const t = useT();
  const router = useRouter();
  const counts = [
    { label: t("vehicles.after.home.available"), value: data.available, path: VEHICLES_PATH },
    { label: t("vehicles.after.home.reserved"), value: data.reserved, path: `${PARTNER_BOOKINGS_PATH}?tab=upcoming` },
    { label: t("vehicles.after.home.onRent"), value: data.on_rent, path: `${PARTNER_BOOKINGS_PATH}?tab=active` },
  ];
  return (
    <DarkPanel lined>
      <Between>
        <Text className="text-sm font-bold text-white">{t("vehicles.after.home.fleet")}</Text>
        <Pressable
          accessibilityRole="link"
          onPress={() => router.push(VEHICLES_PATH as never)}
          className="min-h-touch flex-row items-center gap-1 active:opacity-70"
        >
          <Text className="text-sm font-bold text-navy-100">{t("vehicles.after.home.mine")}</Text>
          <ChevronRight size={16} strokeWidth={1.85} color={COLOR_TOKENS.textInverse} />
        </Pressable>
      </Between>
      <View className="flex-row">
        {counts.map(({ label, value, path }, at) => (
          <Pressable
            key={label}
            accessibilityRole="link"
            accessibilityLabel={`${label}: ${value}`}
            onPress={() => router.push(path as never)}
            className={cn(
              "min-h-touch flex-1 items-center justify-center gap-[3px] active:opacity-70",
              at > 0 && "border-l border-white/20",
            )}
          >
            <Text className="text-2xl font-extrabold tabular-nums tracking-[-1px] text-white">{value}</Text>
            <Text className="text-center text-xs font-medium text-navy-100">{label}</Text>
          </Pressable>
        ))}
      </View>
    </DarkPanel>
  );
}

const DISK = {
  info: { surface: "bg-info-surface", color: COLOR_TOKENS.infoText },
  warn: { surface: "bg-warning-surface", color: COLOR_TOKENS.warningText },
  bad: { surface: "bg-danger-surface", color: COLOR_TOKENS.dangerText },
};
const LOOK: Partial<Record<DashboardItem["kind"], { icon: LucideIcon; tone: keyof typeof DISK }>> = {
  LATE: { icon: TimerOff, tone: "bad" },
  DELIVERY: { icon: Truck, tone: "info" },
  EXTENSION: { icon: CalendarPlus, tone: "info" },
  PAPERS: { icon: FileText, tone: "warn" },
};
const OTHER_LOOK = { icon: ClipboardCheck, tone: "info" } as const;

/** The few words under a notice: how late, how long is left, or which vehicle. */
function useNoticeDetail(): (item: DashboardItem) => string {
  const t = useT();
  return (item) => {
    if (item.kind === "DELIVERY") return t("vehicles.booking.stage.price");
    if (item.kind === "PAPERS" && item.days_left !== null) return t("vehicles.v3.daysLeft", { count: item.days_left });
    if (item.kind === "LATE" && item.at) {
      return t("vehicles.v3.hours", { count: Math.max(1, Math.floor((Date.now() - Date.parse(item.at)) / HOUR)) });
    }
    return item.vehicle_title;
  };
}

function Notice({ item }: { item: DashboardItem }) {
  const t = useT();
  const router = useRouter();
  const detail = useNoticeDetail();
  const { icon: Icon, tone } = LOOK[item.kind] ?? OTHER_LOOK;
  const title = t(`vehicles.after.home.${item.kind}`);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${item.vehicle_title}`}
      onPress={() => router.push(attentionPath(item) as never)}
      className="min-h-touch w-1/2 flex-row items-center gap-2 px-[5px] active:opacity-70"
    >
      <View className={cn("size-9 shrink-0 items-center justify-center rounded-full", DISK[tone].surface)}>
        <Icon size={20} strokeWidth={1.85} color={DISK[tone].color} />
      </View>
      <Pair title={title} detail={detail(item)} />
    </Pressable>
  );
}

/** One collection or return today, with a button to call the customer. */
function Move({ item, photo }: { item: DashboardItem; photo: string | null }) {
  const t = useT();
  const { locale } = useTranslator();
  const router = useRouter();
  const rental = usePartnerRental(getApiClient(), item.booking_id ?? "").data;
  const time = item.at ? (partnerMoment(item.at, locale).split(", ")[1] ?? "") : "";
  const kind = t(`vehicles.after.home.${item.kind}`);
  return (
    <View className="flex-row items-center gap-2.5">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[time, kind, item.vehicle_title].filter(Boolean).join(", ")}
        onPress={() => router.push(attentionPath(item) as never)}
        className="min-h-touch min-w-0 flex-1 flex-row items-center gap-2.5 active:opacity-70"
      >
        <CarPhoto url={photo} />
        <Pair title={[time, kind].filter(Boolean).join(" · ")} detail={item.vehicle_title} />
      </Pressable>
      {rental?.customer_phone ? (
        <RoundButton
          soft
          icon={Phone}
          label={t("vehicles.booking.call", { name: rental.customer_name })}
          onPress={() => void Linking.openURL(`tel:${callNumber(rental)}`)}
        />
      ) : null}
    </View>
  );
}

/** "January", or both months when the week runs into the next one. */
function monthsOf(days: readonly { day: string }[], locale: string): string {
  const names = days.map(({ day }) =>
    new Date(`${day}T12:00:00Z`).toLocaleDateString(locale, { month: "long", timeZone: "UTC" }),
  );
  return [...new Set(names)].join(" – ");
}

function Week({ week }: { week: VehicleDashboard["week"] }) {
  const t = useT();
  const { locale } = useTranslator();
  const router = useRouter();
  return (
    <Panel>
      <PanelTitle
        end={
          <RoundButton
            icon={CalendarDays}
            label={t("vehicles.v3.viewCalendar")}
            onPress={() => router.push(calendarPath() as never)}
          />
        }
      >
        {t("vehicles.after.home.week")}
      </PanelTitle>
      <View className="flex-row items-end">
        {week.map(({ day, count }) => (
          <View
            key={day}
            accessible
            accessibilityLabel={`${shortDay(day, locale)}: ${count}`}
            className="flex-1 items-center gap-2"
          >
            <Text className="text-sm font-bold tabular-nums text-text">{Number(day.slice(8))}</Text>
            <View className="w-4 rounded-[5px] bg-navy-500" style={{ height: count * 9 + 2 }} />
            <Small>{count}</Small>
          </View>
        ))}
      </View>
      <Small>{`${t("vehicles.after.home.weekNote")} · ${monthsOf(week, locale)}`}</Small>
    </Panel>
  );
}

function Cards({ data }: { data: VehicleDashboard }) {
  const t = useT();
  const router = useRouter();
  const vehicles = usePartnerVehicles(getApiClient()).data ?? [];
  const photoOf = (id: string) => vehicles.find((vehicle) => vehicle.id === id)?.photos[0]?.url ?? null;
  return (
    <>
      <FleetOverview data={data} />
      {data.attention.length > 0 ? (
        <Panel className="gap-[9px] py-[13px]">
          <PanelTitle
            end={<Tag tone="warn" label={t("vehicles.v3.items", { count: data.attention.length })} />}
          >
            {t("vehicles.after.home.attention")}
          </PanelTitle>
          <View className="-mx-[5px] flex-row flex-wrap gap-y-[9px]">
            {data.attention.map((item) => (
              <Notice key={`${item.kind}:${item.booking_id ?? item.vehicle_id}`} item={item} />
            ))}
          </View>
        </Panel>
      ) : null}
      <Panel className="gap-[7px] pb-3 pt-1.5">
        <PanelTitle
          end={
            <TextAction
              label={t("vehicles.v3.allBookings")}
              onPress={() => router.push(PARTNER_BOOKINGS_PATH as never)}
            />
          }
        >
          {t("vehicles.after.home.today")}
        </PanelTitle>
        {data.today.length > 0 ? (
          data.today.map((item, at) => (
            <View key={`${item.kind}:${item.booking_id}`} className="gap-[7px]">
              {at > 0 ? <Rule /> : null}
              <Move item={item} photo={photoOf(item.vehicle_id)} />
            </View>
          ))
        ) : (
          <Note>{t("vehicles.after.home.quiet")}</Note>
        )}
      </Panel>
      <Panel>
        <InfoRow
          icon={Wallet}
          title={t("vehicles.after.home.earned", { amount: formatMoney(data.earned_paise) })}
          detail={t("vehicles.v3.thisMonth")}
          onPress={() => router.push("/money" as never)}
        />
      </Panel>
      <Week week={data.week} />
    </>
  );
}

/** Nothing for a partner with no vehicles, so a tool rentals home is as it was. */
export function VehicleDashboardCard() {
  const data = useVehicleDashboard(getApiClient()).data;
  if (!data?.vehicles) return null;
  return (
    <View className="gap-3">
      <Cards data={data} />
    </View>
  );
}

function BrandBar() {
  const t = useT();
  const router = useRouter();
  return (
    <View className="min-h-14 flex-row items-center px-2.5 py-1">
      <Logo className="pl-1.5" />
      <View className="ml-1.5 border-l border-line pl-[9px]">
        <Text className="text-xs font-semibold text-text-secondary">{t("vehicles.v3.partner")}</Text>
      </View>
      <View className="flex-1" />
      <HeaderButton
        icon={CalendarDays}
        label={t("vehicles.page.calendar")}
        onPress={() => router.push(calendarPath() as never)}
      />
      <HelpButton />
    </View>
  );
}

/** The home of a partner who rents out vehicles. `children`: what else they rent out. */
export function VehicleHome({ children }: { children?: ReactNode }) {
  const t = useT();
  const router = useRouter();
  const dashboard = useVehicleDashboard(getApiClient());
  const vehicles = usePartnerVehicles(getApiClient());
  const { first, shop } = usePartnerNames();
  const area = (vehicles.data ?? []).find((vehicle) => vehicle.pickup_area)?.pickup_area ?? "";
  return (
    <VehicleScreen
      tight
      aboveDock
      title={t("vehicles.v3.rentals")}
      header={<BrandBar />}
      refreshing={dashboard.isRefetching}
      onRefresh={() => {
        void dashboard.refetch();
        void vehicles.refetch();
      }}
      footer={
        <Action
          icon={Plus}
          label={t("vehicles.add")}
          onPress={() => router.push(`${VEHICLES_PATH}/new` as never)}
        />
      }
    >
      <Between>
        <View className="min-w-0 flex-1">
          <Title detail={[shop, area].filter(Boolean).join(" · ")}>
            {first ? t("vehicles.v3.hello", { name: first }) : t("vehicles.v3.rentals")}
          </Title>
        </View>
        <View className="rounded-full bg-surface">
          <RoundButton
            icon={Settings}
            label={t("vehicles.page.hours")}
            onPress={() => router.push(HOURS_PATH as never)}
          />
        </View>
      </Between>
      {dashboard.data ? <Cards data={dashboard.data} /> : null}
      {children}
    </VehicleScreen>
  );
}
