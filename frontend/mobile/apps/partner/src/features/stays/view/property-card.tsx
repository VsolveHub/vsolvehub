import { PlanLimitLink } from "./plan-limit-link";
import {planErrorText} from "./plan-errors";
// Ported from frontend/apps/partner/features/stays/view/property-card.tsx. "Edit details" and "Building photos" open inside the card, as on the website;
// visiting hours expand inside the card.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import {
  COLOR_TOKENS,
  PhotoViewer,
  Text,
  WholePhoto,
  cn,
  useSwipe,
  useT,
  formatMoney,
} from "@vsolve/mobile-ui";
import {
  Archive,
  Expand,
  ChevronLeft,
  ChevronRight,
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
import { Modal, Pressable, ScrollView, View, useWindowDimensions, type ViewInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  type StayProperty,
  type StayPropertyAction,
  type StayTaxonomyVariant,
  startingPrice,
  stayListingStatus,
} from "../model";
import { partnerStayPropertyAction } from "../queries";
import { VisitingHours } from "./visiting-hours";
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

type Panel = "details" | "photos" | "visits" | null;

export function PropertyCard({
  property,
  variant,
  onManageRooms,

}: {
  property: StayProperty;
  /** The property type's questions and facilities, which "Edit details" asks again. */
  variant: StayTaxonomyVariant | undefined;
  onManageRooms: (property: StayProperty) => void;
  onVisitingHours: (property: StayProperty) => void;
}) {
  const t = useT();
  const wide = useWindowDimensions().width >= 640;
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
  const photos = (building.length > 0 ? building : rooms.flatMap(unit => (unit.media ?? []).map(item => item.url))).filter(Boolean);

  const menuItems: MenuEntry[] = [
    { label: t("stays.card.editDetails"), Icon: Pencil, onPress: () => toggle("details") },
    { label: t("stays.card.buildingPhotos"), Icon: Images, onPress: () => toggle("photos") },
    { label: t("stays.card.roomTypes"), Icon: BedDouble, onPress: () => router.push(stepPath(property.id, "rooms")) },
    { label: t("stays.visitingHours.heading"), Icon: Clock3, onPress: () => toggle("visits") },
  ];
  if (approved && property.listing_status === "LIVE") {
    menuItems.push({ label: t("stays.card.pause"), Icon: PauseCircle, onPress: () => act.mutate("pause") });
  }
  if (approved && property.listing_status === "PAUSED") {
    menuItems.push({ label: t("stays.card.resume"), Icon: PlayCircle, onPress: () => act.mutate("resume") });
  }
  menuItems.push({ label: t("stays.card.archive"), Icon: Archive, onPress: () => act.mutate("archive"), danger: true });

  return (
    <Card padding="none">
      <View className={wide ? "flex-row" : "flex-col"}>
      <View style={wide ? {width:240, minHeight:180} : {aspectRatio:4/3}} className={cn("relative overflow-hidden bg-surface-sunken", wide ? "rounded-l-card" : "rounded-t-card")}>
          <CardPhotos photos={photos} captions={building.length > 0 ? [...(property.media ?? [])].sort((a,b)=>(a.display_order ?? 0)-(b.display_order ?? 0)).filter(item=>Boolean(item.url)).map(item=>item.caption || property.title) : rooms.flatMap(unit=>(unit.media ?? []).filter(item=>Boolean(item.url)).map(()=>unit.name))} title={property.title} />
        <View className="absolute right-2 top-2"><Badge tone={status.tone}>{status.label}</Badge></View>
      </View>
      <View className={cn("gap-3 p-4",wide && "flex-1")}>
        <View className={cn("gap-2",wide && "flex-row items-start justify-between gap-3")}>
          <View className={cn("flex-row flex-wrap items-center gap-2", wide && "flex-1 pt-1")}>
            <Text className="shrink text-lg font-semibold text-navy-900">{property.title}</Text>
            {property.is_featured && <Badge tone="warning">{t("stays.plans.featuredBadge")}</Badge>}
          </View>
      {/* One clear next step on the left, everything else under Manage on the right. */}
      <View className="flex-row items-center justify-between gap-2">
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
        {!archived ? <ManageMenu title={property.title} items={menuItems} disabled={false} /> : null}
      </View>

        </View>
        <View className="gap-1">
          {property.location_text ? <View className="flex-row items-center gap-1"><MapPin size={14} color={COLOR_TOKENS.textSecondary} /><Text className="min-w-0 shrink text-sm text-text-secondary">{property.location_text}</Text></View> : null}
          <Text className="text-sm text-text-secondary">{from ? `${t("stays.card.fromPrice", { price: formatMoney(from.amount_paise), period: t(`stays.price.per.${from.period}`) })} · ` : ""}{t("stays.card.roomsAvailable", { available: rooms.reduce((n, unit) => n + (unit.available_count ?? 0), 0), total: rooms.reduce((n, unit) => n + (unit.quantity ?? 0), 0) })}</Text>
          {note ? <Text className="text-xs text-text-secondary">{note}</Text> : null}
          {(property.unlocks_30d ?? 0) > 0 ? <Text className="text-xs font-semibold text-success-text">{t("stays.plans.unlocks30d", {n:property.unlocks_30d ?? 0})}</Text> : null}
          {approved && !archived && !property.contact_consent_at ? (
            <Pressable accessibilityRole="checkbox" accessibilityLabel={t("stays.consent.label")} accessibilityState={{checked:false, disabled:act.isPending}} disabled={act.isPending} onPress={()=>act.mutate("share-contact")} className="flex-row items-start gap-2">
              <View style={{width:13,height:13, backgroundColor:COLOR_TOKENS.surface,borderColor:COLOR_TOKENS.lineStrong}} className="mt-1 items-center justify-center rounded-sm border" />
              <View className="flex-1"><Text className="text-sm font-semibold text-text">{t("stays.consent.label")}</Text><Text className="text-xs text-text-secondary">{t("stays.consent.setupHelp")}</Text></View>
            </Pressable>
          ) : null}
          {(property.moderation_status === "REJECTED" || property.moderation_status === "REMOVED") && property.moderation_reason ? <Text className="text-sm text-danger-text">{property.moderation_reason}</Text> : null}
        </View>
        {actionError ? (
          <View>
            <Text accessibilityRole="alert" className="text-sm text-danger-text">{planErrorText(act.error,t) ?? actionError}</Text>
            <PlanLimitLink error={act.error} />
          </View>
        ) : null}
      </View>
      </View>
      {panel === "visits" ? <View className="border-t border-line p-4"><VisitingHours property={property} frame={(form, {save, saving, saved, error}) => <View className="gap-4">{form}{error ? <Text className="text-sm text-danger-text">{error}</Text> : null}{saved ? <Text className="text-sm text-success-text">{t("stays.visitingHours.saved")}</Text> : null}<Button size="sm" loading={saving} onPress={save}>{t("stays.visitingHours.save")}</Button></View>} /></View> : null}
      {panel === "details" ? (
        <PropertyDetailsPanel key={property.id} property={property} variant={variant} onClose={() => setPanel(null)} />
      ) : null}
      {panel === "photos" ? <PropertyPhotosPanel property={property} /> : null}
    </Card>
  );
}

/** Whole photos: a phone swipes between them and taps one to see it full screen. */
function CardPhotos({ photos, captions, title }: { photos: string[]; captions: string[]; title: string }) {
  const t = useT();
  const wide = useWindowDimensions().width >= 640;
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
        <Text className="text-center text-sm text-text-muted">{t("stays.carousel.noPhoto")}</Text>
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
        <WholePhoto src={url} alt={captions[current] || title} className="flex-1" />
      </Pressable>
      {wide && photos.length > 1 ? <><Pressable accessibilityRole="button" accessibilityLabel={t("stays.carousel.previous")} onPress={()=>go(-1)} className="absolute left-2 top-1/2 size-9 items-center justify-center rounded-full border border-line bg-surface/90"><ChevronLeft size={16} color={COLOR_TOKENS.text}/></Pressable><Pressable accessibilityRole="button" accessibilityLabel={t("stays.carousel.next")} onPress={()=>go(1)} className="absolute right-2 top-1/2 size-9 items-center justify-center rounded-full border border-line bg-surface/90"><ChevronRight size={16} color={COLOR_TOKENS.text}/></Pressable></> : null}
      <View pointerEvents="none" className="absolute bottom-2 left-2 flex-row items-center gap-1 rounded-control border border-line bg-surface/90 px-2 py-0.5"><Expand size={12} color={COLOR_TOKENS.textSecondary} />{photos.length > 1 ? <Text className="text-[11px] font-semibold text-text-secondary">{`${current + 1} / ${photos.length}`}</Text> : null}</View>
      <PhotoViewer
        open={viewerOpen}
        onOpenChange={setViewerOpen}
        photos={photos.map((photo, index) => ({ url: photo, alt: captions[index] || title }))}
        index={current}
        onIndexChange={setIndex}
        title={title}
      />
    </View>
  );
}

type MenuEntry = { label: string; Icon: LucideIcon; onPress: () => void; danger?: boolean };

const MENU_WIDTH = 240;
const MENU_GAP = 6;
const MENU_EDGE = 8;

/** The website's "Manage" drop-down. It floats in a modal so no card or list clips it. */
function ManageMenu({ title, items, disabled }: { title: string; items: MenuEntry[]; disabled: boolean }) {
  const t = useT();
  const screen = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const button = useRef<ViewInstance>(null);
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState({ top: 0, bottom: 0, right: 16 });
  const [height, setHeight] = useState(0);

  const show = () => {
    button.current?.measureInWindow((x, y, width, buttonHeight) =>
      setAnchor({ top: y, bottom: y + buttonHeight, right: Math.max(screen.width - x - width, 8) }),
    );
    setOpen(true);
  };

  // Below the button where it fits, above it where it does not, and always clear of the status bar
  // and the phone's own navigation buttons.
  const highest = insets.top + MENU_EDGE;
  const lowest = screen.height - insets.bottom - MENU_EDGE;
  const below = anchor.bottom + MENU_GAP;
  const above = anchor.top - MENU_GAP - height;
  const top =
    below + height <= lowest ? below : above >= highest ? above : Math.max(highest, lowest - height);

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
        <ChevronDown size={16} color={COLOR_TOKENS.text} style={{transform:[{rotate:open ? "180deg" : "0deg"}]}} />
      </Pressable>
      <Modal visible={open} transparent animationType="none" statusBarTranslucent onRequestClose={() => setOpen(false)}>
        <Pressable accessibilityLabel={t("common.close")} onPress={() => setOpen(false)} className="absolute inset-0" />
        <View
          onLayout={(event) => setHeight(event.nativeEvent.layout.height)}
          style={{ width: MENU_WIDTH, right: anchor.right, top, maxHeight: lowest - highest }}
          className="absolute rounded-card border border-line bg-surface p-1.5 shadow-lg"
        >
          <ScrollView bounces={false} showsVerticalScrollIndicator={false}>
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
          </ScrollView>
        </View>
      </Modal>
    </>
  );
}
