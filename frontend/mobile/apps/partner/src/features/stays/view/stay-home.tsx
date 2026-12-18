import { AddBookingDialog } from "./stay-bookings-list";
import { PlanStrip } from "./plan-panel";
// Ported from frontend/apps/partner/features/stays/view/stay-home.tsx and work-stack/view/work-home.tsx.
import { HOST_PLAN_KEY } from "../plan-queries";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { COLOR_TOKENS, FontScaleCap, Spinner, Text, formatMoney, useT } from "@vsolve/mobile-ui";
import { Plus, ArrowRight, BedDouble, CalendarClock, LogIn, LogOut, MessageSquare, Phone, Star } from "lucide-react-native";
import { useRouter } from "expo-router";
import { useState, type ReactNode } from "react";
import { Linking, Pressable, RefreshControl, ScrollView, View, useWindowDimensions } from "react-native";
import Svg, { Defs, LinearGradient, Pattern, Path, Rect, Stop } from "react-native-svg";
import { usePartnerPerformance, type PartnerPerformance } from "../../earnings/queries";
import { clockWindow, dayLabel } from "../model";
import { fetchStayHomeSummary, fetchStayHomeEnquiries, fetchStayHomeVisits, fetchStayHomeReservations } from "../stay-home-queries";
import { Button, Card } from "./stays-controls";
import { roomError } from "./room-management-ui";
import { StaysFontFaces } from "./stays-font-faces";
type Row = {
  key: string;
  title: string;
  who: string;
  when: string;
  phone?: string;
  href: string;
};

function isoToday(now: Date): string {
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${m}-${d}`;
}

/** "2026-10-12" or "2026-10-12T…" → the calendar day only. */
function dayOf(value: string | null | undefined): string {
  return (value ?? "").slice(0, 10);
}


export function StayHome() {
  const t = useT();
  const [now] = useState(() => new Date());
  const today = isoToday(now);
  const performance = usePartnerPerformance();
  const summary = useQuery({ queryKey: ["partner-stays", "summary"], queryFn: fetchStayHomeSummary });
  const enquiries = useQuery({ queryKey: ["partner-stays", "enquiries", "home"], queryFn: fetchStayHomeEnquiries });
  const visits = useQuery({ queryKey: ["partner-stays", "visits", "home"], queryFn: fetchStayHomeVisits });
  const reservations = useQuery({ queryKey: ["partner-stays", "reservations", "home"], queryFn: fetchStayHomeReservations });
  const refreshing = [performance, summary, enquiries, visits, reservations].some(query => query.isRefetching);
  const client = useQueryClient();
  const refresh = () => { void client.invalidateQueries({ queryKey: HOST_PLAN_KEY }); void performance.refetch(); void summary.refetch(); void enquiries.refetch(); void visits.refetch(); void reservations.refetch(); };
  const pending = summary.isPending || enquiries.isPending || visits.isPending;
  const failure = summary.error ?? enquiries.error ?? visits.error;
  const enquiryRows = enquiries.data ?? [];
  const visitRows = visits.data ?? [];
  const reservationRows = reservations.data ?? [];

  const toCall: Row[] = enquiryRows
    .filter((e) => e.status === "SUBMITTED")
    .map((e) => ({
      key: `enq-${e.id}`,
      title: e.property_title + (e.unit_name ? ` · ${e.unit_name}` : ""),
      who: e.customer_name || t("stays.sheet.guest"),
      when: `${t("stays.home.wants", { day: dayLabel(dayOf(e.check_in)) })}${
        e.guest_count ? ` · ${t("stays.guests.count", { count: e.guest_count })}` : ""
      }`,
      phone: e.customer_phone,
      href: "/stays/enquiries",
    }));

  const visitRequests: Row[] = visitRows
    .filter((v) => v.status === "REQUESTED")
    .sort((a, b) => (a.visit_date + a.start_time).localeCompare(b.visit_date + b.start_time))
    .map((v) => ({
      key: `vreq-${v.id}`,
      title: v.property_title,
      who: v.customer_name || t("stays.home.visitor"),
      when: `${dayLabel(v.visit_date)}, ${clockWindow(v.start_time, v.end_time)}`,
      phone: v.customer_phone,
      href: "/stays/visits",
    }));

  const visitsToday: Row[] = visitRows
    .filter((v) => v.status === "ACCEPTED" && !v.booked_at && v.visit_date === today)
    .sort((a, b) => a.start_time.localeCompare(b.start_time))
    .map((v) => ({
      key: `vtoday-${v.id}`,
      title: v.property_title,
      who: v.customer_name || t("stays.home.visitor"),
      when: clockWindow(v.start_time, v.end_time),
      phone: v.customer_phone,
      href: "/stays/visits",
    }));

  const arriving: Row[] = [
    ...enquiryRows
      .filter((e) => e.status === "CONFIRMED" && dayOf(e.check_in) === today)
      .map((e) => ({
        key: `arr-e-${e.id}`,
        title: e.property_title + (e.unit_name ? ` · ${e.unit_name}` : ""),
        who: e.customer_name || t("stays.sheet.guest"),
        when: t("stays.home.movingIn"),
        phone: e.customer_phone,
        href: "/stays/enquiries",
      })),
    ...reservationRows
      .filter((r) => r.status === "CONFIRMED" && dayOf(r.check_in) === today)
      .map((r) => ({
        key: `arr-r-${r.id}`,
        title: (r.property_title ?? t("stays.bookings.fallbackStay")) + (r.unit_name ? ` · ${r.unit_name}` : ""),
        who: r.customer_name || t("stays.sheet.guest"),
        when: t("stays.home.checkingIn"),
        phone: r.customer_phone,
        href: "/stays/bookings",
      })),
  ];

  const leaving: Row[] = [
    ...enquiryRows
      .filter((e) => e.status === "CONFIRMED" && dayOf(e.check_out) === today)
      .map((e) => ({
        key: `dep-e-${e.id}`,
        title: e.property_title + (e.unit_name ? ` · ${e.unit_name}` : ""),
        who: e.customer_name || t("stays.sheet.guest"),
        when: t("stays.home.leaving"),
        phone: e.customer_phone,
        href: "/stays/enquiries",
      })),
    ...reservationRows
      .filter((r) => r.status === "CHECKED_IN" && dayOf(r.check_out) <= today)
      .map((r) => ({
        key: `dep-r-${r.id}`,
        title: (r.property_title ?? t("stays.bookings.fallbackStay")) + (r.unit_name ? ` · ${r.unit_name}` : ""),
        who: r.customer_name || t("stays.sheet.guest"),
        when:
          dayOf(r.check_out) < today ? t("stays.home.checkOutOverdue") : t("stays.home.checkingOut"),
        phone: r.customer_phone,
        href: "/stays/bookings",
      })),
  ];

  const [adding, setAdding] = useState(false);
  const s = summary.data;
  const width = useWindowDimensions().width;
  const columns = width >= 640 ? 4 : 2;
  const tallies = s ? [
    { label: t("stays.home.roomsFree"), value: s.available_rooms, tone: "text-success-text" },
    { label: t("stays.home.roomsBooked"), value: s.booked_rooms, tone: "text-warning-text" },
    { label: t("stays.summary.totalRooms"), value: s.total_rooms, hint: t("stays.home.propertiesLive", { live: s.live_properties, total: s.total_properties }) },
    { label: t("stays.summary.reviews"), value: s.review_count, hint: s.average_rating != null ? t("stays.home.averageRating", { rating: s.average_rating }) : t("stays.home.noRatings"), icon: <Star size={14} color={COLOR_TOKENS.textMuted} /> },
  ] : [];

  return <HomeFrame performance={performance.data ?? null} refreshing={refreshing} onRefresh={refresh}>
    <View className="mb-5 gap-5"><PlanStrip />
    {s && s.total_rooms > 0 ? <View className="items-end"><Button icon={<Plus size={16} color={COLOR_TOKENS.text}/>} onPress={() => setAdding(true)}>{t("stays.booking.add")}</Button>
    {adding && <AddBookingDialog open onOpenChange={setAdding}/>}</View> : null}</View>
    {pending ? <View className="flex-row items-center justify-center gap-2 py-16"><Spinner size="sm" /><Text className="text-base text-text-secondary">{t("stays.home.loading")}</Text></View> : failure ? <Text accessibilityRole="alert" className="py-8 text-center text-sm text-danger-text">{roomError(failure)}</Text> : <View className="gap-5">
      {!!tallies.length && <View className="gap-2">{Array.from({ length: Math.ceil(tallies.length / columns) }, (_, index) => <View key={index} className="flex-row gap-2">{tallies.slice(index * columns, (index + 1) * columns).map(tally => <Tally key={tally.label} {...tally} />)}</View>)}</View>}
      <View style={{ flexDirection: width >= 1024 ? "row" : "column" }} className="gap-4"><Group title={t("stays.home.callBack")} icon={<MessageSquare size={16} color={COLOR_TOKENS.textMuted} />} empty={t("stays.home.callBackEmpty")} rows={toCall} more={{ href: "/stays/enquiries", label: t("stays.home.allEnquiries") }} /><Group title={t("stays.home.visitRequests")} icon={<CalendarClock size={16} color={COLOR_TOKENS.textMuted} />} empty={t("stays.home.visitRequestsEmpty")} rows={visitRequests} more={{ href: "/stays/visits", label: t("stays.home.allVisits") }} /></View>
      <View style={{ flexDirection: width >= 1024 ? "row" : "column" }} className="gap-4"><Group title={t("stays.home.visitsToday")} icon={<CalendarClock size={16} color={COLOR_TOKENS.textMuted} />} empty={t("stays.home.visitsTodayEmpty")} rows={visitsToday} /><Group title={t("stays.home.arrivingToday")} icon={<LogIn size={16} color={COLOR_TOKENS.textMuted} />} empty={t("stays.home.arrivingTodayEmpty")} rows={arriving} /><Group title={t("stays.home.leavingToday")} icon={<LogOut size={16} color={COLOR_TOKENS.textMuted} />} empty={t("stays.home.leavingTodayEmpty")} rows={leaving} /></View>
      <HomeActions />
    </View>}
  </HomeFrame>;
}

function HomeFrame({ children, performance, refreshing, onRefresh }: { children: ReactNode; performance: PartnerPerformance | null; refreshing: boolean; onRefresh: () => void }) {
  const t = useT();
  const width = useWindowDimensions().width;
  const heroSize = Math.max(30, Math.min(width * 0.1, 56));
  const todayNet = performance?.today_net_paise;
  const todayJobs = performance?.today_jobs;
  const metrics = performance && [performance.month_net_paise, performance.month_jobs, performance.average_monthly_net_paise].every(Number.isFinite) ? [
    { label: t("home.workHome.monthStrip.thisMonth"), value: formatMoney(performance.month_net_paise) },
    { label: t("home.workHome.monthStrip.jobsDone", { count: performance.month_jobs }), value: String(performance.month_jobs) },
    { label: t("home.workHome.monthStrip.usualMonth"), value: formatMoney(performance.average_monthly_net_paise) },
  ] : [];
  return <FontScaleCap max={1}><StaysFontFaces /><ScrollView className="flex-1 bg-ink-900" contentContainerStyle={{ flexGrow: 1, paddingBottom: width >= 1024 ? 48 : 128 }} showsVerticalScrollIndicator={false} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLOR_TOKENS.action]} tintColor={COLOR_TOKENS.action} />}>
    <View className="relative overflow-hidden px-4 pb-12 pt-6 sm:pt-7"><View pointerEvents="none" className="absolute inset-0"><Svg width="100%" height="100%"><Defs><Pattern id="stayHomeGrid" width={28} height={28} patternUnits="userSpaceOnUse"><Path d="M 28 0 L 0 0 0 28" fill="none" stroke={COLOR_TOKENS.surface} strokeOpacity={0.07} strokeWidth={1} /></Pattern><LinearGradient id="stayHomeFade" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={COLOR_TOKENS.navy} stopOpacity={0} /><Stop offset="1" stopColor={COLOR_TOKENS.navy} stopOpacity={1} /></LinearGradient></Defs><Rect width="100%" height="100%" fill="url(#stayHomeGrid)" /><Rect y="60%" width="100%" height="40%" fill="url(#stayHomeFade)" /></Svg></View>
      <View className="mx-auto w-full max-w-7xl lg:px-4"><View className="gap-1 pt-2"><Text className="text-[11px] font-bold uppercase tracking-[0.1em] text-surface/50">{t("home.workHome.today.label")}</Text><View className="min-w-0 flex-row items-end justify-between gap-3"><Text numberOfLines={1} style={{ fontSize: heroSize, lineHeight: heroSize, letterSpacing: heroSize * -0.03 }} className="min-w-0 shrink font-extrabold text-surface">{todayNet != null && Number.isFinite(todayNet) ? formatMoney(todayNet) : "—"}</Text>{todayJobs != null && Number.isFinite(todayJobs) ? <View className="mb-1 shrink-0 items-end"><Text style={{ color: `${COLOR_TOKENS.surface}8c` }} className="text-right text-sm font-medium leading-snug">{todayJobs === 0 ? t("home.workHome.today.noJobsLine1") : t("home.workHome.today.jobCount", { count: todayJobs })}</Text><Text style={{ color: `${COLOR_TOKENS.surface}8c` }} className="text-right text-sm font-medium leading-snug">{todayJobs === 0 ? t("home.workHome.today.noJobsLine2") : t("home.workHome.today.finished")}</Text></View> : null}</View></View>
        {!!metrics.length && <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mt-3" contentContainerStyle={{ gap: 8, paddingBottom: 4 }}>{metrics.map(metric => <View key={metric.label} style={{ minWidth: 120, backgroundColor: `${COLOR_TOKENS.surface}14`, borderColor: `${COLOR_TOKENS.surface}1a` }} className="shrink-0 gap-0.5 rounded-2xl border px-3.5 py-2.5"><Text numberOfLines={1} style={{ fontSize: 17, lineHeight: 17, letterSpacing: -0.34 }} className="font-extrabold text-surface">{metric.value}</Text><Text numberOfLines={1} style={{ color: `${COLOR_TOKENS.surface}8c` }} className="text-[11px] font-medium">{metric.label}</Text></View>)}</ScrollView>}
      </View>
    </View>
    <View style={{ boxShadow: `0 -12px 48px ${COLOR_TOKENS.navy}40` }} className="-mt-6 min-w-0 flex-1 rounded-t-[1.75rem] bg-surface"><View className="mx-auto mt-3 h-1 w-10 rounded-full bg-line" /><View className="mx-auto w-full max-w-7xl px-4 pb-4 pt-4 lg:px-8">{children}</View></View>
  </ScrollView></FontScaleCap>;
}

function Tally({ label, value, tone, hint, icon }: { label: string; value: number; tone?: string; hint?: string; icon?: ReactNode }) {
  return <Card padding="none" className="min-w-0 flex-1 px-3 py-3"><View className="flex-row items-center gap-1">{icon}<Text className="shrink text-xs font-semibold text-text-muted">{label}</Text></View><Text className={`mt-0.5 text-2xl font-extrabold ${tone ?? "text-navy-900"}`}>{value}</Text>{hint && <Text className="text-[11px] text-text-secondary">{hint}</Text>}</Card>;
}

function Group({ title, icon, empty, rows, more }: { title: string; icon?: ReactNode; empty: string; rows: Row[]; more?: { href: string; label: string } }) {
  const t = useT();
  const router = useRouter();
  const wide = useWindowDimensions().width >= 1024;
  const [callError, setCallError] = useState("");
  const shown = rows.slice(0, 5);
  return (
    <View style={wide ? { flex: 1 } : undefined} className="min-w-0 gap-2">
      <View className="flex-row flex-wrap items-center gap-2 px-0.5">
        {icon}
        <Text className="shrink text-xs font-bold uppercase tracking-[0.08em] text-text-muted">{title}</Text>
        {rows.length > 0 ? (
          <View className="rounded-full bg-action px-2 py-0.5">
            <Text className="text-[11px] font-bold tabular-nums text-action-text">{rows.length}</Text>
          </View>
        ) : null}
        {more && rows.length > shown.length ? (
          <Pressable accessibilityRole="link" onPress={() => router.push(more.href as never)} className="ml-auto">
            <Text className="text-xs font-semibold text-text-link">{more.label} →</Text>
          </Pressable>
        ) : null}
      </View>
      {shown.length ? (
        <View className="gap-2">
          {shown.map((row) => (
            <Card key={row.key} padding="none" className="min-w-0 flex-row items-center gap-3 px-4 py-3">
              <Pressable accessibilityRole="link" onPress={() => router.push(row.href as never)} className="min-w-0 flex-1">
                <Text className="text-base font-semibold text-navy-900">{row.who}</Text>
                <Text className="text-sm text-text-secondary">{row.title}</Text>
                <Text className="text-sm font-semibold text-navy-900">{row.when}</Text>
              </Pressable>
              {row.phone ? (
                <Button
                  size="sm"
                  variant="outline"
                  className="shrink-0"
                  icon={<Phone size={16} color={COLOR_TOKENS.text} />}
                  accessibilityLabel={t("stays.enquiry.call", { name: row.who })}
                  onPress={() => {
                    setCallError("");
                    void Linking.openURL(`tel:${row.phone}`).catch((error) => setCallError(roomError(error)));
                  }}
                >
                  {t("stays.enquiries.call")}
                </Button>
              ) : null}
            </Card>
          ))}
        </View>
      ) : (
        <View className="rounded-card border border-dashed border-line px-4 py-4">
          <Text className="text-sm text-text-secondary">{empty}</Text>
        </View>
      )}
      {callError ? <Text accessibilityRole="alert" className="text-sm text-danger-text">{callError}</Text> : null}
    </View>
  );
}

function HomeActions() {
  const t = useT();
  const router = useRouter();
  return (
    <View className="flex-row flex-wrap gap-2">
      <Button icon={<BedDouble size={16} color={COLOR_TOKENS.text} />} onPress={() => router.push("/stays")}>
        {t("stays.home.manageRooms")}
      </Button>
      <Button variant="outline" onPress={() => router.push("/stays/enquiries")}>
        {t("stays.sections.enquiries")}<ArrowRight size={16} color={COLOR_TOKENS.text} />
      </Button>
      <Button variant="outline" onPress={() => router.push("/stays/visits")}>
        {t("stays.sections.visits")}<ArrowRight size={16} color={COLOR_TOKENS.text} />
      </Button>
    </View>
  );
}
