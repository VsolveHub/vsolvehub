import { ConfigurationActions } from "./configuration-actions";
import { ConfigurationStartDialog } from "./configuration-start-dialog";
import {RoomBookingLines} from "./room-booking-lines";
import {AddBookingDialog} from "./stay-bookings-list";
import { Card , Badge , Button, Select } from "./stays-controls";
import { ChevronDown, ChevronUp, Layers3, MoreHorizontal, Pencil, Plus } from "lucide-react-native";
import { ink , roomError as friendlyErrorMessage , ErrorNote, Help } from "./room-management-ui";
// Ported from frontend/apps/partner/features/stays/view/rooms-inventory.tsx
import { COLOR_TOKENS, WholePhoto, useT, Sheet, Text } from "@vsolve/mobile-ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, View, useWindowDimensions } from "react-native";
import { formatPaise, unitPrices } from "../model";
import { partnerStayRoomAction } from "../queries";
import { editConfigurationRoom, fetchStaySpaces, refreshRooms, roomsPath, type StayProperty, type StayRoom, type StayUnit } from "../room-management-queries";
import { configName, configurationFacilities, matchingRooms, roomGroups } from "./room-management-model";
import { RoomEditor } from "./room-management-sheets";

export function RoomsInventory({ property, query, status, floor, groupBy, onAdd }: { property: StayProperty; query: string; status: string; floor: string; groupBy: string; onAdd: (rootId: string, unitId?: string) => void }) {
  const t = useT();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const [failedPhotos, setFailedPhotos] = useState(new Set<string>());
  const groups = roomGroups(property.units ?? []);
  const [expanded, setExpanded] = useState<string[]>(groups[0] ? [groups[0].root.id] : []);
  const [editing, setEditing] = useState<{ unit: StayUnit; room: StayRoom } | null>(null);
  const [starting, setStarting] = useState<string | null>(null);
  const normalized = query.trim().toLocaleLowerCase();
  const matches = (u: StayUnit) => (!normalized || [u.name, configName(u), ...configurationFacilities(u), ...(u.rooms ?? []).map(r => r.number)].join(" ").toLocaleLowerCase().includes(normalized)) && ((!status && !floor) || matchingRooms(u.rooms ?? [], status, floor).length > 0);
  const visible = groups.filter(g => g.configurations.some(matches));
  const spaces = useQuery({ queryKey: ["partner-stays", "spaces", property.id], queryFn: () => fetchStaySpaces(property.id) });
  const beds = (roomId: string) => (spaces.data ?? []).filter(space => space.room === roomId && space.kind === "BED").length;
  const priceText = (unit: StayUnit) => unitPrices(unit, property.price_period).map(price => `${formatPaise(price.amount_paise)} ${t(`stays.price.per.${price.period}`)}`).join(" · ");
  return <>
    <ErrorNote message={spaces.error ? friendlyErrorMessage(spaces.error) : ""} />
    <View className="gap-4">{visible.map(({ root, configurations }) => {
      const opened = expanded.includes(root.id);
      const all = configurations.flatMap(u => u.rooms ?? []);
      const filtered = configurations.filter(matches);
      const floors = [...new Set(filtered.flatMap(u => matchingRooms(u.rooms ?? [], status, floor).map(r => r.floor || "")))];
      const photo = root.looks?.[0]?.media?.[0]?.url ?? root.media?.[0]?.url;
      const available = all.filter(r => r.status === "AVAILABLE").length;
      return <Card key={root.id} padding="none" className="overflow-hidden">
        <View className="p-4 sm:p-5">
          <View className="flex-row items-start gap-3 sm:gap-4">
            {photo && !failedPhotos.has(photo) ? (
              <WholePhoto src={photo} alt={root.name} className="size-24 rounded-control border border-line sm:size-28"
                onError={() => setFailedPhotos(current => new Set(current).add(photo))} />
            ) : (
              <View accessibilityRole="image" accessibilityLabel={t("stays.rooms.photoUnavailable")} className="size-24 items-center justify-center rounded-control border border-line bg-canvas sm:size-28">
                <Layers3 size={24} color={COLOR_TOKENS.textMuted} />
              </View>
            )}
            <View className="min-w-0 flex-1"><View className="flex-row items-start gap-1"><Text className="min-w-0 flex-1 text-base font-semibold leading-6 tracking-tight text-navy-900 sm:text-lg">{root.name}</Text><Pressable accessibilityRole="link" accessibilityLabel={`Edit ${root.name} room type`} className="size-8 items-center justify-center rounded-control" onPress={() => router.push(`${roomsPath(property.id)}/new?edit=${root.id}&type=1`)}><Pencil size={14} color={ink} /></Pressable></View><Text className="mt-1 text-sm font-semibold text-navy-900">{priceText(root)}</Text></View>
            {width >= 640 && <View className="items-end gap-2 pt-1"><Text className="text-xs font-semibold text-navy-700">{available} {t("stays.rooms.available74")}</Text><Text className="text-xs text-text-muted">{all.filter(r => r.status === "BOOKED").length} {t("stays.rooms.booked75")} {all.filter(r => r.status === "UNAVAILABLE").length} {t("stays.rooms.unavailable76")}</Text></View>}
          </View>
          <View className="mt-3 flex-row flex-wrap items-center gap-x-2 gap-y-2"><Text className="text-[11px] leading-relaxed text-text-muted">{t("stays.rooms.upTo67")} {root.max_guests} {root.max_guests === 1 ? "guest" : "guests"}</Text><Text className="text-[11px] text-text-muted">·</Text><Text className="text-[11px] leading-relaxed text-text-muted">{all.length} {all.length === 1 ? "room" : "rooms"}</Text><Text className="text-[11px] text-text-muted">·</Text><Text className="text-[11px] leading-relaxed text-text-muted">{configurations.length} {configurations.length === 1 ? "configuration" : "configurations"}</Text>{width < 640 && <View className="ml-auto"><Badge tone="neutral">{available} {t("stays.rooms.available74")}</Badge></View>}</View>
          <View className="mt-4 flex-row justify-between gap-2"><Button size="sm" variant="ghost" style={width < 640 ? { flex: 1, paddingHorizontal: width < 360 ? 4 : 14 } : undefined} className="bg-selected-surface" accessibilityState={{ expanded: opened }} onPress={() => setExpanded(opened ? expanded.filter(id => id !== root.id) : [...expanded, root.id])}><View className="shrink flex-row items-center gap-2"><Text className="shrink text-center text-xs font-semibold tracking-wide text-text-link">{opened ? "Hide inventory" : "Manage rooms"}</Text>{opened ? <ChevronUp size={14} color={ink} /> : <ChevronDown size={14} color={ink} />}</View></Button><Button size="sm" variant="outline" style={width < 640 ? { flex: 1, paddingHorizontal: width < 360 ? 3 : 13 } : undefined} icon={<Plus size={14} color={COLOR_TOKENS.text} />} onPress={() => onAdd(root.id)}>{t("stays.rooms.addRoom77").replace(/^\+\s*/, "")}</Button></View>
        </View>
        {opened && <View className="gap-3 border-t border-line p-4 sm:p-5"><View className="flex-row items-center justify-between gap-2"><Text className="text-[11px] font-medium uppercase tracking-wide text-text-muted">{t("stays.rooms.configurations78")}</Text><Button size="sm" variant="ghost" icon={<Plus size={14} color={ink} />} onPress={() => setStarting(root.id)}>{t("stays.rooms.createConfiguration79").replace(/^\+\s*/, "")}</Button></View>
          {groupBy === "floor" ? floors.map(name => <View key={name} className="overflow-hidden rounded-control border border-line"><Text className="bg-canvas px-3 py-3 text-sm font-semibold text-navy-900 sm:px-4">{name || "Not assigned"}</Text>{filtered.map(unit => { const rows = matchingRooms(unit.rooms ?? [], status, floor).filter(room => (room.floor || "") === name); return rows.length ? <View key={unit.id}><Text className="px-3 pt-3 text-xs text-text-muted sm:px-4">{configName(unit)} · {priceText(unit)}</Text><InventoryRows propertyId={property.id} beds={beds} unit={unit} rooms={rows} onEdit={room => setEditing({ unit, room })} /></View> : null; })}</View>) : filtered.map(unit => <View key={unit.id} className="overflow-hidden rounded-control border border-line"><View className="bg-canvas p-3 sm:p-4"><View className="flex-row items-start gap-2"><Text className="min-w-0 flex-1 pt-0.5 text-sm font-semibold leading-5 text-navy-900">{configName(unit)}</Text><View className="items-end">{unitPrices(unit, property.price_period).slice(0, 1).map(price => <Text key={price.period} className="text-sm font-semibold text-navy-900">{formatPaise(price.amount_paise)} <Text className="text-[11px] font-normal text-text-muted">{t(`stays.price.per.${price.period}`)}</Text></Text>)}<Text className="mt-1 text-[11px] text-text-muted">{t("stays.floors.roomCount", { count: unit.rooms?.length ?? 0 })}</Text></View><ConfigurationActions propertyId={property.id} unit={unit} onAddRooms={() => onAdd(root.id, unit.id)} /></View>{!!configurationFacilities(unit).length && <View className="mt-3 flex-row flex-wrap gap-1.5">{configurationFacilities(unit).map(f => <View key={f} className="rounded border border-line bg-surface px-1.5 py-1"><Text className="text-[10px] leading-4 text-text-secondary">{f}</Text></View>)}</View>}</View><InventoryRows propertyId={property.id} beds={beds} unit={unit} rooms={matchingRooms(unit.rooms ?? [], status, floor)} onEdit={room => setEditing({ unit, room })} />{!unit.rooms?.length && <View className="border-t border-line p-3"><Help>{t("stays.rooms.configurationReadyAddARoomToMakeItAvailableToGuests80")}</Help></View>}</View>)}
        </View>}
      </Card>;
    })}{!visible.length && <Card padding="md"><Help>{t("stays.rooms.noRoomsMatchTheseFilters81")}</Help></Card>}</View>
    {(() => {
      const group = groups.find(g => g.root.id === starting);
      return group ? <ConfigurationStartDialog open property={property} rootName={group.root.name} options={group.configurations} onClose={() => setStarting(null)} onChoose={copyFrom => { setStarting(null); router.push(`${roomsPath(property.id)}/new?roomType=${group.root.id}&${copyFrom ? `copyFrom=${copyFrom}` : "fresh=1"}`); }} /> : null;
    })()}
    {editing && <RoomEditor key={editing.room.id} property={property} rootId={editing.unit.room_type || editing.unit.id} editing={editing} onClose={() => setEditing(null)} />}
  </>;
}

function InventoryRows({ propertyId, unit, rooms, beds, onEdit }: { propertyId:string; beds: (roomId: string) => number; unit: StayUnit; rooms: StayRoom[]; onEdit: (room: StayRoom) => void }) {
  const t = useT();
  const client = useQueryClient();
  const wide = useWindowDimensions().width >= 640;
  const [confirm, setConfirm] = useState<StayRoom | null>(null);
  const save = useMutation({ mutationFn: async ({ room, status }: { room: StayRoom; status: string }) => {
    if (room.status === "BOOKED") return partnerStayRoomAction(room.id, "release");

    return editConfigurationRoom(room.id, { available: status === "AVAILABLE" });
  }, onSuccess: () => { setConfirm(null); void refreshRooms(client); } });
  return <>{[...rooms].sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true })).map(room => <View key={room.id} className="flex-row flex-wrap items-center gap-2 border-t border-line px-3 py-3 sm:gap-3 sm:px-4"><View className={wide || !room.bookings?.length ? "min-w-0 flex-1 gap-1" : "w-full gap-1"}><Text className="text-sm font-medium leading-5 text-navy-900">{room.number}</Text><Text className="text-[11px] leading-relaxed text-text-muted">{room.floor || "Not assigned"}</Text><RoomBookingLines room={room} limit={2}/>{(room.bed_count ?? beds(room.id)) > 1 ? <Text className="text-xs text-text-secondary">{t("stays.floors.bedCount", { count: room.bed_count ?? beds(room.id) })}</Text> : null}</View>{wide && <View className="w-[100px]"><Badge tone={room.status === "AVAILABLE" ? "success" : "neutral"}>{room.status === "AVAILABLE" ? "Available" : room.status === "BOOKED" ? "Booked" : "Unavailable"}</Badge></View>}<View className="flex-row items-center gap-1" style={{ width: wide ? 176 : 160 }}><View className="flex-1"><Select className="h-11 text-xs" placeholder={`Status of ${room.number}`} disabled={save.isPending} value={room.status} options={room.status === "BOOKED" ? [{ value: "BOOKED", label: "Booked" }, { value: "AVAILABLE", label: "Release room" }] : [{ value: "AVAILABLE", label: "Available" }, { value: "BOOKED", label: "Mark booked", disabled: room.status === "UNAVAILABLE" }, { value: "UNAVAILABLE", label: "Unavailable" }]} onChange={e => e.target.value === "BOOKED" || room.status === "BOOKED" ? setConfirm(room) : save.mutate({ room, status: e.target.value })} /></View><Pressable accessibilityRole="button" accessibilityLabel={`Edit ${room.number}`} className="min-h-10 w-7 items-center justify-center rounded-control" onPress={() => onEdit(room)}><MoreHorizontal size={16} color={ink} /></Pressable></View></View>)}<ErrorNote message={save.error ? friendlyErrorMessage(save.error) : ""} />{confirm && confirm.status!=="BOOKED" ? <AddBookingDialog open propertyId={propertyId} roomId={confirm.id} onOpenChange={open=>{if(!open)setConfirm(null)}}/>:null}<Sheet open={confirm?.status==="BOOKED"} onOpenChange={open => { if (!open) { setConfirm(null); save.reset(); } }} title={t("stays.booking.releaseTitle")} description={t("stays.booking.releaseBody")} footer={<View className="flex-row justify-end gap-2"><Button variant="ghost" disabled={save.isPending} onPress={() => setConfirm(null)}>{t("stays.rooms.cancel2")}</Button><Button loading={save.isPending} onPress={() => confirm && save.mutate({ room: confirm, status: confirm.status === "BOOKED" ? "AVAILABLE" : "BOOKED" })}>{t("stays.rooms.confirm82")}</Button></View>}><Help>{confirm?.number} · {unit.name}</Help><ErrorNote message={save.error ? friendlyErrorMessage(save.error) : ""} /></Sheet></>;
}

