import { Card , Badge , Button } from "./stays-controls";
import { Dialog, Text, useT, COLOR_TOKENS } from "@vsolve/mobile-ui";
import { useState } from "react";
import { Pressable, View, useWindowDimensions } from "react-native";
import { Image } from "expo-image";
import { useRouter } from "expo-router";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  MapPin,
  MoreHorizontal,
} from "lucide-react-native";

import {
  type StayProperty,
  type StayPropertyAction,
  formatPaise,
  ratePeriodSuffix,
  stayListingStatus,
} from "../model";
import { partnerStayPropertyAction } from "../queries";

/** What the host sees about where the property stands and what they can do next. */
function statusNote(property: StayProperty): string | null {
  const activeRooms = (property.units ?? []).filter((unit) => unit.is_active !== false).length;
  if (property.listing_status === "ARCHIVED") {
    return "Archived. Guests can't see it. Restore it to bring it back.";
  }
  switch (property.moderation_status) {
    case "DRAFT":
      return activeRooms > 0
        ? "Ready when you are — publish to show it to guests."
        : "Add at least one room, then publish.";
    case "PENDING":
      return "Guests pay upfront for this property, so our team checks your first paid-booking listing once. After that, your listings go live straight away.";
    case "REJECTED":
      return "Fix what our team asked for, then publish again.";
    case "REMOVED":
      return "Removed by VSolve. Contact support if you think this is a mistake.";
    default:
      return property.listing_status === "PAUSED"
        ? "Paused. Guests cannot find or book it; existing bookings go ahead as planned."
        : null;
  }
}

export function PropertyCard({
  property,
  onEditDetails,
  onManageRooms,
  onVisitingHours,
  onManagePhotos,
}: {
  property: StayProperty;
  onEditDetails: (property: StayProperty) => void;
  onManageRooms: (property: StayProperty) => void;
  onVisitingHours: (property: StayProperty) => void;
  onManagePhotos?: (property: StayProperty) => void;
}) {
  const t = useT();
  const router = useRouter();
  const wide = useWindowDimensions().width >= 640;
  const qc = useQueryClient();
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const [confirmPauseOpen, setConfirmPauseOpen] = useState(false);
  const [confirmArchiveOpen, setConfirmArchiveOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionsOpen, setActionsOpen] = useState(false);

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["partner-stay-properties"] });
    void qc.invalidateQueries({ queryKey: ["partner-stays"] });
  };

  const act = useMutation({
    mutationFn: (action: StayPropertyAction) => partnerStayPropertyAction(property.id, action),
    onSuccess: () => {
      setActionError(null);
      setConfirmPauseOpen(false);
      setConfirmArchiveOpen(false);
      invalidate();
    },
    onError: (err: any) => setActionError(err?.message || "Failed to perform action"),
  });

  const status = stayListingStatus(property);
  const media = [...(property.media ?? [])].sort(
    (a, b) => (a.display_order ?? 0) - (b.display_order ?? 0),
  );
  const rooms = property.units ?? [];
  const activeRooms = rooms.filter((unit) => unit.is_active !== false);

  const cheapest = activeRooms.reduce<number | null>(
    (lowest, unit) =>
      lowest === null || unit.nightly_rate_paise < lowest ? unit.nightly_rate_paise : lowest,
    null,
  );

  const totalAvailableRooms = rooms.reduce((n, unit) => n + (unit.available_count ?? 0), 0);
  const totalRoomUnits = rooms.reduce((n, unit) => n + (unit.quantity ?? 0), 0);

  const approved = property.moderation_status === "APPROVED";
  const archived = property.listing_status === "ARCHIVED";
  const canPublish =
    !archived &&
    (property.moderation_status === "DRAFT" || property.moderation_status === "REJECTED");
  const note = statusNote(property);

  // Photos fallback: building photos first; direct image_urls second; room photos third.
  const directUrls = (property.image_urls ?? [])
    .filter(Boolean)
    .map((url, i) => ({ id: `img-${i}`, url }));

  const photoSlides: { id: string; url: string }[] =
    media.length > 0
      ? media.filter((m) => Boolean(m.url)).map((m) => ({ id: m.id, url: m.url }))
      : directUrls.length > 0
        ? directUrls
        : rooms.flatMap((unit) =>
            (unit.media ?? []).filter((m) => Boolean(m.url)).map((m) => ({ id: m.id, url: m.url })),
          );

  const currentSlide = photoSlides[activePhotoIndex] || photoSlides[0];

  const handlePrev = () => {
    if (photoSlides.length > 1) {
      setActivePhotoIndex((prev) => (prev - 1 + photoSlides.length) % photoSlides.length);
    }
  };

  const handleNext = () => {
    if (photoSlides.length > 1) {
      setActivePhotoIndex((prev) => (prev + 1) % photoSlides.length);
    }
  };

  return (
    <>
      <Card padding="none" className="overflow-hidden shadow-sm">
        <View style={{ flexDirection: wide ? "row" : "column" }}>
          <View className="relative overflow-hidden bg-surface-sunken" style={wide ? { width: 240, minHeight: 180 } : { width: "100%", aspectRatio: 4 / 3 }}>
            {currentSlide?.url ? <Image source={{ uri: currentSlide.url }} style={{ position: "absolute", width: "100%", height: "100%" }} contentFit="cover" accessibilityLabel={property.title} /> : <View className="flex-1 items-center justify-center"><Text className="text-sm text-text-muted">{t("screens.noPhotosYet")}</Text></View>}
            {photoSlides.length > 1 && <><Pressable accessibilityRole="button" accessibilityLabel={t("stays.carousel.previous")} onPress={handlePrev} className="absolute left-2 top-1/2 size-8 items-center justify-center rounded-full border border-line bg-surface" style={{ transform: [{ translateY: -16 }] }}><ChevronLeft size={16} color={COLOR_TOKENS.textLink} /></Pressable><Pressable accessibilityRole="button" accessibilityLabel={t("stays.carousel.next")} onPress={handleNext} className="absolute right-2 top-1/2 size-8 items-center justify-center rounded-full border border-line bg-surface" style={{ transform: [{ translateY: -16 }] }}><ChevronRight size={16} color={COLOR_TOKENS.textLink} /></Pressable><View className="absolute bottom-2 left-2 rounded-control border border-line bg-surface px-1.5 py-0.5"><Text className="text-xs font-semibold text-text-secondary">{activePhotoIndex + 1} / {photoSlides.length}</Text></View></>}
            <View className="absolute right-2 top-2"><Badge tone={status.tone}>{status.label}</Badge></View>
          </View>
          <View className="min-w-0 flex-1 gap-3 p-4">
            <View className="gap-1"><Text className="text-base font-semibold text-navy-900">{property.title}</Text>{property.location_text && <View className="flex-row items-center gap-1"><MapPin size={14} color={COLOR_TOKENS.textSecondary} /><Text className="shrink text-sm leading-5 text-text-secondary">{property.location_text}</Text></View>}<Text className="text-sm leading-5 text-text-secondary">{cheapest !== null ? `From ${formatPaise(cheapest)} ${ratePeriodSuffix(property.price_period)} · ` : ""}{totalAvailableRooms} of {totalRoomUnits} {t("screens.roomsAvailable")}</Text>{note && <Text className="text-xs leading-4 text-text-secondary">{note}</Text>}{(property.moderation_status === "REJECTED" || property.moderation_status === "REMOVED") && property.moderation_reason && <Text className="text-sm text-danger-text">{property.moderation_reason}</Text>}</View>
            <View className="flex-row flex-wrap items-center gap-2">
              {canPublish && <Button size="sm" disabled={act.isPending || activeRooms.length === 0} onPress={() => act.mutate("publish")}>{act.isPending ? t("stays.card.publishing") : t("stays.card.publish")}</Button>}
              {approved && property.listing_status === "LIVE" && <Button size="sm" variant="outline" disabled={act.isPending} onPress={() => act.mutate("pause")}>{t("stays.card.pause")}</Button>}
              {approved && property.listing_status === "PAUSED" && <Button size="sm" disabled={act.isPending} onPress={() => act.mutate("resume")}>{t("stays.card.resume")}</Button>}
              {!archived ? <><Button size="sm" variant="secondary" onPress={() => onManageRooms(property)}>{t("stays.card.rooms")}</Button><Button size="sm" variant="outline" onPress={() => onEditDetails(property)}>{t("stays.card.editDetails")}</Button></> : null}
              <Pressable accessibilityRole="button" accessibilityLabel="More property actions" accessibilityState={{ expanded: actionsOpen }} onPress={() => setActionsOpen((open) => !open)} className="size-9 items-center justify-center rounded-control border border-line bg-surface"><MoreHorizontal size={20} color={COLOR_TOKENS.textLink} /></Pressable>
            </View>
            {actionsOpen && <View className="flex-row flex-wrap gap-2 rounded-control bg-surface-sunken p-2">
              {!archived ? <><Button size="sm" variant="outline" onPress={() => { setActionsOpen(false); router.push(`/stays/properties/${property.id}/setup`); }}>Floors, inventory & booking setup</Button><Button size="sm" variant="outline" onPress={() => { setActionsOpen(false); onManagePhotos?.(property); }}>{t("stays.card.buildingPhotos")}</Button><Button size="sm" variant="outline" onPress={() => { setActionsOpen(false); onVisitingHours(property); }}>{t("stays.visitingHours.heading")}</Button><Button size="sm" variant="ghost" disabled={act.isPending} onPress={() => { setActionsOpen(false); act.mutate("archive"); }}>{t("stays.card.archive")}</Button></> : <Button size="sm" variant="outline" disabled={act.isPending} onPress={() => { setActionsOpen(false); act.mutate("restore"); }}>{t("stays.card.restore")}</Button>}
            </View>}
            {actionError && <Text accessibilityRole="alert" className="text-sm text-danger-text">{actionError}</Text>}
          </View>
        </View>
      </Card>


      {/* Two-step confirm: Pause */}
      <Dialog
        open={confirmPauseOpen}
        onOpenChange={setConfirmPauseOpen}
        title={t("screens.pauseThisStay")}
        description={t("screens.guestsWonTBeAbleTo")}
      >
        <View className="flex-row justify-end gap-2 pt-3">
          <Button variant="ghost" size="sm" onPress={() => setConfirmPauseOpen(false)}>
            <Text className="text-xs font-semibold text-text">{t("screens.keepLive")}</Text>
          </Button>
          <Button
            variant="primary"
            size="sm"
            onPress={() => act.mutate("pause")}
            disabled={act.isPending}
          >
            <Text className="text-xs font-bold text-white">
              {act.isPending ? "Pausing…" : "Pause Listing"}
            </Text>
          </Button>
        </View>
      </Dialog>

      {/* Two-step confirm: Archive */}
      <Dialog
        open={confirmArchiveOpen}
        onOpenChange={setConfirmArchiveOpen}
        title={t("screens.archiveThisProperty")}
        description={t("screens.archivingHidesThePropertyFromAll")}
      >
        <View className="flex-row justify-end gap-2 pt-3">
          <Button variant="ghost" size="sm" onPress={() => setConfirmArchiveOpen(false)}>
            <Text className="text-xs font-semibold text-text">{t("common.cancel")}</Text>
          </Button>
          <Button
            variant="primary"
            size="sm"
            onPress={() => act.mutate("archive")}
            disabled={act.isPending}
          >
            <Text className="text-xs font-bold text-white">
              {act.isPending ? "Archiving…" : "Archive"}
            </Text>
          </Button>
        </View>
      </Dialog>
    </>
  );
}
