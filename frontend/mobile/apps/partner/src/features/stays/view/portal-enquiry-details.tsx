import {BookingFields, canConfirmBooking, draftBody, emptyBookingDraft, todayIso, withDefaultRoom} from "./booking-fields";
// Ported from frontend/apps/partner/features/stays/view/stay-record-sheets.tsx.
import { COLOR_TOKENS, Field, Sheet, Text, Textarea, Timeline, TimelineEvent, formatMoney, useT } from "@vsolve/mobile-ui";
import { Phone } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { Linking, View } from "react-native";
import type { PortalEnquiry } from "../stay-enquiries-queries";
import { Button } from "./stays-controls";
import { OPEN_ENQUIRIES, enquiryDate, enquiryDateTime, enquiryGuests, enquiryLength, enquiryStatus, useBookingInventory } from "./enquiries-ui";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <View className="gap-3"><Text className="text-xs font-semibold uppercase tracking-wider text-text-muted">{title}</Text>{children}</View>;
}
function Facts({ items }: { items: { label: string; value: string }[] }) {
  return <View className="gap-2">{items.map(item => <View key={item.label} className="flex-row items-start justify-between gap-4"><Text className="text-sm text-text-secondary">{item.label}</Text><Text className="min-w-0 flex-1 text-right text-sm font-medium text-text">{item.value}</Text></View>)}</View>;
}
export function PortalEnquiryDetails({ enquiry, onClose, onBooked, onDecline, onCancel, pending, error }: { enquiry: PortalEnquiry | null; onClose: () => void; onBooked: (id: string, roomId: import("../queries").BookingBody) => void; onDecline: (id: string, note: string) => void; onCancel: (id: string) => void; pending: boolean; error: string | null }) {
  const t = useT(); const [booking, setBooking] = useState(false); const [declining, setDeclining] = useState(false); const [note, setNote] = useState(""); const [draft,setDraft]=useState(()=>emptyBookingDraft(enquiry?.check_in ?? todayIso(),enquiry?.check_out ?? "")); const inventory = useBookingInventory(enquiry?.property, enquiry?.unit);
  const { rooms } = inventory;
  const current = withDefaultRoom(draft, rooms);
  const monthly = (enquiry?.price_period || inventory.property?.price_period) === "MONTH";
  const open = OPEN_ENQUIRIES.has(enquiry?.status ?? "");
  const footer = enquiry && open && booking ? <><Button variant="ghost" disabled={pending} onPress={() => setBooking(false)}>{t("stays.enquiry.notYet")}</Button><Button loading={pending} loadingLabel={t("stays.visitingHours.saving")} disabled={!canConfirmBooking(current, rooms, monthly, inventory.unnumbered)} onPress={() => onBooked(enquiry.id, draftBody(current))}>{t("stays.enquiry.confirmBooked")}</Button></> : enquiry && open && !declining ? <><Button variant="secondary" disabled={pending} onPress={() => setDeclining(true)}>{t("stays.enquiryStatus.declined")}</Button><Button loading={pending} loadingLabel={t("stays.visitingHours.saving")} onPress={() => setBooking(true)}>{t("stays.enquiry.markBooked")}</Button></> : enquiry?.status === "CONFIRMED" ? <><Button variant="ghost" onPress={onClose}>{t("common.close")}</Button><Button variant="danger" disabled={pending} onPress={() => onCancel(enquiry.id)}>{t("stays.sheet.cancelBooking")}</Button></> : <Button variant="ghost" onPress={onClose}>{t("common.close")}</Button>;
  return <Sheet side="end" open={Boolean(enquiry)} onOpenChange={next => { if (!next) onClose(); }} title={enquiry?.customer_name || t("stays.enquiry.titleFallback")} description={enquiry ? `${enquiryStatus(enquiry.status, t)} · ${enquiry.property_title} · ${enquiry.unit_name ?? t("stays.bookings.fallbackRoom")}` : undefined} footer={footer}>{enquiry && <View className="gap-5 py-3">
    {error && <Text accessibilityRole="alert" className="text-sm text-danger-text">{error}</Text>}
    <Section title={t("stays.sheet.guest")}><Facts items={[{ label: t("stays.sheet.name"), value: enquiry.customer_name || "—" }, { label: t("stays.sheet.phone"), value: enquiry.customer_phone || "—" }]} />{!!enquiry.customer_phone && <Button onPress={() => { void Linking.openURL(`tel:${enquiry.customer_phone}`); }}><Phone size={16} color={COLOR_TOKENS.text} />{t("stays.enquiry.call", { name: enquiry.customer_name?.split(" ")[0] || t("stays.enquiry.guestFallback") })}</Button>}{open && <Text className="text-xs text-text-secondary">{t("stays.enquiry.callHint")}</Text>}</Section>
    <Section title={t("stays.enquiry.wantsToStay")}><Facts items={[{ label: t("stays.enquiry.from"), value: enquiryDate(enquiry.check_in) }, { label: t("stays.enquiry.for"), value: enquiryLength(enquiry, t) }, { label: t("stays.sheet.guests"), value: enquiryGuests(enquiry, t) }, { label: t("stays.sheet.room"), value: enquiry.unit_name ?? "—" }, { label: t("stays.enquiry.estimate"), value: typeof enquiry.total_quote_paise === "number" && enquiry.total_quote_paise > 0 ? formatMoney(enquiry.total_quote_paise) : "—" }]} /></Section>
    {!!enquiry.message && <Section title={t("stays.enquiry.message")}><Text className="text-sm text-text">{enquiry.message}</Text></Section>}
    {booking && open && <Section title={t("stays.enquiry.bookingConfirmed")}><Text className="text-sm text-text-secondary">{t("stays.enquiry.bookedBody")}</Text><BookingFields loading={inventory.loading} error={inventory.error} rooms={rooms} draft={current} onChange={setDraft} monthly={monthly} /></Section>}
    {declining && <Section title={t("stays.enquiryStatus.declined")}><Field label={t("stays.enquiry.noteLabel")} showOptional><Textarea value={note} rows={3} onChangeText={setNote} placeholder={t("stays.enquiry.notePlaceholder")} /></Field><View className="flex-row flex-wrap gap-2"><Button variant="danger" disabled={pending} onPress={() => onDecline(enquiry.id, note.trim())}>{t("stays.enquiry.tellGuest")}</Button><Button variant="ghost" disabled={pending} onPress={() => setDeclining(false)}>{t("common.back")}</Button></View></Section>}
    {enquiry.host_response && !open && <Section title={t("stays.enquiry.yourNote")}><Text className="text-sm text-text">{enquiry.host_response}</Text></Section>}
    <Section title={t("stays.sheet.history")}><Timeline label={t("stays.enquiry.historyAria")}><TimelineEvent title={t("stays.enquiry.received")} timestamp={enquiryDateTime(enquiry.created_at)} />{!!enquiry.responded_at && <TimelineEvent title={enquiryStatus(enquiry.status, t)} timestamp={enquiryDateTime(enquiry.responded_at)} tone={enquiry.status === "DECLINED" ? "danger" : "success"} />}</Timeline></Section>
  </View>}</Sheet>;
}
