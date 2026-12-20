"use client";

import { useQuery } from "@tanstack/react-query";
import { friendlyErrorMessage } from "@vsolve/query";
import { Badge, Button, Card, Dialog, Input, Select, Skeleton, buttonStyles, useT } from "@vsolve/ui";
import { ArrowLeft, ArrowRight, BedDouble, Building2, CheckCircle2, LockKeyhole, Eye, Layers3, MapPin, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

import { fetchPartnerStayProperties, fetchStaySpaces, fetchStayTaxonomy, stayListingStatus, stayPropertyTypes, type StayProperty, type StayUnit } from "../queries";
import { ConfigurationEditor } from "./configuration-editor";
import { FloorManager, RoomEditor, RoomsInventory } from "./rooms-inventory";
import { NO_FLOOR, floorTabs } from "./room-management-model";
import { GuestPreview } from "./guest-preview";
import { roomGroups } from "./room-management-model";
import { stepPath, type FlowStep } from "./setup-status";
import { StaySetupChrome, savedPropertyAccess } from "./stay-setup-chrome";

export const roomsPath = (id: string) => `/stays/properties/${id}/rooms`;

export function RoomsWorkspace({ propertyId, editor = false }: { propertyId: string; editor?: boolean }) {
  const t = useT();
  const router = useRouter();
  const editorParams = useSearchParams();
  const properties = useQuery({ queryKey: ["partner-stays", "properties"], queryFn: fetchPartnerStayProperties });
  const taxonomy = useQuery({ queryKey: ["partner-stays", "taxonomy"], queryFn: fetchStayTaxonomy });
  if (properties.isPending) return <div className="mx-auto max-w-6xl p-6"><Skeleton className="h-80 w-full" /></div>;
  if (properties.isError) return <div className="mx-auto max-w-6xl space-y-5 p-6"><Link className="inline-flex min-h-11 items-center text-sm font-semibold text-text-link" href="/stays">{t("stays.rooms.backToYourProperties85")}</Link><p role="alert" className="text-danger-text">{friendlyErrorMessage(properties.error)}</p><Button onClick={() => void properties.refetch()}>{t("common.retry")}</Button></div>;
  const property = properties.data.find((p) => p.id === propertyId);
  if (!property) return <div className="mx-auto max-w-6xl space-y-4 p-6"><h1 className="text-xl font-bold text-navy-900">{t("stays.rooms.propertyNotFound84")}</h1><Link className="text-text-link underline" href="/stays">{t("stays.rooms.backToYourProperties85")}</Link></div>;
  const variant = stayPropertyTypes(taxonomy.data ?? []).find((v) => v.variant.id === property.variant)?.variant;
  // Opened from the listing setup's rooms page: it is a page of that flow, in the same frame.
  if (editor && editorParams.get("from") === "setup") {
    const open = (step: Exclude<FlowStep, "type">) => router.push(stepPath(property.id, step));
    return (
      <StaySetupChrome step="rooms" wide onBack={() => open("rooms")} access={savedPropertyAccess(property, open)}>
        <div className="flex flex-col gap-6">
          <ConfigurationEditor key={editorParams.toString()} property={property} variant={variant} />
        </div>
      </StaySetupChrome>
    );
  }
  return <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-5 sm:px-6 sm:py-8">
    {!editor ? <nav aria-label={t("stays.rooms.breadcrumb")} className="flex flex-wrap items-center gap-2 text-xs text-text-muted"><Link href="/stays" className="inline-flex items-center gap-1.5 text-text-link hover:underline"><ArrowLeft className="size-3.5" />Stays</Link><span>/</span><Link href={roomsPath(propertyId)} className="max-w-32 truncate text-text-link sm:max-w-64">{property.title}</Link><span>/</span><span>Rooms & availability</span></nav> : null}
    {editor ? <ConfigurationEditor key={editorParams.toString()} property={property} variant={variant} /> : <RoomsDashboard key={property.id} property={property} />}
  </div>;
}

function RoomsDashboard({ property }: { property: StayProperty }) {
  const t = useT();
  const search = useSearchParams();
  const router = useRouter();
  const spaces = useQuery({ queryKey: ["partner-stays", "spaces", property.id], queryFn: () => fetchStaySpaces(property.id) });
  const status = stayListingStatus(property, t);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [floor, setFloor] = useState("");
  const [groupBy, setGroupBy] = useState("configuration");
  const [floorsOpen, setFloorsOpen] = useState(false);
  const [addTo, setAddTo] = useState<{ rootId: string; unitId?: string } | null>(() => { const root = search.get("addTo"); return root ? { rootId: root } : null; });
  const [preview, setPreview] = useState(false);
  const [previewId, setPreviewId] = useState(property.units?.[0]?.id ?? "");
  const units = property.units ?? [];
  const groups = roomGroups(units);
  const rooms = units.flatMap((u) => u.rooms ?? []);
  const shown = units.find((u) => u.id === previewId) ?? units[0];
  const stats = [
    { label: "Total rooms", value: rooms.length, hint: `${groups.length} room ${groups.length === 1 ? "type" : "types"}`, icon: Building2 },
    { label: "Available", value: rooms.filter((room) => room.status === "AVAILABLE").length, hint: "Ready for guests", icon: CheckCircle2 },
    { label: "Booked", value: rooms.filter((room) => room.status === "BOOKED").length, hint: "Currently occupied", icon: LockKeyhole },
    { label: "Unavailable", value: rooms.filter((room) => room.status === "UNAVAILABLE").length, hint: "Temporarily paused", icon: Layers3 },
  ];

  return (
    <>
      <header className="flex flex-wrap items-start justify-between gap-5">
        <div className="min-w-0 flex-1 basis-80">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-navy-900 sm:text-3xl">{t("stays.rooms.roomsAvailability88")}</h1>
            <Badge tone={status.tone}>{status.label}</Badge>
          </div>
          <p className="mt-2 flex items-start gap-1.5 text-sm leading-relaxed text-text-secondary"><MapPin className="mt-0.5 size-3.5 shrink-0" /><span className="min-w-0 break-words">{property.title}<span className="mx-2 text-text-muted">·</span>{property.location_text}</span></p>
        </div>
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
          <Button variant="outline" icon={<Eye className="size-4" />} onClick={() => setPreview(true)}>{t("stays.rooms.previewListing89")}</Button>
          <Link href={`${roomsPath(property.id)}/new`} className={buttonStyles({})}><Plus className="size-4" />Add room type</Link>
        </div>
      </header>

      <div className="grid grid-cols-2 overflow-hidden rounded-card border border-line bg-surface sm:grid-cols-4">
        {stats.map(({ label, value, hint, icon: Icon }, index) => (
          <div key={label} className={`flex items-start justify-between gap-2 border-line p-4 sm:p-5 ${index % 2 === 0 ? "border-r" : ""} ${index < 2 ? "border-b sm:border-b-0" : ""} ${index === 1 ? "sm:border-r" : ""}`}>
            <div className="min-w-0"><p className="text-xs text-text-muted">{label}</p><p className="mt-1.5 text-2xl font-semibold leading-none tracking-tight text-navy-900 sm:text-3xl">{value}</p><p className="mt-2 text-[11px] leading-relaxed text-text-muted">{hint}</p></div>
            <span className="hidden size-8 shrink-0 place-items-center rounded-control border border-line bg-canvas text-navy-700 sm:grid"><Icon className="size-4" /></span>
          </div>
        ))}
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_256px]">
        <section className="min-w-0 space-y-4">
          <div className="flex items-center justify-between gap-3"><h2 className="text-base font-semibold tracking-tight text-navy-900 sm:text-lg">{t("stays.rooms.yourRoomTypes91")}<span className="ml-1 rounded border border-line bg-surface px-1.5 py-0.5 align-middle text-[11px] font-medium text-text-muted">{groups.length}</span></h2></div>

          {groups.length ? <>
            <FloorTabs units={units} value={floor} onChange={setFloor} />
            <div className="space-y-4 rounded-card border border-line bg-surface p-4">
              <div className="relative"><Search className="pointer-events-none absolute left-3 top-3.5 size-4 text-text-muted" /><Input aria-label={t("stays.rooms.searchRoomsOrFacilities93")} className="h-11 pl-9" placeholder={t("stays.rooms.searchRoomsNumbersOrFacilities94")} value={query} onChange={(event) => setQuery(event.target.value)} /></div>
              <div className="grid grid-cols-2 items-end gap-3">
                <label className="grid min-w-0 gap-1.5 text-xs font-medium text-text-secondary">{t("stays.rooms.availability95")}<Select value={filter} onChange={(event) => setFilter(event.target.value)} className="h-11 text-sm"><option value="">All rooms</option><option value="AVAILABLE">Available</option><option value="BOOKED">Booked</option><option value="UNAVAILABLE">Unavailable</option></Select></label>
                                <label className="col-span-2 grid min-w-0 gap-1.5 text-xs font-medium text-text-secondary sm:col-span-1">{t("stays.rooms.groupInventoryBy96")}<Select value={groupBy} onChange={(event) => setGroupBy(event.target.value)} className="h-11 text-sm"><option value="configuration">Configuration</option><option value="floor">{t("stays.rooms.floor37")}</option></Select></label>
              </div>
              <div className="flex items-center justify-between gap-3 border-t border-line pt-2"><p className="text-[11px] text-text-muted">{(property.managed_floors ?? []).length} managed {(property.managed_floors ?? []).length === 1 ? "floor" : "floors"}</p><Button size="sm" variant="ghost" onClick={() => setFloorsOpen(true)}>{t("stays.rooms.manageFloors53")}<ArrowRight className="size-3.5" /></Button></div>
            </div>
            {spaces.isError ? <p role="alert" className="text-sm text-danger-text">{friendlyErrorMessage(spaces.error)}</p> : null}
            <RoomsInventory property={property} spaces={spaces.data ?? []} query={query} status={filter} floor={floor} groupBy={groupBy} onAdd={(rootId, unitId) => setAddTo({ rootId, unitId })} />
          </> : <Card className="text-center"><BedDouble className="mx-auto mb-5 size-8 text-navy-700" /><p className="text-[11px] font-semibold uppercase tracking-widest text-text-muted">Your property is ready</p><h2 className="mt-3 text-xl font-semibold text-navy-900">{t("stays.rooms.addYourFirstRoomType99")}</h2><p className="mx-auto mb-6 mt-3 max-w-md text-sm leading-relaxed text-text-secondary">{t("stays.rooms.chooseATypeSetTheFacilitiesAndPriceThenAddRoomsByFloor100")}</p><Link href={`${roomsPath(property.id)}/new`} className={buttonStyles({})}><Plus className="size-4" />Add room type</Link><div className="mt-3"><Button variant="ghost" onClick={() => setFloorsOpen(true)}>{t("stays.rooms.setUpFloors101")}</Button></div></Card>}

          <p className="flex items-start gap-1.5 px-1 text-xs leading-relaxed text-text-muted"><LockKeyhole className="mt-0.5 size-3.5 shrink-0" />{t("stays.rooms.roomNumbersAndInventoryControlsAreVisibleOnlyToYou102")}</p>
        </section>

        <aside className="hidden space-y-4 xl:sticky xl:top-6 xl:block">
          <Card padding="md"><p className="text-[10px] font-semibold uppercase tracking-widest text-text-muted">Property listing</p><h2 className="mb-2 mt-3 text-sm font-semibold leading-relaxed text-navy-900">{property.moderation_status === "APPROVED" ? "Keep your listing up to date." : "Ready to welcome guests?"}</h2><p className="text-xs leading-relaxed text-text-secondary">{t("stays.rooms.reviewTheFacilitiesPhotosAndPricesGuestsWillSee104")}</p><Button block variant="outline" size="sm" className="mt-4" onClick={() => setPreview(true)}>Review listing<ArrowRight className="size-3.5" /></Button></Card>
          <Card padding="md"><p className="text-[10px] font-semibold uppercase tracking-widest text-text-muted">Floors & access</p><h2 className="mb-3 mt-3 text-sm font-semibold text-navy-900">{(property.managed_floors ?? []).length} managed {(property.managed_floors ?? []).length === 1 ? "floor" : "floors"}</h2><div className="flex flex-wrap gap-1.5">{(property.managed_floors ?? []).map((name) => <span key={name} className="rounded border border-line bg-canvas px-2 py-1 text-[11px] text-text-secondary">{name}</span>)}</div><Button block variant="outline" size="sm" className="mt-4" onClick={() => setFloorsOpen(true)}>{t("stays.rooms.manageFloors53")}<Layers3 className="size-3.5" /></Button></Card>
          <p className="px-1 text-xs leading-relaxed text-text-muted">{t("stays.rooms.configurationsCanBeSharedAcrossFloorsEachRoomKeepsItsOwnAvailability107")}</p>
        </aside>
      </div>

      <FloorManager property={property} open={floorsOpen} onOpenChange={setFloorsOpen} />
      {addTo && <RoomEditor property={property} rootId={addTo.rootId} initialUnitId={addTo.unitId} onClose={() => { setAddTo(null); if (search.has("addTo")) router.replace(roomsPath(property.id)); }} />}
      <Dialog open={preview} onOpenChange={setPreview} title={t("stays.rooms.guestListingPreview47")} description={`${property.title} · ${status.label}`} className="max-w-lg">{shown ? <div className="space-y-5"><Select aria-label={t("stays.rooms.previewRoomConfiguration108")} value={shown.id} onChange={(event) => setPreviewId(event.target.value)}>{units.map((unit) => <option key={unit.id} value={unit.id}>{unit.name}{unit.configuration_name ? ` · ${unit.configuration_name}` : ""}</option>)}</Select><GuestPreview property={property} unit={shown} /></div> : <p className="text-sm text-text-secondary">{t("stays.rooms.addARoomTypeToPreviewItsListing109")}</p>}</Dialog>
    </>
  );
}

/** Tabs over the rooms: all floors, then each floor that has rooms, with how many. */
function FloorTabs({ units, value, onChange }: { units: StayUnit[]; value: string; onChange: (floor: string) => void }) {
  const t = useT();
  const tabs = floorTabs(units);
  if (!tabs.length) return null;
  const total = tabs.reduce((sum, tab) => sum + tab.count, 0);
  const all = [{ floor: "", label: t("stays.rooms.allFloors"), count: total }, ...tabs.map((tab) => ({ ...tab, label: tab.floor === NO_FLOOR ? t("stays.rooms.noFloor") : tab.floor }))];
  return <div role="group" aria-label={t("stays.rooms.floorTabsLabel")} className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
    {all.map((tab) => { const on = value === tab.floor; return <button key={tab.floor || "all"} type="button" aria-pressed={on} onClick={() => onChange(tab.floor)} className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-semibold transition ${on ? "border-selected bg-selected-surface text-navy-700" : "border-line bg-surface text-text-secondary hover:border-selected"}`}>{tab.label}<span className={`rounded-full px-2 text-xs font-bold ${on ? "bg-surface text-navy-700" : "bg-canvas text-text-muted"}`}>{tab.count}</span></button>; })}
  </div>;
}
