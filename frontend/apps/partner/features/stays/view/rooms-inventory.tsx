"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { friendlyErrorMessage } from "@vsolve/query";
import { useT, Badge, Button, Card, Field, Input, Select, Sheet, formatMoney } from "@vsolve/ui";
import { ChevronDown, ChevronUp, Layers3, MoreHorizontal, Pencil, Plus } from "lucide-react";
import Link from "next/link";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { addPartnerStayRoom, byRoomNumber, partnerStayRoomAction, setPartnerStayFloors, updatePartnerStayRoom, type StayProperty, type StayRoom, type StaySpace, type StayUnit } from "../queries";
import { configName, configurationFacilities, matchingRooms, roomGroups } from "./room-management-model";
import { roomsPath } from "./rooms-workspace";

export function RoomsInventory({ property, spaces, query, status, floor, groupBy, onAdd }: { property: StayProperty; spaces: StaySpace[]; query: string; status: string; floor: string; groupBy: string; onAdd: (rootId: string) => void }) {
  const t = useT();
  const groups = roomGroups(property.units ?? []);
  const [expanded, setExpanded] = useState<string[]>(groups[0] ? [groups[0].root.id] : []);
  const [editing, setEditing] = useState<{ unit: StayUnit; room: StayRoom } | null>(null);
  const [failedPhotos, setFailedPhotos] = useState<Set<string>>(() => new Set());
  const normalized = query.trim().toLocaleLowerCase();
  const matches = (unit: StayUnit) => (!normalized || [unit.name, configName(unit), ...configurationFacilities(unit), ...(unit.rooms ?? []).map((room) => room.number)].join(" ").toLocaleLowerCase().includes(normalized)) && ((!status && !floor) || matchingRooms(unit.rooms ?? [], status, floor).length > 0);
  const visible = groups.filter((group) => group.configurations.some(matches));
  const period = property.price_period === "NIGHT" ? "night" : "month";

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
          <div className="grid grid-cols-[72px_minmax(0,1fr)] items-start gap-3 sm:grid-cols-[96px_minmax(0,1fr)_auto] sm:gap-4">
            {photo && !failedPhotos.has(photo) ? <Image unoptimized width={192} height={192} src={photo} alt={root.name} onError={() => setFailedPhotos((current) => new Set(current).add(photo))} className="size-[72px] rounded-control object-cover sm:size-24" /> : <span role="img" aria-label="Room photo unavailable" className="grid size-[72px] place-items-center rounded-control bg-canvas text-text-muted sm:size-24"><Layers3 className="size-6" /></span>}
            <div className="min-w-0">
              <div className="flex items-start gap-1"><h3 className="min-w-0 flex-1 break-words text-base font-semibold leading-6 tracking-tight text-navy-900 sm:text-lg">{root.name}</h3><Link aria-label={`Edit ${root.name} room type`} href={`${roomsPath(property.id)}/new?edit=${root.id}&type=1`} className="inline-flex size-8 shrink-0 items-center justify-center rounded-control text-text-link hover:bg-selected-surface"><Pencil className="size-3.5" /></Link></div>
              <p className="mt-1 flex flex-wrap items-baseline gap-x-1 text-sm font-semibold text-navy-900">{configurations.length > 1 && <span className="text-xs font-normal text-text-muted">From</span>}<span className="whitespace-nowrap">{formatMoney(Math.min(...configurations.map((unit) => unit.nightly_rate_paise)))}</span><span className="whitespace-nowrap text-xs font-normal text-text-muted">/ {period}</span></p>
            </div>
            <div className="hidden pt-1 text-right text-xs text-text-muted sm:block"><p className="font-semibold text-navy-700">{available} {t("stays.rooms.available74")}</p><p className="mt-2 whitespace-nowrap">{booked} {t("stays.rooms.booked75")}{unavailable} {t("stays.rooms.unavailable76")}</p></div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-2 text-[11px] leading-relaxed text-text-muted"><span>{t("stays.rooms.upTo67")}{root.max_guests} {root.max_guests === 1 ? "guest" : "guests"}</span><span aria-hidden>·</span><span>{all.length} {all.length === 1 ? "room" : "rooms"}</span><span aria-hidden>·</span><span>{configurations.length} {configurations.length === 1 ? "configuration" : "configurations"}</span><span className="ml-auto sm:hidden"><Badge tone="neutral">{available} {t("stays.rooms.available74")}</Badge></span></div>
          <div className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:justify-between"><Button variant="ghost" size="sm" aria-expanded={opened} className="bg-selected-surface" onClick={() => setExpanded(opened ? expanded.filter((id) => id !== root.id) : [...expanded, root.id])}>{opened ? "Hide inventory" : "Manage rooms"}{opened ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}</Button><Button size="sm" variant="outline" icon={<Plus className="size-3.5" />} onClick={() => onAdd(root.id)}>Add room</Button></div>
        </div>

        {opened && <div className="border-t border-line px-3 pb-3 sm:px-4 sm:pb-4">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 py-2.5"><span className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">{groupBy === "floor" ? "Floors & rooms" : "Configurations"}</span><Link className="inline-flex min-h-9 items-center gap-1 text-xs font-semibold text-text-link hover:underline" href={`${roomsPath(property.id)}/new?roomType=${root.id}`}><Plus className="size-3.5" />Create configuration</Link></div>
          <div className="space-y-3">{groupBy === "floor" ? floorNames.map((name) => <div key={name} className="overflow-hidden rounded-control border border-line"><p className="bg-canvas px-3 py-3 text-sm font-semibold text-navy-900 sm:px-4">{name || "Not assigned"}</p>{filtered.map((unit) => { const rooms = matchingRooms(unit.rooms ?? [], status, floor).filter((room) => (room.floor || "") === name); return rooms.length ? <div key={unit.id}><p className="px-3 pt-3 text-xs text-text-muted sm:px-4">{configName(unit)} · {formatMoney(unit.nightly_rate_paise)}</p><InventoryRows property={property} unit={unit} rooms={rooms} spaces={spaces} onEdit={(room) => setEditing({ unit, room })} /></div> : null; })}</div>) : filtered.map((unit) => {
            const facilityLabels = configurationFacilities(unit);
            const total = (unit.rooms ?? []).length;
            return <div key={unit.id} className="overflow-hidden rounded-control border border-line">
              <div className="bg-canvas p-3 sm:p-4">
                <div className="grid grid-cols-[minmax(0,1fr)_auto_28px] items-start gap-2"><h4 className="min-w-0 break-words pt-0.5 text-sm font-semibold leading-5 text-navy-900">{configName(unit)}</h4><div className="text-right"><p className="whitespace-nowrap text-sm font-semibold text-navy-900">{formatMoney(unit.nightly_rate_paise)}</p><p className="mt-1 whitespace-nowrap text-[11px] text-text-muted">/ {period} · {total} {total === 1 ? "room" : "rooms"}</p></div><Link aria-label={`Edit ${configName(unit)}`} className="inline-flex size-7 items-center justify-center rounded-control text-text-link hover:bg-selected-surface" href={`${roomsPath(property.id)}/new?edit=${unit.id}`}><MoreHorizontal className="size-4" /></Link></div>
                {!!facilityLabels.length && <div className="mt-3 flex flex-wrap gap-1.5">{facilityLabels.map((label) => <span key={label} className="rounded border border-line bg-surface px-1.5 py-1 text-[10px] leading-4 text-text-secondary">{label}</span>)}</div>}
              </div>
              <InventoryRows property={property} unit={unit} rooms={matchingRooms(unit.rooms ?? [], status, floor)} spaces={spaces} onEdit={(room) => setEditing({ unit, room })} />
              {!total && <p className="border-t border-line p-3 text-xs leading-relaxed text-text-muted">{t("stays.rooms.configurationReadyAddARoomToMakeItAvailableToGuests80")}</p>}
            </div>;
          })}</div>
        </div>}
      </Card>;
    })}{!visible.length && <Card><p className="text-sm text-text-secondary">{t("stays.rooms.noRoomsMatchTheseFilters81")}</p></Card>}</div>
    {editing && <RoomEditor property={property} rootId={editing.unit.room_type || editing.unit.id} editing={editing} onClose={() => setEditing(null)} />}
  </>;
}

function InventoryRows({ property, unit, rooms, spaces, onEdit }: { property: StayProperty; unit: StayUnit; rooms: StayRoom[]; spaces: StaySpace[]; onEdit: (room: StayRoom) => void }) {
  const t = useT();
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState<StayRoom | null>(null);
  const mutation = useMutation({ mutationFn: async ({ room, status }: { room: StayRoom; status: string }) => {
    if (room.status === "BOOKED") return partnerStayRoomAction(room.id, "release");
    if (status === "BOOKED") return partnerStayRoomAction(room.id, "book");
    return updatePartnerStayRoom(room.id, { available: status === "AVAILABLE" });
  }, onSuccess: () => { setConfirm(null); void qc.invalidateQueries({ queryKey: ["partner-stays"] }); } });
  return <>
    {rooms.sort(byRoomNumber).map((room) => {
      const roomSpaces = spaces.filter((space) => space.room === room.id && space.kind === "BED");
      const period = property.price_period ?? "MONTH";
      return <div key={room.id} className="grid grid-cols-[minmax(0,1fr)_160px] items-center gap-2 border-t border-line px-3 py-3 sm:grid-cols-[minmax(0,1fr)_100px_176px] sm:gap-3 sm:px-4">
      <div className="min-w-0"><p className="break-words text-sm font-medium leading-5 text-navy-900">{room.number}</p><p className="mt-1 text-[11px] leading-relaxed text-text-muted">{room.floor || "Not assigned"}</p>{roomSpaces.length ? <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">{roomSpaces.map((space) => { const rates = space.rates as Record<string, unknown> | undefined; const price = rates?.[period]; return <span key={space.id} className="text-xs text-text-secondary">{space.label}: {typeof price === "number" ? `${formatMoney(price)} / ${period.toLowerCase()}` : "Price not set"}</span>; })}</div> : room.space_count ? <p className="mt-2 text-xs text-text-secondary">{room.space_count} bookable {room.space_count === 1 ? "space" : "spaces"}</p> : null}{roomSpaces.length ? <Link className="mt-1 inline-block text-xs font-semibold text-text-link hover:underline" href="#bookable-prices">{t("stays.inventory.editPrices")}</Link> : null}</div>
      <div className="hidden sm:block"><Badge tone={room.status === "AVAILABLE" ? "success" : "neutral"}>{room.status === "AVAILABLE" ? "Available" : room.status === "BOOKED" ? "Booked" : "Unavailable"}</Badge></div>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_28px] items-center gap-1">
        <Select className="min-h-10 text-xs" aria-label={`Status of ${room.number}`} disabled={mutation.isPending} value={room.status} onChange={(event) => event.target.value === "BOOKED" || room.status === "BOOKED" ? setConfirm(room) : mutation.mutate({ room, status: event.target.value })}>{room.status === "BOOKED" ? <><option value="BOOKED">Booked</option><option value="AVAILABLE">Release room</option></> : <><option value="AVAILABLE">Available</option><option value="BOOKED">Mark booked</option><option value="UNAVAILABLE">Unavailable</option></>}</Select>
        <button type="button" aria-label={`Edit ${room.number}`} className="inline-flex min-h-10 items-center justify-center rounded-control text-text-link hover:bg-selected-surface" onClick={() => onEdit(room)}><MoreHorizontal className="size-4" /></button>
      </div>
    </div>;
    })}
    {mutation.isError && <p role="alert" className="px-4 py-3 text-sm text-danger-text">{friendlyErrorMessage(mutation.error)}</p>}
    <Sheet open={!!confirm} onOpenChange={(open) => !open && setConfirm(null)} title={confirm?.status === "BOOKED" ? "Release this room?" : "Mark this room booked?"} description={confirm?.status === "BOOKED" ? "The room becomes available to guests again. Existing paid reservations are managed from Bookings." : "The room will stop appearing as available. This action records an offline booking."} footer={<><Button variant="ghost" onClick={() => setConfirm(null)}>{t("stays.rooms.cancel2")}</Button><Button disabled={mutation.isPending} onClick={() => confirm && mutation.mutate({ room: confirm, status: confirm.status === "BOOKED" ? "AVAILABLE" : "BOOKED" })}>{t("stays.rooms.confirm82")}</Button></>}><div className="space-y-3"><p className="text-sm text-text-secondary">{confirm?.number} · {unit.name}</p>{mutation.isError && <p role="alert" className="text-sm text-danger-text">{friendlyErrorMessage(mutation.error)}</p>}</div></Sheet>
  </>;
}

export function FloorManager({ property, open, onOpenChange }: { property: StayProperty; open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const qc = useQueryClient();
  const [selected, setSelected] = useState<string[] | null>(null);
  const [custom, setCustom] = useState("");
  const [error, setError] = useState("");
  const floors = selected ?? property.managed_floors ?? [];
  const choices = [...new Set(["Ground", "1st floor", "2nd floor", "3rd floor", "4th floor", "5th floor", ...floors])];
  const mutation = useMutation({ mutationFn: () => setPartnerStayFloors(property.id, floors), onSuccess: (updated) => { qc.setQueryData<StayProperty[]>(["partner-stays", "properties"], (previous) => previous?.map((p) => p.id === updated.id ? updated : p)); setSelected(null); onOpenChange(false); void qc.invalidateQueries({ queryKey: ["partner-stays"] }); } });
  const close = (next: boolean) => { if (!next) { setSelected(null); setError(""); setCustom(""); mutation.reset(); } onOpenChange(next); };
  function toggle(name: string) { if (floors.includes(name) && (property.units ?? []).some((u) => (u.rooms ?? []).some((r) => r.floor === name))) { setError("Reassign rooms before removing their floor."); return; } setError(""); setSelected(floors.includes(name) ? floors.filter((f) => f !== name) : [...floors, name]); }
  return <Sheet side="end" open={open} onOpenChange={close} title={t("stays.rooms.manageFloors53")} description={`${property.title} · Select only the floors you manage.`} footer={<><Button variant="ghost" onClick={() => close(false)}>{t("stays.rooms.cancel2")}</Button><Button disabled={mutation.isPending} onClick={() => mutation.mutate()}>{t("stays.rooms.saveFloors54")}</Button></>}><div className="space-y-6"><div className="flex flex-wrap gap-2">{choices.map((name) => <label key={name} className={`inline-flex cursor-pointer items-center gap-2 rounded-control border px-3 py-2.5 text-sm ${floors.includes(name) ? "border-selected bg-selected-surface text-navy-700" : "border-line bg-surface text-text-secondary"}`}><input type="checkbox" checked={floors.includes(name)} onChange={() => toggle(name)} />{name}</label>)}</div><Field descriptionPlacement="after" label={t("stays.rooms.addAnotherFloor55")} description={t("stays.rooms.forExample6thFloorMezzanineOrTerrace56")}><div className="flex gap-2"><Input value={custom} maxLength={60} onChange={(e) => setCustom(e.target.value)} /><Button variant="outline" onClick={() => { const name = custom.trim().replace(/\s+/g, " "); if (!name) return setError("Enter a floor name."); if (floors.some((f) => f.toLocaleLowerCase() === name.toLocaleLowerCase())) return setError("This floor is already selected."); setSelected([...floors, name]); setCustom(""); setError(""); }}>{t("stays.rooms.add57")}</Button></div></Field><p className="rounded-control border border-line bg-canvas p-4 text-sm leading-relaxed text-text-secondary">{t("stays.rooms.floorsAreAssignedToIndividualRoomsOneConfigurationCanBeUsedOnSeveralFloors58")}</p>{(error || mutation.isError) && <p role="alert" className="text-sm text-danger-text">{error || friendlyErrorMessage(mutation.error)}</p>}</div></Sheet>;
}

export function RoomEditor({ property, rootId, editing, onClose }: { property: StayProperty; rootId: string; editing?: { unit: StayUnit; room: StayRoom }; onClose: () => void }) {
  const t = useT();
  const qc = useQueryClient();
  const search = useSearchParams();
  const returning = search.get("addTo") === rootId;
  const options = (property.units ?? []).filter((u) => (u.room_type || u.id) === rootId);
  const [id, setId] = useState(editing?.unit.id ?? (returning ? search.get("configuration") || rootId : rootId));
  const [number, setNumber] = useState(editing?.room.number ?? (returning ? search.get("number") ?? "" : ""));
  const [floor, setFloor] = useState(editing?.room.floor ?? (returning ? search.get("floor") ?? "" : ""));
  const [lookId, setLookId] = useState(editing?.room.look ?? "");
  const [floorsOpen, setFloorsOpen] = useState(false);
  const [error, setError] = useState("");
  const selected = options.find((u) => u.id === id) ?? options[0];
  const mutation = useMutation({ mutationFn: () => editing ? updatePartnerStayRoom(editing.room.id, { number: number.trim(), floor, ...(lookId ? { look_id: lookId } : {}) }) : addPartnerStayRoom(selected!.id, { number: number.trim(), floor, look_id: lookId || undefined }), onSuccess: () => { void qc.invalidateQueries({ queryKey: ["partner-stays"] }); onClose(); } });
  if (!selected) return null;
  function save() { const cleaned = number.trim(); if (!cleaned) return setError("Enter a room number."); if ((property.units ?? []).flatMap((u) => u.rooms ?? []).some((r) => r.id !== editing?.room.id && r.number.toLocaleLowerCase() === cleaned.toLocaleLowerCase())) return setError("This room number already exists in the property."); setError(""); mutation.mutate(); }
  return <><Sheet side="end" open={!floorsOpen} onOpenChange={(open) => !open && !floorsOpen && onClose()} title={editing ? "Edit room details" : "Add a room"} description={`${selected.name} · ${property.title}`} footer={<><Button variant="ghost" onClick={onClose}>{t("stays.rooms.cancel2")}</Button><Button disabled={mutation.isPending} onClick={save}>{editing ? "Save changes" : "Add room"}</Button></>}><div className="space-y-6"><div className="grid gap-5 sm:grid-cols-2"><Field descriptionPlacement="after" label={t("stays.rooms.roomNumber59")} required description={t("stays.rooms.visibleOnlyToYou60")}><Input value={number} maxLength={40} placeholder={t("stays.rooms.eg10561")} onChange={(e) => setNumber(e.target.value)} /></Field><Field descriptionPlacement="after" label={t("stays.rooms.floor37")}><Select value={floor} onChange={(e) => e.target.value === "__add__" ? setFloorsOpen(true) : setFloor(e.target.value)}><option value="">Not assigned</option>{(property.managed_floors ?? []).map((f) => <option key={f}>{f}</option>)}<option value="__add__">+ Manage floors</option></Select></Field></div>{!editing && <fieldset><legend className="mb-3 text-sm font-semibold text-navy-900">{t("stays.rooms.chooseAConfiguration62")}</legend><div className="space-y-3">{options.map((u) => <label key={u.id} className={`flex cursor-pointer items-start gap-3 rounded-control border p-4 ${id === u.id ? "border-selected bg-selected-surface" : "border-line bg-surface"}`}><input type="radio" name="room-configuration" className="mt-1 accent-current" checked={id === u.id} onChange={() => { setId(u.id); setLookId(""); }} /><div><strong className="text-sm font-semibold text-navy-900">{configName(u)}</strong><p className="mt-1 text-xs leading-relaxed text-text-secondary">{configurationFacilities(u).join(" · ")}</p><p className="mt-2 text-sm font-semibold text-navy-900">{formatMoney(u.nightly_rate_paise)}<span className="text-xs font-normal text-text-muted"> / {property.price_period === "NIGHT" ? "night" : "month"}</span></p></div></label>)}</div><Link className="mt-4 flex min-h-11 items-center justify-center gap-2 rounded-control border border-dashed border-line-strong text-sm text-text-link" href={`${roomsPath(property.id)}/new?roomType=${rootId}&number=${encodeURIComponent(number)}&floor=${encodeURIComponent(floor)}`}><Plus className="size-4" />Create a configuration</Link></fieldset>}{(selected.looks?.length ?? 0) > 1 && <Field descriptionPlacement="after" label={t("stays.rooms.roomPhotos48")}><Select value={lookId || selected.looks?.[0]?.id} onChange={(e) => setLookId(e.target.value)}>{selected.looks?.map((l) => <option key={l.id} value={l.id}>{l.name || "Main photos"}</option>)}</Select></Field>}<p className="rounded-control border border-line bg-canvas p-4 text-sm leading-relaxed text-text-secondary">{configName(selected)} · {formatMoney(selected.nightly_rate_paise)} / {property.price_period === "NIGHT" ? "night" : "month"}. {editing ? "This changes room details only." : "The room shares this configuration’s facilities and photos and starts as available."}</p>{(error || mutation.isError) && <p role="alert" className="text-sm text-danger-text">{error || friendlyErrorMessage(mutation.error)}</p>}</div></Sheet><FloorManager property={property} open={floorsOpen} onOpenChange={setFloorsOpen} /></>;
}
