import { COLOR_TOKENS, PALETTE, Text } from "@vsolve/mobile-ui";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { webBaseUrl } from "@vsolve/mobile-core";
import {
  ChevronLeft,
  ChevronRight,
  Headphones,
  SlidersHorizontal,
  X,
} from "lucide-react-native";
import { createElement, useState, type ComponentType, type ReactNode } from "react";
import { Modal, Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { resolveImageUrl } from "@/features/catalog/category-artwork";
import { iconForService } from "@/features/catalog/icon-catalogue/service-icon";
import { DESKTOP_BREAKPOINT, useIsLargeDesktop } from "@/lib/responsive";

import { RailLabel } from "./rail-label";
import type { BrowseTile } from "./taxonomy-tiles";

export interface TrustBadgeItem {
  label: string;
  icon: ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;
}

function TileThumb({
  imageUrl,
  iconKey,
  size = 48,
}: {
  imageUrl: string;
  iconKey: string;
  size?: number;
}) {
  const [failed, setFailed] = useState(false);
  const uri = resolveImageUrl(imageUrl);
  if (uri && !failed) {
    return (
      <Image
        source={{ uri }}
        contentFit="cover"
        style={{ width: "100%", height: "100%" }}
        onError={() => setFailed(true)}
      />
    );
  }
  return createElement(iconForService(iconKey || "service"), {
    size: Math.round(size * 0.52),
    color: COLOR_TOKENS.text,
    strokeWidth: 1.8,
  });
}

/** A rail tile's picture as the website draws it: the image alone, or the trade's icon in a box. */
function RailThumb({ tile, px }: { tile: BrowseTile; px: number }) {
  const [failed, setFailed] = useState(false);
  const uri = resolveImageUrl(tile.imageUrl);
  if (uri && !failed) {
    return (
      <Image
        source={{ uri }}
        contentFit="contain"
        style={{ width: px, height: px }}
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <View className="size-12 items-center justify-center overflow-hidden rounded-card bg-surface-sunken">
      {createElement(iconForService(tile.iconKey || "service"), {
        size: 28,
        color: COLOR_TOKENS.textSecondary,
        strokeWidth: 1.6,
      })}
    </View>
  );
}

const SIDEBAR_TILE_CAP = 6;

function sidebarTilesForDisplay(tiles: readonly BrowseTile[], activeSlug: string): BrowseTile[] {
  if (tiles.length <= SIDEBAR_TILE_CAP) return [...tiles];
  const head = tiles.slice(0, SIDEBAR_TILE_CAP);
  if (head.some((tile) => tile.slug === activeSlug)) return head;
  const active = tiles.find((tile) => tile.slug === activeSlug);
  if (!active) return head;
  return [...head.slice(0, SIDEBAR_TILE_CAP - 1), active];
}

function SeeAllTilesModal({
  visible,
  onClose,
  title,
  subtitle,
  tiles,
  onSelectTile,
  isDesktop,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  subtitle: string;
  tiles: readonly BrowseTile[];
  onSelectTile: (slug: string) => void;
  isDesktop: boolean;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View className="flex-1 items-center justify-center bg-black/50 p-4 sm:p-6">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          className="absolute inset-0"
          onPress={onClose}
        />
        <View className="max-h-[82%] w-full max-w-[680px] overflow-hidden rounded-3xl bg-white p-5 sm:p-6 shadow-2xl">
          <View className="flex-row items-start justify-between gap-3 border-b border-line/60 pb-4">
            <View className="flex-1">
              <Text className="text-lg font-extrabold text-navy-900">{title}</Text>
              <Text className="mt-0.5 text-xs font-semibold text-action-strong">{subtitle}</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              onPress={onClose}
              hitSlop={8}
              className="size-9 items-center justify-center rounded-full bg-surface-sunken"
            >
              <X size={16} color={COLOR_TOKENS.text} />
            </Pressable>
          </View>
          <ScrollView className="mt-4" showsVerticalScrollIndicator={false}>
            <View className="flex-row flex-wrap gap-3 pb-2">
              {tiles.map((tile) => (
                <Pressable
                  key={tile.slug}
                  onPress={() => {
                    onSelectTile(tile.slug);
                    onClose();
                  }}
                  className={`${
                    isDesktop ? "w-[23%]" : "w-[47.5%]"
                  } rounded-2xl border border-warm-200 bg-white p-2.5`}
                >
                  <View className="aspect-square w-full items-center justify-center overflow-hidden rounded-xl bg-[#F6F3EE]">
                    <TileThumb imageUrl={tile.imageUrl} iconKey={tile.iconKey} size={72} />
                  </View>
                  <View className="mt-2 flex-row items-center justify-between gap-1">
                    <Text numberOfLines={2} className="flex-1 text-xs font-bold text-navy-900">
                      {tile.name}
                    </Text>
                    <ChevronRight size={14} color={COLOR_TOKENS.text} />
                  </View>
                </Pressable>
              ))}
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

export interface SplitBrowseShellProps {
  sidebarTitle: string;
  sidebarDescription: string;
  selectLabel?: string;
  seeAllLabel?: string;
  seeAllModalTitle: string;
  seeAllModalSubtitle: string;
  backLabel: string;
  backHref?: string;
  headerAction?: ReactNode;
  tiles: readonly BrowseTile[];
  activeTile: BrowseTile;
  onSelectTile: (slug: string) => void;
  sidebarFilters: ReactNode;
  activeFilterCount?: number;
  heroSummary: string;
  trustBadges: readonly TrustBadgeItem[];
  centerToolbar?: ReactNode;
  centerContent: ReactNode;
  drawerOpen: boolean;
  onCloseDrawer: () => void;
  drawerContent: ReactNode;
}

export function SplitBrowseShell({
  sidebarTitle,
  sidebarDescription,
  selectLabel = "Select a category",
  seeAllLabel = "See all categories",
  seeAllModalTitle,
  seeAllModalSubtitle,
  backLabel,
  backHref = "/",
  headerAction,
  tiles,
  activeTile,
  onSelectTile,
  sidebarFilters,
  activeFilterCount = 0,
  heroSummary,
  trustBadges,
  centerToolbar,
  centerContent,
  drawerOpen,
  onCloseDrawer,
  drawerContent,
}: SplitBrowseShellProps) {
  const router = useRouter();
  const isDesktop = useIsLargeDesktop();
  const { width, height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [seeAllOpen, setSeeAllOpen] = useState(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [shellHeight, setShellHeight] = useState(0);

  const isWide400 = width >= 400;
  const isWide420 = width >= 420;
  const isTablet = width >= 640;
  const previewTiles = sidebarTilesForDisplay(tiles, activeTile.slug);
  const mobileFilterSheetHeight = Math.max(
    320,
    Math.min(
      windowHeight * 0.85 - 64,
      shellHeight > 0 ? shellHeight - 128 : windowHeight * 0.85 - 64,
    ),
  );

  if (isDesktop) {
    return (
      <View className="flex-1 bg-warm-50">
        <View className="mx-auto w-full max-w-[1440px] flex-1 flex-row gap-8 px-6 py-5">
          {/* Left Sidebar (fixed 280px, must disable ScrollView's default flexGrow: 1) */}
          <View style={{ width: 280, flexGrow: 0, flexShrink: 0 }}>
            <ScrollView
              showsVerticalScrollIndicator={false}
              style={{ flexGrow: 0 }}
              contentContainerClassName="gap-4 pb-10"
            >
              <View className="flex-row items-center justify-between gap-2">
                <Text className="text-[28px] font-black tracking-tight text-navy-900">
                  {sidebarTitle}
                </Text>
                {headerAction}
              </View>
              <Text className="-mt-2 text-xs leading-relaxed text-text-secondary">
                {sidebarDescription}
              </Text>

              {/* Select a category card */}
              <View className="rounded-2xl border border-warm-200 bg-white p-3.5 shadow-2xs">
                <View className="mb-3 flex-row items-center gap-2">
                  <View className="h-px flex-1 bg-warm-200" />
                  <Text className="text-[11px] font-bold text-text-secondary">{selectLabel}</Text>
                  <View className="h-px flex-1 bg-warm-200" />
                </View>

                <View className="flex-row flex-wrap justify-between gap-y-2.5">
                  {previewTiles.map((tile) => {
                    const isActive = tile.slug === activeTile.slug;
                    return (
                      <Pressable
                        key={tile.slug}
                        onPress={() => onSelectTile(tile.slug)}
                        className={`w-[31%] items-center gap-1.5 rounded-xl p-1.5 ${
                          isActive
                            ? "border-[1.5px] border-action bg-action-surface"
                            : "border border-transparent bg-canvas"
                        }`}
                      >
                        <View className="size-14 items-center justify-center overflow-hidden rounded-lg bg-warm-100">
                          <TileThumb imageUrl={tile.imageUrl} iconKey={tile.iconKey} size={52} />
                        </View>
                        <Text
                          numberOfLines={2}
                          className={`text-center text-[10.5px] font-bold leading-tight ${
                            isActive ? "text-action-strong" : "text-navy-900"
                          }`}
                        >
                          {tile.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {tiles.length > 6 ? (
                <Pressable
                  onPress={() => setSeeAllOpen(true)}
                  className="min-h-10 items-center justify-center rounded-xl border border-navy-900 bg-white active:bg-surface-sunken"
                >
                  <Text className="text-xs font-bold text-navy-900">{seeAllLabel} →</Text>
                </Pressable>
              ) : null}

              {/* Filters */}
              <View className="rounded-2xl border border-warm-200 bg-white p-4 shadow-2xs">
                {sidebarFilters}
              </View>

              {/* Need help card */}
              <View className="rounded-2xl border border-warm-200 bg-white p-4 shadow-2xs">
                <View className="flex-row items-center gap-2.5">
                  <View className="size-9 items-center justify-center rounded-full bg-warm-50">
                    <Headphones size={16} color={COLOR_TOKENS.text} />
                  </View>
                  <View>
                    <Text className="text-xs font-extrabold text-navy-900">Need help?</Text>
                    <Text className="text-[11px] text-text-secondary">Talk to our experts</Text>
                  </View>
                </View>
                <Pressable
                  onPress={() => void WebBrowser.openBrowserAsync(`${webBaseUrl()}/contact`)}
                  className="mt-3 min-h-9 items-center justify-center rounded-xl border border-navy-900 bg-white active:bg-surface-sunken"
                >
                  <Text className="text-xs font-bold text-navy-900">Contact Us</Text>
                </Pressable>
              </View>
            </ScrollView>
          </View>

          {/* Center Main Content */}
          <ScrollView
            showsVerticalScrollIndicator={false}
            className="min-w-0 flex-1"
            contentContainerClassName="pb-14"
          >
            <Pressable
              onPress={() => router.push(backHref as never)}
              className="flex-row items-center gap-1 self-start"
            >
              <ChevronLeft size={14} color={COLOR_TOKENS.actionStrong} />
              <Text className="text-xs font-bold text-action-strong">{backLabel}</Text>
            </Pressable>

            <View className="mt-3 flex-row items-start justify-between gap-6">
              <View className="flex-1">
                <Text className="text-[28px] font-black tracking-tight text-navy-900">
                  {activeTile.name}
                </Text>
                <Text className="mt-1.5 text-sm leading-relaxed text-text-secondary">
                  {activeTile.description.trim() !== "" ? activeTile.description : heroSummary}
                </Text>
              </View>
              {activeTile.imageUrl !== "" ? (
                <View className="h-24 w-24 shrink-0 overflow-hidden rounded-2xl bg-warm-100">
                  <TileThumb imageUrl={activeTile.imageUrl} iconKey={activeTile.iconKey} size={96} />
                </View>
              ) : null}
            </View>

            {/* Trust badges */}
            <View className="mt-4 flex-row flex-wrap items-center gap-x-5 gap-y-2">
              {trustBadges.map((b) => {
                const Icon = b.icon;
                return (
                  <View key={b.label} className="flex-row items-center gap-1.5">
                    <Icon size={14} color={COLOR_TOKENS.text} strokeWidth={1.8} />
                    <Text className="text-xs font-semibold text-navy-900">{b.label}</Text>
                  </View>
                );
              })}
            </View>

            {centerToolbar ? <View className="mt-4">{centerToolbar}</View> : null}

            <View className="mt-5">{centerContent}</View>
          </ScrollView>

          {/* Right Slide-in Drawer */}
          {drawerOpen ? (
            <View className="w-[400px] shrink-0">{drawerContent}</View>
          ) : null}
        </View>

        {/* See All Categories Modal */}
        <SeeAllTilesModal
          visible={seeAllOpen}
          onClose={() => setSeeAllOpen(false)}
          title={seeAllModalTitle}
          subtitle={seeAllModalSubtitle}
          tiles={tiles}
          onSelectTile={onSelectTile}
          isDesktop
        />
      </View>
    );
  }

  // =========================================================================
  // PHONE / TABLET LAYOUT (< lg): the website's `lg:hidden` layout at the same width
  // =========================================================================
  // As on the website, the app's own top bar is hidden here on phones, so this page sits below
  // the status bar itself; from 768 wide the top bar is back and handles the status bar.
  const topBarShown = width >= DESKTOP_BREAKPOINT;
  const pagePaddingX = width >= DESKTOP_BREAKPOINT ? 24 : isTablet ? 16 : 8;
  return (
    <View
      onLayout={(event) => {
        const nextHeight = event.nativeEvent.layout.height;
        setShellHeight((currentHeight) =>
          currentHeight === nextHeight ? currentHeight : nextHeight,
        );
      }}
      className="flex-1 bg-canvas"
      style={{ paddingTop: (topBarShown ? 0 : insets.top) + 8, paddingHorizontal: pagePaddingX, paddingBottom: 4 }}
    >
      {/* Header: Home, the page's name, then bookings and Filters */}
      <View className="flex-row items-center justify-between gap-2 pb-2">
        <View className="min-w-0 flex-1 flex-row items-center gap-1">
          <Pressable
            accessibilityRole="link"
            accessibilityLabel="Back to home"
            onPress={() => router.push(backHref as never)}
            className="min-h-8 shrink-0 flex-row items-center gap-0.5"
          >
            <ChevronLeft size={16} color={PALETTE.signal[700]} strokeWidth={2.5} />
            {isWide420 ? (
              <Text className={`font-bold text-signal-700 ${isTablet ? "text-sm" : "text-xs"}`}>{backLabel}</Text>
            ) : null}
          </Pressable>
          <Text
            accessibilityRole="header"
            numberOfLines={1}
            className={`min-w-0 shrink px-1 font-extrabold tracking-tight text-text ${
              isWide400 ? "text-[19px]" : "text-[17px]"
            }`}
          >
            {sidebarTitle}
          </Text>
        </View>

        <View className={`shrink-0 flex-row items-center ${isWide400 ? "gap-2" : "gap-1.5"}`}>
          {headerAction}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Filters"
            onPress={() => setMobileFiltersOpen(true)}
            className={`flex-row items-center rounded-full border border-line bg-white shadow-2xs ${
              isTablet ? "h-9 gap-1.5 px-3" : "h-8 gap-1 px-2.5"
            }`}
          >
            <SlidersHorizontal size={14} color={COLOR_TOKENS.text} />
            <Text className={`font-bold text-navy-900 ${isTablet ? "text-xs" : "text-[11px]"}`}>Filters</Text>
            {activeFilterCount > 0 ? (
              <View className="size-4 items-center justify-center rounded-full bg-signal-600">
                <Text className="text-[10px] font-extrabold text-white">{activeFilterCount}</Text>
              </View>
            ) : null}
          </Pressable>
        </View>
      </View>

      <View className={`min-h-0 flex-1 flex-row items-start ${isTablet ? "gap-4" : "gap-2"}`}>
        {/* Left category rail: 74 wide, 80 from 400, 96 from 640, as on the website */}
        <View
          className="h-full shrink-0 border-r border-line/80"
          style={{
            width: isTablet ? 96 : isWide400 ? 80 : 74,
            paddingRight: isTablet ? 12 : isWide400 ? 8 : 6,
          }}
        >
          <ScrollView
            accessibilityLabel={`${sidebarTitle} categories`}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ gap: 8, paddingBottom: 64 }}
          >
            {tiles.map((tile) => {
              const isActive = tile.slug === activeTile.slug;
              return (
                <Pressable
                  key={tile.slug}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: isActive }}
                  onPress={() => onSelectTile(tile.slug)}
                  className={`relative w-full items-center justify-center gap-1.5 rounded-2xl px-1 py-2.5 ${
                    isActive ? "bg-action-surface" : "bg-surface-hover"
                  }`}
                >
                  {isActive ? (
                    <View className="absolute bottom-2 left-0 top-2 w-1 rounded-r bg-signal-500" />
                  ) : null}
                  <RailThumb tile={tile} px={isTablet ? 56 : 48} />
                  <RailLabel
                    key={tile.name}
                    name={tile.name}
                    basePx={isTablet ? 11 : 10}
                    boxClassName="w-full px-0.5"
                    className={`text-center font-bold leading-tight ${isTablet ? "text-[11px]" : "text-[10px]"} ${
                      isActive ? "text-signal-700" : "text-navy-900"
                    }`}
                  />
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        {/* Right column: the category's name with the count beside it, then the list */}
        <ScrollView
          showsVerticalScrollIndicator={false}
          className="h-full min-w-0 flex-1"
          contentContainerStyle={{ gap: 12, paddingLeft: isTablet ? 8 : 4, paddingBottom: 64 }}
        >
          <View className="flex-row items-baseline justify-between gap-2 border-b border-line/60 pb-1">
            <Text
              accessibilityRole="header"
              numberOfLines={1}
              className={`min-w-0 shrink font-extrabold tracking-tight text-navy-900 ${
                isTablet ? "text-2xl" : "text-lg"
              }`}
            >
              {activeTile.name}
            </Text>
            <Text numberOfLines={1} className="shrink-0 text-xs font-semibold text-text-secondary">
              {heroSummary}
            </Text>
          </View>

          {centerToolbar ? <View>{centerToolbar}</View> : null}
          <View>{centerContent}</View>
        </ScrollView>
      </View>

      {/* Filters sheet */}
      <Modal
        visible={mobileFiltersOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setMobileFiltersOpen(false)}
      >
        <View className={`flex-1 bg-black/60 ${isTablet ? "items-center justify-center p-4" : "justify-end"}`}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close filters"
            className="absolute inset-0"
            onPress={() => setMobileFiltersOpen(false)}
          />
          <View
            accessibilityViewIsModal
            accessibilityLabel={`${sidebarTitle} filters`}
            className={`w-full max-w-lg gap-3 border-line bg-surface shadow-2xl ${
              isTablet ? "rounded-2xl border p-5" : "rounded-t-3xl border-t p-4"
            }`}
            style={{
              // Native ScrollView cannot derive a flex height from maxHeight alone.
              // Give the sheet a bounded height so its filter body receives space in Expo Go.
              height: mobileFilterSheetHeight,
              maxHeight: mobileFilterSheetHeight,
              ...(isTablet ? {} : { paddingBottom: Math.max(insets.bottom, 16) }),
            }}
          >
            <View className="flex-row items-center justify-between border-b border-line pb-3">
              <Text className="text-base font-extrabold text-navy-900">Filter {sidebarTitle}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close filters"
                onPress={() => setMobileFiltersOpen(false)}
                hitSlop={8}
                className="size-8 items-center justify-center rounded-full"
              >
                <X size={16} color={COLOR_TOKENS.textMuted} />
              </Pressable>
            </View>
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              className="min-h-0 flex-1"
              style={{ flex: 1 }}
            >
              <View className="gap-3">{sidebarFilters}</View>
            </ScrollView>
            <Pressable
              accessibilityRole="button"
              onPress={() => setMobileFiltersOpen(false)}
              className="mt-1 h-10 w-full items-center justify-center rounded-xl bg-navy-900"
            >
              <Text className="text-xs font-bold text-white">Show Results</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Mobile Detail Drawer Bottom Sheet */}
      <Modal
        visible={drawerOpen}
        transparent
        animationType="slide"
        onRequestClose={onCloseDrawer}
      >
        <View
          className={`flex-1 bg-black/60 ${
            isTablet ? "items-center justify-center p-4" : "justify-end p-0"
          }`}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close sheet backdrop"
            className="absolute inset-0"
            onPress={onCloseDrawer}
          />
          <View
            style={{
              height: isTablet
                ? Math.min(760, Math.round(windowHeight * 0.85))
                : Math.max(
                    380,
                    Math.min(
                      Math.round(windowHeight * 0.9),
                      windowHeight - Math.max(insets.top, 24) - 12,
                    ),
                  ),
            }}
            className={`w-full max-w-lg overflow-hidden border border-warm-200 bg-white shadow-2xl ${
              isTablet ? "rounded-2xl" : "rounded-t-3xl"
            }`}
          >
            {drawerContent}
          </View>
        </View>
      </Modal>
    </View>
  );
}

