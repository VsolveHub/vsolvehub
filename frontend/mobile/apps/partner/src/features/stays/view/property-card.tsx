// Ported from frontend/apps/partner/features/stays/view/property-card.tsx, laid out as a compact
// row in the app. "Edit details" and "Building photos" open inside the card, as on the website;
// visiting hours keep their sheet.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { COLOR_TOKENS, PhotoViewer, Text, WholePhoto, cn, useSwipe, useT } from "@vsolve/mobile-ui";
import {
  Archive,
  BedDouble,
  ChevronDown,
  Clock3,
  Images,
  MapPin,
  PauseCircle,
  Pencil,
  PlayCircle,
  type LucideIcon,
} from "lucide-react-native";
import { useRef, useState } from "react";
import { Modal, Pressable, View, useWindowDimensions, type ViewInstance } from "react-native";

import {
  type StayProperty,
  type StayPropertyAction,
  type StayTaxonomyVariant,
  formatPaise,
  startingPrice,
  stayListingStatus,
} from "../model";
import { partnerStayPropertyAction } from "../queries";
import { PropertyDetailsPanel, PropertyPhotosPanel } from "./property-card-panels";
import { firstOpenStep, stepPath } from "./setup-status";
import { Badge, Button, Card } from "./stays-controls";

/** What the host sees about where the property stands and what they can do next. */
function statusNote(property: StayProperty, t: ReturnType<typeof useT>): string | null {
  const activeRooms = (property.units ?? []).filter((unit) => unit.is_active !== false).length;
  if (property.listing_status === "ARCHIVED") return t("stays.card.note.archived");
  switch (property.moderation_status) {
    case "DRAFT":
      return activeRooms > 0 ? t("stays.card.note.draftReady") : t("stays.card.note.draftNoRooms");
    case "PENDING":
      return t("stays.card.note.pending");
    case "REJECTED":
      return t("stays.card.note.rejected");
    case "REMOVED":
      return t("stays.card.note.removed");
    default:
      return property.listing_status === "PAUSED" ? t("stays.card.note.paused") : null;
  }
}

type Panel = "details" | "photos" | null;

export function PropertyCard({
  property,
  variant,
  onManageRooms,
  onVisitingHours,
}: {
  property: StayProperty;
  /** The property type's questions and facilities, which "Edit details" asks again. */
  variant: StayTaxonomyVariant | undefined;
  onManageRooms: (property: StayProperty) => void;
  onVisitingHours: (property: StayProperty) => void;
}) {
  const t = useT();
  const qc = useQueryClient();
  const router = useRouter();
  const [actionError, setActionError] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const toggle = (next: Exclude<Panel, null>) => setPanel((current) => (current === next ? null : next));

  const act = useMutation({
    mutationFn: (action: StayPropertyAction) => partnerStayPropertyAction(property.id, action),
    onSuccess: () => {
      setActionError(null);
      void qc.invalidateQueries({ queryKey: ["partner-stay-properties"] });
      void qc.invalidateQueries({ queryKey: ["partner-stays"] });
    },
    onError: (err: Error) => setActionError(err.message),
  });

  const status = stayListingStatus(property, t);
  const rooms = property.units ?? [];
  const from = startingPrice(property);
  const approved = property.moderation_status === "APPROVED";
  const archived = property.listing_status === "ARCHIVED";
  const unpublished =
    !archived && (property.moderation_status === "DRAFT" || property.moderation_status === "REJECTED");
  const note = statusNote(property, t);

  // Building photos first; direct image_urls second; with neither, the room photos stand in.
  const building = [...(property.media ?? [])]
    .sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0))
    .map((item) => item.url);
  const direct = property.image_urls ?? [];
  const photos = (
    building.length > 0
      ? building
      : direct.length > 0
        ? direct
        : rooms.flatMap((unit) => (unit.media ?? []).map((item) => item.url))
  ).filter(Boolean);

  const menuItems: MenuEntry[] = [
    { label: t("stays.card.editDetails"), Icon: Pencil, onPress: () => toggle("details") },
    { label: t("stays.card.buildingPhotos"), Icon: Images, onPress: () => toggle("photos") },
    { label: t("stays.card.roomTypes"), Icon: BedDouble, onPress: () => router.push(stepPath(property.id, "rooms")) },
    { label: t("stays.visitingHours.heading"), Icon: Clock3, onPress: () => onVisitingHours(property) },
  ];
  if (approved && property.listing_status === "LIVE") {
    menuItems.push({ label: t("stays.card.pause"), Icon: PauseCircle, onPress: () => act.mutate("pause") });
  }
  if (approved && property.listing_status === "PAUSED") {
    menuItems.push({ label: t("stays.card.resume"), Icon: PlayCircle, onPress: () => act.mutate("resume") });
  }
  menuItems.push({ label: t("stays.card.archive"), Icon: Archive, onPress: () => act.mutate("archive"), danger: true });

  return (
    <Card padding="none" className="gap-3 p-3 shadow-sm">
      <View className="flex-row gap-3">
        <View className="relative size-24 overflow-hidden rounded-control bg-surface-sunken">
          <CardPhotos photos={photos} title={property.title} />
        </View>
        <View className="min-w-0 flex-1 gap-1">
          <Text numberOfLines={2} className="text-base font-semibold text-navy-900">{property.title}</Text>
          <Badge tone={status.tone}>{status.label}</Badge>
          {property.location_text ? (
            <View className="flex-row items-center gap-1">
              <MapPin size={12} color={COLOR_TOKENS.textSecondary} />
              <Text numberOfLines={1} className="min-w-0 flex-1 text-xs text-text-secondary">{property.location_text}</Text>
            </View>
          ) : null}
          <Text className="text-xs text-text-secondary">
            {from
              ? `${t("stays.card.fromPrice", { price: formatPaise(from.amount_paise), period: t(`stays.price.per.${from.period}`) })} · `
              : ""}
            {t("stays.card.roomsAvailable", {
              available: rooms.reduce((n, unit) => n + (unit.available_count ?? 0), 0),
              total: rooms.reduce((n, unit) => n + (unit.quantity ?? 0), 0),
            })}
          </Text>
        </View>
      </View>
      {note ? <Text className="text-xs text-text-secondary">{note}</Text> : null}
      {(property.moderation_status === "REJECTED" || property.moderation_status === "REMOVED") && property.moderation_reason ? (
        <Text className="text-sm text-danger-text">{property.moderation_reason}</Text>
      ) : null}
      {actionError ? (
        <Text accessibilityRole="alert" className="text-sm text-danger-text">{actionError}</Text>
      ) : null}
      {/* One clear next step on the left, everything else under Manage on the right. */}
      <View className="flex-row items-center justify-between gap-2 border-t border-line pt-3">
        {archived ? (
          <Button size="sm" variant="outline" disabled={act.isPending} onPress={() => act.mutate("restore")}>
            {t("stays.card.restore")}
          </Button>
        ) : unpublished ? (
          <Button size="sm" onPress={() => router.push(stepPath(property.id, firstOpenStep(property)))}>
            {t("stays.card.setup.finish")}
          </Button>
        ) : (
          <Button size="sm" variant="secondary" onPress={() => onManageRooms(property)}>
            {t("stays.card.rooms")}
          </Button>
        )}
        {!archived ? <ManageMenu title={property.title} items={menuItems} disabled={act.isPending} /> : null}
      </View>
      {panel === "details" ? (
        <PropertyDetailsPanel key={property.id} property={property} variant={variant} onClose={() => setPanel(null)} />
      ) : null}
      {panel === "photos" ? <PropertyPhotosPanel property={property} /> : null}
    </Card>
  );
}

/** Whole photos: a phone swipes between them and taps one to see it full screen. */
function CardPhotos({ photos, title }: { photos: string[]; title: string }) {
  const t = useT();
  const [index, setIndex] = useState(0);
  const [viewerOpen, setViewerOpen] = useState(false);
  const current = Math.min(index, Math.max(photos.length - 1, 0));
  const go = (delta: number) => {
    if (photos.length > 1) setIndex((current + delta + photos.length) % photos.length);
  };
  const swipe = useSwipe({ onPrevious: () => go(-1), onNext: () => go(1) });
  const url = photos[current];

  if (!url) {
    return (
      <View className="flex-1 items-center justify-center">
        <Text className="text-center text-xs text-text-muted">{t("screens.noPhotosYet")}</Text>
      </View>
    );
  }
  return (
    <View className="absolute inset-0" {...swipe.panHandlers}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("stays.carousel.openFullScreen", { n: current + 1, total: photos.length })}
        onPress={() => setViewerOpen(true)}
        className="flex-1"
      >
        <WholePhoto src={url} alt={title} className="flex-1" />
      </Pressable>
      <PhotoViewer
        open={viewerOpen}
        onOpenChange={setViewerOpen}
        photos={photos.map((photo) => ({ url: photo, alt: title }))}
        index={current}
        onIndexChange={setIndex}
        title={title}
      />
    </View>
  );
}

type MenuEntry = { label: string; Icon: LucideIcon; onPress: () => void; danger?: boolean };

const MENU_WIDTH = 240;

/** The website's "Manage" drop-down. It floats in a modal so no card or list clips it. */
function ManageMenu({ title, items, disabled }: { title: string; items: MenuEntry[]; disabled: boolean }) {
  const t = useT();
  const screen = useWindowDimensions();
  const button = useRef<ViewInstance>(null);
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState({ top: 0, right: 16 });
  const [height, setHeight] = useState(0);

  const show = () => {
    button.current?.measureInWindow((x, y, width, buttonHeight) =>
      setAnchor({ top: y + buttonHeight + 6, right: Math.max(screen.width - x - width, 8) }),
    );
    setOpen(true);
  };

  return (
    <>
      <Pressable
        ref={button}
        accessibilityRole="button"
        accessibilityLabel={t("stays.card.moreActions", { name: title })}
        accessibilityState={{ expanded: open, disabled }}
        disabled={disabled}
        onPress={show}
        className="h-9 flex-row items-center gap-1 rounded-control border border-line bg-surface px-3"
      >
        <Text className="text-sm font-semibold text-navy-900">{t("stays.card.manage")}</Text>
        <ChevronDown size={16} color={COLOR_TOKENS.textLink} />
      </Pressable>
      <Modal visible={open} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setOpen(false)}>
        <Pressable accessibilityLabel={t("common.close")} onPress={() => setOpen(false)} className="absolute inset-0" />
        <View
          onLayout={(event) => setHeight(event.nativeEvent.layout.height)}
          style={{ width: MENU_WIDTH, right: anchor.right, top: Math.min(anchor.top, screen.height - height - 8) }}
          className="absolute rounded-card border border-line bg-surface p-1.5 shadow-lg"
        >
          {items.map(({ label, Icon, onPress, danger }) => (
            <View key={label}>
              {/* Set apart, so it is not tapped on the way to something else. */}
              {danger ? <View className="my-1 h-px bg-line" /> : null}
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setOpen(false);
                  onPress();
                }}
                className="min-h-12 flex-row items-center gap-3 rounded-control px-3 active:bg-surface-sunken"
              >
                <Icon size={18} color={danger ? COLOR_TOKENS.dangerText : COLOR_TOKENS.textSecondary} />
                <Text className={cn("min-w-0 flex-1 text-sm font-semibold", danger ? "text-danger-text" : "text-navy-900")}>
                  {label}
                </Text>
              </Pressable>
            </View>
          ))}
        </View>
      </Modal>
    </>
  );
}
