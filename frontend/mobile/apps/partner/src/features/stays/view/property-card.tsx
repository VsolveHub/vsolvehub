import { Card , Badge , Button } from "./stays-controls";
import { PhotoViewer, Sheet, Text, cn, useT, COLOR_TOKENS } from "@vsolve/mobile-ui";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { PanResponder, Pressable, View, useWindowDimensions } from "react-native";
import { Image } from "expo-image";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  BedDouble,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Expand,
  Images,
  MapPin,
  Pencil,
  PauseCircle,
  PlayCircle,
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

/**
 * The building's photos, whole, over a blurred copy of themselves (the website never crops them).
 * A phone swipes between them; the arrows are for a wide screen, as on the website.
 */
function PhotoStage({
  slides,
  label,
  wide,
  badge,
}: {
  slides: { id: string; url: string }[];
  label: string;
  wide: boolean;
  badge: ReactNode;
}) {
  const t = useT();
  const [index, setIndex] = useState(0);
  const [viewerOpen, setViewerOpen] = useState(false);
  const safeIndex = Math.min(index, Math.max(slides.length - 1, 0));
  const count = slides.length;
  const go = (delta: number) => {
    if (count < 2) return;
    setIndex((current) => (Math.min(current, count - 1) + delta + count) % count);
  };
  const goRef = useRef(go);
  goRef.current = go;
  const swipe = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_event, gesture) =>
          Math.abs(gesture.dx) > 12 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
        onPanResponderRelease: (_event, gesture) => {
          if (gesture.dx <= -40) goRef.current(1);
          else if (gesture.dx >= 40) goRef.current(-1);
        },
        // A tap, not a swipe, opens the photo full screen.
        onStartShouldSetPanResponder: () => false,
      }),
    [],
  );
  const current = slides[safeIndex];

  return (
    <View
      accessibilityLabel={t("stays.carousel.photosAriaLabel", { label })}
      className="relative aspect-[4/3] overflow-hidden bg-surface-sunken sm:aspect-auto sm:min-h-[180px] sm:w-[240px]"
      {...swipe.panHandlers}
    >
      {current?.url ? (
        <>
          <Image source={{ uri: current.url }} blurRadius={24} contentFit="cover" style={{ position: "absolute", width: "100%", height: "100%" }} />
          <Image source={{ uri: current.url }} contentFit="contain" accessibilityLabel={label} style={{ position: "absolute", width: "100%", height: "100%" }} />
        </>
      ) : (
        <View className="flex-1 items-center justify-center">
          <Text className="text-sm text-text-muted">{t("stays.carousel.noPhoto")}</Text>
        </View>
      )}

      {current?.url ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("stays.carousel.openFullScreen", { n: safeIndex + 1, total: count })}
          onPress={() => setViewerOpen(true)}
          style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0 }}
        />
      ) : null}

      {count > 1 && wide ? (
        <>
          <Pressable accessibilityRole="button" accessibilityLabel={t("stays.carousel.previous")} onPress={() => go(-1)} className="absolute left-2 top-1/2 -mt-[18px] size-9 items-center justify-center rounded-full border border-line bg-surface/90">
            <ChevronLeft size={16} color={COLOR_TOKENS.text} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={t("stays.carousel.next")} onPress={() => go(1)} className="absolute right-2 top-1/2 -mt-[18px] size-9 items-center justify-center rounded-full border border-line bg-surface/90">
            <ChevronRight size={16} color={COLOR_TOKENS.text} />
          </Pressable>
        </>
      ) : null}

      {current?.url ? (
        <View pointerEvents="none" className="absolute bottom-2 left-2 flex-row items-center gap-1 rounded-control border border-line bg-surface/90 px-2 py-0.5">
          <Expand size={12} color={COLOR_TOKENS.textSecondary} />
          {count > 1 ? <Text className="text-[11px] font-semibold text-text-secondary">{safeIndex + 1} / {count}</Text> : null}
        </View>
      ) : null}
      <View className="absolute right-2 top-2">{badge}</View>
      <PhotoViewer
        open={viewerOpen}
        onOpenChange={setViewerOpen}
        photos={slides.map((slide) => ({ url: slide.url, alt: label }))}
        index={safeIndex}
        onIndexChange={setIndex}
        title={label}
      />
    </View>
  );
}

function MenuItem({
  icon,
  children,
  onPress,
  disabled = false,
  tone = "neutral",
}: {
  icon: ReactNode;
  children: string;
  onPress: () => void;
  disabled?: boolean;
  tone?: "neutral" | "danger";
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      className={cn(
        "min-h-12 flex-row items-center gap-3 rounded-control px-3",
        tone === "danger" ? "active:bg-danger-surface" : "active:bg-surface-hover",
        disabled && "opacity-50",
      )}
    >
      <View className="size-5 shrink-0 items-center justify-center">{icon}</View>
      <Text className={cn("min-w-0 flex-1 text-sm font-semibold", tone === "danger" ? "text-danger-text" : "text-navy-900")}>{children}</Text>
    </Pressable>
  );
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
  const wide = useWindowDimensions().width >= 640;
  const qc = useQueryClient();
  const [actionError, setActionError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["partner-stay-properties"] });
    void qc.invalidateQueries({ queryKey: ["partner-stays"] });
  };

  const act = useMutation({
    mutationFn: (action: StayPropertyAction) => partnerStayPropertyAction(property.id, action),
    onSuccess: () => {
      setActionError(null);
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
  const unpublished =
    !archived &&
    (property.moderation_status === "DRAFT" || property.moderation_status === "REJECTED");
  const note = statusNote(property);

  // Photos: building photos first; direct image_urls second; room photos third.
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

  const choose = (action: () => void) => () => {
    setMenuOpen(false);
    action();
  };

  return (
    <>
      <Card padding="none" className="overflow-hidden">
        <View className="sm:flex-row">
          <PhotoStage
            slides={photoSlides}
            label={property.title}
            wide={wide}
            badge={<Badge tone={status.tone}>{status.label}</Badge>}
          />
          <View className="min-w-0 flex-1 gap-3 p-4">
            <View className="gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
              <Text className="min-w-0 shrink text-lg font-semibold text-navy-900 sm:pt-1">{property.title}</Text>
              {/* One clear next step on the left, everything else under Manage on the right. */}
              <View className="w-full shrink-0 flex-row items-center justify-between gap-2 sm:w-auto sm:justify-end">
                {archived ? (
                  <Button size="sm" variant="outline" disabled={act.isPending} onPress={() => act.mutate("restore")}>
                    {t("stays.card.restore")}
                  </Button>
                ) : unpublished ? (
                  <Button size="sm" disabled={act.isPending || activeRooms.length === 0} onPress={() => act.mutate("publish")}>
                    {act.isPending ? t("stays.card.publishing") : t("stays.card.publish")}
                  </Button>
                ) : (
                  <Button size="sm" variant="secondary" onPress={() => onManageRooms(property)}>
                    {t("stays.card.rooms")}
                  </Button>
                )}
                {!archived ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t("stays.card.moreActionsNamed", { name: property.title })}
                    accessibilityState={{ expanded: menuOpen }}
                    onPress={() => setMenuOpen(true)}
                    className="h-9 flex-row items-center gap-1 rounded-control border border-line bg-surface px-3 active:bg-surface-hover"
                  >
                    <Text className="text-sm font-semibold text-navy-900">{t("stays.card.manage")}</Text>
                    <ChevronDown size={16} color={COLOR_TOKENS.text} />
                  </Pressable>
                ) : null}
              </View>
            </View>

            <View className="gap-1">
              {property.location_text ? (
                <View className="flex-row items-center gap-1">
                  <MapPin size={14} color={COLOR_TOKENS.textSecondary} />
                  <Text className="min-w-0 shrink text-sm text-text-secondary">{property.location_text}</Text>
                </View>
              ) : null}
              <Text className="text-sm text-text-secondary">
                {cheapest !== null ? `${t("stays.card.fromPrice", { price: formatPaise(cheapest), period: ratePeriodSuffix(property.price_period) })} · ` : ""}
                {t("stays.card.roomsAvailable", { available: totalAvailableRooms, total: totalRoomUnits })}
              </Text>
              {note ? <Text className="text-xs text-text-secondary">{note}</Text> : null}
              {(property.moderation_status === "REJECTED" || property.moderation_status === "REMOVED") && property.moderation_reason ? (
                <Text className="text-sm text-danger-text">{property.moderation_reason}</Text>
              ) : null}
            </View>

            {actionError ? <Text accessibilityRole="alert" className="text-sm text-danger-text">{actionError}</Text> : null}
          </View>
        </View>
      </Card>

      <Sheet open={menuOpen} onOpenChange={setMenuOpen} title={property.title}>
        <View className="gap-0.5">
          <MenuItem icon={<Pencil size={18} color={COLOR_TOKENS.textSecondary} />} onPress={choose(() => onEditDetails(property))}>{t("stays.card.editDetails")}</MenuItem>
          <MenuItem icon={<Images size={18} color={COLOR_TOKENS.textSecondary} />} onPress={choose(() => (onManagePhotos ?? onEditDetails)(property))}>{t("stays.card.buildingPhotos")}</MenuItem>
          <MenuItem icon={<BedDouble size={18} color={COLOR_TOKENS.textSecondary} />} onPress={choose(() => onManageRooms(property))}>{t("stays.card.roomTypes")}</MenuItem>
          <MenuItem icon={<Clock3 size={18} color={COLOR_TOKENS.textSecondary} />} onPress={choose(() => onVisitingHours(property))}>{t("stays.visitingHours.heading")}</MenuItem>
          {approved && property.listing_status === "LIVE" ? (
            <MenuItem icon={<PauseCircle size={18} color={COLOR_TOKENS.textSecondary} />} disabled={act.isPending} onPress={choose(() => act.mutate("pause"))}>{t("stays.card.pause")}</MenuItem>
          ) : null}
          {approved && property.listing_status === "PAUSED" ? (
            <MenuItem icon={<PlayCircle size={18} color={COLOR_TOKENS.textSecondary} />} disabled={act.isPending} onPress={choose(() => act.mutate("resume"))}>{t("stays.card.resume")}</MenuItem>
          ) : null}
          {/* Set apart, so it is not tapped on the way to something else. */}
          <View className="my-1 h-px bg-line" />
          <MenuItem tone="danger" icon={<Archive size={18} color={COLOR_TOKENS.danger} />} disabled={act.isPending} onPress={choose(() => act.mutate("archive"))}>{t("stays.card.archive")}</MenuItem>
        </View>
      </Sheet>
    </>
  );
}
