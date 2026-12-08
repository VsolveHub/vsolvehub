"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { request } from "@vsolve/api-client";
import { friendlyErrorMessage } from "@vsolve/query";
import { Button, Card, Field, Input, Select, formatMoney, useT } from "@vsolve/ui";
import { CheckCircle2, Plus } from "lucide-react";
import Image from "next/image";
import { getApiClient } from "@/lib/api/browser";
import { fetchPartnerStayProperties, fetchStayTaxonomy, partnerStayPropertyAction, setPartnerStayFloors, stayListingStatus, stayPropertyTypes, type StayProperty } from "../queries";
import { roomTypeSuggestions } from "./room-management-model";
import { RoomPhotosDraft } from "./room-photos";
import { setupGaps, type UnpricedRoom } from "./setup-status";
import { BookableInventory } from "./bookable-inventory";

const periods = { HOUR: "Hourly", DAY: "Daily", NIGHT: "Nightly", WEEK: "Weekly", MONTH: "Monthly" } as const;
const steps = ["category", "details", "floors", "review"];
const OTHER_TYPE = "__other__";

export function ListingSetup({ propertyId, startAtReview = false }: { propertyId: string; startAtReview?: boolean }) {
  const query = useQuery({ queryKey: ["partner-stays", "properties"], queryFn: fetchPartnerStayProperties });
  const property = query.data?.find((item) => item.id === propertyId);
  if (query.isPending) return <p className="p-6">Loading your property…</p>;
  if (query.error) return <p role="alert" className="p-6 text-danger-text">{friendlyErrorMessage(query.error)}</p>;
  if (!property) return <p className="p-6">Property not found.</p>;
  return <Setup property={property} startAtReview={startAtReview} />;
}

/** Form values for pricing an existing room, taken from the room type it already belongs to. */
function formFor(property: StayProperty, { unit, room }: UnpricedRoom) {
  const shared = (unit.sharing_count ?? 1) > 1 || property.room_style === "SHARED";
  const furnishing = (unit.attributes as Record<string, unknown> | null | undefined)?.furnishing;
  return {
    // A floor that is no longer on the list would be refused, so leave the choice to the host.
    floor: property.managed_floors?.includes(room.floor ?? "") ? (room.floor ?? "") : "",
    number: room.number,
    roomType: unit.name,
    kind: (shared ? "BED" : "ROOM") as "ROOM" | "UNIT" | "BED",
    beds: String(Math.max(unit.sharing_count ?? 1, 1)),
    capacity: String(unit.max_guests ?? 1),
    furnishing: (furnishing === "Semi-furnished" || furnishing === "Unfurnished" ? furnishing : "Furnished") as "Furnished" | "Semi-furnished" | "Unfurnished",
    rates: { [property.price_period ?? "MONTH"]: String(unit.nightly_rate_paise / 100) } as Record<string, string>,
  };
}

function Setup({ property, startAtReview }: { property: StayProperty; startAtReview: boolean }) {
  const t = useT();
  const fields = property.structured_fields as Record<string, unknown> | null;
  const savedPolicy = (fields?.stay_platform ?? {}) as Record<string, unknown>;
  const qc = useQueryClient();
  const unpriced = setupGaps(property)?.unpriced ?? [];
  // Open with the first unfinished room already filled in, so nobody has to retype its number.
  const [first] = useState(() => (unpriced[0] ? formFor(property, unpriced[0]) : null));
  const [step, setStep] = useState(startAtReview && !unpriced.length ? 3 : 2);
  const [floorName, setFloorName] = useState("");
  const [floor, setFloor] = useState(first?.floor ?? property.managed_floors?.[0] ?? "");
  const [number, setNumber] = useState(first?.number ?? "");
  const [roomType, setRoomType] = useState(first?.roomType ?? "");
  const [customType, setCustomType] = useState(false);
  const [kind, setKind] = useState<"ROOM" | "UNIT" | "BED">(first?.kind ?? (property.room_style === "SHARED" ? "BED" : "ROOM"));
  const [beds, setBeds] = useState(first?.beds ?? "2");
  const [capacity, setCapacity] = useState(first?.capacity ?? "1");
  const [furnishing, setFurnishing] = useState<"Furnished" | "Semi-furnished" | "Unfurnished">(first?.furnishing ?? "Furnished");
  const [rates, setRates] = useState<Record<string, string>>(first?.rates ?? { MONTH: "" });
  const [applyToType, setApplyToType] = useState(false);
  const [photos, setPhotos] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [approval, setApproval] = useState<"INSTANT" | "OWNER">(savedPolicy.approval === "OWNER" ? "OWNER" : "INSTANT");
  const [advance, setAdvance] = useState(String(savedPolicy.advance_percent ?? 100));
  const [deposit, setDeposit] = useState(String(Number(savedPolicy.deposit_paise ?? 0) / 100));
  const [minimum, setMinimum] = useState(String(savedPolicy.minimum_length ?? 1));
  const [message, setMessage] = useState("");
  const refresh = () => qc.invalidateQueries({ queryKey: ["partner-stays"] });
  const taxonomy = useQuery({ queryKey: ["partner-stays", "taxonomy"], queryFn: fetchStayTaxonomy });
  const variant = stayPropertyTypes(taxonomy.data ?? []).find((item) => item.variant.id === property.variant)?.variant;
  // Types already on this property come first and keep their spelling, so a new room joins them.
  const typeOptions = [...(property.units?.map((unit) => unit.name) ?? []), ...roomTypeSuggestions(property, variant?.room_name_suggestions)]
    .filter((name, index, all) => all.findIndex((other) => other.toLowerCase() === name.toLowerCase()) === index);
  const addFloor = useMutation({ mutationFn: async () => {
    const name = floorName.trim();
    if (!name) throw new Error("Enter a floor name.");
    const updated = await setPartnerStayFloors(property.id, [...(property.managed_floors ?? []), name]);
    setFloor(name); setFloorName(""); await refresh(); return updated;
  }});
  // Other unfinished rooms of the type being priced; they can share these answers.
  const editing = unpriced.find(({ room }) => room.number.toLowerCase() === number.trim().toLowerCase());
  const siblings = editing ? unpriced.filter(({ unit, room }) => unit.id === editing.unit.id && room.id !== editing.room.id) : [];
  const fill = (target: UnpricedRoom) => {
    const next = formFor(property, target);
    setFloor(next.floor); setNumber(next.number); setRoomType(next.roomType); setCustomType(false); setKind(next.kind);
    setBeds(next.beds); setCapacity(next.capacity); setFurnishing(next.furnishing); setRates(next.rates); setPhotos([]); setApplyToType(false);
  };
  const addRoom = useMutation({ mutationFn: async () => {
    const prices = Object.fromEntries(Object.entries(rates).filter(([, value]) => value !== "").map(([key, value]) => [key, Math.round(Number(value) * 100)]));
    if (!Object.keys(prices).length || Object.values(prices).some((value) => !Number.isFinite(value) || value <= 0)) throw new Error("Enter at least one positive price.");
    const knownType = property.units?.some((unit) => unit.name.trim().toLowerCase() === roomType.trim().toLowerCase());
    if (!knownType && !photos.length) throw new Error("Add at least one room photo for a new room type.");
    const targets = [{ floor, number }, ...(applyToType ? siblings.map(({ room }) => ({ floor: property.managed_floors?.includes(room.floor ?? "") ? (room.floor ?? floor) : floor, number: room.number })) : [])];
    try {
      for (const target of targets) {
        await request(() => getApiClient().POST("/api/v1/partner/stays/properties/{property_id}/inventory", {
          params: { path: { property_id: property.id } },
          body: { ...target, room_type: roomType, kind, beds: Number(beds), capacity: Number(capacity), furnishing, rates: prices, image_urls: photos },
        }));
      }
    } catch (cause) {
      await refresh(); // Rooms saved before the failure stay saved; show what is left.
      throw cause;
    }
    const done = new Set(targets.map((target) => target.number.trim().toLowerCase()));
    const next = unpriced.find(({ room }) => !done.has(room.number.toLowerCase()));
    if (editing && next) fill(next);
    else { setNumber(""); setPhotos([]); setApplyToType(false); }
    setMessage(editing && next ? `Saved. Next room needing a price: ${next.room.number}.` : "Saved. Add another room, or continue to review.");
    await refresh();
  }});
  const publish = useMutation({ mutationFn: async () => {
    await request(() => getApiClient().PUT("/api/v1/partner/stays/properties/{property_id}/booking-policy", {
      params: { path: { property_id: property.id } },
      body: { enabled: true, approval, advance_percent: Number(advance), deposit_paise: Math.round(Number(deposit) * 100), minimum_length: Number(minimum) },
    }));
    if (["DRAFT", "REJECTED"].includes(property.moderation_status ?? "")) await partnerStayPropertyAction(property.id, "publish");
    await refresh();
    setMessage(["DRAFT", "REJECTED"].includes(property.moderation_status ?? "") ? "Your listing has been submitted. Its status above reflects the verification result." : "Booking settings saved.");
  }});
  const error = addFloor.error || addRoom.error || publish.error;
  const clearFeedback = () => { addFloor.reset(); addRoom.reset(); publish.reset(); setMessage(""); };
  const rooms = property.units?.flatMap((unit) => unit.rooms ?? []) ?? [];
  const listingStatus = stayListingStatus(property, t);
  return <main className="mx-auto max-w-5xl space-y-6 px-4 py-8">
    <Link href="/stays" className="text-sm text-text-link">← Your properties</Link>
    <header><p className="text-xs font-semibold uppercase tracking-widest text-action">{t("stays.setup.text0")}</p><h1 className="mt-2 text-3xl font-bold text-navy-900">{property.title}</h1><p className="mt-2 text-sm text-text-secondary">{property.location_text}</p></header>
    <ol aria-label="Listing progress" className="grid grid-cols-2 gap-2 sm:grid-cols-4">{steps.map((label, index) => <li key={label} aria-current={step === index ? "step" : undefined} className={`flex items-center gap-2 rounded-control border px-3 py-3 text-xs ${step === index ? "border-action bg-action-surface font-semibold text-action" : "border-line text-text-secondary"}`}><span className="flex size-6 shrink-0 items-center justify-center rounded-full border">{index < step ? <CheckCircle2 className="size-4" /> : index + 1}</span>{t(`stays.setup.${label}`)}</li>)}</ol>
    {step === 2 ? <>
      {unpriced.length ? <Card>
        <h2 className="text-lg font-semibold">{unpriced.length} {unpriced.length === 1 ? "room still needs" : "rooms still need"} a price</h2>
        <p className="mt-1 text-sm text-text-secondary">Guests can’t book a room without one, and the listing can’t be published until each room has it. Pick a room to fill in its details below.</p>
        <div className="mt-4 flex flex-wrap gap-2">{unpriced.map((item) => <button type="button" key={item.room.id} aria-pressed={editing?.room.id === item.room.id} onClick={() => { clearFeedback(); fill(item); }} className={`rounded-control border px-3 py-2 text-left text-sm ${editing?.room.id === item.room.id ? "border-action bg-action-surface text-action" : "border-line"}`}>{item.room.number}<span className="block text-xs text-text-secondary">{[item.unit.name, item.unit.configuration_name].filter(Boolean).join(" · ")}</span></button>)}</div>
      </Card> : null}
      <Card><h2 className="text-lg font-semibold">{t("stays.setup.text1")}</h2><p className="mt-1 text-sm text-text-secondary">{t("stays.setup.text36")}</p><div className="my-4 flex flex-wrap gap-2">{property.managed_floors?.map((name) => <button type="button" key={name} onClick={() => setFloor(name)} className={`rounded-control border px-4 py-2 text-sm ${floor === name ? "border-action bg-action-surface text-action" : "border-line"}`}>{name} · {rooms.filter((room) => room.floor === name).length} {rooms.filter((room) => room.floor === name).length === 1 ? "room" : "rooms"}</button>)}</div><form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); clearFeedback(); addFloor.mutate(); }}><Input aria-label="New floor name" placeholder="e.g. Ground floor, 1st floor" value={floorName} maxLength={60} onChange={(event) => setFloorName(event.target.value)} /><Button type="submit" className="shrink-0 whitespace-nowrap" disabled={addFloor.isPending}><Plus className="size-4" />{t("stays.setup.text2")}</Button></form></Card>
      <Card><h2 className="text-lg font-semibold">{t("stays.setup.text3")}</h2><p className="mb-6 mt-1 text-sm text-text-secondary">{t("stays.setup.text37")}</p><form onSubmit={(event) => { event.preventDefault(); clearFeedback(); addRoom.mutate(); }} className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("stays.rooms.floor37")} required><Select required value={floor} onChange={(event) => setFloor(event.target.value)}><option value="">{t("stays.setup.text4")}</option>{property.managed_floors?.map((name) => <option key={name}>{name}</option>)}</Select></Field>
          <Field label={t("stays.setup.text5")} required><Input required maxLength={40} value={number} onChange={(event) => setNumber(event.target.value)} placeholder="101" /></Field>
          <Field label={t("stays.setup.text6")} required><Select required value={customType ? OTHER_TYPE : roomType} onChange={(event) => { const other = event.target.value === OTHER_TYPE; setCustomType(other); setRoomType(other ? "" : event.target.value); }}><option value="">{t("stays.setup.text7")}</option>{typeOptions.map((name) => <option key={name} value={name}>{name}</option>)}<option value={OTHER_TYPE}>{t("stays.setup.text8")}</option></Select></Field>
          {customType ? <Field label={t("stays.setup.text9")} required><Input required autoFocus maxLength={120} value={roomType} onChange={(event) => setRoomType(event.target.value)} placeholder={kind === "UNIT" ? "e.g. Duplex" : "e.g. Dormitory"} /></Field> : null}
          <Field label={t("stays.setup.text10")} required><Select value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}><option value="ROOM">{t("stays.setup.text11")}</option><option value="UNIT">{t("stays.setup.text12")}</option><option value="BED">{t("stays.setup.text13")}</option></Select></Field>
          <Field label={kind === "BED" ? t("stays.setup.text14") : t("stays.setup.text15")} required><Input required type="number" min={1} max={50} value={kind === "BED" ? beds : capacity} onChange={(event) => kind === "BED" ? setBeds(event.target.value) : setCapacity(event.target.value)} /></Field>
          <Field label={t("stays.setup.text16")} showOptional={false}><Select value={furnishing} onChange={(event) => setFurnishing(event.target.value as typeof furnishing)}>{["Furnished", "Semi-furnished", "Unfurnished"].map((name) => <option key={name}>{name}</option>)}</Select></Field>
        </div>
        <fieldset className="rounded-control border border-line p-4"><legend className="px-2 text-sm font-semibold">Pricing per {kind === "BED" ? "bed" : kind.toLowerCase()}</legend><p className="mb-4 text-xs text-text-secondary">{t("stays.setup.text34")}</p><div className="grid grid-cols-2 gap-4 sm:grid-cols-5">{Object.entries(periods).map(([key, label]) => <Field key={key} label={`${label} (₹)`} showOptional={false}><Input inputMode="decimal" value={rates[key] ?? ""} onChange={(event) => setRates({ ...rates, [key]: event.target.value })} /></Field>)}</div></fieldset>
        <RoomPhotosDraft urls={photos} onChange={setPhotos} onBusyChange={setUploading} />
        <p className="text-xs text-text-secondary">{t("stays.setup.text38")}</p>
        {siblings.length ? <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 size-4" checked={applyToType} onChange={(event) => setApplyToType(event.target.checked)} /><span>Use the same setup and prices for {siblings.map(({ room }) => room.number).join(", ")} too (same room type and configuration)</span></label> : null}
        <Button type="submit" disabled={addRoom.isPending || uploading || !floor}>{addRoom.isPending ? "Saving…" : applyToType && siblings.length ? `Save ${siblings.length + 1} rooms` : t("stays.setup.text33")}</Button>
      </form></Card>
      <Card><h2 className="mb-4 font-semibold">{t("stays.setup.text17")}</h2>{rooms.length ? <div className="divide-y divide-line">{property.units?.map((unit) => unit.rooms?.map((room) => <div key={room.id} className="flex items-center justify-between gap-4 py-3 text-sm"><span><strong>{room.floor} · {room.number}</strong><span className="block text-xs text-text-secondary">{[unit.name, unit.configuration_name].filter(Boolean).join(" · ")}</span></span>{room.space_count === 0 ? <span className="font-medium text-amber-800">{t("stays.setup.text18")}</span> : <span>{formatMoney(unit.nightly_rate_paise)}</span>}</div>))}</div> : <p className="text-sm text-text-secondary">{t("stays.setup.text19")}</p>}</Card>
      <Card><BookableInventory propertyId={property.id} /></Card>
      <div className="flex flex-wrap items-center justify-end gap-3">{unpriced.length ? <p className="text-sm text-text-secondary">{t("stays.setup.text20")}</p> : null}<Button disabled={!rooms.length || unpriced.length > 0} onClick={() => { clearFeedback(); setStep(3); }}>Next: review & publish →</Button></div>
    </> : <>
      <Card><h2 className="text-lg font-semibold">{t("stays.setup.text21")}</h2><div className="mt-5 grid gap-4 sm:grid-cols-2"><Field label={t("stays.setup.text22")} showOptional={false}><Select value={approval} onChange={(event) => setApproval(event.target.value as typeof approval)}><option value="INSTANT">{t("stays.setup.text23")}</option><option value="OWNER">{t("stays.setup.text24")}</option></Select></Field><Field label={t("stays.setup.text25")} showOptional={false}><Input type="number" min={1} max={100} value={advance} onChange={(event) => setAdvance(event.target.value)} /></Field><Field label={t("stays.setup.text26")} showOptional={false}><Input inputMode="decimal" value={deposit} onChange={(event) => setDeposit(event.target.value)} /></Field><Field label={t("stays.setup.text27")} showOptional={false}><Input type="number" min={1} max={90} value={minimum} onChange={(event) => setMinimum(event.target.value)} /></Field></div><p className="mt-4 text-xs text-text-secondary">{t("stays.setup.text35")}</p></Card>
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-widest text-text-muted">{t("stays.setup.text28")}</p>
            <h2 className="mt-1 text-xl font-semibold text-navy-900">{property.title}</h2>
            <p className="mt-1 text-sm text-text-secondary">{property.location_text}</p>
            <p className="mt-2 text-sm text-text-secondary">{property.managed_floors?.length ?? 0} {property.managed_floors?.length === 1 ? "floor" : "floors"} · {rooms.length} {rooms.length === 1 ? "room / unit" : "rooms / units"}</p>
          </div>
          <span className={`rounded-full border px-3 py-1 text-sm font-semibold ${listingStatus.tone === "success" ? "border-success-line bg-success-surface text-success-text" : listingStatus.tone === "warning" ? "border-warning-line bg-warning-surface text-warning-text" : listingStatus.tone === "danger" ? "border-danger-line bg-danger-surface text-danger-text" : "border-line bg-surface-sunken text-text-secondary"}`}>
            {listingStatus.label}
          </span>
        </div>
        <div className="mt-5 border-t border-line pt-4">
          <h3 className="text-sm font-semibold text-navy-900">{t("stays.setup.text29")}</h3>
          <ul className="mt-3 divide-y divide-line">
            {(property.units ?? []).map((unit) => {
              const unitRooms = unit.rooms ?? [];
              const photo = unit.looks?.[0]?.media?.[0]?.url ?? unit.media?.[0]?.url;
              return <li key={unit.id} className="flex min-w-0 items-center gap-3 py-3">
                {photo ? <Image unoptimized width={56} height={56} src={photo} alt="" className="size-14 shrink-0 rounded-control object-cover" /> : <span aria-label="No room photo" className="grid size-14 shrink-0 place-items-center rounded-control bg-surface-sunken text-xs text-text-muted">{t("stays.rooms.noPhoto72")}</span>}
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-semibold text-navy-900">{unit.name}{unit.configuration_name ? ` · ${unit.configuration_name}` : ""}</p>
                  <p className="mt-0.5 text-xs text-text-secondary">{unitRooms.length} {unitRooms.length === 1 ? "room" : "rooms"}{unitRooms.length ? ` · ${unitRooms.map((room) => room.number).join(", ")}` : ""} · {unitRooms.reduce((count, room) => count + (room.space_count ?? 0), 0)} bookable spaces</p>
                </div>
                <p className="shrink-0 text-right text-sm font-semibold text-navy-900">{formatMoney(unit.nightly_rate_paise)}<span className="block text-xs font-normal text-text-muted">/ {property.price_period === "NIGHT" ? "night" : "month"}</span></p>
              </li>;
            })}
          </ul>
          <Link className="mt-3 inline-flex text-sm font-semibold text-text-link hover:underline" href={`/stays/properties/${property.id}/rooms`}>{t("stays.setup.text30")}</Link>
        </div>
        <div className="mt-4 rounded-control bg-surface-sunken p-3 text-sm text-text-secondary">
          Booking: {approval === "OWNER" ? t("stays.setup.text24") : t("stays.setup.text23")} · {advance}% advance · {formatMoney(Math.round(Number(deposit || 0) * 100))} security deposit
        </div>
      </Card>
      <Card><BookableInventory propertyId={property.id} /></Card>
      <div className="flex flex-wrap justify-between gap-3"><Button variant="outline" onClick={() => { clearFeedback(); setStep(2); }}>← Back to inventory</Button><Button disabled={publish.isPending} onClick={() => { clearFeedback(); publish.mutate(); }}>{publish.isPending ? "Submitting…" : ["DRAFT", "REJECTED"].includes(property.moderation_status ?? "") ? t("stays.setup.text32") : t("stays.setup.text31")}</Button></div>
    </>}
    {error ? <p role="alert" className="rounded-control border border-danger-text p-4 text-sm text-danger-text">{error.constructor === Error ? error.message : friendlyErrorMessage(error)}</p> : null}
    {message ? <p role="status" className="rounded-control border border-line bg-surface p-4 text-sm">{message}</p> : null}
  </main>;
}
