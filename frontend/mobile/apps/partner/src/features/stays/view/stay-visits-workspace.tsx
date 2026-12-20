import {BookingFields, canConfirmBooking, draftBody, emptyBookingDraft, todayIso, withDefaultRoom} from "./booking-fields";
// Ported from frontend/apps/partner/features/stays/view/stay-visits-workspace.tsx.
import { useInfiniteQuery, useMutation, useQueries, useQueryClient } from "@tanstack/react-query";
import { COLOR_TOKENS, Dialog, Field, FontScaleCap, Text, Textarea, cn, useT } from "@vsolve/mobile-ui";
import { cursorFromNextUrl } from "@vsolve/query/native";
import { useRouter } from "expo-router";
import { CalendarClock, Phone } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Linking, Pressable, RefreshControl, ScrollView, View } from "react-native";
import { clockWindow, dayLabel } from "../model";
import { bookVisitRoom, fetchVisitsPage, updateVisit, VISIT_DECLINE_REASONS, VISIT_FILTER_STATUSES, type PortalVisit, type VisitFilter, type VisitReason } from "../stay-visits-queries";
import { useBookingInventory } from "./enquiries-ui";
import { roomError } from "./room-management-ui";
import { Badge, Button, Card } from "./stays-controls";
import { StaysFontFaces } from "./stays-font-faces";

const FILTERS = [
  ["REQUESTED", "stays.visits.filter.requested"],
  ["ACCEPTED", "stays.visits.filter.accepted"],
  ["CLOSED", "stays.enquiries.filter.closed"],
] as const;
const STATUS = { COMPLETED:{label:"stays.enquiryStatus.completed",tone:"success"}, NO_SHOW:{label:"stays.enquiryStatus.noShow",tone:"neutral"},
  REQUESTED: { label: "stays.visits.status.requested", tone: "info" },
  ACCEPTED: { label: "stays.visits.status.accepted", tone: "success" },
  DECLINED: { label: "stays.visits.status.declined", tone: "danger" },
  CANCELLED: { label: "stays.visits.status.cancelled", tone: "neutral" },
  EXPIRED: { label: "stays.enquiryStatus.expired", tone: "neutral" },
} as const;

export function StayVisitsWorkspace() {
  const t = useT();
  const router = useRouter();
  const client = useQueryClient();
  const [filter, setFilter] = useState<VisitFilter>("REQUESTED");
  const [declining, setDeclining] = useState<PortalVisit | null>(null);
  const [reason, setReason] = useState<VisitReason>("");
  const [note, setNote] = useState("");
  const [booking, setBooking] = useState<PortalVisit | null>(null);
  const [draft,setDraft]=useState(()=>emptyBookingDraft(todayIso()));
  const inventory = useBookingInventory(booking?.property, booking?.unit);
  const { rooms } = inventory;
  const current = withDefaultRoom(draft, rooms);
  const monthly = inventory.property?.price_period === "MONTH";
  const visits = useInfiniteQuery({
    queryKey: ["partner-stays", "visits", filter],
    initialPageParam: "",
    queryFn: ({ pageParam }) => fetchVisitsPage(VISIT_FILTER_STATUSES[filter], pageParam || undefined),
    getNextPageParam: page => cursorFromNextUrl(page.next) ?? undefined,
  });
  const counts = useQueries({ queries: (["REQUESTED", "ACCEPTED"] as const).map(status => ({ queryKey: ["partner-stays", "visits", "count", status], queryFn: () => fetchVisitsPage(status) })) });
  const act = useMutation({
    mutationFn: (job: () => Promise<unknown>) => job(),
    onSuccess: () => {
      setDeclining(null); setBooking(null);
      void client.invalidateQueries({ queryKey: ["partner-stays"] });
      void client.invalidateQueries({ queryKey: ["partner-stay-properties"] });
      void client.invalidateQueries({ queryKey: ["partner-stay-summary"] });
    },
  });
  const groups = useMemo(() => {
    const slots = new Map<string, PortalVisit[]>();
    for (const visit of visits.data?.pages.flatMap(page => page.results) ?? []) {
      const key = `${visit.visit_date}|${visit.start_time}|${visit.end_time}|${visit.property}`;
      slots.set(key, [...(slots.get(key) ?? []), visit]);
    }
    const list = [...slots.values()];
    return filter === "CLOSED" ? list.reverse() : list;
  }, [visits.data, filter]);
  const decline = (visit: PortalVisit) => { setReason(""); setNote(""); act.reset(); setDeclining(visit); };
  const error = act.error ? <Text accessibilityRole="alert" className="mt-3 text-sm text-danger-text">{roomError(act.error)}</Text> : null;

  return <FontScaleCap max={1}><StaysFontFaces />
    <ScrollView className="flex-1 bg-canvas" refreshControl={<RefreshControl refreshing={visits.isRefetching && !visits.isFetchingNextPage} onRefresh={() => { void visits.refetch(); counts.forEach(count => { void count.refetch(); }); }} />}>
      <View className="mx-auto w-full max-w-5xl gap-4 px-4 py-4">
        <Text accessibilityRole="header" className="text-xl font-extrabold text-navy-900">{t("stays.visits.heading")}</Text>
        <View accessibilityRole="tablist" accessibilityLabel={t("stays.sections.ariaLabel")} className="flex-row flex-wrap gap-1 rounded-control bg-surface-sunken p-1 lg:hidden">
          {(["properties", "enquiries", "visits","bookings"] as const).map(item => <Pressable key={item} accessibilityRole="tab" accessibilityState={{ selected: item === "visits" }} onPress={() => router.push(item === "properties" ? "/stays" : `/stays/${item}`)} className={cn("min-h-10 grow items-center justify-center rounded-control px-1", item === "visits" && "bg-surface shadow-sm")}><Text className={cn("text-xs font-bold tracking-tight", item === "visits" ? "text-text" : "text-text-secondary")}>{t(item==="bookings"?"stays.bookings.heading":`stays.sections.${item}`)}</Text></Pressable>)}
        </View>
        <View className="gap-3">
          <View className="flex-row flex-wrap gap-2">{FILTERS.map(([value, label], index) => {
            const page = counts[index]?.data;
            const count = value !== "CLOSED" && page?.results.length ? ` (${page.results.length}${page.next ? "+" : ""})` : "";
            return <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: filter === value }} onPress={() => setFilter(value)} className={cn("rounded-full px-3 py-1", filter === value ? "bg-action" : "border border-line bg-surface")}><Text className={cn("text-xs font-bold", filter === value ? "text-text-inverse" : "text-text-secondary")}>{t(label)}{count}</Text></Pressable>;
          })}</View>
          {visits.isLoading && <Text className="text-sm text-text-secondary">{t("common.loading")}</Text>}
          {visits.error && <Text accessibilityRole="alert" className="text-sm text-danger-text">{roomError(visits.error)}</Text>}
          {error}
          {!visits.isLoading && !visits.error && !groups.length && <View className="items-center gap-2 rounded-card border border-line bg-surface px-4 py-6"><Text className="text-center text-sm font-semibold text-text">{t(filter === "REQUESTED" ? "stays.visits.emptyRequested" : "stays.enquiries.emptyOther")}</Text><Text className="text-center text-xs text-text-secondary">{t("stays.visits.emptyDescription")}</Text></View>}
          <View className="gap-4">{groups.map(group => {
            const first = group[0]!;
            return <View key={`${first.visit_date}|${first.start_time}|${first.end_time}|${first.property}`} className="gap-2">
              <View className="flex-row gap-2"><View className="pt-0.5"><CalendarClock size={16} color={COLOR_TOKENS.action} /></View><View className="min-w-0 flex-1"><Text className="text-sm font-bold text-navy-900">{dayLabel(first.visit_date)} · {clockWindow(first.start_time, first.end_time)}</Text><Text numberOfLines={1} className="text-xs text-text-secondary">{first.property_title} · {t("stays.visits.visitors", { count: group.length })}</Text></View></View>
              {group.map(visit => {
                const look = STATUS[visit.status ?? "EXPIRED"];
                const alreadyBooked = visit.status === "ACCEPTED" && Boolean(visit.booked_at);
                const open = visit.status === "REQUESTED" || (visit.status === "ACCEPTED" && !alreadyBooked);
                return <Card key={visit.id} padding="none" className="gap-3 p-3 shadow-sm">
                  <View className="gap-0.5"><View className="flex-row flex-wrap items-center gap-2"><Text className="min-w-0 shrink text-base font-semibold text-navy-900">{visit.customer_name || t("stays.sheet.guest")}</Text><Badge tone={look.tone}>{t(alreadyBooked ? "stays.enquiryStatus.confirmed" : look.label)}</Badge></View><Text className="text-sm text-text-secondary">{visit.customer_phone}{visit.unit_name ? ` · ${t("stays.visits.interestedIn", { name: visit.unit_name })}` : ""}</Text>{!!visit.message && <Text className="mt-1 text-sm text-text">“{visit.message}”</Text>}{visit.status === "DECLINED" && !!visit.reason_text && <Text className="mt-1 text-xs text-text-secondary">{t("stays.visits.reasonGiven", { reason: visit.reason_text })}</Text>}</View>
                  {alreadyBooked && (
                    <Button size="sm" variant="outline" onPress={() => router.push("/stays/bookings")}>
                      {t("stays.bookings.heading")}
                    </Button>
                  )}
                  {open && <View className="flex-row flex-wrap items-center gap-2 border-t border-line pt-3">
                    {!!visit.customer_phone && <Button size="sm" variant="outline" onPress={() => { void Linking.openURL(`tel:${visit.customer_phone}`); }}><Phone size={14} color={COLOR_TOKENS.text} />{t("stays.enquiries.call")}</Button>}
                    <View className="ml-auto flex-row flex-wrap items-center gap-2">
                      {visit.status === "REQUESTED" && (
                        <>
                          <Button size="sm" variant="secondary" disabled={act.isPending} onPress={() => decline(visit)}>
                            {t("stays.visits.decline")}
                          </Button>
                          <Button size="sm" disabled={act.isPending} onPress={() => act.mutate(() => updateVisit(visit.id, "accept"))}>
                            {t("stays.visits.accept")}
                          </Button>
                        </>
                      )}
                      {visit.status === "ACCEPTED" && <><Button size="sm" variant="ghost" disabled={act.isPending} onPress={() => decline(visit)}>{t("stays.visits.cancelVisit")}</Button><Button size="sm" onPress={() => { act.reset(); setDraft(emptyBookingDraft(todayIso())); setBooking(visit); }}>{t("stays.enquiry.markBooked")}</Button></>}
                    </View>
                  </View>}
                </Card>;
              })}
            </View>;
          })}</View>
          {visits.hasNextPage && <View className="items-center py-2"><Button variant="outline" loading={visits.isFetchingNextPage} loadingLabel={t("ui.loadMore.loading")} onPress={() => { void visits.fetchNextPage(); }}>{t("ui.loadMore.label")}</Button></View>}
        </View>
      </View>
    </ScrollView>
    <Dialog open={Boolean(declining)} onOpenChange={open => { if (!open) setDeclining(null); }} title={t("stays.visits.declineTitle")} description={t("stays.visits.declineBody")} footer={<><Button variant="ghost" onPress={() => setDeclining(null)}>{t("common.back")}</Button><Button variant="danger" loading={act.isPending} onPress={() => declining && act.mutate(() => updateVisit(declining.id, "decline", reason, note.trim()))}>{t("stays.visits.declineVisit")}</Button></>}>
      <ScrollView style={{ flexShrink: 1 }}><View accessibilityRole="radiogroup" className="gap-2"><Text className="mb-1 text-sm font-semibold text-navy-900">{t("stays.visits.reasonLegend")}</Text>{VISIT_DECLINE_REASONS.map(option => <Pressable key={option.value || "none"} accessibilityRole="radio" accessibilityState={{ checked: reason === option.value }} onPress={() => setReason(option.value)} className="min-h-8 flex-row items-center gap-2"><View className={cn("size-4 items-center justify-center rounded-full border", reason === option.value ? "border-action" : "border-line-strong")}>{reason === option.value && <View className="size-2 rounded-full bg-action" />}</View><Text className="min-w-0 shrink text-sm text-text">{t(option.labelKey)}</Text></Pressable>)}{reason === "OTHER" && <Field label={t("stays.enquiry.noteLabel")} showOptional><Textarea accessibilityLabel={t("stays.enquiry.noteLabel")} rows={2} maxLength={240} value={note} onChangeText={setNote} /></Field>}</View>{error}</ScrollView>
    </Dialog>
    <Dialog scrollable open={Boolean(booking)} onOpenChange={open => { if (!open) setBooking(null); }} title={t("stays.enquiry.bookingConfirmed")} description={booking ? t("stays.visits.bookDialogBody", { name: booking.customer_name || t("stays.enquiries.theGuest") }) : undefined} footer={<><Button variant="ghost" onPress={() => setBooking(null)}>{t("stays.enquiry.notYet")}</Button><Button loading={act.isPending} disabled={!canConfirmBooking(current, rooms, monthly)} onPress={() => booking && act.mutate(() => bookVisitRoom(current.roomId, booking.id,draftBody(current)))}>{t("stays.enquiry.confirmBooked")}</Button></>}><BookingFields loading={inventory.loading} error={inventory.error} rooms={rooms} draft={current} onChange={setDraft} monthly={monthly} />{error}</Dialog>
  </FontScaleCap>;
}
