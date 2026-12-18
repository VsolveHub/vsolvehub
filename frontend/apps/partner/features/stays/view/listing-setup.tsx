"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { friendlyErrorMessage } from "@vsolve/query";
import { Badge, Button, Card, ChoiceChips, Dialog, WholePhoto, buttonStyles, formatMoney, useT } from "@vsolve/ui";
import { CheckCircle2, Clock3, Eye, Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

import {
  byRoomNumber,
  fetchPartnerStayProperties,
  fetchStayTaxonomy,
  partnerStayPropertyAction,
  periodKey,
  reviewOnPublish,
  setPartnerStayFloors,
  stayListingStatus,
  stayPropertyTypes,
  unitPrices,
  type StayProperty,
  type StayTaxonomyVariant,
  type StayUnit,
} from "../queries";
import { planErrorText } from "./plan-errors";

import { GuestPreview } from "./guest-preview";
import { PropertyDetailsEditor } from "./property-create-form";
import { configName, configurationsWithoutPhoto, roomGroups } from "./room-management-model";
import { FloorPicker, RoomEditor } from "./rooms-inventory";
import {
  EDITABLE_DETAIL_STEPS,
  FLOW_STEPS,
  firstOpenStep,
  nextFlowStep,
  previousFlowStep,
  stepPath,
  type EditableDetailStep,
  type FlowStep,
} from "./setup-status";
import { StaySetupChrome, StayStepDock, StayStepPage, savedPropertyAccess } from "./stay-setup-chrome";
import { VisitingHours } from "./visiting-hours";

/**
 * Listing a property once it exists (`PropertyCreateFlow` makes it): floors → room types and
 * rooms → visiting hours → check and publish, plus its name, questions, amenities and photos on
 * the same pages that first asked them.
 *
 * Every page saves as it goes, so leaving half-way loses nothing and the property card's
 * "Finish setup" lands on the first page still missing. Guests send enquiries and book visits;
 * there is no online booking or payment step (owner decision, 8 December 2026).
 */
type SavedStep = Exclude<FlowStep, "type">;
const SAVED_STEPS = FLOW_STEPS.filter((step): step is SavedStep => step !== "type");

function allRooms(property: StayProperty) {
  return (property.units ?? []).flatMap((unit) => unit.rooms ?? []);
}

function stepFrom(param: string | null, property: StayProperty): SavedStep | "done" {
  if (param === "done") return "done";
  if (param && (SAVED_STEPS as readonly string[]).includes(param)) return param as SavedStep;
  return firstOpenStep(property);
}

function isDetailStep(step: SavedStep | "done"): step is EditableDetailStep {
  return (EDITABLE_DETAIL_STEPS as readonly string[]).includes(step);
}

export function ListingSetup({ propertyId }: { propertyId: string }) {
  const t = useT();
  const query = useQuery({ queryKey: ["partner-stays", "properties"], queryFn: fetchPartnerStayProperties });
  const taxonomy = useQuery({ queryKey: ["partner-stays", "taxonomy"], queryFn: fetchStayTaxonomy });
  const property = query.data?.find((item) => item.id === propertyId);
  if (query.isPending) return <p className="p-6 text-text-secondary">{t("stays.setup.loading")}</p>;
  if (query.error) return (
    <div className="space-y-3 p-6">
      <Link href="/stays" className="inline-flex min-h-11 items-center text-sm font-semibold text-text-link">{t("stays.setup.backToProperties")}</Link>
      <p role="alert" className="text-danger-text">{friendlyErrorMessage(query.error)}</p>
      <Button onClick={() => void query.refetch()}>{t("common.retry")}</Button>
    </div>
  );
  if (!property) {
    return (
      <div className="space-y-3 p-6">
        <p>{t("stays.setup.notFound")}</p>
        <Link href="/stays" className="text-text-link underline">{t("stays.setup.backToProperties")}</Link>
      </div>
    );
  }
  const variant = stayPropertyTypes(taxonomy.data ?? []).find((type) => type.variant.id === property.variant)?.variant;
  return (
    <Setup
      property={property}
      variant={variant}
      // Editing amenities needs the category's list, or saving would drop the ticked ones.
      variantState={taxonomy.isPending ? "loading" : taxonomy.error ? friendlyErrorMessage(taxonomy.error) : "ready"}
      onRetryVariant={() => void taxonomy.refetch()}
    />
  );
}

function Setup({
  property,
  variant,
  variantState,
  onRetryVariant,
}: {
  property: StayProperty;
  variant: StayTaxonomyVariant | undefined;
  variantState: string;
  onRetryVariant: () => void;
}) {
  const t = useT();
  const router = useRouter();
  const search = useSearchParams();
  const step = stepFrom(search.get("step"), property);
  const go = (next: SavedStep | "done") => router.push(stepPath(property.id, next), { scroll: true });
  const exit = () => router.push("/stays");
  const previous = step === "done" ? null : previousFlowStep(step);
  // Its type is fixed once saved, so Back from the name page, and from the finished screen, is home.
  const onBack = () => (previous && previous !== "type" ? go(previous) : exit());
  const next = step === "done" ? null : nextFlowStep(step);
  const onNext = () => (next && next !== "type" ? go(next) : go("done"));

  return (
    <StaySetupChrome step={step === "done" ? null : step} onBack={onBack} access={savedPropertyAccess(property, go)}>
      {step !== "done" ? (
        <p className="mb-3 truncate px-1 text-sm font-semibold text-text-secondary">{property.title}</p>
      ) : null}
      {isDetailStep(step) ? (
        variantState === "ready" ? (
          <PropertyDetailsEditor key={step} property={property} variant={variant} step={step} onBack={onBack} onSaved={onNext} />
        ) : variantState === "loading" ? (
          <p className="p-2 text-text-secondary">{t("stays.setup.loading")}</p>
        ) : (
          <div className="space-y-3 p-2">
            <p role="alert" className="text-danger-text">{variantState}</p>
            <Button onClick={onRetryVariant}>{t("common.retry")}</Button>
          </div>
        )
      ) : null}
      {step === "floors" ? <FloorsStep property={property} onBack={onBack} onNext={onNext} /> : null}
      {step === "rooms" ? <RoomsStep property={property} onBack={onBack} onNext={onNext} /> : null}
      {step === "visits" ? <VisitsStep property={property} onBack={onBack} onNext={onNext} /> : null}
      {step === "review" ? <ReviewStep property={property} onBack={onBack} onEdit={go} onPublished={() => go("done")} /> : null}
      {step === "done" ? <Published property={property} /> : null}
    </StaySetupChrome>
  );
}

// --- floors -----------------------------------------------------------------------------------

function FloorsStep({ property, onBack, onNext }: { property: StayProperty; onBack: () => void; onNext: () => void }) {
  const t = useT();
  const qc = useQueryClient();
  const floors = property.managed_floors ?? [];
  // Each tap saves, so the floors are there when the host reaches rooms.
  const save = useMutation({
    mutationFn: (next: string[]) => setPartnerStayFloors(property.id, next),
    onSuccess: (updated) => {
      qc.setQueryData<StayProperty[]>(["partner-stays", "properties"], (all) => all?.map((p) => (p.id === updated.id ? updated : p)));
      void qc.invalidateQueries({ queryKey: ["partner-stays"] });
    },
  });
  return (
    <>
      <StayStepPage title={t("stays.setup.floors.title")}>
        <FloorPicker property={property} floors={floors} onChange={(next) => save.mutate(next)} busy={save.isPending} />
      </StayStepPage>
      <StayStepDock
        onBack={onBack}
        error={save.isError ? friendlyErrorMessage(save.error) : null}
        primary={{ label: t("stays.setup.continue"), onClick: onNext, disabled: !floors.length || save.isPending }}
      />
    </>
  );
}

// --- room types and rooms -----------------------------------------------------------------------

/** "101, 102, 103 +4": enough to recognise a room type at a glance. */
function roomList(unit: StayUnit): string {
  const numbers = [...(unit.rooms ?? [])].sort(byRoomNumber).map((room) => room.number);
  return numbers.slice(0, 6).join(", ") + (numbers.length > 6 ? ` +${numbers.length - 6}` : "");
}

function priceLine(unit: StayUnit, property: StayProperty, t: ReturnType<typeof useT>): string {
  return unitPrices(unit, property.price_period)
    .map((price) => `${formatMoney(price.amount_paise)} ${t(periodKey(price.period))}`)
    .join(" · ");
}

function UnitPhoto({ unit }: { unit: StayUnit }) {
  const photo = unit.looks?.[0]?.media?.[0]?.url ?? unit.media?.[0]?.url;
  return photo ? (
    <WholePhoto src={photo} alt="" className="size-16 shrink-0 rounded-control border border-line" />
  ) : (
    <span aria-hidden className="size-16 shrink-0 rounded-control border border-line bg-surface-sunken" />
  );
}

function RoomsStep({ property, onBack, onNext }: { property: StayProperty; onBack: () => void; onNext: () => void }) {
  const t = useT();
  const [addTo, setAddTo] = useState<{ rootId: string; unitId: string } | null>(null);
  const groups = roomGroups(property.units ?? []);
  const rooms = allRooms(property);
  const newTypeHref = `/stays/properties/${property.id}/rooms/new?from=setup`;

  return (
    <>
      <StayStepPage title={t("stays.setup.rooms.title")}>
        {groups.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-card border border-dashed border-line-strong px-4 py-8 text-center">
            <p className="text-sm text-text-secondary">{t("stays.setup.rooms.emptyHint")}</p>
            <Link href={newTypeHref} className={buttonStyles({})}>
              <Plus className="size-4" aria-hidden />
              {t("stays.setup.rooms.addType")}
            </Link>
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {groups.flatMap(({ root, configurations }) =>
              configurations.map((unit) => {
                const count = unit.rooms?.length ?? 0;
                return (
                  <li key={unit.id} className="flex flex-wrap items-center gap-3 py-3">
                    <UnitPhoto unit={unit} />
                    <div className="min-w-0 flex-1 basis-40">
                      <p className="font-semibold text-navy-900">
                        {unit.name}
                        {unit.room_type ? <span className="font-normal text-text-secondary"> · {configName(unit)}</span> : null}
                      </p>
                      <p className="text-sm text-navy-900">{priceLine(unit, property, t)}</p>
                      <p className="text-xs text-text-secondary">
                        {count ? `${t("stays.floors.roomCount", { count })} · ${roomList(unit)}` : t("stays.setup.rooms.noRooms")}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button size="sm" variant={count ? "outline" : "primary"} icon={<Plus className="size-4" />} onClick={() => setAddTo({ rootId: root.id, unitId: unit.id })}>
                        {t("stays.setup.rooms.addRooms")}
                      </Button>
                      <Link
                        aria-label={t("stays.setup.rooms.editType", { name: unit.name })}
                        href={`/stays/properties/${property.id}/rooms/new?edit=${unit.id}&from=setup`}
                        className={buttonStyles({ size: "sm", variant: "ghost" })}
                      >
                        <Pencil className="size-4" aria-hidden />
                      </Link>
                    </div>
                  </li>
                );
              }),
            )}
          </ul>
        )}
        {groups.length > 0 ? (
          <Link href={newTypeHref} className="inline-flex min-h-11 items-center gap-1.5 self-start text-sm font-semibold text-text-link">
            <Plus className="size-4" aria-hidden />
            {t("stays.setup.rooms.addType")}
          </Link>
        ) : null}
      </StayStepPage>
      <StayStepDock onBack={onBack} primary={{ label: t("stays.setup.continue"), onClick: onNext, disabled: !rooms.length }} />
      {addTo ? <RoomEditor property={property} rootId={addTo.rootId} initialUnitId={addTo.unitId} onClose={() => setAddTo(null)} /> : null}
    </>
  );
}

// --- visiting hours -----------------------------------------------------------------------------

function VisitsStep({ property, onBack, onNext }: { property: StayProperty; onBack: () => void; onNext: () => void }) {
  const t = useT();
  return (
    <StayStepPage title={t("stays.setup.step.visits")} description={t("stays.visitingHours.intro")}>
      <VisitingHours
        property={property}
        embedded
        onSaved={onNext}
        renderActions={({ save, saving, error }) => (
          <>
            <Button variant="ghost" className="self-start" onClick={onNext}>
              {t("stays.setup.skip")}
            </Button>
            <StayStepDock
              onBack={onBack}
              error={error}
              primary={{
                label: t("stays.setup.saveContinue"),
                onClick: save,
                loading: saving,
                loadingLabel: t("stays.visitingHours.saving"),
              }}
            />
          </>
        )}
      />
    </StayStepPage>
  );
}

// --- check and publish --------------------------------------------------------------------------

/** "Mon–Sat" style count of open days, or off. */
function visitsSummary(property: StayProperty, t: ReturnType<typeof useT>): string {
  if (property.visits_enabled === false) return t("stays.setup.review.visitsOff");
  const days = new Set((property.visit_slots ?? []).map((slot) => slot.weekday)).size;
  return days ? t("stays.setup.review.visitDays", { count: days }) : t("stays.setup.review.visitsOff");
}

function ReviewStep({
  property,
  onBack,
  onEdit,
  onPublished,
}: {
  property: StayProperty;
  onBack: () => void;
  onEdit: (step: SavedStep) => void;
  onPublished: () => void;
}) {
  const t = useT();
  const qc = useQueryClient();
  const router = useRouter();
  const [confirmed, setConfirmed] = useState(false);
  const [consent, setConsent] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const units = property.units ?? [];
  const rooms = allRooms(property);
  const photos = (property.media?.length ?? 0) + units.reduce((n, unit) => n + (unit.media?.length ?? 0), 0);
  const status = stayListingStatus(property, t);
  const archived = property.listing_status === "ARCHIVED";
  const canPublish = !archived && (property.moderation_status === "DRAFT" || property.moderation_status === "REJECTED");
  // Asked once, at the owner's first publish; every later property already carries the answer.
  const askConsent = canPublish && !property.contact_consent_at;
  const publish = useMutation({
    mutationFn: async () => {
      if (askConsent) {
        await partnerStayPropertyAction(property.id, "share-contact");
      }
      return partnerStayPropertyAction(property.id, "publish");
    },
    onSuccess: (updated) => {
      qc.setQueryData<StayProperty[]>(["partner-stays", "properties"], (all) => all?.map((p) => (p.id === updated.id ? updated : p)));
      void qc.invalidateQueries({ queryKey: ["partner-stays"] });
      onPublished();
    },
  });
  const shown = units.find((unit) => unit.id === preview);
  const unphotographed = configurationsWithoutPhoto(units);

  const rows: { label: string; value: string; step: SavedStep }[] = [
    { label: t("stays.setup.step.name"), value: [property.title, property.location_text].filter(Boolean).join(" · "), step: "name" },
    { label: t("stays.setup.review.photos"), value: t("stays.setup.review.photoCount", { count: photos }), step: "photos" },
    { label: t("stays.setup.step.floors"), value: (property.managed_floors ?? []).join(", "), step: "floors" },
    {
      label: t("stays.setup.step.rooms"),
      value: `${t("stays.setup.review.typeCount", { count: units.length })} · ${t("stays.floors.roomCount", { count: rooms.length })}`,
      step: "rooms",
    },
    { label: t("stays.setup.step.visits"), value: visitsSummary(property, t), step: "visits" },
  ];

  return (
    <>
      <StayStepPage title={t("stays.setup.review.title")} aside={<Badge tone={status.tone}>{status.label}</Badge>}>
        {property.moderation_status === "REJECTED" && property.moderation_reason ? (
          <p className="rounded-control border border-danger-line bg-danger-surface p-3 text-sm text-danger-text">{property.moderation_reason}</p>
        ) : null}
        <ul className="divide-y divide-line">
          {rows.map((row) => (
            <li key={row.label} className="flex items-center gap-3 py-3">
              <CheckCircle2 className="size-5 shrink-0 text-success-text" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-navy-900">{row.label}</p>
                <p className="truncate text-sm text-text-secondary">{row.value || "—"}</p>
              </div>
              <Button size="sm" variant="ghost" onClick={() => onEdit(row.step)}>{t("stays.setup.review.edit")}</Button>
            </li>
          ))}
        </ul>

        <div className="flex flex-col gap-1 border-t border-line pt-5">
          <h2 className="text-sm font-semibold text-navy-900">{t("stays.setup.review.guestsSee")}</h2>
          <ul className="divide-y divide-line">
            {units.map((unit) => (
              <li key={unit.id} className="flex items-center gap-3 py-3">
                <UnitPhoto unit={unit} />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-navy-900">{unit.room_type ? `${unit.name} · ${configName(unit)}` : unit.name}</p>
                  <p className="text-sm text-navy-900">{priceLine(unit, property, t)}</p>
                </div>
                <Button size="sm" variant="ghost" icon={<Eye className="size-4" />} onClick={() => setPreview(unit.id)}>
                  <span className="sr-only sm:not-sr-only">{t("stays.setup.preview")}</span>
                </Button>
              </li>
            ))}
          </ul>
        </div>

        {unphotographed.length ? (
          <p role="alert" className="rounded-control border border-danger-line bg-danger-surface p-3 text-sm text-danger-text">
            {t("stays.setup.review.needPhoto", { names: unphotographed.join(", ") })}
          </p>
        ) : null}
        {canPublish ? (
          <label className="flex items-start gap-3 rounded-card border border-line bg-surface p-4 text-sm">
            <input type="checkbox" className="mt-0.5 size-5 accent-current" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
            <span>{t("stays.setup.review.confirm")}</span>
          </label>
        ) : null}
        {askConsent ? (
          <label className="flex items-start gap-3 rounded-card border border-line bg-surface p-4 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-5 accent-current"
              checked={consent}
              onChange={(event) => setConsent(event.target.checked)}
            />
            <span>
              <span className="font-semibold">{t("stays.consent.label")}</span>
              <span className="block text-xs text-text-secondary">{t("stays.consent.setupHelp")}</span>
            </span>
          </label>
        ) : null}
        {canPublish && reviewOnPublish(property) ? (
          <p className="flex items-start gap-2 text-sm text-text-secondary">
            <Clock3 className="mt-0.5 size-4 shrink-0" aria-hidden />
            {t("stays.setup.review.firstCheck")}
          </p>
        ) : null}
      </StayStepPage>

      <StayStepDock
        onBack={onBack}
        error={
          publish.isError
            ? (planErrorText(publish.error, t) ?? friendlyErrorMessage(publish.error))
            : null
        }
        primary={
          canPublish
            ? {
                label: t("stays.setup.review.publish"),
                onClick: () => publish.mutate(),
                disabled: !confirmed || (askConsent && !consent) || !rooms.length || unphotographed.length > 0,
                loading: publish.isPending,
                loadingLabel: t("stays.setup.review.publishing"),
              }
            : { label: t("stays.setup.done.home"), onClick: () => router.push("/stays") }
        }
      />

      <Dialog open={!!shown} onOpenChange={(open) => !open && setPreview(null)} title={t("stays.setup.preview")} className="max-w-lg">
        {shown ? (
          <div className="space-y-4">
            {units.length > 1 ? (
              <ChoiceChips
                name="preview-room-type"
                label={t("stays.setup.step.rooms")}
                options={units.map((unit) => ({ value: unit.id, label: unit.name }))}
                value={shown.id}
                onChange={setPreview}
              />
            ) : null}
            <GuestPreview property={property} unit={shown} />
          </div>
        ) : null}
      </Dialog>
    </>
  );
}

// --- published ------------------------------------------------------------------------------------

/** Where a publish landed, and the way home: never the same form again. */
function Published({ property }: { property: StayProperty }) {
  const t = useT();
  const pending = property.moderation_status === "PENDING";
  return (
    <Card className="flex flex-col items-center gap-4 px-6 py-10 text-center">
      <span className={`grid size-16 place-items-center rounded-full ${pending ? "bg-warning-surface text-warning-text" : "bg-success-surface text-success-text"}`}>
        {pending ? <Clock3 className="size-8" aria-hidden /> : <CheckCircle2 className="size-8" aria-hidden />}
      </span>
      <div className="space-y-1">
        <h1 className="text-xl font-bold text-navy-900">
          {pending ? t("stays.setup.done.pendingTitle") : t("stays.setup.done.liveTitle", { name: property.title })}
        </h1>
        <p className="text-sm text-text-secondary">{pending ? t("stays.setup.done.pendingBody") : t("stays.setup.done.liveBody")}</p>
      </div>
      <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
        <Link href="/stays" className={buttonStyles({ block: true })}>{t("stays.setup.done.home")}</Link>
        <Link href={`/stays/properties/${property.id}/rooms`} className={buttonStyles({ variant: "outline", block: true })}>
          {t("stays.setup.done.rooms")}
        </Link>
      </div>
    </Card>
  );
}
