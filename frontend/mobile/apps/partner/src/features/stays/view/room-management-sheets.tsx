import { Button, Input, Select } from "./stays-controls";
// Ported from frontend/apps/partner/features/stays/view/rooms-inventory.tsx
import { useT, Sheet } from "@vsolve/mobile-ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { roomError as friendlyErrorMessage , Choices, ErrorNote, FormField, Help, Toggle } from "./room-management-ui";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { formatPaise } from "../model";
import { addConfigurationRoom, editConfigurationRoom, refreshRooms, roomsKey, roomsPath, setRoomFloors, type StayProperty, type StayRoom, type StayUnit } from "../room-management-queries";
import { configName, configurationFacilities } from "./room-management-model";

export function FloorManager({ property, open, onOpenChange }: { property: StayProperty; open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const client = useQueryClient();
  const [selected, setSelected] = useState<string[] | null>(null);
  const [custom, setCustom] = useState("");
  const [error, setError] = useState("");
  const floors = selected ?? property.managed_floors ?? [];
  const choices = [...new Set(["Ground", "1st floor", "2nd floor", "3rd floor", "4th floor", "5th floor", ...floors])];
  const save = useMutation({ mutationFn: () => setRoomFloors(property.id, floors), onSuccess: updated => {
    client.setQueryData<StayProperty[]>(roomsKey, previous => previous?.map(p => p.id === updated.id ? updated : p));
    setSelected(null); onOpenChange(false); void refreshRooms(client);
  } });
  function close(next: boolean) { if (!next) { setSelected(null); setCustom(""); setError(""); save.reset(); } onOpenChange(next); }
  function toggle(name: string) {
    if (floors.includes(name) && property.units?.some(u => u.rooms?.some(r => r.floor === name))) { setError("Reassign rooms before removing their floor."); return; }
    setError(""); setSelected(floors.includes(name) ? floors.filter(f => f !== name) : [...floors, name]);
  }
  return <Sheet side="end" open={open} onOpenChange={close} title={t("stays.rooms.manageFloors53")} description={`${property.title} · Select only the floors you manage.`} footer={<View className="flex-row justify-end gap-2"><Button variant="ghost" disabled={save.isPending} onPress={() => close(false)}>{t("stays.rooms.cancel2")}</Button><Button loading={save.isPending} onPress={() => save.mutate()}>{t("stays.rooms.saveFloors54")}</Button></View>}><View className="gap-5">{choices.map(name => <Toggle key={name} label={name} checked={floors.includes(name)} onChange={() => toggle(name)} />)}<FormField label={t("stays.rooms.addAnotherFloor55")} description={t("stays.rooms.forExample6thFloorMezzanineOrTerrace56")}><Input accessibilityLabel={t("stays.rooms.addAnotherFloor55")} value={custom} maxLength={60} onChangeText={setCustom} /><Button variant="outline" onPress={() => { const name = custom.trim().replace(/\s+/g, " "); if (!name) return setError("Enter a floor name."); if (floors.some(f => f.toLocaleLowerCase() === name.toLocaleLowerCase())) return setError("This floor is already selected."); setSelected([...floors, name]); setCustom(""); setError(""); }}>{t("stays.rooms.add57")}</Button></FormField><Help>{t("stays.rooms.floorsAreAssignedToIndividualRoomsOneConfigurationCanBeUsedOnSeveralFloors58")}</Help><ErrorNote message={error || (save.error ? friendlyErrorMessage(save.error) : "")} /></View></Sheet>;
}

export function RoomEditor({ property, rootId, editing, onClose }: { property: StayProperty; rootId: string; editing?: { unit: StayUnit; room: StayRoom }; onClose: () => void }) {
  const t = useT();
  const client = useQueryClient();
  const search = useLocalSearchParams<{ addTo?: string; configuration?: string; number?: string; floor?: string }>();
  const router = useRouter();
  const options = (property.units ?? []).filter(u => (u.room_type || u.id) === rootId);
  const returning = search.addTo === rootId;
  const [id, setId] = useState(editing?.unit.id ?? (returning ? search.configuration || rootId : rootId));
  const [number, setNumber] = useState(editing?.room.number ?? (returning ? search.number ?? "" : ""));
  const [floor, setFloor] = useState(editing?.room.floor ?? (returning ? search.floor ?? "" : ""));
  const [lookId, setLookId] = useState(editing?.room.look ?? "");
  const [floorsOpen, setFloorsOpen] = useState(false);
  const [error, setError] = useState("");
  const selected = options.find(u => u.id === id) ?? options[0];
  const save = useMutation({ mutationFn: async () => {
    if (!selected) throw new Error("This room type could not be found.");
    const cleaned = number.trim();
    if (!cleaned) throw new Error("Enter a room number.");
    if (property.units?.flatMap(u => u.rooms ?? []).some(r => r.id !== editing?.room.id && r.number.toLocaleLowerCase() === cleaned.toLocaleLowerCase())) throw new Error("This room number already exists in the property.");
    return editing ? editConfigurationRoom(editing.room.id, { number: cleaned, floor, ...(lookId ? { look_id: lookId } : {}) }) : addConfigurationRoom(selected.id, { available: true, numbers: [cleaned], floor, ...(lookId ? { look_id: lookId } : {}) });
  }, onSuccess: () => { void refreshRooms(client); onClose(); }, onError: reason => setError(friendlyErrorMessage(reason)) });
  if (!selected) return null;
  return <><Sheet side="end" open={!floorsOpen} onOpenChange={open => { if (!open) onClose(); }} title={editing ? "Edit room details" : "Add a room"} description={`${selected.name} · ${property.title}`} footer={<View className="flex-row justify-end gap-2"><Button variant="ghost" disabled={save.isPending} onPress={onClose}>{t("stays.rooms.cancel2")}</Button><Button loading={save.isPending} onPress={() => save.mutate()}>{editing ? "Save changes" : "Add room"}</Button></View>}><View className="gap-5"><FormField label={t("stays.rooms.roomNumber59")} required description={t("stays.rooms.visibleOnlyToYou60")}><Input accessibilityLabel={t("stays.rooms.roomNumber59")} value={number} maxLength={40} placeholder={t("stays.rooms.eg10561")} onChangeText={setNumber} /></FormField><FormField label={t("stays.rooms.floor37")}><Select value={floor} placeholder={t("stays.rooms.floor37")} options={[{ value: "", label: "Not assigned" }, ...(property.managed_floors ?? []).map(f => ({ value: f, label: f })), { value: "__add__", label: "+ Manage floors" }]} onChange={e => e.target.value === "__add__" ? setFloorsOpen(true) : setFloor(e.target.value)} /></FormField>{!editing && <><Choices label={t("stays.rooms.chooseAConfiguration62")} value={id} choices={[]} onChange={setId} />{options.map(u => <View key={u.id} className="gap-2"><Toggle label={`${configName(u)} · ${formatPaise(u.nightly_rate_paise)}`} checked={id === u.id} onChange={() => { setId(u.id); setLookId(""); }} /><Help>{configurationFacilities(u).join(" · ")}</Help></View>)}<Button variant="outline" onPress={() => router.push(`${roomsPath(property.id)}/new?roomType=${rootId}&number=${encodeURIComponent(number)}&floor=${encodeURIComponent(floor)}`)}>{t("stays.rooms.createAConfiguration63")}</Button></>}{(selected.looks?.length ?? 0) > 1 && <FormField label={t("stays.rooms.roomPhotos48")}><Select placeholder={t("stays.rooms.roomPhotos48")} value={lookId || selected.looks?.[0]?.id} options={(selected.looks ?? []).map(l => ({ value: l.id, label: l.name || "Main photos" }))} onChange={e => setLookId(e.target.value)} /></FormField>}<Help>{configName(selected)} · {formatPaise(selected.nightly_rate_paise)} / {property.price_period === "NIGHT" ? "night" : "month"}. {editing ? "This changes room details only." : "The room shares this configuration’s facilities and photos and starts as available."}</Help><ErrorNote message={error} /></View></Sheet><FloorManager property={property} open={floorsOpen} onOpenChange={setFloorsOpen} /></>;
}

