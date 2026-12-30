import {ExtraFilters} from "./extra-filters";
import { COLOR_TOKENS, FluidTextInput, Text, useMaxFontScale } from "@vsolve/mobile-ui";
import { ChevronDown, Coffee, RotateCcw, Search, Wind, X } from "lucide-react-native";
import { useRef, useState } from "react";
import { Pressable, View } from "react-native";

import type { PlaceFilterValue } from "@/features/browse/nearby";
import { hasPoint } from "@/features/browse/nearby";
import { PlaceFilter } from "@/features/browse/place-filter";
import { useVoiceInput, voicePlaceholder, VoiceMessage, VoiceMicButton } from "@/features/voice";
import {
  SLIDER_MAX_PAISE,
  SLIDER_MIN_PAISE,
  SORT_OPTIONS,
  TENANT_PREFERENCES,
  type StayExtraFilters,
  type StayTaxonomyService,
} from "../model";

const STEP_PAISE = 10_000;

function paiseToDisplay(paise: number): string {
  const rupees = paise / 100;
  if (rupees >= 1000) return `₹${(rupees / 1000).toFixed(rupees % 1000 === 0 ? 0 : 1)}k`;
  return `₹${rupees}`;
}

function PriceRange({
  min,
  max,
  onChange,
}: {
  min: number;
  max: number;
  onChange: (min: number, max: number) => void;
}) {
  const [trackWidth, setTrackWidth] = useState(0);
  // The range under the finger. The search runs once, when the finger lifts.
  const [drag, setDrag] = useState<{ min: number; max: number } | null>(null);
  const grip = useRef<{ thumb: "min" | "max"; startX: number; pageX: number; min: number; max: number } | null>(null);
  const shown = drag ?? { min, max };
  const minPct = ((shown.min - SLIDER_MIN_PAISE) / (SLIDER_MAX_PAISE - SLIDER_MIN_PAISE)) * 100;
  const maxPct = ((shown.max - SLIDER_MIN_PAISE) / (SLIDER_MAX_PAISE - SLIDER_MIN_PAISE)) * 100;

  const valueAt = (x: number) => {
    const share = Math.max(0, Math.min(trackWidth, x)) / trackWidth;
    return Math.round((SLIDER_MIN_PAISE + share * (SLIDER_MAX_PAISE - SLIDER_MIN_PAISE)) / STEP_PAISE) * STEP_PAISE;
  };

  /** Moves only the handle that was picked up; the other one stays where it is. */
  const moveTo = (x: number) => {
    const held = grip.current;
    if (!held) return;
    if (held.thumb === "min") held.min = Math.min(valueAt(x), held.max - STEP_PAISE);
    else held.max = Math.max(valueAt(x), held.min + STEP_PAISE);
    setDrag({ min: held.min, max: held.max });
  };

  const pickUp = ({ locationX, pageX }: { locationX: number; pageX: number }) => {
    if (!trackWidth) return;
    const value = valueAt(locationX);
    const nearMin = Math.abs(value - min);
    const nearMax = Math.abs(value - max);
    const thumb = nearMin < nearMax || (nearMin === nearMax && value < max) ? "min" : "max";
    grip.current = { thumb, startX: locationX, pageX, min, max };
    moveTo(locationX);
  };

  const letGo = () => {
    const held = grip.current;
    grip.current = null;
    setDrag(null);
    if (held && (held.min !== min || held.max !== max)) onChange(held.min, held.max);
  };

  const adjust = (which: "min" | "max", direction: number) => {
    if (which === "min") onChange(Math.max(SLIDER_MIN_PAISE, Math.min(max - STEP_PAISE, min + direction * STEP_PAISE)), max);
    else onChange(min, Math.min(SLIDER_MAX_PAISE, Math.max(min + STEP_PAISE, max + direction * STEP_PAISE)));
  };

  return (
    <View className="gap-2">
      <View className="flex-row items-center justify-between gap-2">
        <Text className="text-xs font-semibold text-navy-900">Price / month</Text>
        <Text className="text-xs font-semibold text-action">
          {paiseToDisplay(shown.min)} – {shown.max >= SLIDER_MAX_PAISE ? `${paiseToDisplay(SLIDER_MAX_PAISE)}+` : paiseToDisplay(shown.max)}
        </Text>
      </View>
      <View
        onLayout={(event) => setTrackWidth(event.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(event) => {
          pickUp(event.nativeEvent);
          // Keeps the filter sheet from scrolling while a handle is dragged (Android).
          return true;
        }}
        onResponderMove={(event) => {
          const held = grip.current;
          if (held) moveTo(held.startX + event.nativeEvent.pageX - held.pageX);
        }}
        onResponderRelease={letGo}
        onResponderTerminate={letGo}
        className="h-11 justify-center"
        accessibilityRole="adjustable"
        accessibilityLabel="Monthly price range"
        accessibilityValue={{ min: SLIDER_MIN_PAISE, max: SLIDER_MAX_PAISE, now: min }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={(event) => adjust("min", event.nativeEvent.actionName === "increment" ? 1 : -1)}
      >
        {/* Touches go to the track, never a handle: a touch's position is measured from what it hit. */}
        <View pointerEvents="none" className="h-1.5 rounded-full bg-line" />
        <View
          pointerEvents="none"
          className="absolute h-1.5 rounded-full bg-action"
          style={{ left: `${minPct}%`, width: `${Math.max(0, maxPct - minPct)}%` }}
        />
        <View pointerEvents="none" className="absolute size-5 -ml-2.5 rounded-full border-2 border-action bg-white" style={{ left: `${minPct}%` }} />
        <View pointerEvents="none" className="absolute size-5 -ml-2.5 rounded-full border-2 border-action bg-white" style={{ left: `${maxPct}%` }} />
      </View>
      <View className="flex-row justify-between">
        <Text className="text-xs text-text-muted">{paiseToDisplay(SLIDER_MIN_PAISE)}</Text>
        <Text className="text-xs text-text-muted">{paiseToDisplay(SLIDER_MAX_PAISE)}+</Text>
      </View>
    </View>
  );
}

export interface StaySidebarFiltersProps {
  draftQuery: string;
  onDraftQueryChange: (q: string) => void;
  onSearchSubmit: (overrideQuery?: string) => void;
  draftPlace: PlaceFilterValue;
  appliedPlace: PlaceFilterValue;
  onPlaceChange: (place: PlaceFilterValue, applyNow: boolean) => void;
  subServices: StayTaxonomyService[];
  selectedServiceSlug?: string;
  onSelectServiceSlug: (slug?: string) => void;
  filterAc?: boolean;
  onToggleAc: () => void;
  onAcChange?: (ac?: boolean) => void;
  onFoodChange?: (food?: boolean) => void;
  extras?:StayExtraFilters; onExtrasChange?:(x:StayExtraFilters)=>void;
  filterFood?: boolean;
  onToggleFood: () => void;
  tenantPreference?: string;
  onSelectTenantPreference: (val?: string) => void;
  sort: string;
  onSelectSort: (val: string) => void;
  minPrice?: number;
  maxPrice?: number;
  onPriceChange: (min?: number, max?: number) => void;
  hasActiveFilters: boolean;
  onClearFilters: () => void;
}

export function StaySidebarFilters({
  draftQuery,
  onDraftQueryChange,
  onSearchSubmit,
  draftPlace,
  appliedPlace,
  onPlaceChange,
  subServices,
  selectedServiceSlug,
  onSelectServiceSlug,
  filterAc,
  onToggleAc,
  onAcChange,
  onFoodChange,
  extras,onExtrasChange,filterFood,
  onToggleFood,
  tenantPreference,
  onSelectTenantPreference,
  sort,
  onSelectSort,
  minPrice,
  maxPrice,
  onPriceChange,
  hasActiveFilters,
  onClearFilters,
}: StaySidebarFiltersProps) {
  const maxFontScale = useMaxFontScale();
  // Speech fills the box as it is heard and the finished words search at once: no Apply tap.
  const voice = useVoiceInput({
    onPartial: onDraftQueryChange,
    onFinal: (text) => {
      onDraftQueryChange(text);
      onSearchSubmit(text);
    },
  });
  const sortOptions = SORT_OPTIONS.map((option) =>
    option.value === "newest" && hasPoint(appliedPlace)
      ? { ...option, label: "Nearest First" }
      : option,
  );
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const chipClass = (active: boolean, orange = false) =>
    `min-h-7 flex-row items-center gap-1.5 rounded-full border px-3 py-1 ${
      active
        ? orange
          ? "border-action bg-action-surface"
          : "border-navy-900 bg-navy-900"
        : "border-line bg-surface"
    }`;
  const chipText = (active: boolean, orange = false) =>
    `text-[11px] font-semibold ${active ? (orange ? "text-action" : "text-white") : "text-navy-900"}`;

  return (
    <View className="rounded-2xl border border-line bg-surface px-3.5 pb-4 pt-3.5 gap-3.5">
      <View className="flex-row items-center gap-3">
        <Text className="text-xs font-medium text-text-secondary">Filter stays</Text>
        <View className="h-px flex-1 bg-line" />
        {hasActiveFilters ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setSortMenuOpen(false);
              onClearFilters();
            }}
            className="min-h-8 flex-row items-center gap-1"
          >
            <RotateCcw size={12} color={COLOR_TOKENS.action} />
            <Text className="text-xs font-bold text-action">Reset</Text>
          </Pressable>
        ) : null}
      </View>

      <View className="gap-2">
        <View className="flex-row items-center gap-2 rounded-xl border border-line bg-canvas px-3 py-2">
          <Search size={14} color={COLOR_TOKENS.textSecondary} />
          <FluidTextInput
            maxFontSizeMultiplier={maxFontScale}
            accessibilityLabel="Search stays"
            value={draftQuery}
            onChangeText={onDraftQueryChange}
            onSubmitEditing={() => onSearchSubmit()}
            returnKeyType="search"
            placeholder={voicePlaceholder(voice.listening, "Search PG, hostel, hotel...", "PG")}
            placeholderTextColor={COLOR_TOKENS.textMuted}
            className="min-w-0 flex-1 py-1 text-xs text-navy-900"
          />
          {draftQuery ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              hitSlop={8}
              onPress={() => {
                onDraftQueryChange("");
                onSearchSubmit("");
              }}
            >
              <X size={14} color={COLOR_TOKENS.textMuted} />
            </Pressable>
          ) : null}
          <VoiceMicButton voice={voice} size="sm" />
        </View>
        <VoiceMessage voice={voice} className="mt-0" />
        <PlaceFilter
          value={draftPlace}
          onChange={onPlaceChange}
          placeholder="City or Area (e.g. Gachibowli)"
          onSubmit={() => onSearchSubmit()}
        />
        <Pressable accessibilityRole="button" onPress={() => onSearchSubmit()} className="min-h-9 items-center justify-center rounded-lg bg-navy-900">
          <Text className="text-xs font-bold text-white">Apply Search</Text>
        </Pressable>
      </View>

      <View
        className="gap-2 border-t border-line/70 pt-3"
        style={{ zIndex: sortMenuOpen ? 30 : 1 }}
      >
        <View className="flex-row items-center justify-between gap-2">
          <Text className="text-xs font-semibold text-navy-900">Sort by</Text>
          <View className="relative z-10 w-[146px]">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Sort by"
              accessibilityState={{ expanded: sortMenuOpen }}
              onPress={() => setSortMenuOpen((open) => !open)}
              className="h-8 flex-row items-center justify-between rounded-lg border border-line bg-canvas px-2.5"
            >
              <Text numberOfLines={1} className="min-w-0 flex-1 text-xs font-semibold text-navy-900">
                {sortOptions.find((option) => option.value === sort)?.label ?? "Newest First"}
              </Text>
              <ChevronDown size={14} color={COLOR_TOKENS.text} />
            </Pressable>
            {sortMenuOpen ? (
              <View
                style={{ elevation: 8 }}
                className="absolute right-0 top-9 z-50 w-[190px] rounded-xl border border-line bg-surface p-1 shadow-lg"
              >
                {sortOptions.map((option) => {
                  const active = sort === option.value;
                  return (
                    <Pressable
                      key={option.value}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      onPress={() => {
                        onSelectSort(option.value);
                        setSortMenuOpen(false);
                      }}
                      className={`min-h-10 justify-center rounded-lg px-3 ${active ? "bg-surface-sunken" : ""}`}
                    >
                      <Text className={`text-xs font-semibold ${active ? "text-navy-900" : "text-text-secondary"}`}>
                        {option.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
          </View>
        </View>
      </View>

      <View className="gap-2 border-t border-line/70 pt-3">
        <Text className="text-xs font-bold uppercase tracking-wider text-text-muted">Amenities</Text>
        <ExtraFilters
          extras={extras}
          onChange={onExtrasChange}
          ac={filterAc}
          onAcChange={onAcChange}
          food={filterFood}
          onFoodChange={onFoodChange}
          showDistance={hasPoint(appliedPlace)}
        >
          <Pressable accessibilityRole="button" accessibilityState={{ selected: filterAc === true }} hitSlop={8} onPress={onToggleAc} className={chipClass(filterAc === true, true)}><Wind size={12} color={filterAc === true ? COLOR_TOKENS.action : COLOR_TOKENS.textSecondary} /><Text className={chipText(filterAc === true, true)}>AC Included</Text></Pressable>
          {/* With the extra filters, meals sit under "Food plan" there instead. */}
          {!(extras && onExtrasChange && onFoodChange) ? <Pressable accessibilityRole="button" accessibilityState={{ selected: filterFood === true }} hitSlop={8} onPress={onToggleFood} className={chipClass(filterFood === true, true)}><Coffee size={12} color={filterFood === true ? COLOR_TOKENS.action : COLOR_TOKENS.textSecondary} /><Text className={chipText(filterFood === true, true)}>Meals Included</Text></Pressable> : null}
        </ExtraFilters>
      </View>

      <View className="gap-2 border-t border-line/70 pt-3">
        <Text className="text-xs font-bold uppercase tracking-wider text-text-muted">For</Text>
        <View className="flex-row flex-wrap gap-1.5">
          {TENANT_PREFERENCES.map(({ value, label }) => {
            const active = (tenantPreference ?? "") === value;
            return <Pressable key={value || "any"} accessibilityRole="button" accessibilityState={{ selected: active }} hitSlop={8} onPress={() => onSelectTenantPreference(value || undefined)} className={`flex-row items-center rounded-full px-2.5 py-1 ${active ? "bg-navy-900" : "border border-line bg-canvas"}`}><Text className={`text-[11px] font-semibold ${active ? "text-white" : "text-navy-800"}`}>{label}</Text></Pressable>;
          })}
        </View>
      </View>

      {subServices.length > 0 ? (
        <View className="gap-2 border-t border-line/70 pt-3">
          <Text className="text-xs font-bold uppercase tracking-wider text-text-muted">Stay type</Text>
          <View className="flex-row flex-wrap gap-1.5">
            <Pressable accessibilityRole="button" accessibilityState={{ selected: !selectedServiceSlug }} onPress={() => onSelectServiceSlug(undefined)} className={chipClass(!selectedServiceSlug, true)}><Text className={chipText(!selectedServiceSlug, true)}>All</Text></Pressable>
            {subServices.map((service) => {
              const active = selectedServiceSlug === service.slug;
              return <Pressable key={service.id} accessibilityRole="button" accessibilityState={{ selected: active }} onPress={() => onSelectServiceSlug(active ? undefined : service.slug)} className={chipClass(active, true)}><Text className={chipText(active, true)}>{service.name}</Text></Pressable>;
            })}
          </View>
        </View>
      ) : null}

      <View className="border-t border-line/70 pt-3">
        <PriceRange
          min={minPrice ?? SLIDER_MIN_PAISE}
          max={maxPrice ?? SLIDER_MAX_PAISE}
          onChange={(min, max) => onPriceChange(min > SLIDER_MIN_PAISE ? min : undefined, max < SLIDER_MAX_PAISE ? max : undefined)}
        />
      </View>
    </View>
  );
}
