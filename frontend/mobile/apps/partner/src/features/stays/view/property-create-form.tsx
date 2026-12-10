// Ported from frontend/apps/partner/features/stays/view/property-create-form.tsx
//
// Steps 1–5 of listing a property, one topic per page. The answers live on this screen and are
// sent together when the host taps "Save & continue" on the photos page.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChoiceChips, Field, Spinner, Text, Textarea, WholePhoto, useT } from "@vsolve/mobile-ui";
import * as ImagePicker from "expo-image-picker";
import { useFocusEffect, useRouter } from "expo-router";
import { Camera, Smartphone, X } from "lucide-react-native";
import { useCallback, useRef, useState, type ComponentRef } from "react";
import { BackHandler, Pressable, View, useWindowDimensions, type ScrollView } from "react-native";

import { FindOnMap } from "@/features/application/view/employer-business-step";

import { stayPropertyTypes, type StayPropertyType, type StayTaxonomyVariant } from "../model";
import { addPartnerStayPropertyMedia, createPartnerStayProperty, deletePartnerStayPropertyMedia, fetchPartnerDefaultLocation, fetchPartnerStayProperties, fetchStayTaxonomy } from "../queries";
import { refreshRooms, updateSetupProperty, uploadConfigurationPhoto, type StayProperty as SavedProperty } from "../room-management-queries";
import { AmenityChecklist } from "./amenity-checklist";
import { ink, roomError } from "./room-management-ui";
import { SchemaQuestions } from "./schema-questions";
import { DETAIL_STEPS, stepPath, type DetailStep, type FlowStep, type SavedStep } from "./setup-status";
import { answersFrom, collectSchemaAnswers, schemaPropertyMap } from "./stay-form-helpers";
import { StaySetupChrome, StayStepDock, StayStepPage, type StayStepAccess } from "./stay-setup-chrome";
import { Button, Input } from "./stays-controls";

const MAX_PHOTOS = 8;
const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

type Translate = ReturnType<typeof useT>;
type EditableDetailStep = Extract<SavedStep, DetailStep>;
type Pin = { latitude: string; longitude: string };

type PropertyDraft = {
  variantId: string;
  title: string;
  location: string | null; // null until typed, so the partner's own area can fill it
  pin: Pin | null;
  answers: Record<string, string>;
  tenantPreference: string;
  amenities: Record<string, boolean>;
  customAmenities: string[];
  description: string;
};

type PhotoDraft = {
  localId: string;
  previewUrl: string;
  upright: boolean;
  remoteUrl?: string;
  uploading: boolean;
  failed?: boolean;
};

const EMPTY_DRAFT: PropertyDraft = {
  variantId: "",
  title: "",
  location: null,
  pin: null,
  answers: {},
  tenantPreference: "ANY",
  amenities: {},
  customAmenities: [],
  description: "",
};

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

/** PG and hostel categories ask gender themselves, so they do not get "Who can stay here?". */
function asksGender(variant: StayTaxonomyVariant | undefined): boolean {
  return "gender" in schemaPropertyMap(variant?.property_schema);
}

/** What stops a page from moving on, or null. */
function stepProblem(step: DetailStep, draft: PropertyDraft, location: string, variant: StayTaxonomyVariant | undefined, t: Translate): string | null {
  if (step === "type") return draft.variantId && variant ? null : t("stays.property.typeMissing");
  if (step === "name") {
    if (!draft.title.trim()) return t("stays.property.nameMissing");
    if (!location.trim()) return t("stays.property.locationMissing");
    return null;
  }
  if (step === "about") {
    const collected = collectSchemaAnswers(variant?.property_schema, draft.answers, t);
    return "missing" in collected ? t("stays.property.chooseMissing", { field: collected.missing }) : null;
  }
  return null;
}

type Patch = (patch: Partial<PropertyDraft>) => void;

function TypePage({ propertyTypes, value, onChange }: { propertyTypes: readonly StayPropertyType[]; value: string; onChange: (variantId: string) => void }) {
  const t = useT();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={t("stays.property.typeLabel")} className="gap-2">
      {propertyTypes.map((type) => {
        const checked = value === type.variant.id;
        return (
          <Pressable
            key={type.variant.id}
            accessibilityRole="radio"
            accessibilityState={{ checked }}
            onPress={() => onChange(type.variant.id)}
            className={`min-h-12 flex-row items-center gap-3 rounded-control border px-3.5 py-2.5 ${checked ? "border-selected bg-selected-surface" : "border-line bg-surface"}`}
          >
            <View className={`size-5 items-center justify-center rounded-full border-2 ${checked ? "border-action" : "border-line-strong"}`}>
              {checked ? <View className="size-2.5 rounded-full bg-action" /> : null}
            </View>
            <Text className={`min-w-0 flex-1 text-[15px] text-text ${checked ? "font-semibold" : ""}`}>{type.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function NamePage({ draft, location, patch }: { draft: PropertyDraft; location: string; patch: Patch }) {
  const t = useT();
  return (
    <View className="gap-5">
      <Field label={t("stays.property.nameLabel")} required>
        <Input accessibilityLabel={t("stays.property.nameLabel")} value={draft.title} maxLength={180} onChangeText={(title) => patch({ title })} placeholder={t("stays.property.namePlaceholder")} />
      </Field>
      <Field label={t("stays.property.locationLabel")} required>
        <Input accessibilityLabel={t("stays.property.locationLabel")} value={location} maxLength={180} onChangeText={(next) => patch({ location: next })} placeholder={t("stays.property.locationPlaceholder")} />
      </Field>
      <View className="gap-2">
        <FindOnMap
          pinned={draft.pin !== null}
          searchPlaceholder={t("stays.property.findOnMap")}
          onPicked={(latitude, longitude, found) => {
            // The field above is "area, city" by definition, so the pin replaces it.
            const areaAndCity = [found?.locality, found?.city].filter(Boolean).join(", ");
            patch({ pin: { latitude, longitude }, ...(areaAndCity ? { location: areaAndCity } : {}) });
          }}
        />
        <Text className="text-xs text-text-secondary">{t("stays.property.mapPrivacy")}</Text>
      </View>
    </View>
  );
}

function AboutPage({ draft, patch, variant }: { draft: PropertyDraft; patch: Patch; variant: StayTaxonomyVariant | undefined }) {
  const t = useT();
  return (
    <View className="gap-6">
      <SchemaQuestions idPrefix="stay-field" schema={variant?.property_schema} answers={draft.answers} onChange={(answers) => patch({ answers })} />
      {!asksGender(variant) ? (
        <Field label={t("stays.property.tenantLabel")} showOptional>
          <ChoiceChips
            name="stay-tenant"
            label={t("stays.property.tenantLabel")}
            options={TENANT_OPTIONS.map(([value, key]) => ({ value, label: t(key) }))}
            value={draft.tenantPreference}
            onChange={(tenantPreference) => patch({ tenantPreference })}
          />
        </Field>
      ) : null}
    </View>
  );
}

/** Building photos as a grid: the first is the cover, each can be removed, one tile adds more. */
function PhotoGrid({ photos, onAdd, onRemove }: { photos: readonly PhotoDraft[]; onAdd: () => void; onRemove: (localId: string) => void }) {
  const t = useT();
  const width = useWindowDimensions().width;
  const tile = { width: width >= 640 ? "23%" : width >= 400 ? "31%" : "47%", aspectRatio: 1 } as const;
  return (
    <View className="gap-2">
      <View className="flex-row flex-wrap gap-3">
        {photos.map((photo, index) => (
          <View key={photo.localId} style={tile} className="relative overflow-hidden rounded-card border border-line bg-surface-sunken">
            <WholePhoto src={photo.previewUrl} alt="" className="size-full" />
            {index === 0 ? (
              <View className="absolute left-1.5 top-1.5 rounded-control bg-navy-900 px-1.5 py-0.5">
                <Text className="text-[10px] font-bold uppercase tracking-wide text-white">{t("stays.property.cover")}</Text>
              </View>
            ) : null}
            {photo.uploading || photo.failed ? (
              <View className={`absolute inset-x-0 bottom-0 px-2 py-1 ${photo.failed ? "bg-danger-text" : "bg-navy-900/80"}`}>
                <Text className="text-center text-[11px] font-medium text-white">{photo.failed ? t("stays.property.failed") : t("stays.photos.uploading")}</Text>
              </View>
            ) : null}
            <Pressable accessibilityRole="button" accessibilityLabel={t("stays.photos.remove")} onPress={() => onRemove(photo.localId)} className="absolute right-0 top-0 size-11 items-center justify-center rounded-full bg-white/95">
              <X size={14} color={ink} />
            </Pressable>
          </View>
        ))}
        {photos.length < MAX_PHOTOS ? (
          <Pressable accessibilityRole="button" onPress={onAdd} style={tile} className="items-center justify-center gap-2 rounded-card border-2 border-dashed border-line-strong bg-surface-sunken p-3">
            <Camera size={24} color={ink} />
            <Text className="text-center text-sm font-semibold text-text-secondary">{t("stays.photos.add")}</Text>
          </Pressable>
        ) : null}
      </View>
      {photos.some((photo) => photo.upright) ? (
        <View className="flex-row items-start gap-2 rounded-control border border-info-line bg-info-surface px-3 py-2">
          <Smartphone size={16} color={ink} style={{ transform: [{ rotate: "90deg" }] }} />
          <Text className="min-w-0 flex-1 text-xs font-medium text-info-text">{t("stays.photos.sidewaysTip")}</Text>
        </View>
      ) : null}
      <Text className="text-sm text-text-secondary">{t("stays.property.photosHint")}</Text>
      <Text className="text-xs text-text-muted">{t("stays.property.photosDescription", { n: MAX_PHOTOS })}</Text>
    </View>
  );
}

function PropertyCreateFlow() {
  const t = useT();
  const router = useRouter();
  const qc = useQueryClient();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const taxonomy = useQuery({ queryKey: ["partner-stays", "taxonomy"], queryFn: fetchStayTaxonomy });
  const properties = useQuery({ queryKey: ["partner-stay-properties"], queryFn: fetchPartnerStayProperties });
  const defaultLocation = useQuery({ queryKey: ["partner-default-location"], queryFn: fetchPartnerDefaultLocation });
  const [requested, setRequested] = useState<DetailStep>("type");
  // The furthest page opened so far: the step list ticks only pages the host has been through.
  const [furthest, setFurthest] = useState(0);
  const [draft, setDraft] = useState<PropertyDraft>(EMPTY_DRAFT);
  const [photos, setPhotos] = useState<PhotoDraft[]>([]);
  const [error, setError] = useState<string | null>(null);

  const propertyTypes = stayPropertyTypes(taxonomy.data ?? []);
  const variant = propertyTypes.find((type) => type.variant.id === draft.variantId)?.variant;
  const location = draft.location ?? defaultLocation.data ?? "";
  // A page can open only once every page before it is complete.
  const limit: DetailStep = DETAIL_STEPS.find((s) => stepProblem(s, draft, location, variant, t)) ?? "photos";
  const step = DETAIL_STEPS.indexOf(requested) <= DETAIL_STEPS.indexOf(limit) ? requested : limit;
  const patch: Patch = (next) => {
    setError(null);
    setDraft((current) => ({ ...current, ...next }));
  };

  const goTo = useCallback((next: DetailStep) => {
    setError(null);
    setRequested(next);
    setFurthest((current) => Math.max(current, DETAIL_STEPS.indexOf(next)));
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, []);

  function onBack() {
    if (step !== "type") return goTo(DETAIL_STEPS[DETAIL_STEPS.indexOf(step) - 1]!);
    // `/stays` sends a host with no properties straight back here, so they leave for Home.
    router.replace((properties.data?.length ?? 0) > 0 ? "/stays" : "/home");
  }

  // The phone's back button steps back one page, as the website's history does.
  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
        if (step === "type") return false;
        goTo(DETAIL_STEPS[DETAIL_STEPS.indexOf(step) - 1]!);
        return true;
      });
      return () => subscription.remove();
    }, [step, goTo]),
  );

  const patchPhoto = (localId: string, next: Partial<PhotoDraft>) =>
    setPhotos((current) => current.map((photo) => (photo.localId === localId ? { ...photo, ...next } : photo)));

  async function addPhotos() {
    const remaining = MAX_PHOTOS - photos.length;
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsMultipleSelection: true, quality: 0.8 });
    if (result.canceled) return;
    const fits = result.assets.filter((asset) => !asset.fileSize || asset.fileSize <= MAX_PHOTO_BYTES);
    const chosen = fits.slice(0, remaining).map((asset, index) => ({ asset, localId: `${Date.now()}-${index}` }));
    setError(fits.length < result.assets.length ? t("stays.photos.tooLarge") : null);
    setPhotos((current) => [
      ...current,
      ...chosen.map(({ asset, localId }) => ({ localId, previewUrl: asset.uri, upright: asset.height > asset.width * 1.1, uploading: true })),
    ]);
    await Promise.all(
      chosen.map(async ({ asset, localId }) => {
        try {
          const uploaded = await uploadConfigurationPhoto(asset);
          patchPhoto(localId, { remoteUrl: uploaded.url, uploading: false });
        } catch (reason) {
          patchPhoto(localId, { uploading: false, failed: true });
          setError(roomError(reason));
        }
      }),
    );
  }

  const create = useMutation({
    mutationFn: createPartnerStayProperty,
    onSuccess: async (created) => {
      await refreshRooms(qc);
      router.replace(stepPath(created.id, "floors"));
    },
    onError: (reason) => setError(roomError(reason)),
  });

  function onContinue() {
    const problem = stepProblem(step, draft, location, variant, t);
    if (problem) return setError(problem);
    if (step !== "photos") return goTo(DETAIL_STEPS[DETAIL_STEPS.indexOf(step) + 1]!);
    if (photos.some((photo) => photo.uploading)) return setError(t("stays.property.waitForUpload"));
    if (photos.some((photo) => photo.failed)) return setError(t("stays.property.removeFailed"));
    const collected = collectSchemaAnswers(variant?.property_schema, draft.answers, t);
    if ("missing" in collected) return setError(t("stays.property.chooseMissing", { field: collected.missing }));
    const tenant = !asksGender(variant) && draft.tenantPreference !== "ANY" ? { tenant_preference: draft.tenantPreference } : {};
    setError(null);
    create.mutate({
      variant_id: draft.variantId,
      title: draft.title.trim(),
      description: draft.description.trim(),
      location_text: location.trim(),
      structured_fields: { ...collected.values, ...draft.amenities, ...tenant },
      image_urls: photos.map((photo) => photo.remoteUrl).filter((url): url is string => Boolean(url)),
      custom_amenities: draft.customAmenities,
      pin: draft.pin,
    });
  }

  const access = (flowStep: FlowStep) => {
    const index = (DETAIL_STEPS as readonly string[]).indexOf(flowStep);
    // Floors onwards belong to the saved property, so they open only after "Save & continue".
    if (index < 0) return { done: false };
    const detail = flowStep as DetailStep;
    return {
      done: index < furthest && !stepProblem(detail, draft, location, variant, t),
      open: index <= DETAIL_STEPS.indexOf(limit) ? () => goTo(detail) : undefined,
    };
  };

  return (
    <StaySetupChrome
      step={step}
      onBack={onBack}
      access={access}
      scrollRef={scrollRef}
      dock={
        <StayStepDock
          onBack={onBack}
          error={error}
          label={step === "photos" ? t("stays.setup.saveContinue") : t("stays.setup.continue")}
          disabled={(step === "type" && !draft.variantId) || photos.some((photo) => photo.uploading)}
          loading={create.isPending}
          onPress={onContinue}
        />
      }
    >
      <StayStepPage title={t(STEP_TITLE[step])}>
        {step === "type" ? (
          taxonomy.isPending ? (
            <View className="items-center py-6"><Spinner /></View>
          ) : taxonomy.error ? (
            <View className="items-start gap-3">
              <Text accessibilityRole="alert" className="text-sm text-danger-text">{roomError(taxonomy.error)}</Text>
              <Button variant="outline" onPress={() => void taxonomy.refetch()}>{t("common.retry")}</Button>
            </View>
          ) : (
            // A different type asks different questions, so its answers start again.
            <TypePage propertyTypes={propertyTypes} value={draft.variantId} onChange={(variantId) => patch({ variantId, answers: {}, amenities: {} })} />
          )
        ) : null}
        {step === "name" ? <NamePage draft={draft} location={location} patch={patch} /> : null}
        {step === "about" ? <AboutPage draft={draft} patch={patch} variant={variant} /> : null}
        {step === "amenities" ? (
          <AmenityChecklist
            options={variant?.amenity_options}
            value={draft.amenities}
            onChange={(amenities) => patch({ amenities })}
            custom={draft.customAmenities}
            onCustomChange={(customAmenities) => patch({ customAmenities })}
          />
        ) : null}
        {step === "photos" ? (
          <>
            <PhotoGrid photos={photos} onAdd={() => void addPhotos()} onRemove={(localId) => setPhotos((current) => current.filter((photo) => photo.localId !== localId))} />
            <Field label={t("stays.property.descriptionLabel")} showOptional>
              <Textarea accessibilityLabel={t("stays.property.descriptionLabel")} rows={3} value={draft.description} onChangeText={(description) => patch({ description })} placeholder={t("stays.property.descriptionPlaceholder")} />
            </Field>
          </>
        ) : null}
      </StayStepPage>
    </StaySetupChrome>
  );
}

/** A saved property's answers, ready to edit on the same pages that first asked them. */
function draftFrom(property: SavedProperty, variant: StayTaxonomyVariant | undefined): PropertyDraft {
  const fields: Record<string, unknown> =
    property.structured_fields && typeof property.structured_fields === "object" ? { ...property.structured_fields } : {};
  const custom: unknown = "custom_amenities" in property ? property.custom_amenities : [];
  return {
    variantId: property.variant,
    title: property.title,
    location: property.location_text ?? "",
    pin: property.latitude && property.longitude ? { latitude: property.latitude, longitude: property.longitude } : null,
    answers: answersFrom(fields),
    tenantPreference: typeof fields.tenant_preference === "string" ? fields.tenant_preference : "ANY",
    amenities: Object.fromEntries((variant?.amenity_options ?? []).map(({ key }) => [key, fields[key] === true])),
    customAmenities: Array.isArray(custom) ? custom.filter((item): item is string => typeof item === "string") : [],
    description: property.description ?? "",
  };
}

/** A saved property's photos: adding or removing one saves at once. */
function useSavedPhotos(property: SavedProperty) {
  const t = useT();
  const qc = useQueryClient();
  const [pending, setPending] = useState<PhotoDraft[]>([]);
  const [error, setError] = useState<string | null>(null);
  const media = [...(property.media ?? [])]
    .filter((item) => Boolean(item.url))
    .sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0));

  async function add() {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsMultipleSelection: true, quality: 0.8 });
    if (result.canceled) return;
    const fits = result.assets.filter((asset) => !asset.fileSize || asset.fileSize <= MAX_PHOTO_BYTES);
    const chosen = fits
      .slice(0, MAX_PHOTOS - media.length - pending.length)
      .map((asset, index) => ({ asset, localId: `${Date.now()}-${index}` }));
    setError(fits.length < result.assets.length ? t("stays.photos.tooLarge") : null);
    setPending((current) => [
      ...current,
      ...chosen.map(({ asset, localId }) => ({ localId, previewUrl: asset.uri, upright: asset.height > asset.width * 1.1, uploading: true })),
    ]);
    let order = media.length;
    const saved: string[] = [];
    for (const { asset, localId } of chosen) {
      try {
        const uploaded = await uploadConfigurationPhoto(asset);
        await addPartnerStayPropertyMedia(property.id, { url: uploaded.url, display_order: order });
        order += 1;
        saved.push(localId);
      } catch (reason) {
        setError(roomError(reason));
        setPending((current) => current.map((photo) => (photo.localId === localId ? { ...photo, uploading: false, failed: true } : photo)));
      }
    }
    // Keep the previews until the saved photos are back from the server, so nothing blinks.
    await refreshRooms(qc);
    setPending((current) => current.filter((photo) => !saved.includes(photo.localId)));
  }

  const remove = useMutation({
    mutationFn: (mediaId: string) => deletePartnerStayPropertyMedia(property.id, mediaId),
    onSuccess: () => {
      setError(null);
      void refreshRooms(qc);
    },
    onError: (reason) => setError(roomError(reason)),
  });

  return {
    photos: [...media.map((item) => ({ localId: item.id, previewUrl: item.url, upright: false, uploading: false })), ...pending],
    busy: pending.some((photo) => photo.uploading),
    error,
    add,
    remove: (localId: string) => {
      if (pending.some((photo) => photo.localId === localId)) setPending((current) => current.filter((photo) => photo.localId !== localId));
      else remove.mutate(localId);
    },
  };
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
  access,
}: {
  property: SavedProperty;
  variant: StayTaxonomyVariant | undefined;
  step: EditableDetailStep;
  onBack: () => void;
  onSaved: () => void;
  access: (step: FlowStep) => StayStepAccess;
}) {
  const t = useT();
  const qc = useQueryClient();
  const [draft, setDraft] = useState<PropertyDraft>(() => draftFrom(property, variant));
  const [error, setError] = useState<string | null>(null);
  const saved = useSavedPhotos(property);
  const location = draft.location ?? "";
  const patch: Patch = (next) => {
    setError(null);
    setDraft((current) => ({ ...current, ...next }));
  };
  const save = useMutation({
    mutationFn: (body: Parameters<typeof updateSetupProperty>[1]) => updateSetupProperty(property.id, body),
    onSuccess: async () => {
      await refreshRooms(qc);
      onSaved();
    },
    onError: (reason) => setError(roomError(reason)),
  });

  function onContinue() {
    const problem = stepProblem(step, draft, location, variant, t);
    if (problem) return setError(problem);
    if (step === "name") {
      return save.mutate({ title: draft.title.trim(), location_text: location.trim(), ...(draft.pin ?? {}) });
    }
    if (step === "photos") return save.mutate({ description: draft.description.trim() });
    // The server replaces `structured_fields` whole, so both pages send all of it.
    const collected = collectSchemaAnswers(variant?.property_schema, draft.answers, t);
    if ("missing" in collected) return setError(t("stays.property.chooseMissing", { field: collected.missing }));
    const tenant = !asksGender(variant) && draft.tenantPreference !== "ANY" ? { tenant_preference: draft.tenantPreference } : {};
    save.mutate({
      structured_fields: { ...collected.values, ...draft.amenities, ...tenant },
      ...(step === "amenities" ? { custom_amenities: draft.customAmenities } : {}),
    });
  }

  return (
    <StaySetupChrome
      step={step}
      onBack={onBack}
      access={access}
      dock={
        <StayStepDock
          onBack={onBack}
          error={error ?? saved.error}
          label={t("stays.setup.saveContinue")}
          disabled={saved.busy}
          loading={save.isPending}
          onPress={onContinue}
        />
      }
    >
      <Text numberOfLines={1} className="mb-3 px-1 text-sm font-semibold text-text-secondary">{property.title}</Text>
      <StayStepPage title={t(STEP_TITLE[step])}>
        {step === "name" ? <NamePage draft={draft} location={location} patch={patch} /> : null}
        {step === "about" ? <AboutPage draft={draft} patch={patch} variant={variant} /> : null}
        {step === "amenities" ? (
          <AmenityChecklist
            options={variant?.amenity_options}
            value={draft.amenities}
            onChange={(amenities) => patch({ amenities })}
            custom={draft.customAmenities}
            onCustomChange={(customAmenities) => patch({ customAmenities })}
          />
        ) : null}
        {step === "photos" ? (
          <>
            <PhotoGrid photos={saved.photos} onAdd={() => void saved.add()} onRemove={saved.remove} />
            <Field label={t("stays.property.descriptionLabel")} showOptional>
              <Textarea accessibilityLabel={t("stays.property.descriptionLabel")} rows={3} value={draft.description} onChangeText={(description) => patch({ description })} placeholder={t("stays.property.descriptionPlaceholder")} />
            </Field>
          </>
        ) : null}
      </StayStepPage>
    </StaySetupChrome>
  );
}

/** `/stays/new`. Leaving the screen starts a fresh form next time, as reloading the website does. */
export function NewPropertyFlow() {
  const [visit, setVisit] = useState(0);
  useFocusEffect(useCallback(() => () => setVisit((current) => current + 1), []));
  return <PropertyCreateFlow key={visit} />;
}
