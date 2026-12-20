"use client";

import { configName, configurationBathroom, configurationErrorMessage, configurationPhotoSets, copyName, ROOM_FACILITIES, seedFacilities, uniqueConfigName } from "./room-management-model";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { UserFacingError } from "@vsolve/query";
import { useT, Button, Card, ChoiceChips, Dialog, Field as BaseField, Input, formatMoney, type FieldProps } from "@vsolve/ui";
import { ArrowLeft, Building2, Camera, Check, Eye, LockKeyhole, Plus, X } from "lucide-react";
import Link from "next/link";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { useId, useState, type ReactNode } from "react";

import {
  PRICE_PERIODS,
  addPartnerStayRooms,
  createPartnerStayUnit,
  fetchPartnerStayProperties,
  periodKey,
  unitCustomFeatures,
  unitDeposit,
  unitPriceBasis,
  unitPrices,
  updatePartnerStayUnit,
  type PriceBasis,
  type PricePeriod,
  type StayProperty,
  type StayTaxonomyVariant,
  type StayUnit,
  type UnitPrice,
} from "../queries";
import { CustomChips } from "./amenity-checklist";
import { ConfigurationStartDialog } from "./configuration-start-dialog";
import { FloorManager } from "./rooms-inventory";
import { buildRoomInventory, configurationFacilities, missingRoomBatches, roomNumberCount, roomTypeSuggestions, type InitialRoomGroup } from "./room-management-model";
import { RoomPhotosDraft, RoomPhotosLive } from "./room-photos";
import { paiseToRupeeInput, rupeesToPaise } from "./stay-form-helpers";
import { StayStepDock } from "./stay-setup-chrome";

const facilities = ROOM_FACILITIES;
const pathFor = (id: string) => `/stays/properties/${id}/rooms`;
/** Back to the listing setup's rooms step, when the editor was opened from it. */
const setupPathFor = (id: string) => `/stays/properties/${id}/setup?step=rooms`;
const MAX_PRICES = 5;

type PriceDraft = { key: number; period: PricePeriod; amount: string };

function draftsFrom(prices: UnitPrice[]): PriceDraft[] {
  return prices.map((price, index) => ({ key: index, period: price.period, amount: paiseToRupeeInput(price.amount_paise) }));
}

/** The typed rows as prices, or the reason they are not yet valid. */
function pricesFrom(rows: PriceDraft[]): UnitPrice[] | null {
  const prices = rows.map((row) => ({ period: row.period, amount_paise: rupeesToPaise(row.amount) }));
  if (!prices.length || prices.some((price) => price.amount_paise === null)) return null;
  return prices as UnitPrice[];
}

/**
 * One price per period, exactly as guests will read it: "₹6,500 per month", then "₹400 per
 * night" if the host also takes short stays.
 *
 * The period is a row of chips under the amount rather than a dropdown beside it: a dropdown
 * opens a popup the page cannot size, and beside the amount it left a small phone a sliver of
 * a box to type the price in.
 */
export function PriceRows({ rows, onChange }: { rows: PriceDraft[]; onChange: (rows: PriceDraft[]) => void }) {
  const t = useT();
  const name = useId();
  const used = new Set(rows.map((row) => row.period));
  const patch = (key: number, next: Partial<PriceDraft>) => onChange(rows.map((row) => (row.key === key ? { ...row, ...next } : row)));
  const spare = PRICE_PERIODS.find((period) => !used.has(period));
  return (
    <div className="space-y-3">
      {rows.map((row, index) => (
        <div key={row.key} className={`space-y-2 ${index > 0 ? "border-t border-line pt-3" : ""}`}>
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-base text-text-muted" aria-hidden>₹</span>
              <Input
                className="h-12 pl-9"
                inputMode="decimal"
                aria-label={t("stays.price.amount")}
                value={row.amount}
                placeholder="0"
                onChange={(event) => patch(row.key, { amount: event.target.value })}
              />
            </div>
            {index > 0 ? (
              <button
                type="button"
                aria-label={t("stays.price.remove")}
                onClick={() => onChange(rows.filter((other) => other.key !== row.key))}
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-control text-text-secondary hover:bg-danger-surface hover:text-danger-text"
              >
                <X className="size-4" />
              </button>
            ) : null}
          </div>
          <ChoiceChips
            name={`${name}-${row.key}`}
            label={t("stays.price.period")}
            options={PRICE_PERIODS.filter((period) => period === row.period || !used.has(period)).map((period) => ({ value: period, label: t(periodKey(period)) }))}
            value={row.period}
            onChange={(period) => patch(row.key, { period: period as PricePeriod })}
          />
        </div>
      ))}
      {rows.length < MAX_PRICES && spare ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          icon={<Plus className="size-4" />}
          onClick={() => onChange([...rows, { key: Math.max(...rows.map((row) => row.key)) + 1, period: spare, amount: "" }])}
        >
          {t("stays.price.addAnother")}
        </Button>
      ) : null}
    </div>
  );
}

function Field(props: FieldProps) {
  return <BaseField {...props} descriptionPlacement="after" />;
}

function Section({ number, title, description, children }: { number: number; title: string; description: string; children: ReactNode }) {
  return (
    <section className="rounded-card border border-line bg-surface p-4 sm:p-6">
      <div className="mb-5 flex items-start gap-3 border-b border-line pb-4">
        <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-control border border-selected-line bg-selected-surface text-xs font-semibold text-navy-700">{number}</span>
        <div className="min-w-0">
          <h2 className="text-base font-semibold tracking-tight text-navy-900">{title}</h2>
          <p className="mt-1.5 hidden max-w-xl text-sm leading-relaxed text-text-secondary sm:block">{description}</p>
        </div>
      </div>
      <div className="space-y-5">{children}</div>
    </section>
  );
}

function Choices({ label, value, choices, onChange }: { label: string; value: string; choices: string[]; onChange: (value: string) => void }) {
  const name = useId();
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-sm font-semibold text-navy-900">{label}</legend>
      <div className={`grid gap-2 ${choices.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
        {choices.map((choice) => (
          <label key={choice} className={`relative flex cursor-pointer items-center justify-center gap-1.5 rounded-control border px-2 text-center leading-5 transition focus-within:ring-2 focus-within:ring-focus-ring ${choices.length === 3 ? "min-h-16 pb-2 pt-5 text-xs" : "min-h-12 py-3 text-[13px]"} ${value === choice ? "border-selected bg-selected-surface font-medium text-navy-700" : "border-line-strong bg-surface text-text-secondary hover:border-selected"}`}>
            <input className="sr-only" type="radio" name={name} checked={value === choice} onChange={() => onChange(choice)} />
            <span className={choices.length === 3 ? "absolute right-1.5 top-1.5 grid size-3.5 place-items-center" : "grid size-3.5 shrink-0 place-items-center"} aria-hidden>{value === choice && <Check className="size-3.5" />}</span>
            <span className="min-w-0 whitespace-normal [overflow-wrap:anywhere]">{label === "Room entry method" && choice === "Room numbers" ? "Numbers" : choice}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function ConfigurationEditor({ property, variant }: { property: StayProperty; variant: StayTaxonomyVariant | undefined }) {
  const t = useT();
  const search = useSearchParams();
  const router = useRouter();
  const qc = useQueryClient();
  const units = property.units ?? [];
  const editing = units.find((u) => u.id === search.get("edit"));
  const root = units.find((u) => u.id === search.get("roomType")) ?? (editing?.room_type ? units.find((u) => u.id === editing.room_type) : editing);
  const editingType = !!editing && search.get("type") === "1";
  const configuration = !!search.get("roomType") || (!!editing && !editingType);
  const suggestions = roomTypeSuggestions(property, variant?.room_name_suggestions);
  const source = units.find((unit) => unit.id === search.get("copyFrom") && (unit.room_type || unit.id) === root?.id);
  // Only editing is allowed to write to an existing unit or its live photos.
  const seed = editing ?? source;
  const [photoSets] = useState(() => configurationPhotoSets(source));
  const a = (seed?.attributes ?? {}) as Record<string, unknown>;
  const [type, setType] = useState(seed ? suggestions.includes(seed.name) ? seed.name : "__other__" : "");
  const [customType, setCustomType] = useState(seed?.name ?? "");
  const [capacity, setCapacity] = useState(String(seed?.max_guests ?? root?.max_guests ?? 1));
  const [cooling, setCooling] = useState(a.ac === "AC" ? "AC" : "Non-AC");
  const [balcony, setBalcony] = useState(typeof a.balcony === "string" ? a.balcony : "None");
  const [bathroom, setBathroom] = useState<string>(configurationBathroom(a.bathroom));
  const [furnishing, setFurnishing] = useState(typeof a.furnishing === "string" ? a.furnishing : "Furnished");
  // Types that ask furnishing for the whole place (apartments) are not asked again per room.
  const placeFields = (property.structured_fields ?? {}) as Record<string, unknown>;
  const placeFurnishing = typeof placeFields.furnishing === "string" ? placeFields.furnishing : null;
  const [seeded] = useState(() => seedFacilities(a, seed ? unitCustomFeatures(seed) : []));
  const [extras, setExtras] = useState<string[]>(seeded.extras);
  const [size, setSize] = useState(a.size_sqft ? String(a.size_sqft) : "");
  const [view, setView] = useState(typeof a.view === "string" ? a.view : "");
  const [samePrice, setSamePrice] = useState(!seed && configuration);
  const [priceRows, setPriceRows] = useState<PriceDraft[]>(() =>
    seed
      ? draftsFrom(unitPrices(seed, property.price_period))
      : root
        ? draftsFrom(unitPrices(root, property.price_period))
        : [{ key: 0, period: property.price_period === "NIGHT" ? "NIGHT" : "MONTH", amount: "" }],
  );
  const [basis, setBasis] = useState<PriceBasis>(() =>
    seed ? unitPriceBasis(seed) : root ? unitPriceBasis(root) : property.room_style === "SHARED" ? "PER_BED" : "PER_ROOM",
  );
  const [deposit, setDeposit] = useState(() => {
    const saved = seed ? unitDeposit(seed) : root ? unitDeposit(root) : 0;
    return saved ? paiseToRupeeInput(saved) : "";
  });
  const [customFeatures, setCustomFeatures] = useState<string[]>(seeded.custom);
  const [nameChoice, setNameChoice] = useState(source || editing?.configuration_name ? "__custom__" : "__auto__");
  const [customName, setCustomName] = useState(() => source ? copyName(source, units) : editing?.configuration_name ?? "");
  // A copy's name follows its facilities until the host types or picks one themselves.
  const [nameEdited, setNameEdited] = useState(false);
  const [facilityChanged, setFacilityChanged] = useState(false);
  const [confirmName, setConfirmName] = useState(!!source || !!editing?.configuration_name);
  const [photos, setPhotos] = useState<string[]>(() => photoSets[0]?.urls ?? []);
  const [uploading, setUploading] = useState(false);
  const [groups, setGroups] = useState<InitialRoomGroup[]>([{ id: 1, floor: search.get("floor") || (property.managed_floors?.[0] ?? ""), mode: "numbers", numbers: search.get("number") ?? "", quantity: "1" }]);
  const [floorsOpen, setFloorsOpen] = useState(false);
  const [addInitial, setAddInitial] = useState(!configuration || !!search.get("number"));
  const [error, setError] = useState("");
  // The room type made by an earlier save whose rooms then failed: a retry adds only the rooms.
  const [created, setCreated] = useState<StayUnit | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const formId = useId();
  const pendingRoom = search.has("number");
  const fromSetup = search.get("from") === "setup";
  const returnToRoom = new URLSearchParams({ addTo: root?.id ?? "", number: search.get("number") ?? "", floor: search.get("floor") ?? "" });
  const doneHref = fromSetup ? setupPathFor(property.id) : pathFor(property.id);
  const cancelHref = pendingRoom && root ? `${pathFor(property.id)}?${returnToRoom.toString()}` : doneHref;
  const names = [...new Set([
    [cooling, balcony !== "None" ? `${balcony} balcony`.toLowerCase() : null].filter(Boolean).join(" · "),
    `${cooling} · ${bathroom.toLowerCase()} bathroom`,
    [cooling, balcony !== "None" ? `${balcony.toLowerCase()} balcony` : null, `${bathroom.toLowerCase()} bathroom`].filter(Boolean).join(" · "),
    `${cooling} · ${(placeFurnishing ?? furnishing).toLowerCase()}`,
  ])];
  const followsFacilities = !!source && facilityChanged && !nameEdited;
  const shownCustomName = followsFacilities ? uniqueConfigName(names[0]!, units, root?.id ?? "") : customName;
  const displayName = nameChoice === "__custom__" ? shownCustomName.trim() : names.includes(nameChoice) ? nameChoice : names[0]!;
  const roomName = configuration ? root?.name ?? "" : type === "__other__" ? customType.trim() : type;
  const kept = Object.fromEntries(Object.entries(a).filter(([key]) => key !== "furnishing"));
  const attrs = { ...(placeFurnishing ? kept : a), ac: cooling === "AC" ? "AC" : "Non AC", balcony, bathroom, ...(placeFurnishing ? {} : { furnishing }), facilities: extras, ...(size ? { size_sqft: Number(size) } : {}), view };
  const previewFacilities = configurationFacilities({ attributes: attrs, custom_features: customFeatures });
  if (!size) delete attrs.size_sqft;
  const prices = samePrice && root ? unitPrices(root, property.price_period) : pricesFrom(priceRows);
  const rate = prices?.[0]?.amount_paise ?? null;
  const depositPaise = deposit.trim() ? rupeesToPaise(deposit) : 0;
  // Private rooms are always priced per room; only shared and mixed stay types can price per bed.
  // A configuration shares its room type's beds, so it can price per bed only if the type has one per guest.
  const bedsFit = !configuration || (root?.sharing_count ?? 1) >= (root?.max_guests ?? 1);
  const shared = property.room_style !== "PRIVATE" && bedsFit && (Number(capacity) > 1 || (configuration && (root?.max_guests ?? 1) > 1));
  const pricing = prices
    ? { prices, price_basis: shared ? basis : ("PER_ROOM" as const), deposit_paise: depositPaise ?? 0, custom_features: customFeatures }
    : null;
  // A bed-priced room needs a bed for every guest, so its sharing count follows the capacity.
  const bedPriced = property.room_style !== "PRIVATE" && (editingType && editing ? unitPriceBasis(editing) === "PER_BED" : pricing?.price_basis === "PER_BED");
  const sharing = property.room_style === "SHARED" || bedPriced ? Number(capacity) : 1;
  const duplicate = !configuration ? units.find((u) => !u.room_type && u.id !== editing?.id && u.name.toLocaleLowerCase() === roomName.toLocaleLowerCase()) : null;
  const savedPhoto = source ? undefined : editing?.media?.[0]?.url ?? root?.media?.[0]?.url;

  const save = useMutation({ mutationFn: async () => {
    if (!roomName) throw new UserFacingError("Select a room type, or choose Other and enter a name.");
    if (duplicate && !created) throw new UserFacingError("This room type already exists. Add rooms or configurations under it.");
    if (!Number.isInteger(Number(capacity)) || Number(capacity) < 1 || Number(capacity) > 50) throw new UserFacingError("Enter a guest capacity between 1 and 50.");
    if (editingType && editing) return updatePartnerStayUnit(editing.id, { name: roomName, max_guests: Number(capacity), sharing_count: sharing });
    if (!displayName || displayName.length > 60) throw new UserFacingError("Select a configuration name of 1–60 characters.");
    if (nameChoice === "__custom__" && !confirmName) throw new UserFacingError("Confirm that the custom name matches the selected facilities.");
    const wanted = displayName.trim().replace(/\s+/g, " ").toLowerCase();
    if (configuration && units.some(u => (u.room_type || u.id) === root?.id && u.id !== editing?.id && configName(u).trim().replace(/\s+/g, " ").toLowerCase() === wanted)) throw new UserFacingError("A configuration with this name already exists. Choose a different name.");
    if (!pricing || !rate) throw new UserFacingError(t("stays.price.invalid"));
    if (depositPaise === null) throw new UserFacingError(t("stays.price.depositInvalid"));
    if (size && (!Number.isInteger(Number(size)) || Number(size) < 1)) throw new UserFacingError("Room size must be a positive whole number.");
    if (editing) return updatePartnerStayUnit(editing.id, { configuration_name: displayName, nightly_rate_paise: rate, attributes: attrs, ...pricing });
    if (!photos.length) throw new UserFacingError("Add a room photo before saving the configuration.");
    // On a retry, the rooms this room type already saved are not clashes.
    const otherRooms = units.filter((u) => u.id !== created?.id).flatMap((u) => u.rooms ?? []);
    const inventory = addInitial ? buildRoomInventory(groups, otherRooms) : { quantity: 0, room_numbers: [], room_floors: [] };
    if (inventory.room_floors.some((floor) => !floor)) throw new UserFacingError(t("stays.roomsAdd.floorMissing"));
    // The room type is made empty, then its rooms go in floor by floor (proposal 0032).
    const unit = created ?? await createPartnerStayUnit(property.id, { name: roomName, room_type_id: configuration ? root?.id : undefined, configuration_name: displayName, nightly_rate_paise: rate, max_guests: Number(capacity), sharing_count: sharing, attributes: attrs, image_urls: photos, ...pricing });
    setCreated(unit);
    // Ask the server what it already has, in case a save went through but its reply was lost.
    let latestUnits = units;
    if (created) {
      const latest = (await fetchPartnerStayProperties()).find((p) => p.id === property.id);
      if (!latest) throw new UserFacingError("This property could not be found.");
      latestUnits = latest.units ?? [];
    }
    for (const batch of missingRoomBatches(inventory, latestUnits, unit.id)) await addPartnerStayRooms(unit.id, batch);
    return unit;
  }, onSuccess: async (created) => { await qc.invalidateQueries({ queryKey: ["partner-stays"] }); if (pendingRoom && !addInitial && root) { returnToRoom.set("configuration", created.id); router.push(`${pathFor(property.id)}?${returnToRoom.toString()}`); } else router.push(doneHref); }, onError: (reason) => { void qc.invalidateQueries({ queryKey: ["partner-stays"] }); setError(configurationErrorMessage(reason)); } });

  if ((search.has("copyFrom") && (!source || search.has("edit") || search.has("type"))) || (search.has("edit") && !editing) || (configuration && !root) || (search.has("roomType") && root?.room_type)) return <Card><p className="text-sm text-text-secondary">{t("stays.rooms.thisRoomTypeCouldNotBeFound1")}</p><Link href={doneHref} className="mt-3 inline-block text-text-link underline">Back to rooms</Link></Card>;
  if (root && search.has("roomType") && !editing && !source && !search.has("fresh")) {
    const select = (id?: string) => {
      const query = new URLSearchParams({ roomType: root.id });
      for (const key of ["number", "floor", "from"]) {
        const value = search.get(key);
        if (value !== null) query.set(key, value);
      }
      if (id) query.set("copyFrom", id);
      else query.set("fresh", "1");
      router.replace(`${pathFor(property.id)}/new?${query.toString()}`);
    };
    return <ConfigurationStartDialog open property={property} rootName={root.name} options={units.filter((u) => (u.room_type || u.id) === root.id)} onClose={() => router.push(cancelHref)} onChoose={select} />;
  }

  const changeFacility = (setter: (value: string) => void) => (value: string) => {
    setter(value);
    // A name made from the facilities is accurate by construction; a typed one needs confirming again.
    if (source && !nameEdited) { setFacilityChanged(true); setConfirmName(true); } else setConfirmName(false);
  };
  const updateGroup = (id: number, patch: Partial<InitialRoomGroup>) => setGroups(groups.map((g) => g.id === id ? { ...g, ...patch } : g));
  const previewCapacity = configuration ? root?.max_guests ?? 1 : Number(capacity) || 1;
  const submitLabel = uploading ? "Uploading photos…" : save.isPending ? "Saving…" : editingType ? "Save room type" : editing ? "Save configuration" : pendingRoom && addInitial ? "Save configuration & room" : configuration ? "Create configuration" : "Create room type";
  const roomCount = groups.reduce((total, group) => total + (group.mode === "numbers"
    ? roomNumberCount(group.numbers)
    : Math.max(0, Number(group.quantity) || 0)), 0);

  const previewContents = (<>

          <Card padding="none" className="overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-line px-5 py-4"><p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-navy-700"><Eye className="size-3.5" />{t("stays.rooms.guestPreview64")}</p><span className="rounded border border-line bg-canvas px-2 py-0.5 text-[10px] text-text-muted">{t("stays.rooms.preview4")}</span></div>
            {photos[0] || savedPhoto ? <Image unoptimized width={608} height={360} src={(photos[0] || savedPhoto)!} alt="Room configuration cover" className="h-44 w-full object-cover" /> : <div className="flex h-40 flex-col items-center justify-center gap-3 border-b border-line bg-canvas text-text-muted"><span className="grid size-11 place-items-center rounded-full border border-line bg-surface"><Camera className="size-5" /></span><p className="text-xs">{t("stays.rooms.yourRoomPhotoWillAppearHere66")}</p></div>}
            <div className="p-5">
              <p className="text-[10px] font-medium uppercase tracking-wide text-text-muted">{property.title} · {property.location_text}</p>
              <h2 className="mt-3 break-words text-xl font-semibold tracking-tight text-navy-900">{roomName || "Your room type"}</h2>
              {!editingType && <p className="mt-1.5 break-words text-sm text-text-secondary">{displayName}</p>}
              <p className="mt-4 text-xs text-text-muted">{t("stays.guestPreview.upToGuests", { count: previewCapacity })}{size ? ` · ${size} sq ft` : ""}</p>
              {!editingType && <><div className="mt-4 flex flex-wrap gap-1.5">{previewFacilities.map((facility) => <span key={facility} className="rounded border border-line bg-canvas px-2 py-1 text-[11px] leading-4 text-text-secondary">{facility === "Non AC" ? "Non-AC" : facility}</span>)}</div><div className="mt-5 flex flex-col gap-1 border-t border-line pt-4">{prices ? prices.map((price, index) => <p key={price.period} className={index === 0 ? "text-xl font-semibold tracking-tight text-navy-900" : "text-sm font-semibold text-navy-900"}>{formatMoney(price.amount_paise)} <span className="text-xs font-normal text-text-muted">{t(periodKey(price.period))}{shared && basis === "PER_BED" ? ` · ${t("stays.price.perBedShort")}` : ""}</span></p>) : <p className="text-xl font-semibold tracking-tight text-text-muted">{t("stays.price.setPrice")}</p>}{depositPaise ? <p className="text-xs text-text-secondary">{t("stays.price.depositShown", { amount: formatMoney(depositPaise) })}</p> : null}</div></>}
            </div>
          </Card>
          <p className="flex items-start gap-2 px-1 text-xs leading-relaxed text-text-muted"><LockKeyhole className="mt-0.5 size-3.5 shrink-0" />{t("stays.rooms.roomNumbersStayPrivateGuestsSeeTheFacilitiesPhotosAndFullPrice68")}</p>
          <div className="rounded-card border border-line bg-surface p-5"><p className="flex items-center gap-2 text-sm font-semibold text-navy-900"><Building2 className="size-4 text-navy-700" />{t("stays.rooms.propertyAmenities69")}</p><p className="mt-2 text-xs leading-relaxed text-text-secondary">{t("stays.rooms.wifiParkingLiftsAndSharedSpacesAreManagedUnderPropertyDetails70")}</p></div>
        
  </>);

  return (
    <>
      <div className="flex min-w-0 items-center gap-3 border-b border-line pb-3">
        {/* In the listing setup the header carries Back. */}
        {fromSetup ? null : (
          <Link href={cancelHref} className="inline-flex min-h-11 shrink-0 items-center gap-2 text-sm font-semibold text-text-link hover:underline">
            <ArrowLeft className="size-4" aria-hidden />{t("stays.setup.back")}
          </Link>
        )}
        <p className="min-w-0 flex-1 truncate text-sm text-text-secondary">{property.title}</p>
        <Button type="button" variant="outline" icon={<Eye className="size-4" />} className="shrink-0 xl:hidden" onClick={() => setPreviewOpen(true)}>{t("stays.rooms.preview4")}</Button>
      </div>
      <header>
        <div className="max-w-2xl">
          <h1 className="text-2xl font-bold tracking-tight text-navy-900 sm:text-3xl">
            {editingType ? "Edit room type" : editing ? "Edit configuration" : configuration ? "Create a configuration" : "Add a room type"}
          </h1>
          <p className="mt-2 hidden text-sm leading-relaxed text-text-secondary sm:block">
            {configuration ? `${root?.name} · Set the facilities, price and photos for this configuration.` : "Choose a room type, set up the stay, and add your room inventory."}
          </p>
        </div>
      </header>

      {source && <div className="rounded-card border border-selected-line bg-selected-surface p-4"><p className="text-sm font-semibold text-navy-900">{t("stays.copy.source", { name: configName(source) })}</p><p className="mt-1 text-sm text-text-secondary">{t("stays.copy.independent")}</p><div className="mt-3 flex flex-wrap gap-2">{[t("stays.copy.photos"), t("stays.price.heading"), t("stays.copy.details")].map((label, index) => <Button key={label} type="button" size="sm" variant="outline" onClick={() => document.getElementById(formId)?.querySelectorAll("section")[[2, 1, 0][index] ?? 0]?.scrollIntoView({ block: "start" })}>{label}</Button>)}</div></div>}
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_304px]">
        <form id={formId} onSubmit={(event) => { event.preventDefault(); setError(""); save.mutate(); }} className="min-w-0 space-y-5">
          {!configuration && (
            <Section number={1} title={t("stays.rooms.roomTypeDetails5")} description={t("stays.rooms.startWithAClearRoomTypeAndTheNumberOfGuestsItAccommodates6")}>
              <div className="space-y-5">
                <div className="space-y-4">
                  <Field label={t("stays.rooms.roomType7")} required>
                    {/* One tap each, like every other answer here: a dropdown opens a popup the page cannot size. */}
                    <ChoiceChips
                      name={`${formId}-room-type`}
                      label={t("stays.rooms.roomType7")}
                      options={[...[...new Set(suggestions)].map((suggestion) => ({ value: suggestion, label: suggestion })), { value: "__other__", label: t("stays.editor.other") }]}
                      value={type || null}
                      onChange={setType}
                    />
                  </Field>
                  {type === "__other__" && <Field label={t("stays.rooms.customRoomType9")} required><Input className="h-12" value={customType} maxLength={120} onChange={(event) => setCustomType(event.target.value)} /></Field>}
                  {duplicate && <div className="rounded-control border border-line bg-canvas p-3 text-sm text-text-secondary"><p>{duplicate.name} {t("stays.rooms.alreadyExists10")}</p><Link href={`${pathFor(property.id)}/new?roomType=${duplicate.id}`} className="mt-2 inline-block font-semibold text-text-link">{t("stays.rooms.createAConfigurationInstead11")}</Link></div>}
                </div>
                <div className="sm:max-w-xs">
                  <Field label={property.room_style === "SHARED" ? "People sharing this room" : "Maximum guests per room"} required description={t("stays.rooms.sharedByAllConfigurationsInThisRoomType12")}>
                    <Input className="h-12" type="number" min={1} max={50} value={capacity} onChange={(event) => setCapacity(event.target.value)} />
                  </Field>
                </div>
              </div>
            </Section>
          )}

          {!editingType && <>
            <Section number={configuration ? 1 : 2} title={t("stays.rooms.roomFacilities14")} description={t("stays.rooms.selectTheFacilitiesAvailableInsideRoomsUsingThisConfiguration15")}>
              <div className="grid items-start gap-x-6 gap-y-6 sm:grid-cols-2">
                <Choices label="Cooling" value={cooling} choices={["AC", "Non-AC"]} onChange={changeFacility(setCooling)} />
                <Choices label="Bathroom" value={bathroom} choices={["Attached", "Shared"]} onChange={changeFacility(setBathroom)} />
                <Choices label="Balcony" value={balcony} choices={["None", "Private", "Shared"]} onChange={changeFacility(setBalcony)} />
                {placeFurnishing ? null : <Choices label="Furnishing" value={furnishing} choices={["Furnished", "Semi-furnished", "Unfurnished"]} onChange={changeFacility(setFurnishing)} />}
              </div>
              <fieldset className="border-t border-line pt-6">
                <legend className="float-left mb-3 w-full text-sm font-semibold text-navy-900">{t("stays.rooms.additionalFacilities16")}</legend>
                <div className="clear-both grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {facilities.map((facility) => <label key={facility} className={`flex min-h-12 cursor-pointer items-center gap-2.5 rounded-control border px-3 py-3 text-[13px] transition ${extras.includes(facility) ? "border-selected-line bg-selected-surface font-medium text-navy-700" : "border-line bg-surface text-text-secondary hover:border-selected"}`}>
                    <input type="checkbox" className="size-3.5 shrink-0 accent-current" checked={extras.includes(facility)} onChange={(event) => setExtras(event.target.checked ? [...extras, facility] : extras.filter((item) => item !== facility))} />
                    {facility}
                  </label>)}
                </div>
                <div className="mt-4">
                  <CustomChips label={t("stays.custom.addYourOwn")} placeholder={t("stays.custom.featurePlaceholder")} values={customFeatures} onChange={setCustomFeatures} max={10} />
                </div>
              </fieldset>
              <div className="space-y-5 border-t border-line pt-6">
                <div className="sm:max-w-xs"><Field label={t("stays.rooms.roomSizeSqFt17")} showOptional><Input className="h-12" type="number" min={1} value={size} placeholder={t("stays.rooms.eg18018")} onChange={(event) => setSize(event.target.value)} /></Field></div>
                <Field label={t("stays.rooms.view19")} showOptional>
                  <ChoiceChips
                    name={`${formId}-view`}
                    label={t("stays.rooms.view19")}
                    options={[{ value: "", label: t("stays.editor.noView") }, ...["Street view", "Garden view", "City view", "Courtyard view"].map((option) => ({ value: option, label: option }))]}
                    value={view}
                    onChange={setView}
                  />
                </Field>
              </div>
              <p className="flex items-start gap-2 text-xs leading-relaxed text-text-muted"><Building2 className="mt-0.5 size-3.5 shrink-0 text-navy-700" />{t("stays.rooms.floorsAreAssignedToIndividualRoomsWhenYouAddInventoryBelow20")}</p>
            </Section>

            <Section number={configuration ? 2 : 3} title={t("stays.price.heading")} description={t("stays.price.hint")}>
              {!source && configuration && root && <fieldset className="grid gap-3 sm:grid-cols-2"><legend className="sr-only">{t("stays.rooms.pricing22")}</legend>{[true, false].map((same) => <label key={String(same)} className={`flex cursor-pointer items-start gap-3 rounded-control border p-4 ${samePrice === same ? "border-selected bg-selected-surface" : "border-line bg-surface hover:border-selected"}`}>
                <input className="mt-1 size-3.5 shrink-0 accent-current" type="radio" name="pricing" checked={samePrice === same} onChange={() => setSamePrice(same)} />
                <span><span className="block text-sm font-semibold text-navy-900">{same ? t("stays.price.useStandard") : t("stays.price.setDifferent")}</span><span className="mt-1 block text-xs leading-relaxed text-text-secondary">{same ? unitPrices(root, property.price_period).map((price) => `${formatMoney(price.amount_paise)} ${t(periodKey(price.period))}`).join(" · ") : t("stays.price.thisConfigurationOnly")}</span></span>
              </label>)}</fieldset>}
              {!samePrice && <div className="sm:max-w-md"><PriceRows rows={priceRows} onChange={setPriceRows} /></div>}
              {!shared && !!editing && !editingType && unitPriceBasis(editing) === "PER_BED" && <p className="text-xs leading-relaxed text-text-secondary">{t("stays.price.perRoomOnly")}</p>}
              {shared && <div className="sm:max-w-md"><Choices label={t("stays.price.basisLabel")} value={basis === "PER_BED" ? t("stays.price.perBed") : t("stays.price.perRoom")} choices={[t("stays.price.perBed"), t("stays.price.perRoom")]} onChange={(value) => setBasis(value === t("stays.price.perBed") ? "PER_BED" : "PER_ROOM")} /></div>}
              <div className="sm:max-w-xs"><Field label={t("stays.price.deposit")} showOptional><div className="relative"><span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-base text-text-muted" aria-hidden>₹</span><Input className="h-12 pl-9" inputMode="decimal" value={deposit} placeholder="0" onChange={(event) => setDeposit(event.target.value)} /></div></Field></div>
            </Section>

            <Section number={configuration ? 3 : 4} title={t("stays.rooms.displayNamePhotos25")} description={t("stays.rooms.giveGuestsAClearNameAndAUsefulFirstLookAtTheRoom26")}>
              <Field label={t("stays.rooms.configurationDisplayName27")} required description={t("stays.rooms.suggestedNamesAreBasedOnTheFacilitiesSelectedAbove28")}>
                <ChoiceChips
                  name={`${formId}-display-name`}
                  label={t("stays.rooms.configurationDisplayName27")}
                  options={[
                    ...names.map((name, index) => ({ value: name, label: name, description: index === 0 ? t("stays.editor.recommended") : null })),
                    { value: "__custom__", label: t("stays.editor.other") },
                  ]}
                  value={nameChoice === "__custom__" ? "__custom__" : displayName}
                  onChange={(value) => { if (followsFacilities) setCustomName(shownCustomName); setNameEdited(true); setNameChoice(value); setConfirmName(false); }}
                />
              </Field>
              {nameChoice === "__custom__" && <div className="space-y-3"><Field label={t("stays.rooms.customConfigurationName29")} required><Input className="h-12" maxLength={60} value={shownCustomName} onChange={(event) => { setNameEdited(true); setCustomName(event.target.value); setConfirmName(false); }} /></Field><label className="flex items-start gap-2 text-xs leading-relaxed text-text-secondary"><input type="checkbox" className="mt-0.5 shrink-0 accent-current" checked={confirmName} onChange={(event) => setConfirmName(event.target.checked)} />{t("stays.rooms.thisNameAccuratelyDescribesTheSelectedFacilities30")}</label></div>}
              <div className="border-t border-line pt-6">
                {editing ? <><p className="mb-4 text-xs text-text-muted">{t("stays.rooms.photoChangesSaveImmediatelyOtherDetailsSaveWithTheButtonBelow31")}</p><RoomPhotosLive unit={editing} /></> : <div className="space-y-4">{source && photoSets.map((set, index) => <Button key={set.id} type="button" onClick={() => setPhotos([...set.urls])} variant="outline">{photoSets.length === 1 ? t("stays.copy.restore") : t("stays.copy.set", { name: set.name || String(index + 1) })}</Button>)}<RoomPhotosDraft layout="spacious" urls={photos} onChange={setPhotos} onBusyChange={setUploading} />{!source && root && <Button type="button" variant="outline" onClick={() => setPhotos((root.looks?.[0]?.media ?? root.media ?? []).map((media) => media.url).filter(Boolean))}>{t("stays.rooms.useStandardConfigurationPhotos32")}</Button>}</div>}
              </div>
            </Section>
          </>}

          {!editing && <Section number={configuration ? 4 : 5} title={t("stays.rooms.roomInventory33")} description={t("stays.rooms.addTheRoomsThatShareThisConfigurationOrganisedByFloor34")}>
            {configuration && <label className="flex items-center gap-2 text-sm text-text-secondary"><input type="checkbox" className="accent-current" checked={addInitial} onChange={(event) => setAddInitial(event.target.checked)} />{t("stays.rooms.addRoomsNow35")}</label>}
            {addInitial ? <>
              <div className="space-y-4">{groups.map((group, index) => <div key={group.id} className="space-y-5 rounded-control border border-line bg-canvas p-4 sm:p-5">
                <div className="flex min-h-7 items-center justify-between gap-3"><h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">Room group {index + 1}</h3>{groups.length > 1 && <Button type="button" variant="ghost" size="sm" aria-label={`Remove room group ${index + 1}`} onClick={() => setGroups(groups.filter((item) => item.id !== group.id))}><X className="size-4" /></Button>}</div>
                <div className="space-y-5">
                  <Field label={t("stays.rooms.floor37")}>
                    <div className="space-y-2">
                      <ChoiceChips
                        name={`${formId}-floor-${group.id}`}
                        label={t("stays.rooms.floor37")}
                        options={(property.managed_floors ?? []).map((floor) => ({ value: floor, label: floor }))}
                        value={group.floor || null}
                        onChange={(floor) => updateGroup(group.id, { floor })}
                      />
                      {!group.floor ? <p className="text-xs text-text-secondary">{t("stays.roomsAdd.floorMissing")}</p> : null}
                      <Button type="button" variant="ghost" size="sm" icon={<Plus className="size-4" />} onClick={() => setFloorsOpen(true)}>{t("stays.rooms.manageFloors53")}</Button>
                    </div>
                  </Field>
                  <div className="sm:max-w-md">
                    <Choices label={t("stays.rooms.roomEntryMethod38")} value={group.mode === "numbers" ? "Room numbers" : "Quantity"} choices={["Room numbers", "Quantity"]} onChange={(value) => updateGroup(group.id, { mode: value === "Room numbers" ? "numbers" : "quantity" })} />
                  </div>
                </div>
                {group.mode === "numbers" ? <Field label={t("stays.rooms.roomNumbers39")} required description={t("stays.rooms.separateNumbersWithCommasEachNumberCreatesOneRoom40")}><Input className="h-12" value={group.numbers} placeholder={t("stays.rooms.eg10110210341")} onChange={(event) => updateGroup(group.id, { numbers: event.target.value })} /></Field> : <div className="sm:max-w-xs"><Field label={t("stays.rooms.numberOfRooms42")} required description={t("stays.rooms.createsEditableRoomLabelsYouCanRenameRoomsLater43")}><Input className="h-12" type="number" min={1} max={500} value={group.quantity} onChange={(event) => updateGroup(group.id, { quantity: event.target.value })} /></Field></div>}
              </div>)}</div>
              <div className="flex flex-wrap items-center justify-between gap-3"><Button type="button" variant="outline" icon={<Plus className="size-4" />} onClick={() => setGroups([...groups, { id: Math.max(...groups.map((group) => group.id)) + 1, floor: "", mode: "numbers", numbers: "", quantity: "1" }])}>Add another floor group</Button><p className="text-xs text-text-muted">{roomCount} {roomCount === 1 ? "room" : "rooms"} {t("stays.rooms.readyToCreate45")}</p></div>
            </> : <p className="rounded-control border border-line bg-canvas p-4 text-sm leading-relaxed text-text-secondary">{t("stays.rooms.saveTheConfigurationNowAndAddRoomsFromTheInventoryPageWhenYoureReady46")}</p>}
          </Section>}

          {error && !fromSetup && <p role="alert" className="rounded-control border border-danger-text/30 bg-danger-surface px-5 py-4 text-sm text-danger-text">{error}</p>}
          {fromSetup ? (
            // A page of the listing setup: Back and the save sit in its bottom bar, as on every step,
            // and what stopped the save is said right above the button, wherever the page is scrolled.
            <StayStepDock
              onBack={() => router.push(cancelHref)}
              error={error || null}
              primary={{ label: submitLabel, form: formId, disabled: save.isPending || uploading }}
            />
          ) : (
            <footer className="sticky bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-10 flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-surface p-3 shadow-card sm:px-6">
              <Link href={cancelHref} className="inline-flex min-h-11 items-center px-2 text-sm font-semibold text-text-link hover:underline">{t("stays.rooms.cancel2")}</Link>
              <Button type="submit" disabled={save.isPending || uploading} icon={<Check className="size-4" />}>{submitLabel}</Button>
            </footer>
          )}
        </form>

        <aside className="hidden min-w-0 space-y-4 xl:sticky xl:top-6 xl:block">{previewContents}</aside>
      </div>
      <Dialog open={previewOpen} onOpenChange={setPreviewOpen} title={t("stays.rooms.guestListingPreview47")} className="max-w-md"><div className="space-y-4">{previewContents}</div></Dialog>
      <FloorManager property={property} open={floorsOpen} onOpenChange={setFloorsOpen} />
    </>
  );
}
