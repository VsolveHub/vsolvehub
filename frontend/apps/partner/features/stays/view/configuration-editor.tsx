"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { friendlyErrorMessage } from "@vsolve/query";
import { useT, Button, Card, Dialog, buttonStyles, Field as BaseField, Input, Select, formatMoney, type FieldProps } from "@vsolve/ui";
import { ArrowLeft, Building2, Camera, Check, Eye, LockKeyhole, Plus, X } from "lucide-react";
import Link from "next/link";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { useId, useState, type ReactNode } from "react";

import { createPartnerStayUnit, updatePartnerStayUnit, type StayProperty, type StayTaxonomyVariant } from "../queries";
import { FloorManager } from "./rooms-inventory";
import { buildRoomInventory, configurationFacilities, roomTypeSuggestions, type InitialRoomGroup } from "./room-management-model";
import { RoomPhotosDraft, RoomPhotosLive } from "./room-photos";
import { paiseToRupeeInput, rupeesToPaise } from "./stay-form-helpers";

const facilities = ["Work desk", "Wardrobe", "TV", "Geyser", "Kitchenette", "Mini fridge"];
const pathFor = (id: string) => `/stays/properties/${id}/rooms`;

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
          <p className="mt-1.5 max-w-xl text-xs leading-relaxed sm:text-sm text-text-secondary">{description}</p>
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
  const a = (editing?.attributes ?? {}) as Record<string, unknown>;
  const [type, setType] = useState(editing ? suggestions.includes(editing.name) ? editing.name : "__other__" : "");
  const [customType, setCustomType] = useState(editing?.name ?? "");
  const [capacity, setCapacity] = useState(String(editing?.max_guests ?? root?.max_guests ?? 1));
  const [cooling, setCooling] = useState(a.ac === "AC" ? "AC" : "Non-AC");
  const [balcony, setBalcony] = useState(typeof a.balcony === "string" ? a.balcony : "None");
  const [bathroom, setBathroom] = useState(typeof a.bathroom === "string" ? a.bathroom : "Attached");
  const [furnishing, setFurnishing] = useState(typeof a.furnishing === "string" ? a.furnishing : "Furnished");
  const [extras, setExtras] = useState<string[]>(Array.isArray(a.facilities) ? a.facilities.filter((f): f is string => typeof f === "string") : []);
  const [size, setSize] = useState(a.size_sqft ? String(a.size_sqft) : "");
  const [view, setView] = useState(typeof a.view === "string" ? a.view : "");
  const [samePrice, setSamePrice] = useState(!editing && configuration);
  const [price, setPrice] = useState(editing ? paiseToRupeeInput(editing.nightly_rate_paise) : root ? paiseToRupeeInput(root.nightly_rate_paise) : "");
  const [nameChoice, setNameChoice] = useState(editing?.configuration_name ? "__custom__" : "__auto__");
  const [customName, setCustomName] = useState(editing?.configuration_name ?? "");
  const [confirmName, setConfirmName] = useState(!!editing?.configuration_name);
  const [photos, setPhotos] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [groups, setGroups] = useState<InitialRoomGroup[]>([{ id: 1, floor: search.get("floor") ?? "", mode: "numbers", numbers: search.get("number") ?? "", quantity: "1" }]);
  const [floorsOpen, setFloorsOpen] = useState(false);
  const [addInitial, setAddInitial] = useState(!configuration || !!search.get("number"));
  const [error, setError] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const pendingRoom = search.has("number");
  const returnToRoom = new URLSearchParams({ addTo: root?.id ?? "", number: search.get("number") ?? "", floor: search.get("floor") ?? "" });
  const cancelHref = pendingRoom && root ? `${pathFor(property.id)}?${returnToRoom.toString()}` : pathFor(property.id);
  const names = [...new Set([
    [cooling, balcony !== "None" ? `${balcony} balcony`.toLowerCase() : null].filter(Boolean).join(" · "),
    `${cooling} · ${bathroom.toLowerCase()} bathroom`,
    [cooling, balcony !== "None" ? `${balcony.toLowerCase()} balcony` : null, `${bathroom.toLowerCase()} bathroom`].filter(Boolean).join(" · "),
    `${cooling} · ${furnishing.toLowerCase()}`,
  ])];
  const displayName = nameChoice === "__custom__" ? customName.trim() : names.includes(nameChoice) ? nameChoice : names[0]!;
  const roomName = configuration ? root?.name ?? "" : type === "__other__" ? customType.trim() : type;
  const attrs = { ...a, ac: cooling === "AC" ? "AC" : "Non AC", balcony, bathroom, furnishing, facilities: extras, ...(size ? { size_sqft: Number(size) } : {}), view };
  if (!size) delete attrs.size_sqft;
  const rate = samePrice && root ? root.nightly_rate_paise : rupeesToPaise(price);
  const allRooms = units.flatMap((u) => u.rooms ?? []);
  const duplicate = !configuration ? units.find((u) => !u.room_type && u.id !== editing?.id && u.name.toLocaleLowerCase() === roomName.toLocaleLowerCase()) : null;
  const savedPhoto = editing?.media?.[0]?.url ?? root?.media?.[0]?.url;

  const save = useMutation({ mutationFn: async () => {
    if (!roomName) throw new Error("Select a room type, or choose Other and enter a name.");
    if (duplicate) throw new Error("This room type already exists. Add rooms or configurations under it.");
    if (!Number.isInteger(Number(capacity)) || Number(capacity) < 1 || Number(capacity) > 50) throw new Error("Enter a guest capacity between 1 and 50.");
    if (editingType && editing) return updatePartnerStayUnit(editing.id, { name: roomName, max_guests: Number(capacity), sharing_count: property.room_style === "SHARED" ? Number(capacity) : 1 });
    if (!displayName || displayName.length > 60) throw new Error("Select a configuration name of 1–60 characters.");
    if (nameChoice === "__custom__" && !confirmName) throw new Error("Confirm that the custom name matches the selected facilities.");
    if (!rate || rate < 1) throw new Error("Enter a positive price.");
    if (size && (!Number.isInteger(Number(size)) || Number(size) < 1)) throw new Error("Room size must be a positive whole number.");
    if (editing) return updatePartnerStayUnit(editing.id, { configuration_name: displayName, nightly_rate_paise: rate, attributes: attrs });
    if (!photos.length) throw new Error("Add a room photo before saving the configuration.");
    const inventory = addInitial ? buildRoomInventory(groups, allRooms) : { quantity: 0, room_numbers: [], room_floors: [] };
    return createPartnerStayUnit(property.id, { name: roomName, room_type_id: configuration ? root?.id : undefined, configuration_name: displayName, nightly_rate_paise: rate, max_guests: Number(capacity), sharing_count: property.room_style === "SHARED" ? Number(capacity) : 1, attributes: attrs, image_urls: photos, ...inventory });
  }, onSuccess: async (created) => { await qc.invalidateQueries({ queryKey: ["partner-stays"] }); if (pendingRoom && !addInitial && root) { returnToRoom.set("configuration", created.id); router.push(`${pathFor(property.id)}?${returnToRoom.toString()}`); } else router.push(pathFor(property.id)); }, onError: (reason) => setError(friendlyErrorMessage(reason)) });

  if ((search.has("edit") && !editing) || (configuration && !root) || (search.has("roomType") && root?.room_type)) return <Card><p className="text-sm text-text-secondary">{t("stays.rooms.thisRoomTypeCouldNotBeFound1")}</p><Link href={pathFor(property.id)} className="mt-3 inline-block text-text-link underline">Back to rooms</Link></Card>;
  const changeFacility = (setter: (value: string) => void) => (value: string) => { setter(value); setConfirmName(false); };
  const updateGroup = (id: number, patch: Partial<InitialRoomGroup>) => setGroups(groups.map((g) => g.id === id ? { ...g, ...patch } : g));
  function floorChange(id: number, value: string) { if (value === "__add__") setFloorsOpen(true); else updateGroup(id, { floor: value }); }
  const previewCapacity = configuration ? root?.max_guests ?? 1 : Number(capacity) || 1;
  const roomCount = groups.reduce((total, group) => total + (group.mode === "numbers"
    ? group.numbers.split(",").filter((number) => number.trim()).length
    : Math.max(0, Number(group.quantity) || 0)), 0);

  const previewContents = (<>

          <Card padding="none" className="overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-line px-5 py-4"><p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-navy-700"><Eye className="size-3.5" />{t("stays.rooms.guestPreview64")}</p><span className="rounded border border-line bg-canvas px-2 py-0.5 text-[10px] text-text-muted">{t("stays.rooms.preview4")}</span></div>
            {photos[0] || savedPhoto ? <Image unoptimized width={608} height={360} src={(photos[0] || savedPhoto)!} alt="Room configuration cover" className="h-44 w-full object-cover" /> : <div className="flex h-40 flex-col items-center justify-center gap-3 border-b border-line bg-canvas text-text-muted"><span className="grid size-11 place-items-center rounded-full border border-line bg-surface"><Camera className="size-5" /></span><p className="text-xs">{t("stays.rooms.yourRoomPhotoWillAppearHere66")}</p></div>}
            <div className="p-5">
              <p className="text-[10px] font-medium uppercase tracking-wide text-text-muted">{property.title} · {property.location_text}</p>
              <h2 className="mt-3 break-words text-xl font-semibold tracking-tight text-navy-900">{roomName || "Your room type"}</h2>
              {!editingType && <p className="mt-1.5 break-words text-sm text-text-secondary">{displayName}</p>}
              <p className="mt-4 text-xs text-text-muted">{t("stays.rooms.upTo67")}{previewCapacity} {previewCapacity === 1 ? "guest" : "guests"}{size ? ` · ${size} sq ft` : ""}</p>
              {!editingType && <><div className="mt-4 flex flex-wrap gap-1.5">{configurationFacilities({ attributes: attrs }).map((facility) => <span key={facility} className="rounded border border-line bg-canvas px-2 py-1 text-[11px] leading-4 text-text-secondary">{facility === "Non AC" ? "Non-AC" : facility}</span>)}</div><div className="mt-5 flex flex-wrap items-baseline gap-1.5 border-t border-line pt-4"><p className="text-xl font-semibold tracking-tight text-navy-900">{rate ? formatMoney(rate) : "Set price"}</p><span className="text-xs text-text-muted">/ {property.price_period === "NIGHT" ? "night" : "month"}</span></div></>}
            </div>
          </Card>
          <p className="flex items-start gap-2 px-1 text-xs leading-relaxed text-text-muted"><LockKeyhole className="mt-0.5 size-3.5 shrink-0" />{t("stays.rooms.roomNumbersStayPrivateGuestsSeeTheFacilitiesPhotosAndFullPrice68")}</p>
          <div className="rounded-card border border-line bg-surface p-5"><p className="flex items-center gap-2 text-sm font-semibold text-navy-900"><Building2 className="size-4 text-navy-700" />{t("stays.rooms.propertyAmenities69")}</p><p className="mt-2 text-xs leading-relaxed text-text-secondary">{t("stays.rooms.wifiParkingLiftsAndSharedSpacesAreManagedUnderPropertyDetails70")}</p></div>
        
  </>);

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-5">
        <div className="max-w-2xl">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.15em] text-text-muted">
            {configuration ? "Room configuration" : "Room type"}
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-navy-900 sm:text-3xl">
            {editingType ? "Edit room type" : editing ? "Edit configuration" : configuration ? "Create a configuration" : "Add a room type"}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-text-secondary">
            {configuration ? `${root?.name} · Set the facilities, price and photos for this configuration.` : "Choose a room type, set up the stay, and add your room inventory."}
          </p>
        </div>
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
          <Link href={cancelHref} className={buttonStyles({ variant: "outline" })}><ArrowLeft className="size-4" />Back to rooms</Link>
          <Button type="button" variant="outline" icon={<Eye className="size-4" />} className="xl:hidden" onClick={() => setPreviewOpen(true)}>{t("stays.rooms.preview4")}</Button>
        </div>
      </header>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_304px]">
        <form onSubmit={(event) => { event.preventDefault(); setError(""); save.mutate(); }} className="min-w-0 space-y-5">
          {!configuration && (
            <Section number={1} title={t("stays.rooms.roomTypeDetails5")} description={t("stays.rooms.startWithAClearRoomTypeAndTheNumberOfGuestsItAccommodates6")}>
              <div className="grid items-start gap-5 sm:grid-cols-2">
                <div className="space-y-4">
                  <Field label={t("stays.rooms.roomType7")} required>
                    <Select className="h-12" value={type} onChange={(event) => setType(event.target.value)}>
                      <option value="">{t("stays.rooms.selectARoomType8")}</option>
                      {suggestions.map((suggestion) => <option key={suggestion}>{suggestion}</option>)}
                      <option value="__other__">Other — enter room type</option>
                    </Select>
                  </Field>
                  {type === "__other__" && <Field label={t("stays.rooms.customRoomType9")} required><Input className="h-12" value={customType} maxLength={120} onChange={(event) => setCustomType(event.target.value)} /></Field>}
                  {duplicate && <div className="rounded-control border border-line bg-canvas p-3 text-sm text-text-secondary"><p>{duplicate.name} {t("stays.rooms.alreadyExists10")}</p><Link href={`${pathFor(property.id)}/new?roomType=${duplicate.id}`} className="mt-2 inline-block font-semibold text-text-link">{t("stays.rooms.createAConfigurationInstead11")}</Link></div>}
                </div>
                <Field label={property.room_style === "SHARED" ? "People sharing this room" : "Maximum guests per room"} required description={t("stays.rooms.sharedByAllConfigurationsInThisRoomType12")}>
                  <Input className="h-12" type="number" min={1} max={50} value={capacity} onChange={(event) => setCapacity(event.target.value)} />
                </Field>
              </div>
            </Section>
          )}

          {!editingType && <>
            <Section number={configuration ? 1 : 2} title={t("stays.rooms.roomFacilities14")} description={t("stays.rooms.selectTheFacilitiesAvailableInsideRoomsUsingThisConfiguration15")}>
              <div className="grid items-start gap-x-6 gap-y-6 sm:grid-cols-2">
                <Choices label="Cooling" value={cooling} choices={["AC", "Non-AC"]} onChange={changeFacility(setCooling)} />
                <Choices label="Bathroom" value={bathroom} choices={["Attached", "Shared"]} onChange={changeFacility(setBathroom)} />
                <Choices label="Balcony" value={balcony} choices={["None", "Private", "Shared"]} onChange={changeFacility(setBalcony)} />
                <Choices label="Furnishing" value={furnishing} choices={["Furnished", "Semi-furnished", "Unfurnished"]} onChange={changeFacility(setFurnishing)} />
              </div>
              <fieldset className="border-t border-line pt-6">
                <legend className="float-left mb-3 w-full text-sm font-semibold text-navy-900">{t("stays.rooms.additionalFacilities16")}</legend>
                <div className="clear-both grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {facilities.map((facility) => <label key={facility} className={`flex min-h-12 cursor-pointer items-center gap-2.5 rounded-control border px-3 py-3 text-[13px] transition ${extras.includes(facility) ? "border-selected-line bg-selected-surface font-medium text-navy-700" : "border-line bg-surface text-text-secondary hover:border-selected"}`}>
                    <input type="checkbox" className="size-3.5 shrink-0 accent-current" checked={extras.includes(facility)} onChange={(event) => setExtras(event.target.checked ? [...extras, facility] : extras.filter((item) => item !== facility))} />
                    {facility}
                  </label>)}
                </div>
              </fieldset>
              <div className="grid items-start gap-5 border-t border-line pt-6 sm:grid-cols-2">
                <Field label={t("stays.rooms.roomSizeSqFt17")} showOptional><Input className="h-12" type="number" min={1} value={size} placeholder={t("stays.rooms.eg18018")} onChange={(event) => setSize(event.target.value)} /></Field>
                <Field label={t("stays.rooms.view19")} showOptional><Select className="h-12" value={view} onChange={(event) => setView(event.target.value)}><option value="">Not specified</option>{["Street view", "Garden view", "City view", "Courtyard view"].map((option) => <option key={option}>{option}</option>)}</Select></Field>
              </div>
              <p className="flex items-start gap-2 text-xs leading-relaxed text-text-muted"><Building2 className="mt-0.5 size-3.5 shrink-0 text-navy-700" />{t("stays.rooms.floorsAreAssignedToIndividualRoomsWhenYouAddInventoryBelow20")}</p>
            </Section>

            <Section number={configuration ? 2 : 3} title={property.price_period === "NIGHT" ? "Nightly price" : "Monthly price"} description={t("stays.rooms.enterTheFullPriceForRoomsUsingThisConfiguration21")}>
              {configuration && root && <fieldset className="grid gap-3 sm:grid-cols-2"><legend className="sr-only">{t("stays.rooms.pricing22")}</legend>{[true, false].map((same) => <label key={String(same)} className={`flex cursor-pointer items-start gap-3 rounded-control border p-4 ${samePrice === same ? "border-selected bg-selected-surface" : "border-line bg-surface hover:border-selected"}`}>
                <input className="mt-1 size-3.5 shrink-0 accent-current" type="radio" name="pricing" checked={samePrice === same} onChange={() => setSamePrice(same)} />
                <span><span className="block text-sm font-semibold text-navy-900">{same ? "Use standard price" : "Set a different price"}</span><span className="mt-1 block text-xs leading-relaxed text-text-secondary">{same ? `${formatMoney(root.nightly_rate_paise)} / ${property.price_period === "NIGHT" ? "night" : "month"}` : "For this configuration only"}</span></span>
              </label>)}</fieldset>}
              {!samePrice && <div className="sm:max-w-sm"><Field label={property.price_period === "NIGHT" ? "Price per night" : "Rent per month"} required description={t("stays.rooms.facilitiesNeverChangeThisPriceAutomatically23")}><div className="relative"><span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-base text-text-muted" aria-hidden>₹</span><Input className="h-12 pl-9" inputMode="decimal" value={price} placeholder="0.00" onChange={(event) => setPrice(event.target.value)} /></div></Field></div>}
            </Section>

            <Section number={configuration ? 3 : 4} title={t("stays.rooms.displayNamePhotos25")} description={t("stays.rooms.giveGuestsAClearNameAndAUsefulFirstLookAtTheRoom26")}>
              <Field label={t("stays.rooms.configurationDisplayName27")} required description={t("stays.rooms.suggestedNamesAreBasedOnTheFacilitiesSelectedAbove28")}>
                <Select className="h-12" value={nameChoice !== "__custom__" && !names.includes(nameChoice) ? "__auto__" : nameChoice} onChange={(event) => { setNameChoice(event.target.value); setConfirmName(false); }}><option value="__auto__">{names[0]} — recommended</option>{names.map((name) => <option key={name}>{name}</option>)}<option value="__custom__">Other — enter a name</option></Select>
              </Field>
              {nameChoice === "__custom__" && <div className="space-y-3"><Field label={t("stays.rooms.customConfigurationName29")} required><Input className="h-12" maxLength={60} value={customName} onChange={(event) => { setCustomName(event.target.value); setConfirmName(false); }} /></Field><label className="flex items-start gap-2 text-xs leading-relaxed text-text-secondary"><input type="checkbox" className="mt-0.5 shrink-0 accent-current" checked={confirmName} onChange={(event) => setConfirmName(event.target.checked)} />{t("stays.rooms.thisNameAccuratelyDescribesTheSelectedFacilities30")}</label></div>}
              <div className="border-t border-line pt-6">
                {editing ? <><p className="mb-4 text-xs text-text-muted">{t("stays.rooms.photoChangesSaveImmediatelyOtherDetailsSaveWithTheButtonBelow31")}</p><RoomPhotosLive unit={editing} /></> : <div className="space-y-4"><RoomPhotosDraft layout="spacious" urls={photos} onChange={setPhotos} onBusyChange={setUploading} />{root && <Button type="button" variant="outline" onClick={() => setPhotos((root.looks?.[0]?.media ?? root.media ?? []).map((media) => media.url).filter(Boolean))}>{t("stays.rooms.useStandardConfigurationPhotos32")}</Button>}</div>}
              </div>
            </Section>
          </>}

          {!editing && <Section number={configuration ? 4 : 5} title={t("stays.rooms.roomInventory33")} description={t("stays.rooms.addTheRoomsThatShareThisConfigurationOrganisedByFloor34")}>
            {configuration && <label className="flex items-center gap-2 text-sm text-text-secondary"><input type="checkbox" className="accent-current" checked={addInitial} onChange={(event) => setAddInitial(event.target.checked)} />{t("stays.rooms.addRoomsNow35")}</label>}
            {addInitial ? <>
              <div className="space-y-4">{groups.map((group, index) => <div key={group.id} className="space-y-5 rounded-control border border-line bg-canvas p-4 sm:p-5">
                <div className="flex min-h-7 items-center justify-between gap-3"><h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">Room group {index + 1}</h3>{groups.length > 1 && <Button type="button" variant="ghost" size="sm" aria-label={`Remove room group ${index + 1}`} onClick={() => setGroups(groups.filter((item) => item.id !== group.id))}><X className="size-4" /></Button>}</div>
                <div className="grid items-start gap-5 sm:grid-cols-2">
                  <Field label={t("stays.rooms.floor37")}><Select className="h-12" value={group.floor} onChange={(event) => floorChange(group.id, event.target.value)}><option value="">Not assigned — set later</option>{(property.managed_floors ?? []).map((floor) => <option key={floor}>{floor}</option>)}<option value="__add__">+ Manage property floors</option></Select></Field>
                  <Choices label={t("stays.rooms.roomEntryMethod38")} value={group.mode === "numbers" ? "Room numbers" : "Quantity"} choices={["Room numbers", "Quantity"]} onChange={(value) => updateGroup(group.id, { mode: value === "Room numbers" ? "numbers" : "quantity" })} />
                </div>
                {group.mode === "numbers" ? <Field label={t("stays.rooms.roomNumbers39")} required description={t("stays.rooms.separateNumbersWithCommasEachNumberCreatesOneRoom40")}><Input className="h-12" value={group.numbers} placeholder={t("stays.rooms.eg10110210341")} onChange={(event) => updateGroup(group.id, { numbers: event.target.value })} /></Field> : <div className="sm:max-w-xs"><Field label={t("stays.rooms.numberOfRooms42")} required description={t("stays.rooms.createsEditableRoomLabelsYouCanRenameRoomsLater43")}><Input className="h-12" type="number" min={1} max={500} value={group.quantity} onChange={(event) => updateGroup(group.id, { quantity: event.target.value })} /></Field></div>}
              </div>)}</div>
              <div className="flex flex-wrap items-center justify-between gap-3"><Button type="button" variant="outline" icon={<Plus className="size-4" />} onClick={() => setGroups([...groups, { id: Math.max(...groups.map((group) => group.id)) + 1, floor: "", mode: "numbers", numbers: "", quantity: "1" }])}>Add another floor group</Button><p className="text-xs text-text-muted">{roomCount} {roomCount === 1 ? "room" : "rooms"} {t("stays.rooms.readyToCreate45")}</p></div>
            </> : <p className="rounded-control border border-line bg-canvas p-4 text-sm leading-relaxed text-text-secondary">{t("stays.rooms.saveTheConfigurationNowAndAddRoomsFromTheInventoryPageWhenYoureReady46")}</p>}
          </Section>}

          {error && <p role="alert" className="rounded-control border border-danger-text/30 bg-danger-surface px-5 py-4 text-sm text-danger-text">{error}</p>}
          <footer className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-10 lg:bottom-3 flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-surface p-4 shadow-card sm:px-6">
            <Link href={cancelHref} className="inline-flex min-h-11 items-center px-2 text-sm font-semibold text-text-link hover:underline">{t("stays.rooms.cancel2")}</Link>
            <Button type="submit" disabled={save.isPending || uploading} icon={<Check className="size-4" />}>{uploading ? "Uploading photos…" : save.isPending ? "Saving…" : editingType ? "Save room type" : editing ? "Save configuration" : pendingRoom && addInitial ? "Save configuration & room" : configuration ? "Create configuration" : "Create room type"}</Button>
          </footer>
        </form>

        <aside className="hidden min-w-0 space-y-4 xl:sticky xl:top-6 xl:block">{previewContents}</aside>
      </div>
      <Dialog open={previewOpen} onOpenChange={setPreviewOpen} title={t("stays.rooms.guestListingPreview47")} className="max-w-md"><div className="space-y-4">{previewContents}</div></Dialog>
      <FloorManager property={property} open={floorsOpen} onOpenChange={setFloorsOpen} />
    </>
  );
}
