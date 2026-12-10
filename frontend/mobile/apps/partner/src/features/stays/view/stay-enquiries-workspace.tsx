// Ported from frontend/apps/partner/features/stays/view/stay-enquiries-workspace.tsx.
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { COLOR_TOKENS, Dialog, EmptyState, Field, FontScaleCap, Text, Textarea, cn, useT } from "@vsolve/mobile-ui";
import { cursorFromNextUrl } from "@vsolve/query/native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Check, ChevronRight, Phone, X } from "lucide-react-native";
import { useState } from "react";
import { Linking, Pressable, RefreshControl, ScrollView, View } from "react-native";
import { cancelPartnerStayEnquiry, confirmPartnerStayEnquiry, respondPartnerStayEnquiry } from "../queries";
import { ENQUIRY_FILTER_STATUSES, fetchEnquiriesPage, type EnquiryFilter, type PortalEnquiry } from "../stay-enquiries-queries";
import { Badge, Button, Card } from "./stays-controls";
import { roomError } from "./room-management-ui";
import { StaysFontFaces } from "./stays-font-faces";
import { EnquiryRoomChoice, OPEN_ENQUIRIES, enquiryDate, enquiryGuests, enquiryLength, enquiryStatus, enquiryTone, useEnquiryRooms } from "./enquiries-ui";
import { PortalEnquiryDetails } from "./portal-enquiry-details";

const labels = { OPEN: "open", CONFIRMED: "confirmed", CLOSED: "closed", ALL: "all" };
type Action = { id: string; action: "booked"; roomId: string | null } | { id: string; action: "not_available"; note: string } | { id: string; action: "cancel" };
export function StayEnquiriesWorkspace() {
  const t = useT(); const router = useRouter(); const params = useLocalSearchParams<{ status?: string }>(); const client = useQueryClient();
  const filter: EnquiryFilter = params.status && Object.hasOwn(ENQUIRY_FILTER_STATUSES, params.status) ? params.status as EnquiryFilter : "OPEN";
  const statuses = ENQUIRY_FILTER_STATUSES[filter];
  const enquiries = useInfiniteQuery({ queryKey: ["partner-stays", "enquiries", statuses], initialPageParam: "", queryFn: ({ pageParam }) => fetchEnquiriesPage(statuses, pageParam || undefined), getNextPageParam: page => cursorFromNextUrl(page.next) ?? undefined });
  const openCount = useQuery({ queryKey: ["partner-stays", "enquiries", "open-count"], queryFn: () => fetchEnquiriesPage(ENQUIRY_FILTER_STATUSES.OPEN) });
  const rows = enquiries.data?.pages.flatMap(page => page.results) ?? [];
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = rows.find(row => row.id === selectedId) ?? null;
  const [booking, setBooking] = useState<PortalEnquiry | null>(null); const [declining, setDeclining] = useState<PortalEnquiry | null>(null);
  const [roomId, setRoomId] = useState(""); const [note, setNote] = useState(""); const rooms = useEnquiryRooms(booking);
  const effectiveRoomId = rooms.some(room => room.id === roomId) ? roomId : rooms[0]?.id ?? "";
  const closeQuick = () => { setBooking(null); setDeclining(null); setRoomId(""); setNote(""); };
  const act = useMutation({ mutationFn: (action: Action) => action.action === "booked" ? confirmPartnerStayEnquiry(action.id, action.roomId) : action.action === "not_available" ? respondPartnerStayEnquiry(action.id, action.note, true) : cancelPartnerStayEnquiry(action.id), onSuccess: () => { closeQuick(); void client.invalidateQueries({ queryKey: ["partner-stays"] }); void client.invalidateQueries({ queryKey: ["partner-stay-properties"] }); void client.invalidateQueries({ queryKey: ["partner-stay-summary"] }); } });
  const close = () => { closeQuick(); act.reset(); };
  return <FontScaleCap max={1}><StaysFontFaces /><ScrollView className="flex-1 bg-canvas" refreshControl={<RefreshControl refreshing={enquiries.isRefetching && !enquiries.isFetchingNextPage} onRefresh={() => { void enquiries.refetch(); void openCount.refetch(); }} />}><View className="mx-auto w-full max-w-5xl gap-6 px-4 py-6">
    <Text accessibilityRole="header" className="text-2xl font-extrabold text-navy-900">{t("stays.enquiries.heading")}</Text>
    <View accessibilityRole="tablist" className="flex-row gap-1 rounded-control bg-surface-sunken p-1 lg:hidden">{(["properties", "enquiries", "visits"] as const).map(item => <Pressable key={item} accessibilityRole="tab" accessibilityState={{ selected: item === "enquiries" }} onPress={() => router.push(item === "properties" ? "/stays" : `/stays/${item}`)} className={cn("min-h-10 flex-1 items-center justify-center rounded-control px-3", item === "enquiries" && "bg-surface shadow-sm")}><Text className={cn("text-sm font-bold tracking-tight", item === "enquiries" ? "text-text" : "text-text-secondary")}>{t(`stays.sections.${item}`)}</Text></Pressable>)}</View>
    <Card padding="lg"><View accessibilityRole="tablist" className="flex-row flex-wrap gap-2">{(Object.keys(labels) as EnquiryFilter[]).map(item => <Pressable key={item} accessibilityRole="tab" accessibilityState={{ selected: filter === item }} onPress={() => { setSelectedId(null); router.replace({ pathname: "/stays/enquiries", params: { ...params, status: item === "OPEN" ? undefined : item } }); }} className={cn("rounded-full px-3 py-1", filter === item ? "bg-action" : "border border-line bg-surface")}><Text className={cn("text-xs font-bold", filter === item ? "text-text-inverse" : "text-text-secondary")}>{t(`stays.enquiries.filter.${labels[item]}`)}{item === "OPEN" && openCount.data ? ` (${openCount.data.results.length}${openCount.data.next ? "+" : ""})` : ""}</Text></Pressable>)}</View>
      {enquiries.isLoading && <Text className="mt-3 text-sm text-text-secondary">{t("common.loading")}</Text>}
      {enquiries.error && <Text accessibilityRole="alert" className="mt-3 text-sm text-danger-text">{roomError(enquiries.error)}</Text>}
      {!enquiries.isLoading && !enquiries.error && !rows.length && <EmptyState compact title={t(filter === "OPEN" ? "stays.enquiries.emptyOpen" : "stays.enquiries.emptyOther")} description={t("stays.enquiries.emptyDescription")} />}
      <View className="mt-3 gap-3">{rows.map(enquiry => <View key={enquiry.id} className="gap-2 rounded-card border border-line p-3 sm:flex-row sm:items-center sm:justify-between">
        <Pressable accessibilityRole="button" onPress={() => { act.reset(); setSelectedId(enquiry.id); }} className="min-w-0 flex-1"><View className="flex-row flex-wrap items-center gap-2"><Text className="text-base font-semibold text-navy-900">{enquiry.customer_name || t("stays.sheet.guest")}</Text><Badge tone={enquiryTone(enquiry.status)}>{enquiryStatus(enquiry.status, t)}</Badge></View><Text className="text-sm text-text-secondary">{enquiry.property_title} · {enquiry.unit_name ?? t("stays.bookings.fallbackRoom")}</Text><Text className="text-sm text-text-secondary">{t("stays.enquiries.from", { date: enquiryDate(enquiry.check_in) })}{enquiry.stay_length ? ` · ${enquiryLength(enquiry, t)}` : ""} · {enquiryGuests(enquiry, t)}</Text><View className="mt-1 flex-row items-center gap-1"><Text className="text-xs font-semibold text-text-link">{t("common.details")}</Text><ChevronRight size={14} color={COLOR_TOKENS.textLink} /></View></Pressable>
        {OPEN_ENQUIRIES.has(enquiry.status ?? "") && <View className="flex-row flex-wrap gap-2 sm:flex-col lg:flex-row">{enquiry.customer_phone && <Button className="min-w-[104px] flex-1 sm:flex-none" onPress={() => { void Linking.openURL(`tel:${enquiry.customer_phone}`); }}><Phone size={16} color={COLOR_TOKENS.text} />{t("stays.enquiries.call")}</Button>}<Button variant="secondary" className="min-w-[104px] flex-1 sm:flex-none" onPress={() => { act.reset(); setRoomId(""); setBooking(enquiry); }}><Check size={16} color={COLOR_TOKENS.textInverse} />{t("stays.enquiryStatus.confirmed")}</Button><Button variant="ghost" onPress={() => { act.reset(); setNote(""); setDeclining(enquiry); }}><X size={16} color={COLOR_TOKENS.textLink} />{t("stays.enquiryStatus.declined")}</Button></View>}
      </View>)}</View>
      {enquiries.hasNextPage && <Button variant="outline" className="mt-4" loading={enquiries.isFetchingNextPage} onPress={() => { void enquiries.fetchNextPage(); }}>{t("ui.loadMore.label")}</Button>}
    </Card>
  </View></ScrollView>
    <PortalEnquiryDetails key={selected?.id ?? "closed"} enquiry={selected} onClose={() => { setSelectedId(null); act.reset(); }} onBooked={(id, value) => act.mutate({ id, action: "booked", roomId: value })} onDecline={(id, value) => act.mutate({ id, action: "not_available", note: value })} onCancel={id => act.mutate({ id, action: "cancel" })} pending={act.isPending} error={act.error ? roomError(act.error) : null} />
    <Dialog open={Boolean(booking)} onOpenChange={next => { if (!next) close(); }} title={t("stays.enquiry.bookingConfirmed")} description={booking ? t("stays.enquiries.bookDialogBody", { name: booking.customer_name || t("stays.enquiries.theGuest"), property: booking.property_title }) : undefined} footer={<><Button variant="ghost" disabled={act.isPending} onPress={close}>{t("stays.enquiry.notYet")}</Button><Button loading={act.isPending} loadingLabel={t("stays.visitingHours.saving")} onPress={() => booking && act.mutate({ id: booking.id, action: "booked", roomId: effectiveRoomId || null })}>{t("stays.enquiry.confirmBooked")}</Button></>}><EnquiryRoomChoice rooms={rooms} value={effectiveRoomId} onChange={setRoomId} />{act.error && <Text accessibilityRole="alert" className="mt-2 text-sm text-danger-text">{roomError(act.error)}</Text>}</Dialog>
    <Dialog open={Boolean(declining)} onOpenChange={next => { if (!next) close(); }} title={t("stays.enquiries.declineTitle")} description={declining ? t("stays.enquiries.declineBody", { name: declining.customer_name || t("stays.enquiries.theGuest") }) : undefined} footer={<><Button variant="ghost" disabled={act.isPending} onPress={close}>{t("common.back")}</Button><Button variant="danger" loading={act.isPending} loadingLabel={t("stays.enquiries.sending")} onPress={() => declining && act.mutate({ id: declining.id, action: "not_available", note: note.trim() })}>{t("stays.enquiry.tellGuest")}</Button></>}><Field label={t("stays.enquiry.noteLabel")} showOptional><Textarea value={note} rows={3} maxLength={480} onChangeText={setNote} placeholder={t("stays.enquiries.notePlaceholder")} /></Field>{act.error && <Text accessibilityRole="alert" className="mt-2 text-sm text-danger-text">{roomError(act.error)}</Text>}</Dialog>
  </FontScaleCap>;
}
