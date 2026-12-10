import { Breadcrumb , Button, Input, Select } from "./stays-controls";
import { Building2, Check, Eye, Plus } from "lucide-react-native";
import { ink , roomError as friendlyErrorMessage , BackButton, Choices, ErrorNote, FormField as Field, Help, PreviewCard, Section, Toggle } from "./room-management-ui";
// Ported from frontend/apps/partner/features/stays/view/configuration-editor.tsx
import { useT, Card, Dialog, Text } from "@vsolve/mobile-ui";
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, View, useWindowDimensions } from 'react-native';
import { formatPaise, type StayTaxonomyVariant } from '../model';
import { fetchRoomProperties, addConfigurationRoom, createRoomConfiguration as createPartnerStayUnit, updateRoomConfiguration as updatePartnerStayUnit, refreshRooms, roomsPath as pathFor, type StayProperty } from '../room-management-queries';
import { FloorManager } from './room-management-sheets';
import { missingRoomBatches, buildRoomInventory, configurationFacilities, roomTypeSuggestions, type InitialRoomGroup } from './room-management-model';
import { RoomPhotos } from './configuration-photos';
import { RoomPage } from './rooms-workspace';
const facilities = ['Work desk', 'Wardrobe', 'TV', 'Geyser', 'Kitchenette', 'Mini fridge'];
function paiseToRupeeInput(paise: number) { return (paise / 100).toFixed(2).replace(/\.00$/, ''); }
function rupeesToPaise(value: string): number | null { const clean = value.trim(); if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null; return Math.round(Number(clean) * 100); }
export function ConfigurationEditor({ property, variant }: { property: StayProperty; variant?: StayTaxonomyVariant }) {
  const t = useT();
  const editorWidth = useWindowDimensions().width;
  const params = useLocalSearchParams<Record<string, string>>();
  const search = { get: (key: string) => params[key] ?? null, has: (key: string) => params[key] !== undefined };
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
  const createdId = useRef<string | null>(null);
  const plannedInventory = useRef<ReturnType<typeof buildRoomInventory> | null>(null);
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
    if (duplicate && !createdId.current) throw new Error("This room type already exists. Add rooms or configurations under it.");
    if (!Number.isInteger(Number(capacity)) || Number(capacity) < 1 || Number(capacity) > 50) throw new Error("Enter a guest capacity between 1 and 50.");
    if (editingType && editing) return updatePartnerStayUnit(editing.id, { name: roomName, max_guests: Number(capacity), sharing_count: property.room_style === "SHARED" ? Number(capacity) : 1 });
    if (!displayName || displayName.length > 60) throw new Error("Select a configuration name of 1–60 characters.");
    if (nameChoice === "__custom__" && !confirmName) throw new Error("Confirm that the custom name matches the selected facilities.");
    if (!rate || rate < 1) throw new Error("Enter a positive price.");
    if (size && (!Number.isInteger(Number(size)) || Number(size) < 1)) throw new Error("Room size must be a positive whole number.");
    const period = property.price_period === "NIGHT" ? "NIGHT" as const : "MONTH" as const;
    const sourcePrices = samePrice && root ? root.prices : editing?.prices;
    const prices = sourcePrices?.length
      ? sourcePrices.map(p => p.period === period && !samePrice ? { ...p, amount_paise: rate } : p)
      : [{ period, amount_paise: rate }];
    const pricing = { prices, price_basis: (editing ?? root)?.price_basis ?? "PER_ROOM" as const };
    if (editing) return updatePartnerStayUnit(editing.id, { configuration_name: displayName, nightly_rate_paise: rate, attributes: attrs, ...pricing });
    if (!photos.length) throw new Error("Add a room photo before saving the configuration.");
    const inventory = plannedInventory.current ?? (addInitial ? buildRoomInventory(groups, allRooms) : { quantity: 0, room_numbers: [], room_floors: [] });
    plannedInventory.current = inventory;
    let latestUnits = units;
    if (createdId.current) {
      const latest = (await fetchRoomProperties()).find(p => p.id === property.id);
      if (!latest) throw new Error("This property could not be found.");
      latestUnits = latest.units ?? [];
    }
    const unit = createdId.current ? { id: createdId.current } : await createPartnerStayUnit(property.id, { quantity: 0, name: roomName, is_active: true, room_type_id: configuration ? root?.id : undefined, configuration_name: displayName, nightly_rate_paise: rate, max_guests: Number(capacity), sharing_count: property.room_style === "SHARED" ? Number(capacity) : 1, attributes: attrs, image_urls: photos, ...pricing });
    createdId.current = unit.id;
    for (const batch of missingRoomBatches(inventory, latestUnits, unit.id)) {
      await addConfigurationRoom(unit.id, { ...batch, available: true });
    }
    return unit;
  }, onSuccess: async (created) => { await refreshRooms(qc); if (pendingRoom && !addInitial && root) { returnToRoom.set("configuration", created.id); router.push(`${pathFor(property.id)}?${returnToRoom.toString()}`); } else router.push(pathFor(property.id)); }, onError: (reason) => setError(friendlyErrorMessage(reason)) });

  if ((search.has("edit") && !editing) || (configuration && !root) || (search.has("roomType") && root?.room_type)) return <RoomPage><Help>{t("stays.rooms.thisRoomTypeCouldNotBeFound1")}</Help><BackButton onPress={() => router.replace(pathFor(property.id))} /></RoomPage>;
  const changeFacility = (setter: (value: string) => void) => (value: string) => { setter(value); setConfirmName(false); };
  const updateGroup = (id: number, patch: Partial<InitialRoomGroup>) => setGroups(groups.map((g) => g.id === id ? { ...g, ...patch } : g));
  function floorChange(id: number, value: string) { if (value === "__add__") setFloorsOpen(true); else updateGroup(id, { floor: value }); }
  const previewCapacity = configuration ? root?.max_guests ?? 1 : Number(capacity) || 1;
  const roomCount = groups.reduce((total, group) => total + (group.mode === "numbers"
    ? group.numbers.split(",").filter((number) => number.trim()).length
    : Math.max(0, Number(group.quantity) || 0)), 0);

  return <EditorLayout heading={<><View className="gap-2"><Text className="text-[11px] font-semibold uppercase tracking-[0.15em] text-text-muted">{t("stays.rooms.room3")} {configuration ? "CONFIGURATION" : "TYPE"}</Text><Text accessibilityRole="header" className="text-2xl font-bold tracking-tight text-navy-900 sm:text-3xl">{editingType ? "Edit room type" : editing ? "Edit configuration" : configuration ? "Create a configuration" : "Add a room type"}</Text><Text className="text-sm leading-6 text-text-secondary">{configuration ? `${root?.name} · Set the facilities, price and photos for this configuration.` : "Choose a room type, set up the stay, and add your room inventory."}</Text><View className="mt-3 w-full flex-row gap-2 sm:w-auto"><BackButton onPress={() => router.replace(cancelHref)} /><Button className="flex-1 sm:flex-none xl:hidden" variant="outline" icon={<Eye size={16} color={ink} />} onPress={() => setPreviewOpen(true)}>{t("stays.rooms.preview4")}</Button></View></View></>} property={property} editingType={editingType} roomName={roomName} displayName={displayName} capacity={previewCapacity} rate={rate} photo={photos[0] || savedPhoto} attrs={attrs} previewOpen={previewOpen} setPreviewOpen={setPreviewOpen} footer={<View className="w-full flex-row flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-surface p-4 shadow-sm sm:px-6"><Button variant="ghost" style={{ paddingHorizontal: 8 }} disabled={save.isPending} onPress={() => router.replace(cancelHref)}>{t("stays.rooms.cancel2")}</Button><Button icon={<Check size={16} color={ink} />} loading={save.isPending} disabled={uploading} onPress={() => { setError(""); save.mutate(); }}>{uploading ? "Uploading photos…" : editingType ? "Save room type" : editing ? "Save configuration" : pendingRoom && addInitial ? "Save configuration & room" : configuration ? "Create configuration" : "Create room type"}</Button></View>}>
    {!configuration && <Section number={1} title={t("stays.rooms.roomTypeDetails5")} description={t("stays.rooms.startWithAClearRoomTypeAndTheNumberOfGuestsItAccommodates6")}><View className="flex-row flex-wrap gap-5"><View className="min-w-0 flex-1 gap-4" style={{ minWidth: 0, flexBasis: 260 }}><Field label={t("stays.rooms.roomType7")} required><Select placeholder={t("stays.rooms.selectARoomType8")} value={type} options={[{ value: "", label: "Select a room type" }, ...suggestions.map(s => ({ value: s, label: s })), { value: "__other__", label: "Other — enter room type" }]} onChange={e => setType(e.target.value)} /></Field>{type === "__other__" && <Field label={t("stays.rooms.customRoomType9")} required><Input accessibilityLabel={t("stays.rooms.customRoomType9")} value={customType} maxLength={120} onChangeText={setCustomType} /></Field>}{duplicate && <Card padding="md"><Help>{duplicate.name}{" "}{t("stays.rooms.alreadyExists10")}</Help><Button variant="ghost" onPress={() => router.push(`${pathFor(property.id)}/new?roomType=${duplicate.id}`)}>{t("stays.rooms.createAConfigurationInstead11")}</Button></Card>}</View><View className="min-w-0 flex-1" style={{ minWidth: 220 }}><Field label={property.room_style === "SHARED" ? "People sharing this room" : "Maximum guests per room"} required description={t("stays.rooms.sharedByAllConfigurationsInThisRoomType12")}><Input accessibilityLabel={t("stays.rooms.maximumGuestsPerRoom13")} keyboardType="number-pad" value={capacity} onChangeText={setCapacity} /></Field></View></View></Section>}
    {!editingType && <>
      <Section number={configuration ? 1 : 2} title={t("stays.rooms.roomFacilities14")} description={t("stays.rooms.selectTheFacilitiesAvailableInsideRoomsUsingThisConfiguration15")}><View className="flex-row flex-wrap gap-6">{[
        { label: "Cooling", value: cooling, choices: ["AC", "Non-AC"], setter: setCooling },
        { label: "Bathroom", value: bathroom, choices: ["Attached", "Shared"], setter: setBathroom },
        { label: "Balcony", value: balcony, choices: ["None", "Private", "Shared"], setter: setBalcony },
        { label: "Furnishing", value: furnishing, choices: ["Furnished", "Semi-furnished", "Unfurnished"], setter: setFurnishing },
      ].map(item => <View key={item.label} className="min-w-0 flex-1" style={{ minWidth: 0, flexBasis: 260 }}><Choices {...item} onChange={changeFacility(item.setter)} /></View>)}</View><View className="gap-3 border-t border-line pt-5"><Text className="text-sm font-semibold text-navy-900">{t("stays.rooms.additionalFacilities16")}</Text><View className="flex-row flex-wrap gap-2">{facilities.map(f => <View key={f} style={{ width: editorWidth >= 640 ? "32%" : "48%" }}><Toggle label={f} checked={extras.includes(f)} onChange={() => setExtras(extras.includes(f) ? extras.filter(x => x !== f) : [...extras, f])} /></View>)}</View></View><View className="flex-row flex-wrap gap-5 border-t border-line pt-5"><View className="min-w-0 flex-1" style={{ minWidth: 220 }}><Field label={t("stays.rooms.roomSizeSqFt17")} showOptional><Input accessibilityLabel={t("stays.rooms.roomSizeSqFt17")} keyboardType="number-pad" value={size} placeholder={t("stays.rooms.eg18018")} onChangeText={setSize} /></Field></View><View className="min-w-0 flex-1" style={{ minWidth: 220 }}><Field label={t("stays.rooms.view19")} showOptional><Select placeholder={t("stays.rooms.view19")} value={view} options={[{ value: "", label: "Not specified" }, ...["Street view", "Garden view", "City view", "Courtyard view"].map(v => ({ value: v, label: v }))]} onChange={e => setView(e.target.value)} /></Field></View></View><View className="flex-row items-start gap-2"><Building2 size={14} color={ink} /><View className="shrink"><Help>{t("stays.rooms.floorsAreAssignedToIndividualRoomsWhenYouAddInventoryBelow20")}</Help></View></View></Section>
      <Section number={configuration ? 2 : 3} title={property.price_period === "NIGHT" ? "Nightly price" : "Monthly price"} description={t("stays.rooms.enterTheFullPriceForRoomsUsingThisConfiguration21")}>{configuration && root && <><Choices label={t("stays.rooms.pricing22")} value={samePrice ? "Use standard price" : "Set a different price"} choices={["Use standard price", "Set a different price"]} onChange={v => setSamePrice(v === "Use standard price")} />{samePrice && <Help>{formatPaise(root.nightly_rate_paise)} / {property.price_period === "NIGHT" ? "night" : "month"}</Help>}</>}{!samePrice && <Field label={property.price_period === "NIGHT" ? "Price per night" : "Rent per month"} required description={t("stays.rooms.facilitiesNeverChangeThisPriceAutomatically23")}><View className="relative"><Text className="absolute left-3.5 top-3 text-base text-text-muted">₹</Text><Input className="pl-9" accessibilityLabel={t("stays.rooms.roomPrice24")} keyboardType="decimal-pad" value={price} placeholder="0.00" onChangeText={setPrice} /></View></Field>}</Section>
      <Section number={configuration ? 3 : 4} title={t("stays.rooms.displayNamePhotos25")} description={t("stays.rooms.giveGuestsAClearNameAndAUsefulFirstLookAtTheRoom26")}><Field label={t("stays.rooms.configurationDisplayName27")} required description={t("stays.rooms.suggestedNamesAreBasedOnTheFacilitiesSelectedAbove28")}><Select placeholder={t("stays.rooms.configurationDisplayName27")} value={nameChoice !== "__custom__" && !names.includes(nameChoice) ? "__auto__" : nameChoice} options={[{ value: "__auto__", label: `${names[0]} — recommended` }, ...names.map(n => ({ value: n, label: n })), { value: "__custom__", label: "Other — enter a name" }]} onChange={e => { setNameChoice(e.target.value); setConfirmName(false); }} /></Field>{nameChoice === "__custom__" && <><Field label={t("stays.rooms.customConfigurationName29")} required><Input accessibilityLabel={t("stays.rooms.customConfigurationName29")} maxLength={60} value={customName} onChangeText={v => { setCustomName(v); setConfirmName(false); }} /></Field><Toggle label={t("stays.rooms.thisNameAccuratelyDescribesTheSelectedFacilities30")} checked={confirmName} onChange={() => setConfirmName(!confirmName)} /></>}<View className="gap-4 border-t border-line pt-5">{editing && <Help>{t("stays.rooms.photoChangesSaveImmediatelyOtherDetailsSaveWithTheButtonBelow31")}</Help>}<RoomPhotos unit={editing} urls={photos} onChange={setPhotos} onBusyChange={setUploading} />{root && !editing && <Button variant="outline" onPress={() => setPhotos((root.looks?.[0]?.media ?? root.media ?? []).map(m => m.url).filter(Boolean))}>{t("stays.rooms.useStandardConfigurationPhotos32")}</Button>}</View></Section>
    </>}
    {!editing && <Section number={configuration ? 4 : 5} title={t("stays.rooms.roomInventory33")} description={t("stays.rooms.addTheRoomsThatShareThisConfigurationOrganisedByFloor34")}>{configuration && <Toggle label={t("stays.rooms.addRoomsNow35")} checked={addInitial} onChange={() => setAddInitial(!addInitial)} />}{addInitial ? <><View className="gap-4">{groups.map((group, index) => <Card key={group.id} padding="md" style={{ borderRadius: 8 }} className="gap-5 bg-canvas sm:p-5"><View className="flex-row items-center justify-between gap-2"><Text className="text-xs font-semibold uppercase tracking-wide text-text-muted">{t("stays.rooms.roomGroup36")} {index + 1}</Text>{groups.length > 1 && <Button variant="ghost" accessibilityLabel={`Remove room group ${index + 1}`} onPress={() => setGroups(groups.filter(g => g.id !== group.id))}>×</Button>}</View><Field label={t("stays.rooms.floor37")} showOptional><Select placeholder={t("stays.rooms.floor37")} value={group.floor} options={[{ value: "", label: "Not assigned — set later" }, ...(property.managed_floors ?? []).map(f => ({ value: f, label: f })), { value: "__add__", label: "+ Manage property floors" }]} onChange={e => floorChange(group.id, e.target.value)} /></Field><Choices label={t("stays.rooms.roomEntryMethod38")} value={group.mode === "numbers" ? "Numbers" : "Quantity"} choices={["Numbers", "Quantity"]} onChange={v => updateGroup(group.id, { mode: v === "Numbers" ? "numbers" : "quantity" })} />{group.mode === "numbers" ? <Field label={t("stays.rooms.roomNumbers39")} required description={t("stays.rooms.separateNumbersWithCommasEachNumberCreatesOneRoom40")}><Input accessibilityLabel={`Room numbers group ${index + 1}`} value={group.numbers} placeholder={t("stays.rooms.eg10110210341")} onChangeText={v => updateGroup(group.id, { numbers: v })} /></Field> : <Field label={t("stays.rooms.numberOfRooms42")} required description={t("stays.rooms.createsEditableRoomLabelsYouCanRenameRoomsLater43")}><Input accessibilityLabel={`Number of rooms group ${index + 1}`} keyboardType="number-pad" value={group.quantity} onChangeText={v => updateGroup(group.id, { quantity: v })} /></Field>}</Card>)}</View><Button variant="outline" icon={<Plus size={16} color={ink} />} onPress={() => setGroups([...groups, { id: Math.max(...groups.map(g => g.id)) + 1, floor: "", mode: "numbers", numbers: "", quantity: "1" }])}>{t("stays.rooms.addAnotherFloorGroup44").replace(/^\+\s*/, "")}</Button><Help>{roomCount} {roomCount === 1 ? "room" : "rooms"}{" "}{t("stays.rooms.readyToCreate45")}</Help></> : <Help>{t("stays.rooms.saveTheConfigurationNowAndAddRoomsFromTheInventoryPageWhenYoureReady46")}</Help>}</Section>}
    <ErrorNote message={error} /><FloorManager property={property} open={floorsOpen} onOpenChange={setFloorsOpen} />
  </EditorLayout>;
}

function EditorLayout({ heading, children, footer, property, editingType, roomName, displayName, capacity, rate, photo, attrs, previewOpen, setPreviewOpen }: { heading: React.ReactNode; children: React.ReactNode; footer: React.ReactNode; property: StayProperty; editingType: boolean; roomName: string; displayName: string; capacity: number; rate: number | null; photo?: string; attrs: Record<string, unknown>; previewOpen: boolean; setPreviewOpen: (v: boolean) => void }) {
  const t = useT();
  const { width } = useWindowDimensions();
  const preview = <PreviewCard property={`${property.title} · ${property.location_text}`} name={roomName} configuration={editingType ? undefined : displayName} capacity={capacity} rate={rate} photo={photo} period={property.price_period === "NIGHT" ? "night" : "month"} facilities={editingType ? [] : configurationFacilities({ attributes: attrs })} />;
  return <RoomPage footer={<View style={{ width: width >= 1280 ? 776 : "100%" }}>{footer}</View>}><Breadcrumb propertyId={property.id} title={property.title} editor />{heading}<View style={{ flexDirection: width >= 1280 ? "row" : "column" }} className="items-start gap-6"><View className="w-full min-w-0 flex-1 gap-5">{children}</View>{width >= 1280 && <View style={{ width: 304 }}>{preview}</View>}</View><Dialog className="max-w-md" open={previewOpen} onOpenChange={setPreviewOpen} title={t("stays.rooms.guestListingPreview47")}><ScrollView style={{ flexShrink: 1 }}>{preview}</ScrollView></Dialog></RoomPage>;
}


