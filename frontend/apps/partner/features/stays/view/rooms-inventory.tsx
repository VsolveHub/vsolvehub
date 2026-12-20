"use client";

import { ConfigurationActions } from "./configuration-actions";
import { ConfigurationStartDialog } from "./configuration-start-dialog";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { friendlyErrorMessage } from "@vsolve/query";
import { useT, Badge, Button, Card, ChoiceChips, Field, Input, Select, Sheet, WholePhoto, formatMoney } from "@vsolve/ui";
import { Check, ChevronDown, ChevronUp, Layers3, MoreHorizontal, Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useId, useState } from "react";

import { RoomBookingLines } from "./room-booking-lines";
import { AddBookingDialog } from "./stay-bookings-list";
import { addPartnerStayRooms, byRoomNumber, partnerStayRoomAction, periodKey, setPartnerStayFloors, unitPrices, updatePartnerStayRoom, type StayProperty, type StayRoom, type StaySpace, type StayUnit } from "../queries";
import { MAX_ROOMS_PER_ENTRY, configName, defaultRoomFloor, floorChoices, standardFloor, configurationErrorMessage, configurationFacilities, matchingRooms, parseRoomNumbers, roomGroups, RoomNumberError } from "./room-management-model";
import { roomsPath } from "./rooms-workspace";

export function RoomsInventory({ property, spaces, query, status, floor, groupBy, onAdd }: { property: StayProperty; spaces: StaySpace[]; query: string; status: string; floor: string; groupBy: string; onAdd: (rootId: string, unitId?: string) => void }) {
  const t = useT();
  const router = useRouter();
  const [starting, setStarting] = useState<string | null>(null);
  const groups = roomGroups(property.units ?? []);
  const [expanded, setExpanded] = useState<string[]>(groups[0] ? [groups[0].root.id] : []);
  const [editing, setEditing] = useState<{ unit: StayUnit; room: StayRoom } | null>(null);
  const [failedPhotos, setFailedPhotos] = useState<Set<string>>(() => new Set());
  const normalized = query.trim().toLocaleLowerCase();
  const matches = (unit: StayUnit) => (!normalized || [unit.name, configName(unit), ...configurationFacilities(unit), ...(unit.rooms ?? []).map((room) => room.number)].join(" ").toLocaleLowerCase().includes(normalized)) && ((!status && !floor) || matchingRooms(unit.rooms ?? [], status, floor).length > 0);
  const visible = groups.filter((group) => group.configurations.some(matches));

  return <>
    <div className="space-y-4">{visible.map(({ root, configurations }) => {
      const opened = expanded.includes(root.id);
      const all = configurations.flatMap((unit) => unit.rooms ?? []);
      const filtered = configurations.filter(matches);
      const floorNames = [...new Set(filtered.flatMap((unit) => matchingRooms(unit.rooms ?? [], status, floor).map((room) => room.floor || "")))];
      const photo = root.looks?.[0]?.media?.[0]?.url ?? root.media?.[0]?.url;
      const available = all.filter((room) => room.status === "AVAILABLE").length;
      const booked = all.filter((room) => room.status === "BOOKED").length;
      const unavailable = all.filter((room) => room.status === "UNAVAILABLE").length;

      return <Card key={root.id} padding="none" className="overflow-hidden">
        <div className="p-4 sm:p-5">
          <div className="grid grid-cols-[96px_minmax(0,1fr)] items-start gap-3 sm:grid-cols-[112px_minmax(0,1fr)_auto] sm:gap-4">
            {photo && !failedPhotos.has(photo) ? <WholePhoto src={photo} alt={root.name} onError={() => setFailedPhotos((current) => new Set(current).add(photo))} className="size-24 rounded-control border border-line sm:size-28" /> : <span role="img" aria-label="Room photo unavailable" className="grid size-24 place-items-center rounded-control border border-line bg-canvas text-text-muted sm:size-28"><Layers3 className="size-6" /></span>}
            <div className="min-w-0">
              <div className="flex items-start gap-1"><h3 className="min-w-0 flex-1 break-words text-base font-semibold leading-6 tracking-tight text-navy-900 sm:text-lg">{root.name}</h3><Link aria-label={`Edit ${root.name} room type`} href={`${roomsPath(property.id)}/new?edit=${root.id}&type=1`} className="inline-flex size-8 shrink-0 items-center justify-center rounded-control text-text-link hover:bg-selected-surface"><Pencil className="size-3.5" /></Link></div>
              <p className="mt-1 text-sm font-semibold text-navy-900">{unitPrices(root, property.price_period).map((price) => `${formatMoney(price.amount_paise)} ${t(periodKey(price.period))}`).join(" · ")}</p>
            </div>
            <div className="hidden pt-1 text-right text-xs text-text-muted sm:block"><p className="font-semibold text-navy-700">{available} {t("stays.rooms.available74")}</p><p className="mt-2 whitespace-nowrap">{booked} {t("stays.rooms.booked75")}{unavailable} {t("stays.rooms.unavailable76")}</p></div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-2 text-[11px] leading-relaxed text-text-muted"><span>{t("stays.rooms.upTo67")}{root.max_guests} {root.max_guests === 1 ? "guest" : "guests"}</span><span aria-hidden>·</span><span>{all.length} {all.length === 1 ? "room" : "rooms"}</span><span aria-hidden>·</span><span>{configurations.length} {configurations.length === 1 ? "configuration" : "configurations"}</span><span className="ml-auto sm:hidden"><Badge tone="neutral">{available} {t("stays.rooms.available74")}</Badge></span></div>
          <div className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:justify-between"><Button variant="ghost" size="sm" aria-expanded={opened} className="bg-selected-surface" onClick={() => setExpanded(opened ? expanded.filter((id) => id !== root.id) : [...expanded, root.id])}>{opened ? "Hide inventory" : "Manage rooms"}{opened ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}</Button><Button size="sm" variant="outline" icon={<Plus className="size-3.5" />} onClick={() => onAdd(root.id)}>Add room</Button></div>
        </div>

        {opened && <div className="border-t border-line px-3 pb-3 sm:px-4 sm:pb-4">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 py-2.5"><span className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">{groupBy === "floor" ? "Floors & rooms" : "Configurations"}</span><button type="button" aria-haspopup="dialog" className="inline-flex min-h-9 items-center gap-1 text-xs font-semibold text-text-link hover:underline" onClick={() => setStarting(root.id)}><Plus className="size-3.5" />Create configuration</button></div>
          <div className="space-y-3">{groupBy === "floor" ? floorNames.map((name) => <div key={name} className="overflow-hidden rounded-control border border-line"><p className="bg-canvas px-3 py-3 text-sm font-semibold text-navy-900 sm:px-4">{name || "Not assigned"}</p>{filtered.map((unit) => { const rooms = matchingRooms(unit.rooms ?? [], status, floor).filter((room) => (room.floor || "") === name); return rooms.length ? <div key={unit.id}><p className="px-3 pt-3 text-xs text-text-muted sm:px-4">{configName(unit)} · {unitPrices(unit, property.price_period).map((price) => `${formatMoney(price.amount_paise)} ${t(periodKey(price.period))}`).join(" · ")}</p><InventoryRows propertyId={property.id} unit={unit} rooms={rooms} spaces={spaces} onEdit={(room) => setEditing({ unit, room })} /></div> : null; })}</div>) : filtered.map((unit) => {
            const facilityLabels = configurationFacilities(unit);
            const total = (unit.rooms ?? []).length;
            return <div key={unit.id} className="overflow-hidden rounded-control border border-line">
              <div className="bg-canvas p-3 sm:p-4">
                <div className="grid grid-cols-[minmax(0,1fr)_auto_28px] items-start gap-2"><h4 className="min-w-0 break-words pt-0.5 text-sm font-semibold leading-5 text-navy-900">{configName(unit)}</h4><div className="text-right">{unitPrices(unit, property.price_period).slice(0, 1).map((price) => <p key={price.period} className="whitespace-nowrap text-sm font-semibold text-navy-900">{formatMoney(price.amount_paise)} <span className="text-[11px] font-normal text-text-muted">{t(periodKey(price.period))}</span></p>)}<p className="mt-1 whitespace-nowrap text-[11px] text-text-muted">{t("stays.floors.roomCount", { count: total })}</p></div><ConfigurationActions propertyId={property.id} unit={unit} onAddRooms={() => onAdd(root.id, unit.id)} /></div>
                {!!facilityLabels.length && <div className="mt-3 flex flex-wrap gap-1.5">{facilityLabels.map((label) => <span key={label} className="rounded border border-line bg-surface px-1.5 py-1 text-[10px] leading-4 text-text-secondary">{label}</span>)}</div>}
              </div>
              <InventoryRows propertyId={property.id} unit={unit} rooms={matchingRooms(unit.rooms ?? [], status, floor)} spaces={spaces} onEdit={(room) => setEditing({ unit, room })} />
              {!total && <p className="border-t border-line p-3 text-xs leading-relaxed text-text-muted">{t("stays.rooms.configurationReadyAddARoomToMakeItAvailableToGuests80")}</p>}
            </div>;
          })}</div>
        </div>}
      </Card>;
    })}{!visible.length && <Card><p className="text-sm text-text-secondary">{t("stays.rooms.noRoomsMatchTheseFilters81")}</p></Card>}</div>
    {editing && <RoomEditor property={property} rootId={editing.unit.room_type || editing.unit.id} editing={editing} onClose={() => setEditing(null)} />}
    {(() => {
      const group = groups.find((g) => g.root.id === starting);
      return group ? <ConfigurationStartDialog open property={property} rootName={group.root.name} options={group.configurations} onClose={() => setStarting(null)} onChoose={(copyFrom) => { setStarting(null); router.push(`${roomsPath(property.id)}/new?roomType=${group.root.id}&${copyFrom ? `copyFrom=${copyFrom}` : "fresh=1"}`); }} /> : null;
    })()}
  </>;
}

function InventoryRows({ propertyId, unit, rooms, spaces, onEdit }: { propertyId: string; unit: StayUnit; rooms: StayRoom[]; spaces: StaySpace[]; onEdit: (room: StayRoom) => void }) {
  const t = useT();
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState<StayRoom | null>(null);
  const [booking, setBooking] = useState<StayRoom | null>(null);
  const mutation = useMutation({ mutationFn: async ({ room, status }: { room: StayRoom; status: string }) => {
    if (room.status === "BOOKED") return partnerStayRoomAction(room.id, "release");
    return updatePartnerStayRoom(room.id, { available: status === "AVAILABLE" });
  }, onSuccess: () => { setConfirm(null); void qc.invalidateQueries({ queryKey: ["partner-stays"] }); } });
  return <>
    {rooms.sort(byRoomNumber).map((room) => {
      const roomSpaces = spaces.filter((space) => space.room === room.id && space.kind === "BED");
      return <div key={room.id} className="grid grid-cols-[minmax(0,1fr)_160px] items-center gap-2 border-t border-line px-3 py-3 sm:grid-cols-[minmax(0,1fr)_100px_176px] sm:gap-3 sm:px-4">
      <div className="min-w-0"><p className="break-words text-sm font-medium leading-5 text-navy-900">{room.number}</p><p className="mt-1 text-[11px] leading-relaxed text-text-muted">{room.floor || "Not assigned"}</p><RoomBookingLines room={room} limit={2} />{roomSpaces.length > 1 ? <p className="mt-1 text-xs text-text-secondary">{t("stays.floors.bedCount", { count: roomSpaces.length })}</p> : null}</div>
      <div className="hidden sm:block"><Badge tone={room.status === "AVAILABLE" ? "success" : "neutral"}>{room.status === "AVAILABLE" ? "Available" : room.status === "BOOKED" ? "Booked" : "Unavailable"}</Badge></div>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_28px] items-center gap-1">
        <Select className="min-h-10 text-xs" aria-label={`Status of ${room.number}`} disabled={mutation.isPending} value={room.status} onChange={(event) => event.target.value === "BOOKED" ? setBooking(room) : room.status === "BOOKED" ? setConfirm(room) : mutation.mutate({ room, status: event.target.value })}>{room.status === "BOOKED" ? <><option value="BOOKED">Booked</option><option value="AVAILABLE">Release room</option></> : <><option value="AVAILABLE">Available</option><option value="BOOKED">Mark booked</option><option value="UNAVAILABLE">Unavailable</option></>}</Select>
        <button type="button" aria-label={`Edit ${room.number}`} className="inline-flex min-h-10 items-center justify-center rounded-control text-text-link hover:bg-selected-surface" onClick={() => onEdit(room)}><MoreHorizontal className="size-4" /></button>
      </div>
    </div>;
    })}
    {mutation.isError && <p role="alert" className="px-4 py-3 text-sm text-danger-text">{friendlyErrorMessage(mutation.error)}</p>}
    {booking && <AddBookingDialog key={booking.id} open onOpenChange={(open) => !open && setBooking(null)} propertyId={propertyId} roomId={booking.id} />}
    <Sheet open={!!confirm} onOpenChange={(open) => !open && setConfirm(null)} title={t("stays.booking.releaseTitle")} description={t("stays.booking.releaseBody")} footer={<><Button variant="ghost" onClick={() => setConfirm(null)}>{t("stays.rooms.cancel2")}</Button><Button disabled={mutation.isPending} onClick={() => confirm && mutation.mutate({ room: confirm, status: confirm.status === "BOOKED" ? "AVAILABLE" : "BOOKED" })}>{t("stays.rooms.confirm82")}</Button></>}><div className="space-y-3"><p className="text-sm text-text-secondary">{confirm?.number} · {unit.name}</p>{mutation.isError && <p role="alert" className="text-sm text-danger-text">{friendlyErrorMessage(mutation.error)}</p>}</div></Sheet>
  </>;
}

/** Rooms on each floor, so a floor that still has rooms is never removed. */
function roomsOnFloor(property: StayProperty, floor: string): number {
  return (property.units ?? []).reduce((n, u) => n + (u.rooms ?? []).filter((r) => r.floor === floor).length, 0);
}

/**
 * The floors a host manages, as tap chips: tap to add or remove, or type another.
 *
 * Controlled, so the setup step can save each tap at once and the sheet below can save them
 * together. A floor that still has rooms cannot be removed; the chip says how many.
 */
export function FloorPicker({ property, floors, onChange, busy = false }: { property: StayProperty; floors: string[]; onChange: (next: string[]) => void; busy?: boolean }) {
  const t = useT();
  const [custom, setCustom] = useState("");
  const [error, setError] = useState("");
  const choices = [...new Set(["Ground floor", "1st floor", "2nd floor", "3rd floor", "4th floor", "5th floor", ...floors])];
  function toggle(name: string) {
    const count = roomsOnFloor(property, name);
    if (floors.includes(name) && count > 0) return setError(t("stays.floors.hasRooms", { floor: name, count }));
    setError("");
    onChange(floors.includes(name) ? floors.filter((f) => f !== name) : [...floors, name]);
  }
  function addCustom() {
    const name = standardFloor(custom);
    if (!name) return setError(t("stays.floors.nameMissing"));
    if (floors.some((f) => f.toLocaleLowerCase() === name.toLocaleLowerCase())) return setError(t("stays.floors.duplicate"));
    setCustom(""); setError(""); onChange([...floors, name]);
  }
  return <div className="space-y-5">
    <div className="flex flex-wrap gap-2">{choices.map((name) => { const on = floors.includes(name); const count = roomsOnFloor(property, name); return <button key={name} type="button" aria-pressed={on} disabled={busy} onClick={() => toggle(name)} className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-semibold transition ${on ? "border-selected bg-selected-surface text-navy-700" : "border-line bg-surface text-text-secondary hover:border-selected"}`}>{on ? <Check className="size-4" aria-hidden /> : <Plus className="size-4" aria-hidden />}{name}{on && count > 0 ? <span className="rounded-full bg-surface px-2 text-xs font-bold text-text-muted">{t("stays.floors.roomCount", { count })}</span> : null}</button>; })}</div>
    <div className="flex gap-2"><Input aria-label={t("stays.rooms.addAnotherFloor55")} placeholder={t("stays.floors.otherPlaceholder")} value={custom} maxLength={60} onChange={(e) => setCustom(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCustom(); } }} /><Button variant="outline" className="shrink-0" disabled={busy} onClick={addCustom}>{t("stays.rooms.add57")}</Button></div>
    {error ? <p role="alert" className="text-sm text-danger-text">{error}</p> : null}
  </div>;
}

const OTHER_FLOOR = "__other__";

/**
 * One room's floor: a pick from ground to 10th (and any floor the property already uses), or a
 * name the host types, such as "Terrace". A new floor joins the property's floors when the room
 * is saved, so there is no separate floors step.
 */
export function RoomFloorChoice({ property, value, onChange, allowNone = false }: { property: StayProperty; value: string; onChange: (floor: string) => void; allowNone?: boolean }) {
  const t = useT();
  const [typing, setTyping] = useState(false);
  const [custom, setCustom] = useState("");
  const choices = floorChoices(property.managed_floors, value);
  function addCustom() {
    const name = standardFloor(custom);
    if (!name) return;
    onChange(name);
    setCustom("");
    setTyping(false);
  }
  const options = [
    ...(allowNone ? [{ value: "", label: t("stays.floors.none") }] : []),
    ...choices.map((floor) => ({ value: floor, label: floor })),
    { value: OTHER_FLOOR, label: t("stays.floors.otherOption") },
  ];
  return <div className="space-y-2">
    <ChoiceChips name={`room-floor-${useId()}`} appearance="pill" label={t("stays.rooms.floor37")} options={options} value={typing ? OTHER_FLOOR : value} onChange={(next) => { if (next === OTHER_FLOOR) return setTyping(true); setTyping(false); onChange(next); }} />
    {typing ? <div className="flex gap-2"><Input autoFocus aria-label={t("stays.rooms.addAnotherFloor55")} placeholder={t("stays.floors.otherPlaceholder")} value={custom} maxLength={60} onChange={(event) => setCustom(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addCustom(); } }} /><Button variant="outline" className="shrink-0" onClick={addCustom}>{t("stays.rooms.add57")}</Button></div> : null}
  </div>;
}

export function FloorManager({ property, open, onOpenChange }: { property: StayProperty; open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const qc = useQueryClient();
  const [selected, setSelected] = useState<string[] | null>(null);
  const floors = selected ?? property.managed_floors ?? [];
  const mutation = useMutation({ mutationFn: () => setPartnerStayFloors(property.id, floors), onSuccess: (updated) => { qc.setQueryData<StayProperty[]>(["partner-stays", "properties"], (previous) => previous?.map((p) => p.id === updated.id ? updated : p)); setSelected(null); onOpenChange(false); void qc.invalidateQueries({ queryKey: ["partner-stays"] }); } });
  const close = (next: boolean) => { if (!next) { setSelected(null); mutation.reset(); } onOpenChange(next); };
  return <Sheet side="end" open={open} onOpenChange={close} title={t("stays.rooms.manageFloors53")} description={property.title} footer={<><Button variant="ghost" onClick={() => close(false)}>{t("stays.rooms.cancel2")}</Button><Button disabled={mutation.isPending} onClick={() => mutation.mutate()}>{t("stays.rooms.saveFloors54")}</Button></>}><div className="space-y-4"><FloorPicker property={property} floors={floors} onChange={setSelected} busy={mutation.isPending} />{mutation.isError && <p role="alert" className="text-sm text-danger-text">{friendlyErrorMessage(mutation.error)}</p>}</div></Sheet>;
}

export function RoomEditor({ property, rootId, initialUnitId, editing, onClose }: { property: StayProperty; rootId: string; /** The configuration to preselect when adding rooms; the first one otherwise. */ initialUnitId?: string; editing?: { unit: StayUnit; room: StayRoom }; onClose: () => void }) {
  const t = useT();
  const qc = useQueryClient();
  const search = useSearchParams();
  const returning = search.get("addTo") === rootId;
  const options = (property.units ?? []).filter((u) => (u.room_type || u.id) === rootId);
  const [id, setId] = useState(editing?.unit.id ?? (returning ? search.get("configuration") || rootId : options.some((u) => u.id === initialUnitId) ? initialUnitId! : rootId));
  const [number, setNumber] = useState(editing?.room.number ?? (returning ? search.get("number") ?? "" : ""));
  // New rooms always sit on a floor; an older room may still have none, so an edit keeps that.
  const [floor, setFloor] = useState(editing ? (editing.room.floor ?? "") : (returning ? search.get("floor") : "") || defaultRoomFloor(property.managed_floors));
  const [lookId, setLookId] = useState(editing?.room.look ?? "");
  const [error, setError] = useState("");
  const selected = options.find((u) => u.id === id) ?? options[0];
  // A new entry may name several rooms ("101-105, 110"); an edit renames exactly one.
  const mutation = useMutation({ mutationFn: async (numbers: string[]) => {
    // Moving to another configuration takes that configuration's first look unless one is named.
    if (editing) return updatePartnerStayRoom(editing.room.id, { number: numbers[0]!, floor, ...(id !== editing.unit.id ? { unit_id: id } : lookId ? { look_id: lookId } : {}) });
    return addPartnerStayRooms(selected!.id, { floor, numbers, look_id: lookId || undefined });
  }, onSuccess: () => { void qc.invalidateQueries({ queryKey: ["partner-stays"] }); onClose(); } });
  if (!selected) return null;
  function save() {
    let numbers: string[];
    try { numbers = editing ? [number.trim()].filter(Boolean) : parseRoomNumbers(number); } catch (cause) { return setError(cause instanceof RoomNumberError ? t(cause.code === "tooMany" ? "stays.roomsAdd.tooMany" : `stays.roomsAdd.error.${cause.code}`, { part: cause.part, n: MAX_ROOMS_PER_ENTRY }) : String(cause)); }
    if (!numbers.length) return setError(t("stays.roomsAdd.numberMissing"));
    if (!editing && !floor) return setError(t("stays.roomsAdd.floorMissing"));
    if (numbers.length > MAX_ROOMS_PER_ENTRY) return setError(t("stays.roomsAdd.tooMany", { n: MAX_ROOMS_PER_ENTRY }));
    const taken = new Set((property.units ?? []).flatMap((u) => u.rooms ?? []).filter((r) => r.id !== editing?.room.id).map((r) => r.number.toLocaleLowerCase()));
    const clash = numbers.filter((n) => taken.has(n.toLocaleLowerCase()));
    if (clash.length) return setError(t("stays.roomsAdd.taken", { rooms: clash.join(", ") }));
    setError("");
    mutation.mutate(numbers);
  }
  return <><Sheet side="end" open onOpenChange={(open) => !open && onClose()} title={editing ? t("stays.roomsAdd.editTitle") : t("stays.roomsAdd.title")} description={`${selected.name} · ${property.title}`} footer={<><Button variant="ghost" onClick={onClose}>{t("stays.rooms.cancel2")}</Button><Button disabled={mutation.isPending} onClick={save}>{editing ? t("stays.roomsAdd.save") : t("stays.roomsAdd.add")}</Button></>}><div className="space-y-6"><div className="grid gap-5"><Field descriptionPlacement="after" label={editing ? t("stays.rooms.roomNumber59") : t("stays.roomsAdd.numbersLabel")} required description={editing ? t("stays.rooms.visibleOnlyToYou60") : t("stays.roomsAdd.numbersHint")}><Input value={number} maxLength={editing ? 40 : 400} placeholder={editing ? t("stays.rooms.eg10561") : "101-105, 110"} onChange={(e) => setNumber(e.target.value)} /></Field><Field descriptionPlacement="after" label={t("stays.rooms.floor37")}><RoomFloorChoice property={property} value={floor} onChange={setFloor} allowNone={!!editing} /></Field></div>{(!editing || options.length > 1) && <fieldset><legend className="mb-3 text-sm font-semibold text-navy-900">{t("stays.rooms.chooseAConfiguration62")}</legend><div className="space-y-3">{options.map((u) => <label key={u.id} className={`flex cursor-pointer items-start gap-3 rounded-control border p-4 ${id === u.id ? "border-selected bg-selected-surface" : "border-line bg-surface"}`}><input type="radio" name="room-configuration" className="mt-1 accent-current" checked={id === u.id} onChange={() => { setId(u.id); setLookId(""); }} /><div><strong className="text-sm font-semibold text-navy-900">{configName(u)}</strong><p className="mt-1 text-xs leading-relaxed text-text-secondary">{configurationFacilities(u).join(" · ")}</p><p className="mt-2 text-sm font-semibold text-navy-900">{unitPrices(u, property.price_period).map((price) => `${formatMoney(price.amount_paise)} ${t(periodKey(price.period))}`).join(" · ")}</p></div></label>)}</div>{!editing && <Link className="mt-4 flex min-h-11 items-center justify-center gap-2 rounded-control border border-dashed border-line-strong text-sm text-text-link" href={`${roomsPath(property.id)}/new?roomType=${rootId}&number=${encodeURIComponent(number)}&floor=${encodeURIComponent(floor)}`}><Plus className="size-4" />{t("stays.setup.rooms.addType")}</Link>}</fieldset>}{(selected.looks?.length ?? 0) > 1 && (!editing || id === editing.unit.id) && <Field descriptionPlacement="after" label={t("stays.rooms.roomPhotos48")}><Select value={lookId || selected.looks?.[0]?.id} onChange={(e) => setLookId(e.target.value)}>{selected.looks?.map((l) => <option key={l.id} value={l.id}>{l.name || t("stays.looks.main")}</option>)}</Select></Field>}<p className="rounded-control border border-line bg-canvas p-4 text-sm leading-relaxed text-text-secondary">{configName(selected)} · {unitPrices(selected, property.price_period).map((price) => `${formatMoney(price.amount_paise)} ${t(periodKey(price.period))}`).join(" · ")}</p>{(error || mutation.isError) && <p role="alert" className="text-sm text-danger-text">{error || configurationErrorMessage(mutation.error)}</p>}</div></Sheet></>;
}
