// Ported from frontend/apps/partner/features/stays/view/configuration-editor.tsx
import { configName, configurationBathroom, configurationPhotoSets, copyName, ROOM_FACILITIES, seedFacilities, uniqueConfigName } from "./room-management-model";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, ChoiceChips, Dialog, Text, useT, ErrorAnchor, useScrollToError } from "@vsolve/mobile-ui";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ArrowLeft, Building2, Check, Eye, Plus, X } from "lucide-react-native";
import { useEffect, useState, type ReactNode } from "react";
import { Pressable, ScrollView, View, useWindowDimensions } from "react-native";

import {
  PRICE_PERIODS,
  formatPaise,
  paiseToRupeeInput,
  rupeesToPaise,
  unitCustomFeatures,
  unitDeposit,
  unitPriceBasis,
  unitPrices,
  type PriceBasis,
  type PricePeriod,
  type StayTaxonomyVariant,
  type UnitPrice,
} from "../model";
import {
  addConfigurationRooms,
  createRoomConfiguration,
  fetchRoomProperties,
  refreshRooms,
  roomsPath,
  updateRoomConfiguration,
  type StayProperty,
  type StayUnit,
} from "../room-management-queries";
import { CustomChips } from "./amenity-checklist";
import { ConfigurationStartDialog } from "./configuration-start-dialog";
import { stepPath } from "./setup-status";
import { RoomPhotos } from "./configuration-photos";
import {
  buildRoomInventory,
  configurationFacilities,
  missingRoomBatches,
  roomNumberCount,
  roomTypeSuggestions,
  type InitialRoomGroup,
} from "./room-management-model";
import { FloorManager } from "./room-management-sheets";
import { Choices, ErrorNote, FormField, Help, PreviewCard, Section, Toggle, ink, roomError } from "./room-management-ui";
import { RoomPage } from "./rooms-workspace";
import { Button, Input } from "./stays-controls";

const FACILITIES = ROOM_FACILITIES;
const MAX_PRICES = 5;
const MAX_CUSTOM_FEATURES = 10;

type PriceDraft = { key: number; period: PricePeriod; amount: string };

function draftsFrom(prices: UnitPrice[]): PriceDraft[] {
  return prices.map((price, index) => ({ key: index, period: price.period, amount: paiseToRupeeInput(price.amount_paise) }));
}

/** The typed rows as prices, or null while one of them is not yet a price. */
function pricesFrom(rows: PriceDraft[]): UnitPrice[] | null {
  const prices: UnitPrice[] = [];
  for (const row of rows) {
    const amount = rupeesToPaise(row.amount);
    if (amount === null) return null;
    prices.push({ period: row.period, amount_paise: amount });
  }
  return prices.length ? prices : null;
}

function RupeeInput({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <View className="relative">
      <Text className="absolute left-3.5 top-3 text-base text-text-muted">₹</Text>
      <Input className="pl-9" accessibilityLabel={label} keyboardType="decimal-pad" value={value} placeholder="0" onChangeText={onChange} />
    </View>
  );
}

/** One price per period, exactly as guests will read it. */
function PriceRows({ rows, onChange }: { rows: PriceDraft[]; onChange: (rows: PriceDraft[]) => void }) {
  const t = useT();
  const used = new Set(rows.map((row) => row.period));
  const spare = PRICE_PERIODS.find((period) => !used.has(period));
  const patch = (key: number, next: Partial<PriceDraft>) => onChange(rows.map((row) => (row.key === key ? { ...row, ...next } : row)));
  return (
    <View className="gap-3">
      {rows.map((row, index) => (
        <View key={row.key} className={`gap-2 ${index > 0 ? "border-t border-line pt-3" : ""}`}>
          <View className="flex-row items-center gap-2">
            <View className="min-w-0 flex-1">
              <RupeeInput label={t("stays.price.amount")} value={row.amount} onChange={(amount) => patch(row.key, { amount })} />
            </View>
            {index > 0 ? (
              <Pressable accessibilityRole="button" accessibilityLabel={t("stays.price.remove")} onPress={() => onChange(rows.filter((other) => other.key !== row.key))} className="size-11 items-center justify-center rounded-control">
                <X size={16} color={ink} />
              </Pressable>
            ) : null}
          </View>
          <ChoiceChips
            name={`price-period-${row.key}`}
            label={t("stays.price.period")}
            options={PRICE_PERIODS.filter((period) => period === row.period || !used.has(period)).map((period) => ({ value: period, label: t(`stays.price.per.${period}`) }))}
            value={row.period}
            onChange={(period) => patch(row.key, { period: period as PricePeriod })}
          />
        </View>
      ))}
      {rows.length < MAX_PRICES && spare ? (
        <Button variant="ghost" size="sm" className="self-start" icon={<Plus size={16} color={ink} />} onPress={() => onChange([...rows, { key: Math.max(...rows.map((row) => row.key)) + 1, period: spare, amount: "" }])}>
          {t("stays.price.addAnother")}
        </Button>
      ) : null}
    </View>
  );
}

function Divided({ children }: { children: ReactNode }) {
  return <View className="gap-5 border-t border-line pt-5">{children}</View>;
}

type Spot = "type" | "capacity" | "size" | "price" | "deposit" | "name" | "photos" | "rooms";

export function ConfigurationEditor({ property, variant }: { property: StayProperty; variant?: StayTaxonomyVariant }) {
  const t = useT();
  const { width } = useWindowDimensions();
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
  const source = units.find((unit) => unit.id === search.get("copyFrom") && (unit.room_type || unit.id) === root?.id);
  // Only editing is allowed to write to an existing unit or its live photos.
  const seed = editing ?? source;
  const [photoSets] = useState(() => configurationPhotoSets(source));
  const a = (seed?.attributes ?? {}) as Record<string, unknown>;
  const [type, setType] = useState(seed ? (suggestions.includes(seed.name) ? seed.name : "__other__") : "");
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
  const [priceRows, setPriceRows] = useState<PriceDraft[]>(() => {
    const saved = seed ?? root;
    return saved
      ? draftsFrom(unitPrices(saved, property.price_period))
      : [{ key: 0, period: property.price_period === "NIGHT" ? "NIGHT" : "MONTH", amount: "" }];
  });
  const [basis, setBasis] = useState<PriceBasis>(() => {
    const saved = seed ?? root;
    return saved ? unitPriceBasis(saved) : property.room_style === "SHARED" ? "PER_BED" : "PER_ROOM";
  });
  const [deposit, setDeposit] = useState(() => {
    const saved = seed ?? root;
    const amount = saved ? unitDeposit(saved) : 0;
    return amount ? paiseToRupeeInput(amount) : "";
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
  // Which part of this long form Save refused, so the page can go to it.
  const [failedAt, setFailedAt] = useState<Spot | null>(null);
  const failed = (spot: Spot) => Boolean(error) && failedAt === spot;
  const refuse = (spot: Spot, message: string) => {
    setFailedAt(spot);
    return new Error(message);
  };
  const errorScroll = useScrollToError();
  const { showFirstError } = errorScroll;
  useEffect(() => {
    if (error) showFirstError();
  }, [error, showFirstError]);
  // The room type made by an earlier save whose rooms then failed: a retry adds only the rooms.
  const [created, setCreated] = useState<StayUnit | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  const pendingRoom = search.has("number");
  const returnToRoom = new URLSearchParams({ addTo: root?.id ?? "", number: search.get("number") ?? "", floor: search.get("floor") ?? "" });
  const doneHref = search.get("from") === "setup" ? stepPath(property.id, "rooms") : roomsPath(property.id);
  const cancelHref = pendingRoom && root ? `${roomsPath(property.id)}?${returnToRoom.toString()}` : doneHref;
  const names = [...new Set([
    [cooling, balcony !== "None" ? `${balcony} balcony`.toLowerCase() : null].filter(Boolean).join(" · "),
    `${cooling} · ${bathroom.toLowerCase()} bathroom`,
    [cooling, balcony !== "None" ? `${balcony.toLowerCase()} balcony` : null, `${bathroom.toLowerCase()} bathroom`].filter(Boolean).join(" · "),
    `${cooling} · ${(placeFurnishing ?? furnishing).toLowerCase()}`,
  ])];
  const followsFacilities = !!source && facilityChanged && !nameEdited;
  const shownCustomName = followsFacilities ? uniqueConfigName(names[0]!, units, root?.id ?? "") : customName;
  const displayName = nameChoice === "__custom__" ? shownCustomName.trim() : names.includes(nameChoice) ? nameChoice : names[0]!;
  const roomName = configuration ? (root?.name ?? "") : type === "__other__" ? customType.trim() : type;
  const kept = Object.fromEntries(Object.entries(a).filter(([key]) => key !== "furnishing"));
  const attrs = { ...(placeFurnishing ? kept : a), ac: cooling === "AC" ? "AC" : "Non AC", balcony, bathroom, ...(placeFurnishing ? {} : { furnishing }), facilities: extras, ...(size ? { size_sqft: Number(size) } : {}), view };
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

  const save = useMutation({
    mutationFn: async () => {
      setFailedAt(null);
      if (!roomName) throw refuse("type", "Select a room type, or choose Other and enter a name.");
      if (duplicate && !created) throw refuse("type", "This room type already exists. Add rooms or configurations under it.");
      if (!Number.isInteger(Number(capacity)) || Number(capacity) < 1 || Number(capacity) > 50) throw refuse("capacity", "Enter a guest capacity between 1 and 50.");
      if (editingType && editing) return updateRoomConfiguration(editing.id, { name: roomName, max_guests: Number(capacity), sharing_count: sharing });
      if (!displayName || displayName.length > 60) throw refuse("name", "Select a configuration name of 1–60 characters.");
      if (nameChoice === "__custom__" && !confirmName) throw refuse("name", "Confirm that the custom name matches the selected facilities.");
      const wanted = displayName.trim().replace(/\s+/g, " ").toLowerCase();
      if (configuration && units.some((u) => (u.room_type || u.id) === root?.id && u.id !== editing?.id && configName(u).trim().replace(/\s+/g, " ").toLowerCase() === wanted)) throw refuse("name", "A configuration with this name already exists. Choose a different name.");
      if (!pricing || !rate) throw refuse("price", t("stays.price.invalid"));
      if (depositPaise === null) throw refuse("deposit", t("stays.price.depositInvalid"));
      if (size && (!Number.isInteger(Number(size)) || Number(size) < 1)) throw refuse("size", "Room size must be a positive whole number.");
      if (editing) return updateRoomConfiguration(editing.id, { configuration_name: displayName, nightly_rate_paise: rate, attributes: attrs, ...pricing });
      if (!photos.length) throw refuse("photos", "Add a room photo before saving the configuration.");
      // On a retry, the rooms this room type already saved are not clashes.
      const otherRooms = units.filter((u) => u.id !== created?.id).flatMap((u) => u.rooms ?? []);
      const inventory = addInitial ? buildRoomInventory(groups, otherRooms) : { quantity: 0, room_numbers: [], room_floors: [] };
      if (inventory.room_floors.some((floor) => !floor)) throw refuse("rooms", t("stays.roomsAdd.floorMissing"));
      // The room type is made empty, then its rooms go in floor by floor (proposal 0032).
      const unit = created ?? (await createRoomConfiguration(property.id, {
        name: roomName,
        room_type_id: configuration ? root?.id : undefined,
        configuration_name: displayName,
        nightly_rate_paise: rate,
        max_guests: Number(capacity),
        sharing_count: sharing,
        quantity: 0,
        is_active: true,
        attributes: attrs,
        image_urls: photos,
        ...pricing,
      }));
      setCreated(unit);
      // Ask the server what it already has, in case a save went through but its reply was lost.
      let latestUnits = units;
      if (created) {
        const latest = (await fetchRoomProperties()).find((p) => p.id === property.id);
        if (!latest) throw new Error("This property could not be found.");
        latestUnits = latest.units ?? [];
      }
      for (const batch of missingRoomBatches(inventory, latestUnits, unit.id)) await addConfigurationRooms(unit.id, batch);
      return unit;
    },
    onSuccess: async (unit) => {
      await refreshRooms(qc);
      if (pendingRoom && !addInitial && root) {
        returnToRoom.set("configuration", unit.id);
        router.push(`${roomsPath(property.id)}?${returnToRoom.toString()}`);
      } else router.push(doneHref);
    },
    onError: (reason) => {
      void refreshRooms(qc);
      setError(roomError(reason));
    },
  });

  if ((search.has("copyFrom") && (!source || search.has("edit") || search.has("type"))) || (search.has("edit") && !editing) || (configuration && !root) || (search.has("roomType") && root?.room_type)) {
    return (
      <RoomPage>
        <Help>{t("stays.rooms.thisRoomTypeCouldNotBeFound1")}</Help>
        <Button variant="outline" onPress={() => router.replace(roomsPath(property.id))}>{t("stays.setup.back")}</Button>
      </RoomPage>
    );
  }

  if (root && search.has("roomType") && !editing && !source && !search.has("fresh")) {
    const select = (id?: string) => {
      const query = new URLSearchParams({ roomType: root.id });
      for (const key of ["number", "floor", "from"]) {
        const value = search.get(key);
        if (value !== null) query.set(key, value);
      }
      if (id) query.set("copyFrom", id);
      else query.set("fresh", "1");
      router.replace(`${roomsPath(property.id)}/new?${query.toString()}`);
    };
    return <RoomPage><ConfigurationStartDialog open property={property} rootName={root.name} options={units.filter(u => (u.room_type || u.id) === root.id)} onClose={() => router.replace(cancelHref)} onChoose={select} /></RoomPage>;
  }

  const changeFacility = (setter: (value: string) => void) => (value: string) => {
    setter(value);
    // A name made from the facilities is accurate by construction; a typed one needs confirming again.
    if (source && !nameEdited) { setFacilityChanged(true); setConfirmName(true); } else setConfirmName(false);
  };
  const updateGroup = (id: number, patch: Partial<InitialRoomGroup>) => setGroups(groups.map((g) => (g.id === id ? { ...g, ...patch } : g)));
  const previewCapacity = configuration ? (root?.max_guests ?? 1) : Number(capacity) || 1;
  const roomCount = groups.reduce((total, group) => total + (group.mode === "numbers"
    ? roomNumberCount(group.numbers)
    : Math.max(0, Number(group.quantity) || 0)), 0);
  const submitLabel = uploading ? "Uploading photos…" : save.isPending ? "Saving…" : editingType ? "Save room type" : editing ? "Save configuration" : pendingRoom && addInitial ? "Save configuration & room" : configuration ? "Create configuration" : "Create room type";
  const wide = width >= 1280;

  const preview = (
    <PreviewCard
      property={`${property.title} · ${property.location_text}`}
      name={roomName}
      configuration={editingType ? undefined : displayName}
      capacity={previewCapacity}
      prices={editingType ? [] : prices}
      perBed={shared && basis === "PER_BED"}
      deposit={editingType ? 0 : (depositPaise ?? 0)}
      photo={photos[0] || savedPhoto}
      facilities={editingType ? [] : configurationFacilities({ attributes: attrs }).concat(customFeatures)}
    />
  );

  const footer = (
    <View style={{ width: wide ? 776 : "100%" }} className="flex-row flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-surface p-3 shadow-sm sm:px-6">
      <Button variant="ghost" style={{ paddingHorizontal: 8 }} disabled={save.isPending} onPress={() => router.replace(cancelHref)}>{t("stays.rooms.cancel2")}</Button>
      <Button icon={<Check size={16} color={ink} />} loading={save.isPending} disabled={uploading} onPress={() => { setError(""); save.mutate(); }}>{submitLabel}</Button>
    </View>
  );

  return (
    <RoomPage footer={footer} errorScroll={errorScroll}>
      <View className="flex-row items-center gap-3 border-b border-line pb-3">
        <Pressable accessibilityRole="link" onPress={() => router.replace(cancelHref)} className="min-h-11 flex-row items-center gap-2">
          <ArrowLeft size={16} color={ink} />
          <Text className="text-sm font-semibold text-text-link">{t("stays.setup.back")}</Text>
        </Pressable>
        <Text numberOfLines={1} className="min-w-0 flex-1 text-sm text-text-secondary">{property.title}</Text>
        {wide ? null : <Button variant="outline" icon={<Eye size={16} color={ink} />} onPress={() => setPreviewOpen(true)}>{t("stays.rooms.preview4")}</Button>}
      </View>
      <View>
        <Text accessibilityRole="header" className="text-2xl font-bold tracking-tight text-navy-900 sm:text-3xl">
          {editingType ? "Edit room type" : editing ? "Edit configuration" : configuration ? "Create a configuration" : "Add a room type"}
        </Text>
        {width >= 640 ? (
          <Text className="mt-2 text-sm leading-6 text-text-secondary">
            {configuration ? `${root?.name} · Set the facilities, price and photos for this configuration.` : "Choose a room type, set up the stay, and add your room inventory."}
          </Text>
        ) : null}
      </View>

      {source && <View className="rounded-card border border-selected-line bg-selected-surface p-4"><Text className="text-sm font-semibold text-navy-900">{t("stays.copy.source", { name: configName(source) })}</Text><Help>{t("stays.copy.independent")}</Help></View>}
      <View style={{ flexDirection: wide ? "row" : "column" }} className="items-start gap-6">
        <View className="w-full min-w-0 flex-1 gap-5">
          {!configuration && (
            <Section number={1} title={t("stays.rooms.roomTypeDetails5")} description={t("stays.rooms.startWithAClearRoomTypeAndTheNumberOfGuestsItAccommodates6")}>
              <ErrorAnchor active={failed("type")}>
                <FormField label={t("stays.rooms.roomType7")} required>
                  <ChoiceChips
                    name="room-type"
                    label={t("stays.rooms.roomType7")}
                    options={[...[...new Set(suggestions)].map((s) => ({ value: s, label: s })), { value: "__other__", label: t("stays.editor.other") }]}
                    value={type || null}
                    onChange={setType}
                  />
                </FormField>
              </ErrorAnchor>
              {type === "__other__" && (
                <FormField label={t("stays.rooms.customRoomType9")} required>
                  <Input accessibilityLabel={t("stays.rooms.customRoomType9")} value={customType} maxLength={120} onChangeText={setCustomType} />
                </FormField>
              )}
              {duplicate && (
                <Card padding="md">
                  <Help>{duplicate.name} {t("stays.rooms.alreadyExists10")}</Help>
                  <Button variant="ghost" onPress={() => router.push(`${roomsPath(property.id)}/new?roomType=${duplicate.id}`)}>{t("stays.rooms.createAConfigurationInstead11")}</Button>
                </Card>
              )}
              <ErrorAnchor active={failed("capacity")}>
                <FormField label={property.room_style === "SHARED" ? "People sharing this room" : "Maximum guests per room"} required description={t("stays.rooms.sharedByAllConfigurationsInThisRoomType12")}>
                  <Input accessibilityLabel={t("stays.rooms.maximumGuestsPerRoom13")} keyboardType="number-pad" value={capacity} onChangeText={setCapacity} />
                </FormField>
              </ErrorAnchor>
            </Section>
          )}

          {!editingType && (
            <>
              <Section number={configuration ? 1 : 2} title={t("stays.rooms.roomFacilities14")} description={t("stays.rooms.selectTheFacilitiesAvailableInsideRoomsUsingThisConfiguration15")}>
                <Choices label={t("stays.rooms.cooling")} value={cooling} choices={["AC", "Non-AC"]} onChange={changeFacility(setCooling)} />
                <Choices label={t("stays.rooms.bathroom")} value={bathroom} choices={["Attached", "Shared"]} onChange={changeFacility(setBathroom)} />
                <Choices label={t("stays.rooms.balcony")} value={balcony} choices={["None", "Private", "Shared"]} onChange={changeFacility(setBalcony)} />
                {placeFurnishing ? null : <Choices label={t("stays.rooms.furnishing")} value={furnishing} choices={["Furnished", "Semi-furnished", "Unfurnished"]} onChange={changeFacility(setFurnishing)} />}
                <Divided>
                  <Text className="text-sm font-semibold text-navy-900">{t("stays.rooms.additionalFacilities16")}</Text>
                  <View className="flex-row flex-wrap gap-2">
                    {FACILITIES.map((f) => (
                      <View key={f} style={{ width: width >= 640 ? "32%" : "48%" }}>
                        <Toggle label={f} checked={extras.includes(f)} onChange={() => setExtras(extras.includes(f) ? extras.filter((x) => x !== f) : [...extras, f])} />
                      </View>
                    ))}
                  </View>
                  <CustomChips label={t("stays.custom.addYourOwn")} placeholder={t("stays.custom.featurePlaceholder")} values={customFeatures} onChange={setCustomFeatures} max={MAX_CUSTOM_FEATURES} />
                </Divided>
                <Divided>
                  <ErrorAnchor active={failed("size")}>
                    <FormField label={t("stays.rooms.roomSizeSqFt17")} showOptional>
                      <Input accessibilityLabel={t("stays.rooms.roomSizeSqFt17")} keyboardType="number-pad" value={size} placeholder={t("stays.rooms.eg18018")} onChangeText={setSize} />
                    </FormField>
                  </ErrorAnchor>
                  <FormField label={t("stays.rooms.view19")} showOptional>
                    <ChoiceChips
                      name="room-view"
                      label={t("stays.rooms.view19")}
                      options={[{ value: "", label: t("stays.editor.noView") }, ...["Street view", "Garden view", "City view", "Courtyard view"].map((v) => ({ value: v, label: v }))]}
                      value={view}
                      onChange={setView}
                    />
                  </FormField>
                </Divided>
                <View className="flex-row items-start gap-2">
                  <Building2 size={14} color={ink} />
                  <View className="shrink"><Help>{t("stays.rooms.floorsAreAssignedToIndividualRoomsWhenYouAddInventoryBelow20")}</Help></View>
                </View>
              </Section>

              <ErrorAnchor active={failed("price")}>
                <Section number={configuration ? 2 : 3} title={t("stays.price.heading")} description={t("stays.price.hint")}>
                  {!source && configuration && root && (
                    <View accessibilityRole="radiogroup" className="gap-3">
                      {[true, false].map((same) => (
                        <Pressable key={String(same)} accessibilityRole="radio" accessibilityState={{ checked: samePrice === same }} onPress={() => setSamePrice(same)} className={`rounded-control border p-4 ${samePrice === same ? "border-selected bg-selected-surface" : "border-line bg-surface"}`}>
                          <Text className="text-sm font-semibold text-navy-900">{same ? t("stays.price.useStandard") : t("stays.price.setDifferent")}</Text>
                          <Text className="mt-1 text-xs text-text-secondary">
                            {same
                              ? unitPrices(root, property.price_period).map((price) => `${formatPaise(price.amount_paise)} ${t(`stays.price.per.${price.period}`)}`).join(" · ")
                              : t("stays.price.thisConfigurationOnly")}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  )}
                  {!samePrice && <PriceRows rows={priceRows} onChange={setPriceRows} />}
                  {!shared && !!editing && !editingType && unitPriceBasis(editing) === "PER_BED" ? <Help>{t("stays.price.perRoomOnly")}</Help> : null}
                  {shared && (
                    <Choices
                      label={t("stays.price.basisLabel")}
                      value={basis === "PER_BED" ? t("stays.price.perBed") : t("stays.price.perRoom")}
                      choices={[t("stays.price.perBed"), t("stays.price.perRoom")]}
                      onChange={(value) => setBasis(value === t("stays.price.perBed") ? "PER_BED" : "PER_ROOM")}
                    />
                  )}
                  <ErrorAnchor active={failed("deposit")}>
                    <FormField label={t("stays.price.deposit")} showOptional>
                      <RupeeInput label={t("stays.price.deposit")} value={deposit} onChange={setDeposit} />
                    </FormField>
                  </ErrorAnchor>
                </Section>
              </ErrorAnchor>

              <Section number={configuration ? 3 : 4} title={t("stays.rooms.displayNamePhotos25")} description={t("stays.rooms.giveGuestsAClearNameAndAUsefulFirstLookAtTheRoom26")}>
                <ErrorAnchor active={failed("name")}>
                  <FormField label={t("stays.rooms.configurationDisplayName27")} required description={t("stays.rooms.suggestedNamesAreBasedOnTheFacilitiesSelectedAbove28")}>
                    <ChoiceChips
                      name="display-name"
                      label={t("stays.rooms.configurationDisplayName27")}
                      options={[
                        ...names.map((name, index) => ({ value: name, label: name, description: index === 0 ? t("stays.editor.recommended") : null })),
                        { value: "__custom__", label: t("stays.editor.other") },
                      ]}
                      value={nameChoice === "__custom__" ? "__custom__" : displayName}
                      onChange={(value) => { if (followsFacilities) setCustomName(shownCustomName); setNameEdited(true); setNameChoice(value); setConfirmName(false); }}
                    />
                  </FormField>
                </ErrorAnchor>
                {nameChoice === "__custom__" && (
                  <>
                    <FormField label={t("stays.rooms.customConfigurationName29")} required>
                      <Input accessibilityLabel={t("stays.rooms.customConfigurationName29")} maxLength={60} value={shownCustomName} onChangeText={(v) => { setNameEdited(true); setCustomName(v); setConfirmName(false); }} />
                    </FormField>
                    <Toggle label={t("stays.rooms.thisNameAccuratelyDescribesTheSelectedFacilities30")} checked={confirmName} onChange={() => setConfirmName(!confirmName)} />
                  </>
                )}
                <Divided>
                  {editing && <Help>{t("stays.rooms.photoChangesSaveImmediatelyOtherDetailsSaveWithTheButtonBelow31")}</Help>}
                  {source && photoSets.map((set, index) => <Button key={set.id} onPress={() => setPhotos([...set.urls])} variant="outline">{photoSets.length === 1 ? t("stays.copy.restore") : t("stays.copy.set", { name: set.name || String(index + 1) })}</Button>)}
                  <ErrorAnchor active={failed("photos")}>
                    <RoomPhotos unit={editing} urls={photos} onChange={setPhotos} onBusyChange={setUploading} />
                  </ErrorAnchor>
                  {!source && root && !editing && (
                    <Button variant="outline" onPress={() => setPhotos((root.looks?.[0]?.media ?? root.media ?? []).map((m) => m.url).filter(Boolean))}>
                      {t("stays.rooms.useStandardConfigurationPhotos32")}
                    </Button>
                  )}
                </Divided>
              </Section>
            </>
          )}

          {!editing && (
            <ErrorAnchor active={failed("rooms")}>
              <Section number={configuration ? 4 : 5} title={t("stays.rooms.roomInventory33")} description={t("stays.rooms.addTheRoomsThatShareThisConfigurationOrganisedByFloor34")}>
                {configuration && <Toggle label={t("stays.rooms.addRoomsNow35")} checked={addInitial} onChange={() => setAddInitial(!addInitial)} />}
                {addInitial ? (
                  <>
                    <View className="gap-4">
                      {groups.map((group, index) => (
                        <Card key={group.id} padding="md" style={{ borderRadius: 8 }} className="gap-5 bg-canvas sm:p-5">
                          <View className="flex-row items-center justify-between gap-2">
                            <Text className="text-xs font-semibold uppercase tracking-wide text-text-muted">{t("stays.rooms.roomGroup36")} {index + 1}</Text>
                            {groups.length > 1 && (
                              <Button variant="ghost" accessibilityLabel={`Remove room group ${index + 1}`} onPress={() => setGroups(groups.filter((g) => g.id !== group.id))}>×</Button>
                            )}
                          </View>
                          <FormField label={t("stays.rooms.floor37")}>
                            <View className="gap-2">
                              <ChoiceChips
                                name={`floor-${group.id}`}
                                label={t("stays.rooms.floor37")}
                                options={(property.managed_floors ?? []).map((floor) => ({ value: floor, label: floor }))}
                                value={group.floor || null}
                                onChange={(floor) => updateGroup(group.id, { floor })}
                              />
                              {!group.floor ? <Help>{t("stays.roomsAdd.floorMissing")}</Help> : null}
                              <Button variant="ghost" size="sm" className="self-start" icon={<Plus size={16} color={ink} />} onPress={() => setFloorsOpen(true)}>{t("stays.rooms.manageFloors53")}</Button>
                            </View>
                          </FormField>
                          <Choices label={t("stays.rooms.roomEntryMethod38")} value={group.mode === "numbers" ? "Numbers" : "Quantity"} choices={["Numbers", "Quantity"]} onChange={(v) => updateGroup(group.id, { mode: v === "Numbers" ? "numbers" : "quantity" })} />
                          {group.mode === "numbers" ? (
                            <FormField label={t("stays.rooms.roomNumbers39")} required description={t("stays.rooms.separateNumbersWithCommasEachNumberCreatesOneRoom40")}>
                              <Input accessibilityLabel={`Room numbers group ${index + 1}`} value={group.numbers} placeholder={t("stays.rooms.eg10110210341")} onChangeText={(v) => updateGroup(group.id, { numbers: v })} />
                            </FormField>
                          ) : (
                            <FormField label={t("stays.rooms.numberOfRooms42")} required description={t("stays.rooms.createsEditableRoomLabelsYouCanRenameRoomsLater43")}>
                              <Input accessibilityLabel={`Number of rooms group ${index + 1}`} keyboardType="number-pad" value={group.quantity} onChangeText={(v) => updateGroup(group.id, { quantity: v })} />
                            </FormField>
                          )}
                        </Card>
                      ))}
                    </View>
                    <Button variant="outline" icon={<Plus size={16} color={ink} />} onPress={() => setGroups([...groups, { id: Math.max(...groups.map((g) => g.id)) + 1, floor: "", mode: "numbers", numbers: "", quantity: "1" }])}>
                      {t("stays.rooms.addAnotherFloorGroup44").replace(/^\+\s*/, "")}
                    </Button>
                    <Help>{roomCount} {roomCount === 1 ? "room" : "rooms"} {t("stays.rooms.readyToCreate45")}</Help>
                  </>
                ) : (
                  <Help>{t("stays.rooms.saveTheConfigurationNowAndAddRoomsFromTheInventoryPageWhenYoureReady46")}</Help>
                )}
              </Section>
            </ErrorAnchor>
          )}
          <ErrorNote message={error} />
        </View>
        {wide && <View style={{ width: 304 }}>{preview}</View>}
      </View>
      <FloorManager property={property} open={floorsOpen} onOpenChange={setFloorsOpen} />
      <Dialog className="max-w-md" open={previewOpen} onOpenChange={setPreviewOpen} title={t("stays.rooms.guestListingPreview47")}>
        <ScrollView style={{ flexShrink: 1 }}>{preview}</ScrollView>
      </Dialog>
    </RoomPage>
  );
}
