"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { friendlyErrorMessage } from "@vsolve/query";
import { Badge, Button, Card, Field, Input, Textarea, WholePhoto, buttonStyles, formatMoney, useT } from "@vsolve/ui";
import { Archive, BedDouble, Camera, ChevronDown, Clock3, Images, MapPin, PauseCircle, Pencil, PlayCircle, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";

import {
  addPartnerStayPropertyMedia,
  deletePartnerStayPropertyMedia,
  partnerStayPropertyAction,
  periodKey,
  propertyCustomAmenities,
  startingPrice,
  stayListingStatus,
  updatePartnerStayProperty,
  uploadPartnerStayPhoto,
  type StayProperty,
  type StayPropertyAction,
  type StayTaxonomyVariant,
} from "@/features/stays/queries";
import { planErrorText } from "@/features/stays/view/plan-errors";

import { PropertyPhotoCarousel } from "./property-photo-carousel";
import { SidewaysHint } from "./sideways-hint";
import { firstOpenStep } from "./setup-status";
import { VisitingHours } from "./visiting-hours";
import { AmenityChecklist } from "./amenity-checklist";
import { SchemaQuestions } from "./schema-questions";
import {
  amenitiesFrom,
  answersFrom,
  collectSchemaAnswers,
  splitBySize,
  wholeNumber,
} from "./stay-form-helpers";

type Panel = "details" | "photos" | "visits" | null;

type DetailsDraft = {
  title: string;
  location: string;
  address: string;
  description: string;
  houseRules: string;
  minStay: string;
  answers: Record<string, string>;
  amenities: Record<string, boolean>;
  customAmenities: string[];
};

function detailsFrom(property: StayProperty, variant: StayTaxonomyVariant | undefined): DetailsDraft {
  return {
    title: property.title,
    location: property.location_text ?? "",
    address: property.address ?? "",
    description: property.description ?? "",
    houseRules: property.house_rules ?? "",
    minStay: String(property.min_stay_nights ?? 1),
    answers: answersFrom(property.structured_fields),
    amenities: amenitiesFrom(property.structured_fields, variant?.amenity_options),
    customAmenities: propertyCustomAmenities(property),
  };
}

/** What the host sees about where the property stands and what they can do next. */
function statusNote(property: StayProperty, t: ReturnType<typeof useT>): string | null {
  const activeRooms = (property.units ?? []).filter((unit) => unit.is_active !== false).length;
  if (property.listing_status === "ARCHIVED") {
    return t("stays.card.note.archived");
  }
  switch (property.moderation_status) {
    case "DRAFT":
      return activeRooms > 0
        ? t("stays.card.note.draftReady")
        : t("stays.card.note.draftNoRooms");
    case "PENDING":
      return t("stays.card.note.pending");
    case "REJECTED":
      return t("stays.card.note.rejected");
    case "REMOVED":
      return t("stays.card.note.removed");
    default:
      return property.listing_status === "PAUSED"
        ? t("stays.card.note.paused")
        : null;
  }
}

export function PropertyCard({
  property,
  variant,
  initialPanel = null,
}: {
  property: StayProperty;
  variant: StayTaxonomyVariant | undefined;
  initialPanel?: Panel;
}) {
  const t = useT();
  const router = useRouter();
  const qc = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [panel, setPanel] = useState<Panel>(initialPanel);
  const [details, setDetails] = useState<DetailsDraft>(() => detailsFrom(property, variant));
  const [detailsError, setDetailsError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const invalidate = () => void qc.invalidateQueries({ queryKey: ["partner-stays"] });
  const status = stayListingStatus(property, t);
  const media = [...(property.media ?? [])].sort(
    (a, b) => (a.display_order ?? 0) - (b.display_order ?? 0),
  );
  const rooms = property.units ?? [];
  const from = startingPrice(property);
  const approved = property.moderation_status === "APPROVED";
  const perNight = property.price_period === "NIGHT";
  const archived = property.listing_status === "ARCHIVED";
  const unpublished =
    !archived && (property.moderation_status === "DRAFT" || property.moderation_status === "REJECTED");
  const note = statusNote(property, t);
  const setupHref = `/stays/properties/${property.id}/setup?step=${firstOpenStep(property)}`;
  const menu = useRef<HTMLDetailsElement>(null);
  /** Runs a menu choice and folds the menu away, as a native menu would. */
  const choose = (action: () => void) => () => {
    menu.current?.removeAttribute("open");
    action();
  };
  // A tap anywhere else, or Esc, folds the menu away too.
  useEffect(() => {
    const close = (event: Event) => {
      const el = menu.current;
      if (!el?.open) return;
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !el.contains(event.target as Node)) {
        el.removeAttribute("open");
      }
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, []);

  const act = useMutation({
    mutationFn: (action: StayPropertyAction) => partnerStayPropertyAction(property.id, action),
    onSuccess: () => {
      setActionError(null);
      invalidate();
    },
    onError: (err: unknown) =>
      setActionError(planErrorText(err, t) ?? friendlyErrorMessage(err)),
  });

  const saveDetails = useMutation({
    mutationFn: (patch: Parameters<typeof updatePartnerStayProperty>[1]) =>
      updatePartnerStayProperty(property.id, patch),
    onSuccess: () => {
      setPanel(null);
      invalidate();
    },
    onError: (err: unknown) => setDetailsError(friendlyErrorMessage(err)),
  });

  const removePhoto = useMutation({
    mutationFn: (mediaId: string) => deletePartnerStayPropertyMedia(property.id, mediaId),
    onSuccess: () => {
      setPhotoError(null);
      invalidate();
    },
    onError: (err: unknown) => setPhotoError(friendlyErrorMessage(err)),
  });

  async function addPhotos(files: FileList | null) {
    if (!files?.length) return;
    const { ok, tooLarge } = splitBySize(Array.from(files), t);
    setPhotoError(tooLarge);
    if (ok.length === 0) return;
    setUploading(true);
    try {
      let order = media.length;
      for (const file of ok) {
        const uploaded = await uploadPartnerStayPhoto(file);
        await addPartnerStayPropertyMedia(property.id, { url: uploaded.url, display_order: order });
        order += 1;
      }
      invalidate();
    } catch (err) {
      setPhotoError(friendlyErrorMessage(err, t("stays.card.addPhotoFailed")));
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function onSaveDetails(event: FormEvent) {
    event.preventDefault();
    if (!details.title.trim()) return setDetailsError(t("stays.card.nameMissing"));
    if (!details.location.trim()) return setDetailsError(t("stays.card.locationMissing"));
    const minStay = wholeNumber(details.minStay);
    if (minStay === null) {
      return setDetailsError(
        perNight ? t("stays.card.minStayInvalidNight") : t("stays.card.minStayInvalidMonth"),
      );
    }
    const collected = collectSchemaAnswers(variant?.property_schema, details.answers, t);
    if ("missing" in collected) {
      return setDetailsError(t("stays.property.chooseMissing", { field: collected.missing }));
    }
    setDetailsError(null);
    // The server replaces these answers whole, and this panel does not ask "Who can stay here?",
    // so the saved answer is carried over rather than wiped.
    const saved = property.structured_fields && typeof property.structured_fields === "object"
      ? (property.structured_fields as Record<string, unknown>)
      : {};
    const tenant = typeof saved.tenant_preference === "string" ? { tenant_preference: saved.tenant_preference } : {};
    saveDetails.mutate({
      title: details.title.trim(),
      location_text: details.location.trim(),
      address: details.address.trim(),
      description: details.description.trim(),
      house_rules: details.houseRules.trim(),
      min_stay_nights: minStay,
      structured_fields: { ...collected.values, ...details.amenities, ...tenant },
      custom_amenities: details.customAmenities,
    });
  }

  function toggle(next: Exclude<Panel, null>) {
    if (next === "details") setDetails(detailsFrom(property, variant));
    setPanel((current) => (current === next ? null : next));
  }

  return (
    <Card padding="none">
      <div className="grid gap-0 sm:grid-cols-[minmax(0,240px)_1fr]">
        {/* Only the photo is clipped to the card's corners, so the Manage menu is never cut off. */}
        <div className="relative aspect-[4/3] overflow-hidden rounded-t-[var(--radius-card)] bg-surface-sunken sm:aspect-auto sm:min-h-[180px] sm:rounded-r-none sm:rounded-l-[var(--radius-card)]">
          <PropertyPhotoCarousel
            fill
            label={property.title}
            slides={
              // Building photos first; with none, the room photos stand in.
              media.length > 0
                ? media
                    .filter((item) => Boolean(item.url))
                    .map((item) => ({ id: item.id, url: item.url, caption: item.caption || property.title }))
                : (property.units ?? []).flatMap((unit) =>
                    (unit.media ?? []).map((item) => ({ id: item.id, url: item.url, caption: unit.name })),
                  )
            }
            overlay={
              <Badge tone={status.tone} className="absolute right-2 top-2 z-10">
                {status.label}
              </Badge>
            }
          />
        </div>
        <div className="flex flex-col gap-3 p-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
            <div className="min-w-0 sm:pt-1">
              <p className="break-words text-lg font-semibold text-navy-900">
                {property.title}
                {property.is_featured ? (
                  <Badge tone="warning" className="ml-2 align-middle">
                    {t("stays.plans.featuredBadge")}
                  </Badge>
                ) : null}
              </p>
            </div>
            {/* One clear next step on the left, everything else under Manage on the right. Its menu
                hangs from Manage's right edge, so on a phone it opens on the right side, inside the
                card, instead of running off the left of the screen. */}
            <div className="flex w-full shrink-0 items-center justify-between gap-2 sm:w-auto sm:justify-end">
              {archived ? (
                <Button size="sm" variant="outline" disabled={act.isPending} onClick={() => act.mutate("restore")}>
                  {t("stays.card.restore")}
                </Button>
              ) : unpublished ? (
                <Link href={setupHref} className={buttonStyles({ size: "sm" })}>
                  {t("stays.card.setup.finish")}
                </Link>
              ) : (
                <Link href={`/stays/properties/${property.id}/rooms`} className={buttonStyles({ size: "sm", variant: "secondary" })}>
                  {t("stays.card.rooms")}
                </Link>
              )}
              {!archived ? (
                <details ref={menu} className="group relative">
                  <summary
                    aria-label={t("stays.card.moreActions", { name: property.title })}
                    className="flex h-9 cursor-pointer list-none items-center gap-1 rounded-control border border-line bg-surface px-3 text-sm font-semibold text-navy-900 hover:bg-surface-hover [&::-webkit-details-marker]:hidden"
                  >
                    {t("stays.card.manage")}
                    <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden />
                  </summary>
                  <div className="absolute right-0 top-full z-30 mt-1.5 flex w-60 max-w-[calc(100vw-2rem)] flex-col rounded-card border border-line bg-surface p-1.5 shadow-lg">
                    <MenuItem icon={<Pencil />} onClick={choose(() => toggle("details"))}>{t("stays.card.editDetails")}</MenuItem>
                    <MenuItem icon={<Images />} onClick={choose(() => toggle("photos"))}>{t("stays.card.buildingPhotos")}</MenuItem>
                    <MenuItem icon={<BedDouble />} onClick={choose(() => router.push(`/stays/properties/${property.id}/setup?step=rooms`))}>{t("stays.card.roomTypes")}</MenuItem>
                    <MenuItem icon={<Clock3 />} onClick={choose(() => toggle("visits"))}>{t("stays.visitingHours.heading")}</MenuItem>
                    {approved && property.listing_status === "LIVE" ? (
                      <MenuItem icon={<PauseCircle />} disabled={act.isPending} onClick={choose(() => act.mutate("pause"))}>{t("stays.card.pause")}</MenuItem>
                    ) : null}
                    {approved && property.listing_status === "PAUSED" ? (
                      <MenuItem icon={<PlayCircle />} disabled={act.isPending} onClick={choose(() => act.mutate("resume"))}>{t("stays.card.resume")}</MenuItem>
                    ) : null}
                    {/* Set apart, so it is not tapped on the way to something else. */}
                    <hr className="my-1 border-line" />
                    <MenuItem icon={<Archive />} tone="danger" disabled={act.isPending} onClick={choose(() => act.mutate("archive"))}>{t("stays.card.archive")}</MenuItem>
                  </div>
                </details>
              ) : null}
            </div>
          </div>
          <div className="flex flex-col gap-1">
            {property.location_text ? (
              <p className="inline-flex items-center gap-1 text-sm text-text-secondary">
                <MapPin className="size-3.5 shrink-0" />
                {property.location_text}
              </p>
            ) : null}
            <p className="text-sm text-text-secondary">
              {from ? `${t("stays.card.fromPrice", { price: formatMoney(from.amount_paise), period: t(periodKey(from.period)) })} · ` : ""}
              {t("stays.card.roomsAvailable", {
                available: rooms.reduce((n, unit) => n + (unit.available_count ?? 0), 0),
                total: rooms.reduce((n, unit) => n + (unit.quantity ?? 0), 0),
              })}
            </p>
            {note ? <p className="text-xs text-text-secondary">{note}</p> : null}
            {property.unlocks_30d > 0 ? (
              <p className="text-xs font-semibold text-success-text">
                {t("stays.plans.unlocks30d", { n: property.unlocks_30d })}
              </p>
            ) : null}
            {/* Asked once per owner, normally at the first publish. Here only for an approved
                listing whose owner has not agreed, which could not go live otherwise. */}
            {approved && !archived && !property.contact_consent_at ? (
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={false}
                  disabled={act.isPending}
                  onChange={() => act.mutate("share-contact")}
                />
                <span>
                  <span className="font-semibold text-text">{t("stays.consent.label")}</span>
                  <span className="block text-xs text-text-secondary">{t("stays.consent.setupHelp")}</span>
                </span>
              </label>
            ) : null}
            {(property.moderation_status === "REJECTED" || property.moderation_status === "REMOVED") &&
            property.moderation_reason ? (
              <p className="text-sm text-danger-text">{property.moderation_reason}</p>
            ) : null}
          </div>

          {actionError ? <p className="text-sm text-danger-text">{actionError}</p> : null}
        </div>
      </div>

      {panel === "details" ? (
        <form className="flex flex-col gap-4 border-t border-line p-4" onSubmit={onSaveDetails}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("stays.property.nameLabel")} required>
              <Input
                id={`title-${property.id}`}
                value={details.title}
                maxLength={180}
                onChange={(e) => setDetails({ ...details, title: e.target.value })}
              />
            </Field>
            <Field label={t("stays.property.locationLabel")} required>
              <Input
                id={`location-${property.id}`}
                value={details.location}
                maxLength={180}
                onChange={(e) => setDetails({ ...details, location: e.target.value })}
              />
            </Field>
          </div>
          <Field label={t("stays.plans.addressLabel")} description={t("stays.plans.addressHelp")} showOptional>
            <Input
              id={`address-${property.id}`}
              value={details.address}
              maxLength={300}
              onChange={(e) => setDetails({ ...details, address: e.target.value })}
            />
          </Field>
          <SchemaQuestions
            idPrefix={`details-${property.id}`}
            schema={variant?.property_schema}
            answers={details.answers}
            onChange={(answers) => setDetails({ ...details, answers })}
          />
          <AmenityChecklist
            idPrefix={`amenity-${property.id}`}
            options={variant?.amenity_options}
            value={details.amenities}
            onChange={(amenities) => setDetails({ ...details, amenities })}
            custom={details.customAmenities}
            onCustomChange={(customAmenities) => setDetails({ ...details, customAmenities })}
          />
          <Field label={t("stays.property.descriptionLabel")} showOptional>
            <Textarea
              id={`description-${property.id}`}
              value={details.description}
              onChange={(e) => setDetails({ ...details, description: e.target.value })}
            />
          </Field>
          <Field label={t("stays.card.houseRules")} showOptional>
            <Textarea
              id={`rules-${property.id}`}
              value={details.houseRules}
              placeholder={t("stays.card.houseRulesPlaceholder")}
              onChange={(e) => setDetails({ ...details, houseRules: e.target.value })}
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field
              label={perNight ? t("stays.card.minStayNights") : t("stays.card.minStayMonths")}
              required
            >
              <Input
                id={`min-stay-${property.id}`}
                inputMode="numeric"
                value={details.minStay}
                onChange={(e) => setDetails({ ...details, minStay: e.target.value })}
              />
            </Field>
          </div>
          <p className="text-xs text-text-secondary">
            {t("stays.card.cancellationPolicy")}
          </p>
          {detailsError ? <p className="text-sm text-danger-text">{detailsError}</p> : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={saveDetails.isPending}>
              {saveDetails.isPending ? t("stays.visitingHours.saving") : t("stays.card.saveDetails")}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setPanel(null)}>
              {t("common.cancel")}
            </Button>
          </div>
        </form>
      ) : null}

      {panel === "visits" ? (
        <div className="border-t border-line p-4">
          <VisitingHours property={property} />
        </div>
      ) : null}

      {panel === "photos" ? (
        <div className="flex flex-col gap-3 border-t border-line p-4">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            className="sr-only"
            onChange={(event) => void addPhotos(event.target.files)}
          />
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {media.map((item, index) => (
              <li
                key={item.id}
                className="relative aspect-square overflow-hidden rounded-card border border-line bg-surface-sunken"
              >
                <WholePhoto src={item.url} alt="" className="size-full" />
                {index === 0 ? (
                  <span className="absolute left-1.5 top-1.5 rounded-control bg-navy-900 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                    {t("stays.property.cover")}
                  </span>
                ) : null}
                <button
                  type="button"
                  className="absolute right-1.5 top-1.5 inline-flex size-7 items-center justify-center rounded-full bg-white/95 text-navy-900 shadow-xs"
                  onClick={() => removePhoto.mutate(item.id)}
                  disabled={removePhoto.isPending}
                  aria-label={t("stays.photos.remove")}
                >
                  <X className="size-3.5" />
                </button>
              </li>
            ))}
            <li>
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="flex aspect-square w-full flex-col items-center justify-center gap-2 rounded-card border-2 border-dashed border-line-strong bg-surface-sunken text-text-secondary transition hover:border-action hover:bg-surface hover:text-navy-900"
              >
                <Camera className="size-7" />
                <span className="text-xs font-semibold">{uploading ? t("stays.photos.uploading") : t("stays.photos.add")}</span>
              </button>
            </li>
          </ul>
          <SidewaysHint urls={media.map((item) => item.url)} />
          <p className="text-xs text-text-secondary">{t("stays.card.photoFormats")}</p>
          {photoError ? <p className="text-sm text-danger-text">{photoError}</p> : null}
        </div>
      ) : null}
    </Card>
  );
}

function MenuItem({
  children,
  icon,
  onClick,
  disabled = false,
  tone = "neutral",
}: {
  children: ReactNode;
  /** Read before the words: each choice is told apart at a glance. */
  icon: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  tone?: "neutral" | "danger";
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`flex min-h-12 w-full items-center gap-3 rounded-control px-3 text-left text-sm font-semibold disabled:opacity-50 ${
        tone === "danger" ? "text-danger-text hover:bg-danger-surface" : "text-navy-900 hover:bg-surface-hover"
      }`}
    >
      <span aria-hidden className={`grid size-5 shrink-0 place-items-center [&>svg]:size-4.5 ${tone === "danger" ? "" : "text-text-secondary"}`}>
        {icon}
      </span>
      <span className="min-w-0 flex-1">{children}</span>
    </button>
  );
}
