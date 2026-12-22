import { Card , Badge , Breadcrumb , Button, Input, Select } from "./stays-controls";
import { ArrowRight, BedDouble, Building2, CheckCircle2, Eye, Layers3, LockKeyhole, MapPin, Plus, Search } from "lucide-react-native";
import { ink , roomError as friendlyErrorMessage , ErrorNote, Help, PreviewCard } from "./room-management-ui";
// Ported from frontend/apps/partner/features/stays/view/rooms-workspace.tsx
import {
  COLOR_TOKENS,
  useT,
  Dialog,
  Skeleton,
  Text,
  ErrorScrollScope,
  type ErrorScroll,
} from "@vsolve/mobile-ui";
import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState, type ReactNode } from "react";
import { KeyboardAvoidingView, Pressable, Platform, RefreshControl, ScrollView, View, useWindowDimensions } from "react-native";
import { fetchRoomProperties, roomsKey, roomsPath, type StayProperty } from "../room-management-queries";
import { ConfigurationEditor } from "./configuration-editor";
import { RoomsInventory } from "./rooms-inventory";
import { FloorManager, RoomEditor } from "./room-management-sheets";
import { NO_FLOOR, configurationFacilities, configName, floorTabs, roomGroups } from "./room-management-model";
import { stayListingStatus, stayPropertyTypes, unitDeposit, unitPriceBasis, unitPrices } from "../model";
import { fetchStayTaxonomy } from "../queries";

export function RoomPage({ children, footer, refreshing = false, onRefresh, errorScroll }: { children: ReactNode; footer?: ReactNode; refreshing?: boolean; onRefresh?: () => void; errorScroll?: ErrorScroll }) {
  return <KeyboardAvoidingView className="flex-1 bg-canvas" behavior={Platform.OS === "ios" ? "padding" : undefined}><ScrollView ref={errorScroll?.scrollRef} showsVerticalScrollIndicator={false} className="flex-1" keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }} refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} /> : undefined}><View className="mx-auto w-full max-w-6xl gap-6 px-4 py-5 sm:px-6 sm:py-8"><ErrorScrollScope scroll={errorScroll ?? null}>{children}</ErrorScrollScope>{footer && <View style={{ height: 96 }} />}</View></ScrollView>{footer && <View pointerEvents="box-none" className="absolute inset-x-4 bottom-3 sm:inset-x-6"><View className="mx-auto w-full max-w-6xl">{footer}</View></View>}</KeyboardAvoidingView>;
}
export function RoomsWorkspace({ editor = false }: { editor?: boolean }) {
  const t = useT();
  const params = useLocalSearchParams<{ propertyId: string; edit?: string; roomType?: string; type?: string; number?: string; floor?: string }>();
  const router = useRouter();
  const properties = useQuery({ queryKey: roomsKey, queryFn: fetchRoomProperties });
  const taxonomy = useQuery({ queryKey: ["partner-stays", "taxonomy"], queryFn: fetchStayTaxonomy });
  if (properties.isPending) return <RoomPage><Skeleton className="h-80 w-full" /></RoomPage>;
  if (properties.isError) return <RoomPage><Pressable accessibilityRole="link" className="min-h-11 justify-center" onPress={() => router.replace("/stays")}><Text className="text-sm font-semibold text-text-link">{t("stays.rooms.backToYourProperties85")}</Text></Pressable><ErrorNote message={friendlyErrorMessage(properties.error)} /><Button onPress={() => void properties.refetch()}>{t("stays.rooms.tryAgain83")}</Button></RoomPage>;
  const property = properties.data.find(p => p.id === params.propertyId);
  if (!property) return <RoomPage><Text className="text-xl font-bold text-navy-900">{t("stays.rooms.propertyNotFound84")}</Text><Pressable accessibilityRole="link" onPress={() => router.replace("/stays")}><Text className="text-text-link underline">{t("stays.rooms.backToYourProperties85")}</Text></Pressable></RoomPage>;
  const variant = stayPropertyTypes(taxonomy.data ?? []).find(v => v.variant.id === property.variant)?.variant;
  return editor ? <ConfigurationEditor key={JSON.stringify(params)} property={property} variant={variant} /> : <RoomPage refreshing={properties.isRefetching} onRefresh={() => void properties.refetch()}><Breadcrumb propertyId={property.id} title={property.title} /><RoomsDashboard property={property} /></RoomPage>;
}
function RoomsDashboard({ property }: { property: StayProperty }) {
  const t = useT();
  const router = useRouter();
  const search = useLocalSearchParams<{ addTo?: string }>();
  const { width } = useWindowDimensions();
  const wide = width >= 1280;
  const status = stayListingStatus({ moderation_status: property.moderation_status, listing_status: property.listing_status }, t);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [floor, setFloor] = useState("");
  const [groupBy, setGroupBy] = useState("configuration");
  const [floorsOpen, setFloorsOpen] = useState(false);
  const [addTo, setAddTo] = useState<{ rootId: string; unitId?: string } | null>(search.addTo ? { rootId: search.addTo } : null);
  const [preview, setPreview] = useState(false);
  const units = property.units ?? [];
  const [previewId, setPreviewId] = useState(units[0]?.id ?? "");
  const groups = roomGroups(units);
  const rooms = units.flatMap(u => u.rooms ?? []);
  const shown = units.find(u => u.id === previewId) ?? units[0];
  const stats = [
    ["Total rooms", rooms.length, `${groups.length} room ${groups.length === 1 ? "type" : "types"}`],
    ["Available", rooms.filter(r => r.status === "AVAILABLE").length, "Ready for guests"],
    ["Booked", rooms.filter(r => r.status === "BOOKED").length, "Currently occupied"],
    ["Unavailable", rooms.filter(r => r.status === "UNAVAILABLE").length, "Temporarily paused"],
  ];
  return <><View className="flex-row flex-wrap items-start justify-between gap-5"><View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 320, maxWidth: "100%" }} className="min-w-0"><View className="flex-row flex-wrap items-center gap-2.5"><Text accessibilityRole="header" className="text-2xl font-bold tracking-tight text-navy-900 sm:text-3xl">{t("stays.rooms.roomsAvailability88")}</Text><Badge tone={status.tone}>{status.label}</Badge></View><View className="mt-2 flex-row items-start gap-1.5"><MapPin size={14} color={COLOR_TOKENS.textSecondary} style={{ marginTop: 2 }} /><Text className="min-w-0 shrink text-sm leading-relaxed text-text-secondary">{property.title} · {property.location_text}</Text></View></View><View style={width < 640 ? { width: "100%" } : undefined} className="flex-row gap-2"><Button className={width < 640 ? "flex-1" : undefined} variant="outline" icon={<Eye size={16} color={ink} />} onPress={() => setPreview(true)}>{t("stays.rooms.previewListing89")}</Button><Button className={width < 640 ? "flex-1" : undefined} style={width < 640 ? { paddingHorizontal: 8 } : undefined} contentGap={4} icon={<Plus size={16} color={ink} />} onPress={() => router.push(roomsPath(property.id) + "/new")}>{t("stays.rooms.addRoomType90").replace(/^\+\s*/, "")}</Button></View></View>
    <Card padding="none" className="flex-row flex-wrap overflow-hidden">{stats.map(([label, value, hint], index) => { const Icon = [Building2, CheckCircle2, LockKeyhole, Layers3][index]!; return <View key={label} style={{ width: width >= 640 ? "25%" : "50%" }} className={`flex-row items-start justify-between gap-2 border-line p-4 sm:p-5 ${index % 2 === 0 || (width >= 640 && index === 1) ? "border-r" : ""} ${width < 640 && index < 2 ? "border-b" : ""}`}><View className="min-w-0"><Text className="text-xs text-text-muted">{label}</Text><Text className="mt-1.5 text-2xl font-semibold leading-none tracking-tight text-navy-900 sm:text-3xl">{value}</Text><Text className="mt-2 text-[11px] leading-relaxed text-text-muted">{hint}</Text></View>{width >= 640 && <View className="size-8 shrink-0 items-center justify-center rounded-control border border-line bg-canvas"><Icon size={16} color={ink} /></View>}</View>; })}</Card>
    <View style={{ flexDirection: wide ? "row" : "column" }} className="items-start gap-6"><View className="w-full min-w-0 flex-1 gap-4"><View className="flex-row items-center justify-between gap-3"><View className="flex-row items-center gap-2"><Text className="text-base font-semibold tracking-tight text-navy-900 sm:text-lg">{t("stays.rooms.yourRoomTypes91")}</Text><View className="rounded border border-line bg-surface px-1.5 py-0.5"><Text className="text-[11px] font-medium text-text-muted">{groups.length}</Text></View></View></View>{groups.length ? <><FloorTabs units={property.units ?? []} value={floor} onChange={setFloor} /><Card padding="md" className="gap-4"><View className="relative"><View pointerEvents="none" className="absolute left-3 top-3.5 z-10"><Search size={16} color={COLOR_TOKENS.textMuted} /></View><Input className="h-11 pl-9" accessibilityLabel={t("stays.rooms.searchRoomsOrFacilities93")} placeholder={t("stays.rooms.searchRoomsNumbersOrFacilities94")} value={query} onChangeText={setQuery} /></View><View className="flex-row flex-wrap gap-3"><View className="min-w-0 flex-1 gap-1.5"><Help>{t("stays.rooms.availability95")}</Help><Select className="h-11 text-sm" placeholder={t("stays.rooms.availability95")} value={filter} options={[{ value: "", label: "All rooms" }, ...["AVAILABLE", "BOOKED", "UNAVAILABLE"].map(v => ({ value: v, label: v.charAt(0) + v.slice(1).toLowerCase() }))]} onChange={e => setFilter(e.target.value)} /></View><View style={{ width: width < 640 ? "100%" : undefined, flex: width >= 640 ? 1 : undefined }} className="gap-1.5"><Help>{t("stays.rooms.groupInventoryBy96")}</Help><Select className="h-11 text-sm" placeholder={t("stays.rooms.groupInventoryBy96")} value={groupBy} options={[{ value: "configuration", label: "Configuration" }, { value: "floor", label: "Floor" }]} onChange={e => setGroupBy(e.target.value)} /></View></View><View className="flex-row flex-wrap items-center justify-between gap-2 border-t border-line pt-2"><Help>{property.managed_floors?.length ?? 0}{" "}{t("stays.rooms.managedFloors97")}</Help><Button variant="ghost" size="sm" onPress={() => setFloorsOpen(true)}>{t("stays.rooms.manageFloors98").replace(/\s*→$/, "")}<ArrowRight size={14} color={ink} /></Button></View></Card><RoomsInventory property={property} query={query} status={filter} floor={floor} groupBy={groupBy} onAdd={(rootId, unitId) => setAddTo({ rootId, unitId })} /></> : <Card className="items-center gap-4"><BedDouble size={32} color={ink} /><Text className="text-[11px] font-semibold uppercase tracking-widest text-text-muted">{t("stays.rooms.yourPropertyIsReady")}</Text><Text className="text-xl font-semibold text-navy-900">{t("stays.rooms.addYourFirstRoomType99")}</Text><Text className="text-center text-sm text-text-secondary">{t("stays.rooms.chooseATypeSetTheFacilitiesAndPriceThenAddRoomsByFloor100")}</Text><Button contentGap={0} icon={<Plus size={16} color={COLOR_TOKENS.text} />} onPress={() => router.push(`${roomsPath(property.id)}/new`)}>{t("stays.rooms.addRoomType90").replace(/^\+\s*/, "")}</Button><Button variant="ghost" onPress={() => setFloorsOpen(true)}>{t("stays.rooms.setUpFloors101")}</Button></Card>}<View className="flex-row items-start gap-1.5 px-1"><LockKeyhole size={14} color={COLOR_TOKENS.textMuted} /><View className="shrink"><Help>{t("stays.rooms.roomNumbersAndInventoryControlsAreVisibleOnlyToYou102")}</Help></View></View></View>{wide && <View style={{ width: 256 }} className="gap-4"><Card padding="md" className="gap-3"><Help>{t("stays.rooms.propertyListing103")}</Help><Text className="text-sm font-semibold text-navy-900">{property.moderation_status === "APPROVED" ? "Keep your listing up to date." : "Ready to welcome guests?"}</Text><Help>{t("stays.rooms.reviewTheFacilitiesPhotosAndPricesGuestsWillSee104")}</Help><Button variant="outline" onPress={() => setPreview(true)}>{t("stays.rooms.reviewListing105")}</Button></Card><Card padding="md" className="gap-3"><Help>{t("stays.rooms.floorsAccess106")}</Help><Text className="text-sm font-semibold text-navy-900">{property.managed_floors?.length ?? 0}{" "}{t("stays.rooms.managedFloors97")}</Text><Help>{property.managed_floors?.join(" · ")}</Help><Button variant="outline" onPress={() => setFloorsOpen(true)}>{t("stays.rooms.manageFloors53")}</Button></Card><Help>{t("stays.rooms.configurationsCanBeSharedAcrossFloorsEachRoomKeepsItsOwnAvailability107")}</Help></View>}</View>
    <FloorManager property={property} open={floorsOpen} onOpenChange={setFloorsOpen} />{addTo && <RoomEditor key={`${addTo.rootId}:${addTo.unitId ?? ""}`} property={property} rootId={addTo.rootId} initialUnitId={addTo.unitId} onClose={() => { setAddTo(null); if (search.addTo) router.replace(roomsPath(property.id)); }} />}<Dialog open={preview} onOpenChange={setPreview} title={t("stays.rooms.guestListingPreview47")} description={`${property.title} · ${status.label}`}>{shown ? <View className="gap-5"><Select placeholder={t("stays.rooms.previewRoomConfiguration108")} value={shown.id} options={units.map(u => ({ value: u.id, label: `${u.name} · ${configName(u)}` }))} onChange={e => setPreviewId(e.target.value)} /><PreviewCard property={`${property.title} · ${property.location_text}`} name={shown.name} configuration={configName(shown)} capacity={shown.max_guests ?? 1} prices={unitPrices(shown, property.price_period)} perBed={unitPriceBasis(shown) === "PER_BED"} deposit={unitDeposit(shown)} photo={shown.looks?.[0]?.media?.[0]?.url ?? shown.media?.[0]?.url} facilities={configurationFacilities(shown)} /></View> : <Help>{t("stays.rooms.addARoomTypeToPreviewItsListing109")}</Help>}</Dialog>
  </>;
}


/** Tabs over the rooms: all floors, then each floor that has rooms, with how many. */
function FloorTabs({ units, value, onChange }: { units: NonNullable<StayProperty["units"]>; value: string; onChange: (floor: string) => void }) {
  const t = useT();
  const tabs = floorTabs(units);
  if (!tabs.length) return null;
  const total = tabs.reduce((sum, tab) => sum + tab.count, 0);
  const all = [{ floor: "", label: t("stays.rooms.allFloors"), count: total }, ...tabs.map((tab) => ({ ...tab, label: tab.floor === NO_FLOOR ? t("stays.rooms.noFloor") : tab.floor }))];
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityLabel={t("stays.rooms.floorTabsLabel")} contentContainerStyle={{ gap: 8, paddingVertical: 2 }}>
      {all.map((tab) => {
        const on = value === tab.floor;
        return (
          <Pressable key={tab.floor || "all"} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`${tab.label}, ${tab.count}`} onPress={() => onChange(tab.floor)} className={`min-h-11 flex-row items-center gap-2 rounded-full border px-4 ${on ? "border-selected bg-selected-surface" : "border-line bg-surface"}`}>
            <Text className={`text-sm font-semibold ${on ? "text-navy-700" : "text-text-secondary"}`}>{tab.label}</Text>
            <View className={`rounded-full px-2 ${on ? "bg-surface" : "bg-canvas"}`}><Text className={`text-xs font-bold ${on ? "text-navy-700" : "text-text-muted"}`}>{tab.count}</Text></View>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
