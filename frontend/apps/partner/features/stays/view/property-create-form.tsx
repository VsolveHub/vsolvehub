"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { friendlyErrorMessage } from "@vsolve/query";
import { Button, ChoiceChips, Field, Input, Skeleton, Textarea, WholePhoto, useT } from "@vsolve/ui";
import { Camera, X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";

import {
  addPartnerStayPropertyMedia,
  createPartnerStayProperty,
  deletePartnerStayPropertyMedia,
  fetchPartnerDefaultLocation,
  fetchPartnerStayProperties,
  fetchStayTaxonomy,
  propertyCustomAmenities,
  stayPropertyTypes,
  updatePartnerStayProperty,
  uploadPartnerStayPhoto,
  type PatchedUpdatePropertyRequest,
  type StayProperty,
  type StayPropertyType,
  type StayTaxonomyVariant,
} from "@/features/stays/queries";
import { FindOnMap } from "@/features/location/view/find-on-map";

import { AmenityChecklist } from "./amenity-checklist";
import { SchemaQuestions } from "./schema-questions";
import { SidewaysHint } from "./sideways-hint";
import {
  DETAIL_STEPS,
  stepPath,
  type DetailStep,
  type EditableDetailStep,
  type FlowStep,
} from "./setup-status";
import {
  AcceptedStaysQuestion,
  HouseRulesQuestions,
  acceptedStaysFrom,
  defaultAcceptedStays,
  houseRulesFrom,
  missingHouseRule,
  type HouseRules,
  type StayLengthKey,
} from "./house-rules";
import { amenitiesFrom, answersFrom, collectSchemaAnswers, schemaPropertyMap, splitBySize } from "./stay-form-helpers";
import { StaySetupChrome, StayStepDock, StayStepPage } from "./stay-setup-chrome";

/**
 * Steps 1–5 of listing a property, one topic per page: its type, name and area, the
 * category's questions, what's there, and photos.
 *
 * Before the property exists the answers live on this page and are sent together when the host
 * taps "Save & continue" on the photos page; floors, rooms, visiting hours and publishing come
 * next, on the property itself (`ListingSetup`). Once it exists, pages 2–5 open again from there
 * with the saved answers and each one saves what it shows. Its type is fixed by then.
 *
 * Minimum stay, house rules and an availability window are optional and live under "Edit
 * details" on the property card. The cancellation policy is the platform's, so it is not asked.
 */

const MAX_PHOTOS = 8;

type Pin = { latitude: string; longitude: string };

export type PropertyDraft = {
  variantId: string;
  title: string;
  location: string;
  pin: Pin | null;
  answers: Record<string, string>;
  tenantPreference: string;
  houseRules: HouseRules;
  /** The stays the host takes; null until they change the ones their type suggests. */
  acceptedStays: StayLengthKey[] | null;
  amenities: Record<string, boolean>;
  customAmenities: string[];
  description: string;
};

type PhotoDraft = {
  localId: string;
  previewUrl: string;
  remoteUrl?: string;
  uploading: boolean;
  error?: string;
};

type Translate = ReturnType<typeof useT>;

const TENANT_OPTIONS = [
  ["ANY", "stays.property.tenant.any"],
  ["BACHELOR_MALE", "stays.property.tenant.bachelorMale"],
  ["BACHELOR_FEMALE", "stays.property.tenant.bachelorFemale"],
  ["FAMILY", "stays.property.tenant.family"],
  ["WORKING_PROFESSIONAL", "stays.property.tenant.workingProfessional"],
] as const;

const STEP_TITLE: Record<DetailStep, string> = {
  type: "stays.setup.type.title",
  name: "stays.setup.name.title",
  about: "stays.setup.about.title",
  amenities: "stays.setup.amenities.title",
  photos: "stays.setup.photos.title",
};

function newLocalId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function emptyDraft(location: string): PropertyDraft {
  return {
    variantId: "",
    title: "",
    location,
    pin: null,
    answers: {},
    tenantPreference: "ANY",
    houseRules: {},
    acceptedStays: null,
    amenities: {},
    customAmenities: [],
    description: "",
  };
}

/** A saved property's answers, ready to edit on the same pages that first asked them. */
export function draftFrom(property: StayProperty, variant: StayTaxonomyVariant | undefined): PropertyDraft {
  const fields =
    property.structured_fields && typeof property.structured_fields === "object"
      ? (property.structured_fields as Record<string, unknown>)
      : {};
  return {
    variantId: property.variant,
    title: property.title,
    location: property.location_text ?? "",
    pin: property.latitude && property.longitude ? { latitude: property.latitude, longitude: property.longitude } : null,
    answers: answersFrom(fields),
    tenantPreference: typeof fields.tenant_preference === "string" ? fields.tenant_preference : "ANY",
    houseRules: houseRulesFrom(fields),
    acceptedStays: acceptedStaysFrom(fields),
    amenities: amenitiesFrom(fields, variant?.amenity_options),
    customAmenities: propertyCustomAmenities(property),
    description: property.description ?? "",
  };
}

/** PG and hostel categories ask gender themselves, so they do not get "Who can stay here?". */
function asksGender(variant: StayTaxonomyVariant | undefined): boolean {
  return "gender" in schemaPropertyMap(variant?.property_schema);
}

/** The stays the host takes: their own choice, or what their type suggests until they pick. */
function acceptedStays(draft: PropertyDraft, variant: StayTaxonomyVariant | undefined): StayLengthKey[] {
  return draft.acceptedStays ?? defaultAcceptedStays(variant?.price_period);
}

/** Everything the property stores in `structured_fields`, which the server replaces whole. */
function structuredFields(
  draft: PropertyDraft,
  variant: StayTaxonomyVariant | undefined,
  t: Translate,
): { values: Record<string, unknown> } | { missing: string } {
  const collected = collectSchemaAnswers(variant?.property_schema, draft.answers, t);
  if ("missing" in collected) return collected;
  const tenant = !asksGender(variant) && draft.tenantPreference && draft.tenantPreference !== "ANY"
    ? { tenant_preference: draft.tenantPreference }
    : {};
  return {
    values: {
      ...collected.values,
      ...draft.amenities,
      ...tenant,
      ...draft.houseRules,
      accepted_stays: acceptedStays(draft, variant),
    },
  };
}

/** What stops a page from moving on, or null. */
function stepProblem(
  step: DetailStep,
  draft: PropertyDraft,
  variant: StayTaxonomyVariant | undefined,
  t: Translate,
): string | null {
  if (step === "type") return draft.variantId && variant ? null : t("stays.property.typeMissing");
  if (step === "name") {
    if (!draft.title.trim()) return t("stays.property.nameMissing");
    if (!draft.location.trim()) return t("stays.property.locationMissing");
    return null;
  }
  if (step === "about") {
    const collected = collectSchemaAnswers(variant?.property_schema, draft.answers, t);
    if ("missing" in collected) return t("stays.property.chooseMissing", { field: collected.missing });
    if (acceptedStays(draft, variant).length === 0) return t("stays.property.stays.missing");
    const rule = missingHouseRule(draft.houseRules, t);
    return rule ? t("stays.property.rules.missing", { field: rule }) : null;
  }
  return null;
}

/** The furthest page the answers so far allow: every page before it is complete. */
function furthestReachable(draft: PropertyDraft, variant: StayTaxonomyVariant | undefined, t: Translate): DetailStep {
  for (const step of DETAIL_STEPS) {
    if (stepProblem(step, draft, variant, t)) return step;
  }
  return "photos";
}

function readStepFromUrl(): DetailStep {
  const value = new URLSearchParams(window.location.search).get("step");
  return (DETAIL_STEPS as readonly string[]).includes(value ?? "") ? (value as DetailStep) : "type";
}

function scrollToTop() {
  (document.scrollingElement ?? document.documentElement).scrollTop = 0;
}

// --- the pages ----------------------------------------------------------------------------------

type Patch = (patch: Partial<PropertyDraft>) => void;

function TypePage({
  propertyTypes,
  value,
  onChange,
}: {
  propertyTypes: readonly StayPropertyType[];
  value: string;
  onChange: (variantId: string) => void;
}) {
  const t = useT();
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="sr-only">{t("stays.property.typeLabel")}</legend>
      {propertyTypes.map((type) => (
        <label
          key={type.variant.id}
          className="flex min-h-12 cursor-pointer items-center gap-3 rounded-control border border-line bg-surface px-3.5 py-2.5 text-[0.9375rem] text-text hover:border-selected has-checked:border-selected has-checked:bg-selected-surface has-checked:font-semibold has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus-ring"
        >
          <input
            type="radio"
            name="stay-property-type"
            value={type.variant.id}
            checked={value === type.variant.id}
            onChange={() => onChange(type.variant.id)}
            className="size-5 shrink-0 accent-[var(--color-action)]"
          />
          <span className="min-w-0 break-words">{type.label}</span>
        </label>
      ))}
    </fieldset>
  );
}

function NamePage({ draft, patch }: { draft: PropertyDraft; patch: Patch }) {
  const t = useT();
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Field label={t("stays.property.nameLabel")} required>
        <Input
          value={draft.title}
          maxLength={180}
          onChange={(e) => patch({ title: e.target.value })}
          placeholder={t("stays.property.namePlaceholder")}
        />
      </Field>
      <Field label={t("stays.property.locationLabel")} required>
        <Input
          value={draft.location}
          maxLength={180}
          onChange={(e) => patch({ location: e.target.value })}
          placeholder={t("stays.property.locationPlaceholder")}
        />
      </Field>
      <div className="flex min-w-0 flex-col items-start gap-2">
        <FindOnMap
          title={t("stays.property.findOnMap")}
          pin={draft.pin}
          onPicked={(picked) => {
            // This field is "area, city" by definition, so the pin replaces it.
            const areaAndCity = [picked.locality, picked.city].filter(Boolean).join(", ");
            patch({
              pin: { latitude: picked.latitude, longitude: picked.longitude },
              ...(areaAndCity ? { location: areaAndCity } : {}),
            });
          }}
        />
        <p className="text-xs text-text-secondary">{t("stays.property.mapPrivacy")}</p>
      </div>
    </div>
  );
}

function AboutPage({
  draft,
  patch,
  variant,
}: {
  draft: PropertyDraft;
  patch: Patch;
  variant: StayTaxonomyVariant | undefined;
}) {
  const t = useT();
  return (
    <div className="flex min-w-0 flex-col gap-7">
      <SchemaQuestions
        columns={1}
        idPrefix="stay-field"
        schema={variant?.property_schema}
        answers={draft.answers}
        onChange={(answers) => patch({ answers })}
      />
      {!asksGender(variant) ? (
        <Field label={t("stays.property.tenantLabel")} showOptional>
          <ChoiceChips
            name="stay-tenant"
            appearance="pill"
            label={t("stays.property.tenantLabel")}
            options={TENANT_OPTIONS.map(([value, key]) => ({ value, label: t(key) }))}
            value={draft.tenantPreference}
            onChange={(tenantPreference) => patch({ tenantPreference })}
          />
        </Field>
      ) : null}
      <AcceptedStaysQuestion
        value={acceptedStays(draft, variant)}
        onChange={(next) => patch({ acceptedStays: next })}
      />
      <HouseRulesQuestions value={draft.houseRules} onChange={(houseRules) => patch({ houseRules })} />
    </div>
  );
}

function AmenitiesPage({
  draft,
  patch,
  variant,
}: {
  draft: PropertyDraft;
  patch: Patch;
  variant: StayTaxonomyVariant | undefined;
}) {
  return (
    <AmenityChecklist
      idPrefix="stay-amenity"
      options={variant?.amenity_options}
      value={draft.amenities}
      onChange={(amenities) => patch({ amenities })}
      custom={draft.customAmenities}
      onCustomChange={(customAmenities) => patch({ customAmenities })}
    />
  );
}

type PhotoTile = { key: string; url: string; uploading?: boolean; failed?: boolean };

/** Building photos as a grid: the first is the cover, each can be removed, one tile adds more. */
function PhotoGrid({
  tiles,
  onAdd,
  onRemove,
  removing,
}: {
  tiles: readonly PhotoTile[];
  onAdd: (files: FileList | null) => void;
  onRemove: (key: string) => void;
  removing?: string | null;
}) {
  const t = useT();
  const inputRef = useRef<HTMLInputElement>(null);
  const limitsId = useId();
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="sr-only">{t("stays.property.photosLabel")}</legend>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-label={t("stays.property.photosLabel")}
        aria-describedby={limitsId}
        onChange={(event) => {
          onAdd(event.target.files);
          event.target.value = "";
        }}
      />
      <ul className="grid grid-cols-2 gap-3 min-[400px]:grid-cols-3 sm:grid-cols-4">
        {tiles.map((tile, index) => (
          <li
            key={tile.key}
            className="relative aspect-square overflow-hidden rounded-card border border-line bg-surface-sunken"
          >
            <WholePhoto src={tile.url} alt="" className="size-full" />
            {index === 0 ? (
              <span className="absolute left-1.5 top-1.5 rounded-control bg-navy-900 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                {t("stays.property.cover")}
              </span>
            ) : null}
            {tile.uploading ? (
              <span className="absolute inset-x-0 bottom-0 bg-navy-900/80 px-2 py-1 text-center text-[11px] font-medium text-white">
                {t("stays.photos.uploading")}
              </span>
            ) : null}
            {tile.failed ? (
              <span className="absolute inset-x-0 bottom-0 bg-danger-text px-2 py-1 text-center text-[11px] font-medium text-white">
                {t("stays.property.failed")}
              </span>
            ) : null}
            <button
              type="button"
              className="absolute right-0 top-0 inline-flex size-11 items-center justify-center rounded-full bg-white/95 text-navy-900 shadow-xs disabled:opacity-60"
              disabled={removing === tile.key}
              onClick={() => onRemove(tile.key)}
              aria-label={t("stays.photos.remove")}
            >
              <X className="size-3.5" />
            </button>
          </li>
        ))}
        {tiles.length < MAX_PHOTOS ? (
          <li>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              aria-describedby={limitsId}
              className="flex aspect-square w-full flex-col items-center justify-center gap-2 rounded-card border-2 border-dashed border-line-strong bg-surface-sunken p-3 text-text-secondary transition-colors hover:border-action hover:bg-surface hover:text-navy-900"
            >
              <Camera className="size-6 shrink-0" aria-hidden />
              <span className="text-sm font-semibold">{t("stays.photos.add")}</span>
            </button>
          </li>
        ) : null}
      </ul>
      <SidewaysHint urls={tiles.map((tile) => tile.url)} />
      <p className="text-sm text-text-secondary">{t("stays.property.photosHint")}</p>
      <p id={limitsId} className="text-xs text-text-muted">
        {t("stays.property.photosDescription", { n: MAX_PHOTOS })}
      </p>
    </fieldset>
  );
}

function DescriptionField({ draft, patch }: { draft: PropertyDraft; patch: Patch }) {
  const t = useT();
  return (
    <Field label={t("stays.property.descriptionLabel")} showOptional>
      <Textarea
        rows={3}
        value={draft.description}
        onChange={(e) => patch({ description: e.target.value })}
        placeholder={t("stays.property.descriptionPlaceholder")}
      />
    </Field>
  );
}

// --- before the property exists --------------------------------------------------------------------

/** `/stays/new`: loads what the pages need, then hands over to `PropertyCreateFlow`. */
export function NewPropertyFlow() {
  const [defaultLocation, setDefaultLocation] = useState("");
  const taxonomy = useQuery({ queryKey: ["partner-stays", "taxonomy"], queryFn: fetchStayTaxonomy });
  const properties = useQuery({ queryKey: ["partner-stays", "properties"], queryFn: fetchPartnerStayProperties });
  const propertyTypes = useMemo(() => stayPropertyTypes(taxonomy.data ?? []), [taxonomy.data]);

  useEffect(() => {
    let cancelled = false;
    void fetchPartnerDefaultLocation().then((location) => {
      if (!cancelled) setDefaultLocation(location);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <PropertyCreateFlow
      propertyTypes={propertyTypes}
      typesState={taxonomy.isPending ? "loading" : taxonomy.error ? friendlyErrorMessage(taxonomy.error) : "ready"}
      onRetryTypes={() => void taxonomy.refetch()}
      defaultLocation={defaultLocation}
      // `/stays` sends a host with no properties straight back here, so they leave for Home.
      exitHref={(properties.data?.length ?? 0) > 0 ? "/stays" : "/home"}
    />
  );
}

export function PropertyCreateFlow({
  propertyTypes,
  typesState = "ready",
  onRetryTypes,
  defaultLocation,
  exitHref,
}: {
  propertyTypes: readonly StayPropertyType[];
  /** "ready", "loading", or the message to show when the types could not be read. */
  typesState?: string;
  onRetryTypes?: () => void;
  defaultLocation: string;
  exitHref: string;
}) {
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const qc = useQueryClient();
  const formId = useId();
  const [requested, setRequested] = useState<DetailStep>("type");
  // The furthest page opened so far: the step list ticks only pages the host has been through.
  const [furthest, setFurthest] = useState(0);
  const [draft, setDraft] = useState<PropertyDraft>(() => emptyDraft(defaultLocation));
  const [photos, setPhotos] = useState<PhotoDraft[]>([]);
  const [error, setError] = useState<string | null>(null);

  const variant = propertyTypes.find((type) => type.variant.id === draft.variantId)?.variant;
  // A page whose earlier pages are not finished (a reload, or forward in the browser) shows the
  // first unfinished one instead.
  const limit = furthestReachable(draft, variant, t);
  const step = DETAIL_STEPS.indexOf(requested) <= DETAIL_STEPS.indexOf(limit) ? requested : limit;
  const patch: Patch = (next) => {
    setError(null);
    setDraft((current) => ({ ...current, ...next }));
  };

  useEffect(() => {
    setDraft((current) => (current.location.trim() ? current : { ...current, location: defaultLocation }));
  }, [defaultLocation]);

  useEffect(() => {
    // Answers live only on this page until they are saved, so a reload starts at the type.
    if (new URLSearchParams(window.location.search).has("step")) window.history.replaceState(null, "", pathname);
    const onPop = () => {
      setError(null);
      setRequested(readStepFromUrl());
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [pathname]);

  useEffect(() => {
    return () => photos.forEach((photo) => URL.revokeObjectURL(photo.previewUrl));
    // Revoke only on unmount; each removal revokes its own preview.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Each page is its own entry in the browser's history, so the phone's back gesture steps back. */
  function goTo(next: DetailStep) {
    setError(null);
    setRequested(next);
    setFurthest((current) => Math.max(current, DETAIL_STEPS.indexOf(next)));
    window.history.pushState(null, "", `${pathname}?step=${next}`);
    scrollToTop();
  }

  const create = useMutation({
    mutationFn: createPartnerStayProperty,
    onSuccess: (created) => {
      photos.forEach((photo) => URL.revokeObjectURL(photo.previewUrl));
      setPhotos([]);
      qc.setQueryData<StayProperty[]>(["partner-stays", "properties"], (current) => [
        created,
        ...(current ?? []).filter((p) => p.id !== created.id),
      ]);
      void qc.invalidateQueries({ queryKey: ["partner-stays"] });
      router.push(stepPath(created.id, "floors"));
    },
    onError: (err: unknown) => setError(friendlyErrorMessage(err)),
  });

  function patchPhoto(localId: string, next: Partial<PhotoDraft>) {
    setPhotos((current) => current.map((photo) => (photo.localId === localId ? { ...photo, ...next } : photo)));
  }

  async function addPhotos(fileList: FileList | null) {
    if (!fileList?.length) return;
    const remaining = MAX_PHOTOS - photos.length;
    if (remaining <= 0) return setError(t("stays.property.maxPhotos", { n: MAX_PHOTOS }));
    const { ok, tooLarge } = splitBySize(Array.from(fileList), t);
    const chosen = ok.slice(0, remaining);
    if (chosen.length === 0) return setError(tooLarge);
    const drafts: PhotoDraft[] = chosen.map((file) => ({
      localId: newLocalId(),
      previewUrl: URL.createObjectURL(file),
      uploading: true,
    }));
    setPhotos((current) => [...current, ...drafts]);
    setError(tooLarge);
    await Promise.all(
      drafts.map(async (draftPhoto, index) => {
        const file = chosen[index];
        if (!file) return;
        try {
          const uploaded = await uploadPartnerStayPhoto(file);
          patchPhoto(draftPhoto.localId, { remoteUrl: uploaded.url, uploading: false });
        } catch (err) {
          patchPhoto(draftPhoto.localId, {
            uploading: false,
            error: friendlyErrorMessage(err, t("stays.property.uploadFailed")),
          });
        }
      }),
    );
  }

  function removePhoto(localId: string) {
    setPhotos((current) => {
      const match = current.find((photo) => photo.localId === localId);
      if (match) URL.revokeObjectURL(match.previewUrl);
      return current.filter((photo) => photo.localId !== localId);
    });
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const problem = stepProblem(step, draft, variant, t);
    if (problem) return setError(problem);
    if (step !== "photos") return goTo(DETAIL_STEPS[DETAIL_STEPS.indexOf(step) + 1]!);
    if (photos.some((photo) => photo.uploading)) return setError(t("stays.property.waitForUpload"));
    if (photos.some((photo) => photo.error)) return setError(t("stays.property.removeFailed"));
    const fields = structuredFields(draft, variant, t);
    if ("missing" in fields) return setError(t("stays.property.chooseMissing", { field: fields.missing }));
    setError(null);
    create.mutate({
      variant_id: draft.variantId,
      title: draft.title.trim(),
      description: draft.description.trim(),
      location_text: draft.location.trim(),
      structured_fields: fields.values,
      image_urls: photos.map((photo) => photo.remoteUrl).filter((url): url is string => Boolean(url)),
      custom_amenities: draft.customAmenities,
      pin: draft.pin,
    });
  }

  function onBack() {
    if (step === "type") return router.push(exitHref);
    goTo(DETAIL_STEPS[DETAIL_STEPS.indexOf(step) - 1]!);
  }

  const uploading = photos.some((photo) => photo.uploading);
  const access = (flowStep: FlowStep) => {
    const index = (DETAIL_STEPS as readonly string[]).indexOf(flowStep);
    // Floors onwards belong to the saved property, so they open only after "Save & continue".
    if (index < 0) return { done: false };
    const detail = flowStep as DetailStep;
    return {
      done: index < furthest && !stepProblem(detail, draft, variant, t),
      open: index <= DETAIL_STEPS.indexOf(limit) ? () => goTo(detail) : undefined,
    };
  };

  return (
    <StaySetupChrome step={step} onBack={onBack} access={access}>
      <form id={formId} noValidate onSubmit={onSubmit} className="min-w-0">
        <StayStepPage title={t(STEP_TITLE[step])}>
          {step === "type" ? (
            typesState === "loading" ? (
              <div role="status" aria-label={t("common.loading")} className="flex flex-col gap-2">
                <Skeleton className="h-12 w-full rounded-control" />
                <Skeleton className="h-12 w-full rounded-control" />
                <Skeleton className="h-12 w-full rounded-control" />
              </div>
            ) : typesState !== "ready" ? (
              <div className="flex flex-col items-start gap-3">
                <p role="alert" className="text-sm text-danger-text">{typesState}</p>
                {onRetryTypes ? <Button variant="outline" onClick={onRetryTypes}>{t("common.retry")}</Button> : null}
              </div>
            ) : (
              <TypePage
                propertyTypes={propertyTypes}
                value={draft.variantId}
                // A different type asks different questions, so its answers start again.
                onChange={(variantId) => patch({ variantId, answers: {}, amenities: {} })}
              />
            )
          ) : null}
          {step === "name" ? <NamePage draft={draft} patch={patch} /> : null}
          {step === "about" ? <AboutPage draft={draft} patch={patch} variant={variant} /> : null}
          {step === "amenities" ? <AmenitiesPage draft={draft} patch={patch} variant={variant} /> : null}
          {step === "photos" ? (
            <>
              <PhotoGrid
                tiles={photos.map((photo) => ({
                  key: photo.localId,
                  url: photo.previewUrl,
                  uploading: photo.uploading,
                  failed: Boolean(photo.error),
                }))}
                onAdd={(files) => void addPhotos(files)}
                onRemove={removePhoto}
              />
              <DescriptionField draft={draft} patch={patch} />
            </>
          ) : null}
        </StayStepPage>
      </form>
      <StayStepDock
        onBack={onBack}
        error={error}
        primary={{
          label: step === "photos" ? t("stays.setup.saveContinue") : t("stays.setup.continue"),
          form: formId,
          disabled: (step === "type" && !draft.variantId) || uploading,
          loading: create.isPending,
          loadingLabel: t("stays.visitingHours.saving"),
        }}
      />
    </StaySetupChrome>
  );
}

// --- after the property exists ------------------------------------------------------------------

/** A saved property's photos: adding or removing one saves at once. */
function SavedPhotos({ property, onBusyChange }: { property: StayProperty; onBusyChange: (busy: boolean) => void }) {
  const t = useT();
  const qc = useQueryClient();
  const [pending, setPending] = useState<PhotoDraft[]>([]);
  const [error, setError] = useState<string | null>(null);
  const media = [...(property.media ?? [])]
    .filter((item) => Boolean(item.url))
    .sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0));

  const remove = useMutation({
    mutationFn: (mediaId: string) => deletePartnerStayPropertyMedia(property.id, mediaId),
    onSuccess: () => {
      setError(null);
      void qc.invalidateQueries({ queryKey: ["partner-stays"] });
    },
    onError: (err: unknown) => setError(friendlyErrorMessage(err)),
  });

  async function add(fileList: FileList | null) {
    if (!fileList?.length) return;
    const remaining = MAX_PHOTOS - media.length - pending.length;
    if (remaining <= 0) return setError(t("stays.property.maxPhotos", { n: MAX_PHOTOS }));
    const { ok, tooLarge } = splitBySize(Array.from(fileList), t);
    const chosen = ok.slice(0, remaining);
    setError(tooLarge);
    if (chosen.length === 0) return;
    const drafts: PhotoDraft[] = chosen.map((file) => ({
      localId: newLocalId(),
      previewUrl: URL.createObjectURL(file),
      uploading: true,
    }));
    setPending((current) => [...current, ...drafts]);
    onBusyChange(true);
    let order = media.length;
    const saved: string[] = [];
    for (const [index, draftPhoto] of drafts.entries()) {
      const file = chosen[index];
      if (!file) continue;
      try {
        const uploaded = await uploadPartnerStayPhoto(file);
        await addPartnerStayPropertyMedia(property.id, { url: uploaded.url, display_order: order });
        order += 1;
        saved.push(draftPhoto.localId);
      } catch (err) {
        setPending((current) =>
          current.map((photo) =>
            photo.localId === draftPhoto.localId
              ? { ...photo, uploading: false, error: friendlyErrorMessage(err, t("stays.property.uploadFailed")) }
              : photo,
          ),
        );
      }
    }
    // Keep the previews until the saved photos are back from the server, so nothing blinks.
    await qc.invalidateQueries({ queryKey: ["partner-stays"] });
    setPending((current) =>
      current.filter((photo) => {
        if (!saved.includes(photo.localId)) return true;
        URL.revokeObjectURL(photo.previewUrl);
        return false;
      }),
    );
    onBusyChange(false);
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <PhotoGrid
        tiles={[
          ...media.map((item) => ({ key: item.id, url: item.url })),
          ...pending.map((photo) => ({
            key: photo.localId,
            url: photo.previewUrl,
            uploading: photo.uploading,
            failed: Boolean(photo.error),
          })),
        ]}
        onAdd={(files) => void add(files)}
        onRemove={(key) => {
          const local = pending.find((photo) => photo.localId === key);
          if (!local) return remove.mutate(key);
          URL.revokeObjectURL(local.previewUrl);
          setPending((current) => current.filter((photo) => photo.localId !== key));
        }}
        removing={remove.isPending ? (remove.variables ?? null) : null}
      />
      {error ? <p role="alert" className="text-sm text-danger-text">{error}</p> : null}
    </div>
  );
}

/**
 * Pages 2–5 for a property that already exists, filled in with what was saved. "Save &
 * continue" saves this page's answers and moves on; Back leaves them unsaved.
 */
export function PropertyDetailsEditor({
  property,
  variant,
  step,
  onBack,
  onSaved,
}: {
  property: StayProperty;
  variant: StayTaxonomyVariant | undefined;
  step: EditableDetailStep;
  onBack: () => void;
  onSaved: () => void;
}) {
  const t = useT();
  const qc = useQueryClient();
  const formId = useId();
  const [draft, setDraft] = useState<PropertyDraft>(() => draftFrom(property, variant));
  const [error, setError] = useState<string | null>(null);
  const [photosBusy, setPhotosBusy] = useState(false);
  const patch: Patch = (next) => {
    setError(null);
    setDraft((current) => ({ ...current, ...next }));
  };

  const save = useMutation({
    mutationFn: (body: PatchedUpdatePropertyRequest & { custom_amenities?: string[] }) =>
      updatePartnerStayProperty(property.id, body),
    onSuccess: (updated) => {
      qc.setQueryData<StayProperty[]>(["partner-stays", "properties"], (all) =>
        all?.map((item) => (item.id === updated.id ? updated : item)),
      );
      void qc.invalidateQueries({ queryKey: ["partner-stays"] });
      onSaved();
    },
    onError: (err: unknown) => setError(friendlyErrorMessage(err)),
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const problem = stepProblem(step, draft, variant, t);
    if (problem) return setError(problem);
    if (step === "name") {
      return save.mutate({
        title: draft.title.trim(),
        location_text: draft.location.trim(),
        ...(draft.pin ? { latitude: draft.pin.latitude, longitude: draft.pin.longitude } : {}),
      });
    }
    if (step === "photos") return save.mutate({ description: draft.description.trim() });
    const fields = structuredFields(draft, variant, t);
    if ("missing" in fields) return setError(t("stays.property.chooseMissing", { field: fields.missing }));
    save.mutate({
      structured_fields: fields.values,
      ...(step === "amenities" ? { custom_amenities: draft.customAmenities } : {}),
    });
  }

  return (
    <>
      <form id={formId} noValidate onSubmit={onSubmit} className="min-w-0">
        <StayStepPage title={t(STEP_TITLE[step])}>
          {step === "name" ? <NamePage draft={draft} patch={patch} /> : null}
          {step === "about" ? <AboutPage draft={draft} patch={patch} variant={variant} /> : null}
          {step === "amenities" ? <AmenitiesPage draft={draft} patch={patch} variant={variant} /> : null}
          {step === "photos" ? (
            <>
              <SavedPhotos property={property} onBusyChange={setPhotosBusy} />
              <DescriptionField draft={draft} patch={patch} />
            </>
          ) : null}
        </StayStepPage>
      </form>
      <StayStepDock
        onBack={onBack}
        error={error}
        primary={{
          label: t("stays.setup.saveContinue"),
          form: formId,
          disabled: photosBusy,
          loading: save.isPending,
          loadingLabel: t("stays.visitingHours.saving"),
        }}
      />
    </>
  );
}
