// Ported from frontend/apps/partner/features/stays/view/listing-setup.tsx
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { COLOR_TOKENS, ChoiceChips, Dialog, Spinner, Text, WholePhoto, cn, formatMoney, useT } from "@vsolve/mobile-ui";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Check, CheckCircle2, Clock3, Eye, Pencil, Plus } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { byRoomNumber, stayListingStatus, stayPropertyTypes, unitPrices, type StayProperty as StayCardProperty, type StayUnit as StayCardUnit } from "../model";
import { fetchStayTaxonomy, partnerStayPropertyAction } from "../queries";
import {
  fetchRoomProperties,
  refreshRooms,
  roomsKey,
  roomsPath,
  setRoomFloors,
  type StayProperty,
  type StayUnit,
} from "../room-management-queries";
import { GuestPreview } from "./guest-preview";
import { PropertyDetailsEditor } from "./property-create-form";
import { configName, configurationsWithoutPhoto, roomGroups } from "./room-management-model";
import { FloorPicker, RoomEditor } from "./room-management-sheets";
import { roomError } from "./room-management-ui";
import { SAVED_STEPS, firstOpenStep, savedStepDone, stepPath, type FlowStep, type SavedStep } from "./setup-status";
import { StaySetupChrome, StayStepDock, StayStepPage, type StayStepAccess } from "./stay-setup-chrome";
import { Badge, Button, Card } from "./stays-controls";
import { VisitingHours } from "./visiting-hours";

type Frame = {
  step: SavedStep;
  onBack: () => void;
  access: (step: FlowStep) => StayStepAccess;
};

const allRooms = (property: StayProperty) => (property.units ?? []).flatMap((unit) => unit.rooms ?? []);

/** `/stays/properties/{id}/setup?step=…`: floors, rooms, visiting hours, then publish. */
export function ListingSetup() {
  const t = useT();
  const router = useRouter();
  const params = useLocalSearchParams<{ propertyId: string; step?: string }>();
  const query = useQuery({ queryKey: roomsKey, queryFn: fetchRoomProperties });
  const taxonomy = useQuery({ queryKey: ["partner-stays", "taxonomy"], queryFn: fetchStayTaxonomy });
  const property = query.data?.find((item) => item.id === params.propertyId);

  if (!property) {
    return (
      <View className="flex-1 items-start gap-3 bg-canvas p-6">
        {query.isPending ? (
          <Spinner />
        ) : query.error ? (
          <>
            <Text accessibilityRole="alert" className="text-danger-text">{roomError(query.error)}</Text>
            <Button onPress={() => void query.refetch()}>{t("common.retry")}</Button>
          </>
        ) : (
          <Text>{t("stays.setup.notFound")}</Text>
        )}
        <Button variant="ghost" onPress={() => router.replace("/stays")}>{t("stays.setup.backToProperties")}</Button>
      </View>
    );
  }

  const go = (next: SavedStep | "done") => router.replace(stepPath(property.id, next));
  if (params.step === "done") return <Published key={property.id} property={property} go={go} />;

  const step = SAVED_STEPS.find((item) => item === params.step) ?? firstOpenStep(property);
  const index = SAVED_STEPS.indexOf(step);
  const onBack = () => (index > 0 ? go(SAVED_STEPS[index - 1]!) : router.replace("/stays"));
  const onNext = () => go(SAVED_STEPS[index + 1] ?? "done");
  const access = savedAccess(property, go);
  const frame = { step, onBack, access };
  const key = `${property.id}-${step}`;

  if (step === "name" || step === "about" || step === "amenities" || step === "photos") {
    // Editing amenities needs the category's list, or saving would drop the ticked ones.
    if (!taxonomy.data) {
      return (
        <View className="flex-1 items-start gap-3 bg-canvas p-6">
          {taxonomy.error ? (
            <>
              <Text accessibilityRole="alert" className="text-danger-text">{roomError(taxonomy.error)}</Text>
              <Button onPress={() => void taxonomy.refetch()}>{t("common.retry")}</Button>
              <Button variant="ghost" onPress={onBack}>{t("stays.setup.back")}</Button>
            </>
          ) : (
            <Spinner />
          )}
        </View>
      );
    }
    const variant = stayPropertyTypes(taxonomy.data).find((type) => type.variant.id === property.variant)?.variant;
    return <PropertyDetailsEditor key={key} property={property} variant={variant} step={step} onBack={onBack} onSaved={onNext} access={access} />;
  }
  if (step === "floors") return <FloorsStep key={key} property={property} frame={frame} onNext={onNext} />;
  if (step === "rooms") return <RoomsStep key={key} property={property} frame={frame} onNext={onNext} />;
  if (step === "visits") return <VisitsStep key={key} property={property} frame={frame} onNext={onNext} />;
  return <ReviewStep key={key} property={property} frame={frame} onEdit={go} onPublished={() => go("done")} />;
}

/** The step list for a saved property: its type is fixed, every other page opens. */
function savedAccess(property: StayProperty, go: (step: SavedStep) => void) {
  return (flowStep: FlowStep): StayStepAccess => {
    const saved = SAVED_STEPS.find((item) => item === flowStep);
    return saved ? { done: savedStepDone(property, saved), open: () => go(saved) } : { done: true, locked: true };
  };
}

function PropertyName({ property }: { property: StayProperty }) {
  return <Text numberOfLines={1} className="mb-3 px-1 text-sm font-semibold text-text-secondary">{property.title}</Text>;
}

function FloorsStep({ property, frame, onNext }: { property: StayProperty; frame: Frame; onNext: () => void }) {
  const t = useT();
  const qc = useQueryClient();
  const floors = property.managed_floors ?? [];
  // Each tap saves, so the floors are there when the host reaches rooms.
  const save = useMutation({
    mutationFn: (next: string[]) => setRoomFloors(property.id, next),
    onSuccess: (updated) => {
      qc.setQueryData<StayProperty[]>(roomsKey, (all) => all?.map((p) => (p.id === updated.id ? updated : p)));
      void refreshRooms(qc);
    },
  });
  return (
    <StaySetupChrome
      {...frame}
      dock={
        <StayStepDock
          onBack={frame.onBack}
          error={save.isError ? roomError(save.error) : null}
          label={t("stays.setup.continue")}
          disabled={!floors.length || save.isPending}
          onPress={onNext}
        />
      }
    >
      <PropertyName property={property} />
      <StayStepPage title={t("stays.setup.floors.title")}>
        <FloorPicker property={property} floors={floors} onChange={(next) => save.mutate(next)} busy={save.isPending} />
      </StayStepPage>
    </StaySetupChrome>
  );
}

/** "101, 102, 103 +4": enough to recognise a room type at a glance. */
function roomList(unit: StayUnit): string {
  const numbers = [...(unit.rooms ?? [])].sort(byRoomNumber).map((room) => room.number);
  return numbers.slice(0, 6).join(", ") + (numbers.length > 6 ? ` +${numbers.length - 6}` : "");
}

function priceLine(unit: StayUnit, property: StayProperty, t: ReturnType<typeof useT>): string {
  return unitPrices(unit, property.price_period)
    .map((price) => `${formatMoney(price.amount_paise)} ${t(`stays.price.per.${price.period}`)}`)
    .join(" · ");
}

function UnitPhoto({ unit }: { unit: StayUnit }) {
  const photo = unit.looks?.[0]?.media?.[0]?.url ?? unit.media?.[0]?.url;
  return (
    <View className="size-16 overflow-hidden rounded-control border border-line bg-surface-sunken">
      {photo ? <WholePhoto src={photo} alt="" className="size-full" /> : null}
    </View>
  );
}

function RoomsStep({ property, frame, onNext }: { property: StayProperty; frame: Frame; onNext: () => void }) {
  const t = useT();
  const router = useRouter();
  const [addTo, setAddTo] = useState<{ rootId: string; unitId: string } | null>(null);
  const groups = roomGroups(property.units ?? []);
  const newType = `${roomsPath(property.id)}/new?from=setup`;
  const addType = () => router.push(newType);

  return (
    <StaySetupChrome
      {...frame}
      dock={<StayStepDock onBack={frame.onBack} label={t("stays.setup.continue")} disabled={!allRooms(property).length} onPress={onNext} />}
    >
      <PropertyName property={property} />
      <StayStepPage title={t("stays.setup.rooms.title")}>
        {groups.length === 0 ? (
          <View className="items-center gap-3 rounded-card border border-dashed border-line-strong px-4 py-8">
            <Text className="text-center text-sm text-text-secondary">{t("stays.setup.rooms.emptyHint")}</Text>
            <Button icon={<Plus size={16} color={COLOR_TOKENS.text} />} onPress={addType}>{t("stays.setup.rooms.addType")}</Button>
          </View>
        ) : (
          <View>
            {groups
              .flatMap(({ root, configurations }) => configurations.map((unit) => ({ root, unit })))
              .map(({ root, unit }, position) => {
                const count = unit.rooms?.length ?? 0;
                return (
                  <View key={unit.id} className={cn("flex-row flex-wrap items-center gap-3 py-3", position > 0 && "border-t border-line")}>
                    <UnitPhoto unit={unit} />
                    <View className="min-w-0 flex-1" style={{ flexBasis: 160 }}>
                      <Text className="font-semibold text-navy-900">
                        {unit.name}
                        {unit.room_type ? <Text className="font-normal text-text-secondary"> · {configName(unit)}</Text> : null}
                      </Text>
                      <Text className="text-sm text-navy-900">{priceLine(unit, property, t)}</Text>
                      <Text className="text-xs text-text-secondary">
                        {count ? `${t("stays.floors.roomCount", { count })} · ${roomList(unit)}` : t("stays.setup.rooms.noRooms")}
                      </Text>
                    </View>
                    <View className="flex-row gap-2">
                      <Button size="sm" variant={count ? "outline" : "primary"} icon={<Plus size={16} color={COLOR_TOKENS.text} />} onPress={() => setAddTo({ rootId: root.id, unitId: unit.id })}>
                        {t("stays.setup.rooms.addRooms")}
                      </Button>
                      <Pressable
                        accessibilityRole="link"
                        accessibilityLabel={t("stays.setup.rooms.editType", { name: unit.name })}
                        onPress={() => router.push(`${roomsPath(property.id)}/new?edit=${unit.id}&from=setup`)}
                        className="size-9 items-center justify-center rounded-control"
                      >
                        <Pencil size={16} color={COLOR_TOKENS.textLink} />
                      </Pressable>
                    </View>
                  </View>
                );
              })}
            <Pressable accessibilityRole="link" onPress={addType} className="min-h-11 flex-row items-center gap-1.5 self-start">
              <Plus size={16} color={COLOR_TOKENS.textLink} />
              <Text className="text-sm font-semibold text-text-link">{t("stays.setup.rooms.addType")}</Text>
            </Pressable>
          </View>
        )}
      </StayStepPage>
      {addTo ? <RoomEditor property={property} rootId={addTo.rootId} initialUnitId={addTo.unitId} onClose={() => setAddTo(null)} /> : null}
    </StaySetupChrome>
  );
}

function VisitsStep({ property, frame, onNext }: { property: StayProperty; frame: Frame; onNext: () => void }) {
  const t = useT();
  return (
    <VisitingHours
      property={property}
      onSaved={onNext}
      frame={(form, { save, saving, error }) => (
        <StaySetupChrome
          {...frame}
          dock={<StayStepDock onBack={frame.onBack} error={error} label={t("stays.setup.saveContinue")} loading={saving} onPress={save} />}
        >
          <PropertyName property={property} />
          <StayStepPage title={t("stays.setup.step.visits")} description={t("stays.visitingHours.intro")}>
            {form}
            <Button variant="ghost" className="self-start" onPress={onNext}>{t("stays.setup.skip")}</Button>
          </StayStepPage>
        </StaySetupChrome>
      )}
    />
  );
}

function visitsSummary(property: StayProperty, t: ReturnType<typeof useT>): string {
  if (property.visits_enabled === false) return t("stays.setup.review.visitsOff");
  const days = new Set((property.visit_slots ?? []).map((slot) => slot.weekday)).size;
  return days ? t("stays.setup.review.visitDays", { count: days }) : t("stays.setup.review.visitsOff");
}

function ReviewStep({
  property,
  frame,
  onEdit,
  onPublished,
}: {
  property: StayProperty;
  frame: Frame;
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
  const unphotographed = configurationsWithoutPhoto(units);
  const status = stayListingStatus(property, t);
  const canPublish =
    property.listing_status !== "ARCHIVED" &&
    (property.moderation_status === "DRAFT" || property.moderation_status === "REJECTED");
  // Asked once, at the owner's first publish; every later property already carries the answer.
  const askConsent = canPublish && !property.contact_consent_at;
  const publish = useMutation({
    mutationFn: async () => {
      if (askConsent) await partnerStayPropertyAction(property.id, "share-contact");
      try {
        return await partnerStayPropertyAction(property.id, "publish");
      } catch (error) {
        // Consent applies to every property, even if this listing fails review validation.
        if (askConsent) await refreshRooms(qc);
        throw error;
      }
    },
    onSuccess: async () => {
      await refreshRooms(qc);
      onPublished();
    },
  });
  const shown = units.find((unit) => unit.id === preview);

  const rows: { label: string; value: string; step?: SavedStep }[] = [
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
    <StaySetupChrome
      {...frame}
      dock={
        <StayStepDock
          onBack={frame.onBack}
          error={publish.isError ? roomError(publish.error) : null}
          label={canPublish ? t("stays.setup.review.publish") : t("stays.setup.done.home")}
          disabled={canPublish && (!confirmed || (askConsent && !consent) || !rooms.length || unphotographed.length > 0)}
          loading={publish.isPending}
          onPress={() => (canPublish ? publish.mutate() : router.replace("/stays"))}
        />
      }
    >
      <PropertyName property={property} />
      <StayStepPage title={t("stays.setup.review.title")} aside={<Badge tone={status.tone}>{status.label}</Badge>}>
        {property.moderation_status === "REJECTED" && property.moderation_reason ? (
          <Text className="rounded-control border border-danger-line bg-danger-surface p-3 text-sm text-danger-text">{property.moderation_reason}</Text>
        ) : null}
        <View>
          {rows.map((row, position) => (
            <View key={row.label} className={cn("flex-row items-center gap-3 py-3", position > 0 && "border-t border-line")}>
              <CheckCircle2 size={20} color={COLOR_TOKENS.successText} />
              <View className="min-w-0 flex-1">
                <Text className="text-sm font-semibold text-navy-900">{row.label}</Text>
                <Text numberOfLines={1} className="text-sm text-text-secondary">{row.value || "—"}</Text>
              </View>
              {row.step ? (
                <Button size="sm" variant="ghost" onPress={() => onEdit(row.step!)}>{t("stays.setup.review.edit")}</Button>
              ) : null}
            </View>
          ))}
        </View>

        <View className="gap-1 border-t border-line pt-5">
          <Text accessibilityRole="header" className="text-sm font-semibold text-navy-900">{t("stays.setup.review.guestsSee")}</Text>
          {units.map((unit, position) => (
            <View key={unit.id} className={cn("flex-row items-center gap-3 py-3", position > 0 && "border-t border-line")}>
              <UnitPhoto unit={unit} />
              <View className="min-w-0 flex-1">
                <Text className="font-semibold text-navy-900">{unit.room_type ? `${unit.name} · ${configName(unit)}` : unit.name}</Text>
                <Text className="text-sm text-navy-900">{priceLine(unit, property, t)}</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel={t("stays.setup.preview")} onPress={() => setPreview(unit.id)} className="size-11 items-center justify-center rounded-control">
                <Eye size={16} color={COLOR_TOKENS.textLink} />
              </Pressable>
            </View>
          ))}
        </View>

        {unphotographed.length ? (
          <Text accessibilityRole="alert" className="rounded-control border border-danger-line bg-danger-surface p-3 text-sm text-danger-text">
            {t("stays.setup.review.needPhoto", { names: unphotographed.join(", ") })}
          </Text>
        ) : null}
        {canPublish ? (
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: confirmed }}
            onPress={() => setConfirmed((on) => !on)}
            className="flex-row items-start gap-3 rounded-card border border-line bg-surface p-4"
          >
            <View className={cn("mt-0.5 size-5 items-center justify-center rounded-sm border", confirmed ? "border-text bg-text" : "border-line-strong bg-surface")}>
              {confirmed ? <Check size={14} color={COLOR_TOKENS.surface} /> : null}
            </View>
            <Text className="min-w-0 flex-1 text-sm text-text">{t("stays.setup.review.confirm")}</Text>
          </Pressable>
        ) : null}
        {askConsent ? (
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: consent }}
            onPress={() => setConsent((on) => !on)}
            className="flex-row items-start gap-3 rounded-card border border-line bg-surface p-4"
          >
            <View className={cn("mt-0.5 size-5 items-center justify-center rounded-sm border", consent ? "border-text bg-text" : "border-line-strong bg-surface")}>
              {consent ? <Check size={14} color={COLOR_TOKENS.surface} /> : null}
            </View>
            <View className="min-w-0 flex-1">
              <Text className="text-sm font-semibold text-text">{t("stays.consent.label")}</Text>
              <Text className="text-xs text-text-secondary">{t("stays.consent.setupHelp")}</Text>
            </View>
          </Pressable>
        ) : null}
        {canPublish && "review_on_publish" in property && property.review_on_publish === true ? (
          <View className="flex-row items-start gap-2">
            <Clock3 size={16} color={COLOR_TOKENS.textSecondary} />
            <Text className="min-w-0 flex-1 text-sm text-text-secondary">{t("stays.setup.review.firstCheck")}</Text>
          </View>
        ) : null}
      </StayStepPage>

      <Dialog open={!!shown} onOpenChange={(open) => !open && setPreview(null)} title={t("stays.setup.preview")}>
        {shown ? (
          <View className="gap-4">
            {units.length > 1 ? (
              <ChoiceChips
                name="preview-room-type"
                label={t("stays.setup.step.rooms")}
                options={units.map((unit) => ({ value: unit.id, label: unit.name }))}
                value={shown.id}
                onChange={setPreview}
              />
            ) : null}
            <GuestPreview property={property as unknown as StayCardProperty} unit={shown as StayCardUnit} />
          </View>
        ) : null}
      </Dialog>
    </StaySetupChrome>
  );
}

/** Where a publish landed, and the way home: never the same form again. */
function Published({ property, go }: { property: StayProperty; go: (step: SavedStep) => void }) {
  const t = useT();
  const router = useRouter();
  const pending = property.moderation_status === "PENDING";
  const Icon = pending ? Clock3 : CheckCircle2;
  const access = savedAccess(property, go);
  return (
    <StaySetupChrome step={null} onBack={() => router.replace("/stays")} access={access}>
      <Card className="items-center gap-4 px-6 py-10">
        <View className={cn("size-16 items-center justify-center rounded-full", pending ? "bg-warning-surface" : "bg-success-surface")}>
          <Icon size={32} color={pending ? COLOR_TOKENS.warningText : COLOR_TOKENS.successText} />
        </View>
        <View className="gap-1">
          <Text accessibilityRole="header" className="text-center text-xl font-bold text-navy-900">
            {pending ? t("stays.setup.done.pendingTitle") : t("stays.setup.done.liveTitle", { name: property.title })}
          </Text>
          <Text className="text-center text-sm text-text-secondary">{pending ? t("stays.setup.done.pendingBody") : t("stays.setup.done.liveBody")}</Text>
        </View>
        <View className="w-full gap-2">
          <Button onPress={() => router.replace("/stays")}>{t("stays.setup.done.home")}</Button>
          <Button variant="outline" onPress={() => router.replace(roomsPath(property.id))}>{t("stays.setup.done.rooms")}</Button>
        </View>
      </Card>
    </StaySetupChrome>
  );
}
