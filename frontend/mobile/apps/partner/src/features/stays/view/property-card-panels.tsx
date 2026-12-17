// The property card's "Edit details" and "Building photos", opened inside the card as on the
// website (frontend/apps/partner/features/stays/view/property-card.tsx): the same fields, words,
// checks and saved fields.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Field, Text, Textarea, useT, ErrorAnchor, useShowFirstError } from "@vsolve/mobile-ui";
import { useState } from "react";
import { View } from "react-native";

import type { StayProperty, StayTaxonomyVariant } from "../model";
import { refreshRooms, updateSetupProperty } from "../room-management-queries";
import { AmenityChecklist } from "./amenity-checklist";
import { PhotoGrid, useSavedPhotos } from "./building-photos";
import { roomError } from "./room-management-ui";
import { SchemaQuestions } from "./schema-questions";
import { amenitiesFrom, answersFrom, collectSchemaAnswers, customAmenitiesFrom, wholeNumber } from "./stay-form-helpers";
import { Button, Input } from "./stays-controls";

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
    customAmenities: customAmenitiesFrom(property),
  };
}

export function PropertyDetailsPanel({
  property,
  variant,
  onClose,
}: {
  property: StayProperty;
  variant: StayTaxonomyVariant | undefined;
  onClose: () => void;
}) {
  const t = useT();
  const qc = useQueryClient();
  const [details, setDetails] = useState<DetailsDraft>(() => detailsFrom(property, variant));
  const [error, setError] = useState<string | null>(null);
  const perNight = property.price_period === "NIGHT";
  const patch = (next: Partial<DetailsDraft>) => setDetails((current) => ({ ...current, ...next }));

  const save = useMutation({
    mutationFn: (body: Parameters<typeof updateSetupProperty>[1]) => updateSetupProperty(property.id, body),
    onSuccess: async () => {
      await refreshRooms(qc);
      onClose();
    },
    onError: (reason) => setError(roomError(reason)),
  });

  const showFirstError = useShowFirstError();

  function onSave() {
    const minStay = wholeNumber(details.minStay);
    // The message sits beside Save; the field it is about may be far above.
    const refuse = (message: string) => {
      showFirstError();
      setError(message);
    };
    if (!details.title.trim()) return refuse(t("stays.card.nameMissing"));
    if (!details.location.trim()) return refuse(t("stays.card.locationMissing"));
    if (minStay === null) {
      return refuse(perNight ? t("stays.card.minStayInvalidNight") : t("stays.card.minStayInvalidMonth"));
    }
    const collected = collectSchemaAnswers(variant?.property_schema, details.answers, t);
    if ("missing" in collected) return refuse(t("stays.property.chooseMissing", { field: collected.missing }));
    setError(null);
    // The server replaces these answers whole, and this panel does not ask "Who can stay here?",
    // so the saved answer is carried over rather than wiped.
    const saved = property.structured_fields ?? {};
    const tenant = typeof saved.tenant_preference === "string" ? { tenant_preference: saved.tenant_preference } : {};
    save.mutate({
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

  return (
    <View className="gap-4 border-t border-line p-4">
      <ErrorAnchor active={!details.title.trim()}>
        <Field label={t("stays.property.nameLabel")} required>
          <Input accessibilityLabel={t("stays.property.nameLabel")} value={details.title} maxLength={180} onChangeText={(title) => patch({ title })} />
        </Field>
      </ErrorAnchor>
      <ErrorAnchor active={!details.location.trim()}>
        <Field label={t("stays.property.locationLabel")} required>
          <Input accessibilityLabel={t("stays.property.locationLabel")} value={details.location} maxLength={180} onChangeText={(location) => patch({ location })} />
        </Field>
      </ErrorAnchor>
      <Field label={t("stays.plans.addressLabel")} description={t("stays.plans.addressHelp")} showOptional>
        <Input
          accessibilityLabel={t("stays.plans.addressLabel")}
          value={details.address}
          maxLength={300}
          onChangeText={(address) => patch({ address })}
        />
      </Field>
      <SchemaQuestions
        idPrefix={`details-${property.id}`}
        schema={variant?.property_schema}
        answers={details.answers}
        onChange={(answers) => patch({ answers })}
      />
      <AmenityChecklist
        options={variant?.amenity_options}
        value={details.amenities}
        onChange={(amenities) => patch({ amenities })}
        custom={details.customAmenities}
        onCustomChange={(customAmenities) => patch({ customAmenities })}
      />
      <Field label={t("stays.property.descriptionLabel")} showOptional>
        <Textarea accessibilityLabel={t("stays.property.descriptionLabel")} rows={3} value={details.description} onChangeText={(description) => patch({ description })} />
      </Field>
      <Field label={t("stays.card.houseRules")} showOptional>
        <Textarea accessibilityLabel={t("stays.card.houseRules")} rows={3} value={details.houseRules} placeholder={t("stays.card.houseRulesPlaceholder")} onChangeText={(houseRules) => patch({ houseRules })} />
      </Field>
      <ErrorAnchor active={wholeNumber(details.minStay) === null}>
        <Field label={perNight ? t("stays.card.minStayNights") : t("stays.card.minStayMonths")} required>
          <Input
            accessibilityLabel={perNight ? t("stays.card.minStayNights") : t("stays.card.minStayMonths")}
            keyboardType="number-pad"
            value={details.minStay}
            onChangeText={(minStay) => patch({ minStay })}
            className="max-w-40"
          />
        </Field>
      </ErrorAnchor>
      <Text className="text-xs text-text-secondary">{t("stays.card.cancellationPolicy")}</Text>
      {error ? <Text accessibilityRole="alert" className="text-sm text-danger-text">{error}</Text> : null}
      <View className="flex-row flex-wrap gap-2">
        <Button size="sm" disabled={save.isPending} onPress={onSave}>
          {save.isPending ? t("stays.visitingHours.saving") : t("stays.card.saveDetails")}
        </Button>
        <Button size="sm" variant="ghost" onPress={onClose}>
          {t("common.cancel")}
        </Button>
      </View>
    </View>
  );
}

export function PropertyPhotosPanel({ property }: { property: StayProperty }) {
  const photos = useSavedPhotos(property);
  return (
    <View className="gap-3 border-t border-line p-4">
      <PhotoGrid photos={photos.photos} onAdd={(picked) => void photos.add(picked)} onRemove={photos.remove} hint="card" />
      {photos.error ? <Text accessibilityRole="alert" className="text-sm text-danger-text">{photos.error}</Text> : null}
    </View>
  );
}
