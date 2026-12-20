import { PlanLimitLink } from "./plan-limit-link";
import {planErrorText} from "./plan-errors";
import { Button, Input, Select } from "./stays-controls";
// Ported from frontend/apps/partner/features/stays/view/rooms-inventory.tsx
import { COLOR_TOKENS, ChoiceChips, Text, useT, Sheet, useScrollToError } from "@vsolve/mobile-ui";
import { Check, Plus } from "lucide-react-native";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { roomError as friendlyErrorMessage , Choices, ErrorNote, FormField, Help, Toggle } from "./room-management-ui";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { formatPaise, unitPrices } from "../model";
import { addConfigurationRooms, editConfigurationRoom, refreshRooms, roomsKey, roomsPath, setRoomFloors, type StayProperty, type StayRoom, type StayUnit } from "../room-management-queries";
import { MAX_ROOMS_PER_ENTRY, RoomNumberError, configName, configurationFacilities, defaultRoomFloor, floorChoices, standardFloor, parseRoomNumbers } from "./room-management-model";

const OTHER_FLOOR = "__other__";

/**
 * One room's floor: a tap from ground to 10th (and any floor the property already uses), or a
 * name the host types, such as "Terrace". A new floor joins the property's floors when the room
 * is saved, so there is no separate floors step.
 */
export function RoomFloorChoice({ property, value, onChange, name, allowNone = false }: { property: StayProperty; value: string; onChange: (floor: string) => void; name: string; allowNone?: boolean }) {
  const t = useT();
  const [typing, setTyping] = useState(false);
  const [custom, setCustom] = useState("");
  const choices = floorChoices(property.managed_floors, value);
  const options = [
    ...(allowNone ? [{ value: "", label: t("stays.floors.none") }] : []),
    ...choices.map((floor) => ({ value: floor, label: floor })),
    { value: OTHER_FLOOR, label: t("stays.floors.otherOption") },
  ];
  function addCustom() {
    const typed = standardFloor(custom);
    if (!typed) return;
    onChange(typed);
    setCustom("");
    setTyping(false);
  }
  return (
    <View className="gap-2">
      <ChoiceChips name={name} label={t("stays.rooms.floor37")} options={options} value={typing ? OTHER_FLOOR : value} onChange={(next) => { if (next === OTHER_FLOOR) return setTyping(true); setTyping(false); onChange(next); }} />
      {typing ? (
        <View className="flex-row gap-2">
          <View className="flex-1"><Input accessibilityLabel={t("stays.rooms.addAnotherFloor55")} placeholder={t("stays.floors.otherPlaceholder")} value={custom} maxLength={60} onChangeText={setCustom} onSubmitEditing={addCustom} /></View>
          <Button variant="outline" onPress={addCustom}>{t("stays.rooms.add57")}</Button>
        </View>
      ) : null}
    </View>
  );
}

/** The setup page's floor chips: each tap is saved by the caller. */
export function FloorPicker({ property, floors, onChange, busy = false }: { property: StayProperty; floors: string[]; onChange: (next: string[]) => void; busy?: boolean }) {
  const t = useT();
  const [custom, setCustom] = useState("");
  const [error, setError] = useState("");
  const choices = [...new Set(["Ground floor", "1st floor", "2nd floor", "3rd floor", "4th floor", "5th floor", ...floors])];
  const roomsOn = (floor: string) => (property.units ?? []).reduce((n, u) => n + (u.rooms ?? []).filter((r) => r.floor === floor).length, 0);
  function toggle(name: string) {
    const count = roomsOn(name);
    if (floors.includes(name) && count > 0) return setError(t("stays.floors.hasRooms", { floor: name, count }));
    setError("");
    onChange(floors.includes(name) ? floors.filter((f) => f !== name) : [...floors, name]);
  }
  function addCustom() {
    const name = standardFloor(custom);
    if (!name) return setError(t("stays.floors.nameMissing"));
    if (floors.some((f) => f.toLocaleLowerCase() === name.toLocaleLowerCase())) return setError(t("stays.floors.duplicate"));
    setCustom("");
    setError("");
    onChange([...floors, name]);
  }
  return (
    <View className="gap-5">
      <View className="flex-row flex-wrap gap-2">
        {choices.map((name) => {
          const on = floors.includes(name);
          const count = roomsOn(name);
          const Icon = on ? Check : Plus;
          return (
            <Pressable key={name} accessibilityRole="button" accessibilityState={{ selected: on, disabled: busy }} disabled={busy} onPress={() => toggle(name)} className={`min-h-11 flex-row items-center gap-2 rounded-full border px-4 ${on ? "border-selected bg-selected-surface" : "border-line bg-surface"}`}>
              <Icon size={16} color={on ? COLOR_TOKENS.textLink : COLOR_TOKENS.textSecondary} />
              <Text className={`text-sm font-semibold ${on ? "text-navy-700" : "text-text-secondary"}`}>{name}</Text>
              {on && count > 0 ? <Text className="rounded-full bg-surface px-2 text-xs font-bold text-text-muted">{t("stays.floors.roomCount", { count })}</Text> : null}
            </Pressable>
          );
        })}
      </View>
      <View className="flex-row gap-2">
        <View className="min-w-0 flex-1">
          <Input accessibilityLabel={t("stays.rooms.addAnotherFloor55")} placeholder={t("stays.floors.otherPlaceholder")} value={custom} maxLength={60} onChangeText={setCustom} onSubmitEditing={addCustom} />
        </View>
        <Button variant="outline" disabled={busy} onPress={addCustom}>{t("stays.rooms.add57")}</Button>
      </View>
      <ErrorNote message={error} />
    </View>
  );
}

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
  const errorScroll = useScrollToError();
  const { showFirstError } = errorScroll;
  const message = error || (save.error ? friendlyErrorMessage(save.error) : "");
  useEffect(() => {
    if (message) showFirstError();
  }, [message, showFirstError]);
  function toggle(name: string) {
    if (floors.includes(name) && property.units?.some(u => u.rooms?.some(r => r.floor === name))) { setError("Reassign rooms before removing their floor."); return; }
    setError(""); setSelected(floors.includes(name) ? floors.filter(f => f !== name) : [...floors, name]);
  }
  return <Sheet errorScroll={errorScroll} side="end" open={open} onOpenChange={close} title={t("stays.rooms.manageFloors53")} description={`${property.title} · Select only the floors you manage.`} footer={<View className="flex-row justify-end gap-2"><Button variant="ghost" disabled={save.isPending} onPress={() => close(false)}>{t("stays.rooms.cancel2")}</Button><Button loading={save.isPending} onPress={() => save.mutate()}>{t("stays.rooms.saveFloors54")}</Button></View>}><View className="gap-5">{choices.map(name => <Toggle key={name} label={name} checked={floors.includes(name)} onChange={() => toggle(name)} />)}<FormField label={t("stays.rooms.addAnotherFloor55")} description={t("stays.rooms.forExample6thFloorMezzanineOrTerrace56")}><Input accessibilityLabel={t("stays.rooms.addAnotherFloor55")} value={custom} maxLength={60} onChangeText={setCustom} /><Button variant="outline" onPress={() => { const name = custom.trim().replace(/\s+/g, " "); if (!name) return setError("Enter a floor name."); if (floors.some(f => f.toLocaleLowerCase() === name.toLocaleLowerCase())) return setError("This floor is already selected."); setSelected([...floors, name]); setCustom(""); setError(""); }}>{t("stays.rooms.add57")}</Button></FormField><Help>{t("stays.rooms.floorsAreAssignedToIndividualRoomsOneConfigurationCanBeUsedOnSeveralFloors58")}</Help><ErrorNote message={message} /></View></Sheet>;
}

export function RoomEditor({ property, rootId, initialUnitId, editing, onClose }: { property: StayProperty; rootId: string; /** The configuration to preselect when adding rooms; the first one otherwise. */ initialUnitId?: string; editing?: { unit: StayUnit; room: StayRoom }; onClose: () => void }) {
  const t = useT();
  const client = useQueryClient();
  const search = useLocalSearchParams<{ addTo?: string; configuration?: string; number?: string; floor?: string }>();
  const router = useRouter();
  const options = (property.units ?? []).filter((u) => (u.room_type || u.id) === rootId);
  const returning = search.addTo === rootId;
  const [id, setId] = useState(editing?.unit.id ?? (returning ? search.configuration || rootId : options.some((u) => u.id === initialUnitId) ? initialUnitId! : rootId));
  const [number, setNumber] = useState(editing?.room.number ?? (returning ? (search.number ?? "") : ""));
  // New rooms always sit on a floor; an older room may still have none, so an edit keeps that.
  const [floor, setFloor] = useState(editing ? (editing.room.floor ?? "") : (returning ? search.floor : "") || defaultRoomFloor(property.managed_floors));
  const [lookId, setLookId] = useState(editing?.room.look ?? "");
  const [error, setError] = useState("");
  const selected = options.find((u) => u.id === id) ?? options[0];
  const priceText = (unit: StayUnit) => unitPrices(unit, property.price_period).map((price) => `${formatPaise(price.amount_paise)} ${t(`stays.price.per.${price.period}`)}`).join(" · ");

  // A new entry may name several rooms ("101-105, 110"); an edit renames exactly one.
  const mutation = useMutation({
    mutationFn: async (numbers: string[]) => {
      // Moving to another configuration takes that configuration's first look unless one is named.
      if (editing) return editConfigurationRoom(editing.room.id, { number: numbers[0]!, floor, ...(id !== editing.unit.id ? { unit_id: id } : lookId ? { look_id: lookId } : {}) });
      return addConfigurationRooms(selected!.id, { floor, numbers, look_id: lookId || undefined });
    },
    onSuccess: () => {
      void refreshRooms(client);
      onClose();
    },
  });
  const errorScroll = useScrollToError();
  const { showFirstError } = errorScroll;
  useEffect(() => {
    if (mutation.error) showFirstError();
  }, [mutation.error, showFirstError]);
  if (!selected) return null;

  function save() {
    showFirstError();
    let numbers: string[];
    try {
      numbers = editing ? [number.trim()].filter(Boolean) : parseRoomNumbers(number);
    } catch (cause) {
      return setError(cause instanceof RoomNumberError ? t(cause.code === "tooMany" ? "stays.roomsAdd.tooMany" : `stays.roomsAdd.error.${cause.code}`, { part: cause.part, n: MAX_ROOMS_PER_ENTRY }) : String(cause));
    }
    if (!numbers.length) return setError(t("stays.roomsAdd.numberMissing"));
    if (!editing && !floor) return setError(t("stays.roomsAdd.floorMissing"));
    if (numbers.length > MAX_ROOMS_PER_ENTRY) return setError(t("stays.roomsAdd.tooMany", { n: MAX_ROOMS_PER_ENTRY }));
    const taken = new Set((property.units ?? []).flatMap((u) => u.rooms ?? []).filter((r) => r.id !== editing?.room.id).map((r) => r.number.toLocaleLowerCase()));
    const clash = numbers.filter((n) => taken.has(n.toLocaleLowerCase()));
    if (clash.length) return setError(t("stays.roomsAdd.taken", { rooms: clash.join(", ") }));
    setError("");
    mutation.mutate(numbers);
  }

  return (
    <>
      <Sheet
        errorScroll={errorScroll}
        side="end"
        open
        onOpenChange={(open) => { if (!open) onClose(); }}
        title={editing ? t("stays.roomsAdd.editTitle") : t("stays.roomsAdd.title")}
        description={`${selected.name} · ${property.title}`}
        footer={<View className="flex-row justify-end gap-2"><Button variant="ghost" disabled={mutation.isPending} onPress={onClose}>{t("stays.rooms.cancel2")}</Button><Button loading={mutation.isPending} onPress={save}>{editing ? t("stays.roomsAdd.save") : t("stays.roomsAdd.add")}</Button></View>}
      >
        <View className="gap-5">
          <FormField label={editing ? t("stays.rooms.roomNumber59") : t("stays.roomsAdd.numbersLabel")} required description={editing ? t("stays.rooms.visibleOnlyToYou60") : t("stays.roomsAdd.numbersHint")}>
            <Input accessibilityLabel={editing ? t("stays.rooms.roomNumber59") : t("stays.roomsAdd.numbersLabel")} value={number} maxLength={editing ? 40 : 400} placeholder={editing ? t("stays.rooms.eg10561") : "101-105, 110"} onChangeText={setNumber} />
          </FormField>
          <FormField label={t("stays.rooms.floor37")}>
            <RoomFloorChoice name="room-floor" property={property} value={floor} onChange={setFloor} allowNone={!!editing} />
          </FormField>
          {(!editing || options.length > 1) && (
            <>
              <Choices label={t("stays.rooms.chooseAConfiguration62")} value={id} choices={[]} onChange={setId} />
              {options.map((u) => (
                <View key={u.id} className="gap-2">
                  <Toggle label={`${configName(u)} · ${priceText(u)}`} checked={id === u.id} onChange={() => { setId(u.id); setLookId(""); }} />
                  <Help>{configurationFacilities(u).join(" · ")}</Help>
                </View>
              ))}
              {!editing && <Button variant="outline" onPress={() => router.push(`${roomsPath(property.id)}/new?roomType=${rootId}&number=${encodeURIComponent(number)}&floor=${encodeURIComponent(floor)}`)}>{t("stays.setup.rooms.addType")}</Button>}
            </>
          )}
          {(selected.looks?.length ?? 0) > 1 && (!editing || id === editing.unit.id) && (
            <FormField label={t("stays.rooms.roomPhotos48")}>
              <Select placeholder={t("stays.rooms.roomPhotos48")} value={lookId || selected.looks?.[0]?.id} options={(selected.looks ?? []).map((l) => ({ value: l.id, label: l.name || t("stays.looks.main") }))} onChange={(e) => setLookId(e.target.value)} />
            </FormField>
          )}
          <Help>{configName(selected)} · {priceText(selected)}</Help>
          {!error && mutation.isError && <PlanLimitLink error={mutation.error} onClose={onClose} />}
          <ErrorNote message={error || (mutation.error ? planErrorText(mutation.error,t) ?? friendlyErrorMessage(mutation.error) : "")} />
        </View>
      </Sheet>
    </>
  );
}
