// Ported from frontend/apps/customer/features/self-drive/filter-sheets.tsx
import { getApiClient } from "@vsolve/mobile-core";
import { Button, Input, Text, cn } from "@vsolve/mobile-ui";
import {
  SORTS,
  filterGroups,
  kindPlural,
  priceLimit,
  priceLimitLabel,
  priceSlider,
  toggleFilter,
  withPriceLimit,
  type VehicleFilters,
  type VehicleKind,
  type VehicleSearch,
  type VehicleSort,
} from "@vsolve/query/self-drive";
import { useVehicleCount } from "@vsolve/query/self-drive-api";
import { ArrowDown, BadgeCheck, MapPin, Star, type LucideIcon } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { pickup, BottomSheet as Sheet, OptionCard } from "@/features/pickup-drop";

import { Chips, Heading, LinkButton } from "./kit";

function PriceSlider({
  kind,
  filters,
  onChange,
}: {
  kind: VehicleKind;
  filters: VehicleFilters;
  onChange: (filters: VehicleFilters) => void;
}) {
  const { min, max, step } = priceSlider(kind);
  const limit = priceLimit(filters, kind);
  const [width, setWidth] = useState(0);
  const share = `${((limit - min) / (max - min)) * 100}%` as const;
  const label = priceLimitLabel(filters, kind);
  const slideTo = (x: number) => {
    if (width > 0) onChange(withPriceLimit(filters, kind, min + (x / width) * (max - min)));
  };
  return (
    <View className="gap-1">
      <View className="flex-row flex-wrap items-baseline justify-between gap-x-3">
        <Heading>Daily price</Heading>
        <Text className="text-sm font-bold text-text-link">{label}</Text>
      </View>
      <View className="px-3">
        <View
          accessibilityRole="adjustable"
          accessibilityLabel="Highest daily price"
          accessibilityValue={{ text: label }}
          accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
          onAccessibilityAction={(event) =>
            onChange(withPriceLimit(filters, kind, limit + (event.nativeEvent.actionName === "increment" ? step : -step)))
          }
          onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
          onStartShouldSetResponder={() => true}
          onMoveShouldSetResponder={() => true}
          onResponderTerminationRequest={() => false}
          onResponderGrant={(event) => slideTo(event.nativeEvent.locationX)}
          onResponderMove={(event) => slideTo(event.nativeEvent.locationX)}
          className="h-11 justify-center"
        >
          {/* The track and the knob never take the touch, so its place is always measured on the row. */}
          <View pointerEvents="none" className="h-1.5 rounded-full bg-line">
            <View className="h-full rounded-full bg-navy-700" style={{ width: share }} />
          </View>
          <View
            pointerEvents="none"
            className="absolute -ml-3 size-6 rounded-full border-2 border-navy-700 bg-surface shadow-sm"
            style={{ left: share }}
          />
        </View>
      </View>
    </View>
  );
}

/** C14. A copy of the filters, applied only by the button. */
export function FilterSheet({
  open,
  search,
  onClose,
  onApply,
}: {
  open: boolean;
  search: VehicleSearch;
  onClose: () => void;
  onApply: (change: Pick<VehicleSearch, "filters" | "text">) => void;
}) {
  const [filters, setFilters] = useState(search.filters);
  const [text, setText] = useState(search.text);
  const count = useVehicleCount(getApiClient(), { ...search, filters, text }, open);
  const plural = kindPlural(search.kind);
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title="Filters"
      footer={
        <View className="flex-row items-center gap-3">
          <LinkButton
            label="Reset"
            onPress={() => {
              setFilters({});
              setText("");
            }}
          />
          <Button size="lg" className={cn("flex-1", pickup.action)} onPress={() => onApply({ filters, text: text.trim() })}>
            {count.data === undefined ? `Show ${plural}` : `Show ${count.data} ${count.data === 1 ? plural.slice(0, -1) : plural}`}
          </Button>
        </View>
      }
    >
      <View className="gap-5 pb-3">
        <View className="gap-2">
          <Heading>Vehicle name</Heading>
          <Input
            value={text}
            onChangeText={setText}
            accessibilityLabel="Vehicle name"
            placeholder={search.kind === "CAR" ? "Creta, Swift, Innova…" : "Classic 350, Activa…"}
            returnKeyType="search"
            autoCorrect={false}
            maxLength={80}
          />
        </View>
        <PriceSlider kind={search.kind} filters={filters} onChange={setFilters} />
        {filterGroups(search.kind).map((group) => (
          <View key={group.key} className="gap-2">
            <Heading>{group.label}</Heading>
            <Chips
              label={group.label}
              options={group.options}
              chosen={filters[group.key] ?? null}
              onChoose={(value) => setFilters(toggleFilter(filters, group.key, value))}
            />
          </View>
        ))}
      </View>
    </Sheet>
  );
}

const SORT_ICONS: Record<VehicleSort, LucideIcon> = {
  recommended: Star,
  nearest: MapPin,
  price: ArrowDown,
  rating: BadgeCheck,
};

/** C15. */
export function SortSheet({
  open,
  sort,
  hasPlace,
  onClose,
  onChoose,
}: {
  open: boolean;
  sort: VehicleSort;
  hasPlace: boolean;
  onClose: () => void;
  onChoose: (sort: VehicleSort) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()} title="Sort by">
      <View accessibilityRole="radiogroup" accessibilityLabel="Sort by" className="gap-2 pb-3">
        {SORTS.map((option) => {
          const off = option.value === "nearest" && !hasPlace;
          return (
            <OptionCard
              key={option.value}
              icon={SORT_ICONS[option.value]}
              title={option.label}
              lines={off ? ["Choose a location first."] : []}
              chosen={option.value === sort}
              disabled={off}
              onPress={() => onChoose(option.value)}
            />
          );
        })}
      </View>
    </Sheet>
  );
}
