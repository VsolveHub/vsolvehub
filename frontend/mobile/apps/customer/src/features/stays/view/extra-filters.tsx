import type { ReactNode } from "react";
import { View, Pressable } from "react-native";
import { Text } from "@vsolve/mobile-ui";
import { STAY_AMENITY_FILTERS, STAY_LAYOUTS, STAY_FURNISHING, type StayExtraFilters } from "../model";

export function ExtraFilters({
  children,
  extras: x,
  onChange,
}: {
  children?: ReactNode;
  extras?: StayExtraFilters;
  onChange?: (next: StayExtraFilters) => void;
}) {
  if (!x || !onChange) return <View className="flex-row flex-wrap gap-1.5">{children}</View>;
  const update = onChange;
  const filters = x;
  function chip(label: string, selected: boolean, patch: Partial<StayExtraFilters>) {
    return (
      <Pressable
        key={label}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        onPress={() => update({ ...filters, ...patch })}
        className={
          selected ? "rounded-full bg-navy-900 px-2.5 py-1" : "rounded-full border border-line bg-canvas px-2.5 py-1"
        }
      >
        <Text className={selected ? "text-[11px] font-semibold text-white" : "text-[11px] font-semibold text-navy-800"}>
          {label}
        </Text>
      </Pressable>
    );
  }
  return (
    <View className="gap-2">
      <View className="flex-row flex-wrap gap-1.5">
        {children}
        {STAY_AMENITY_FILTERS.map(({ key, label }) => {
          const selected = x.amenities.includes(key);
          return chip(label, selected, {
            amenities: selected ? x.amenities.filter((a) => a !== key) : [...x.amenities, key],
          });
        })}
        {chip("Attached bathroom", x.attachedBathroom, { attachedBathroom: !x.attachedBathroom })}
        {chip("Available now", x.availableNow, { availableNow: !x.availableNow })}
      </View>
      <Text className="mt-1 border-t border-line/70 pt-3 text-[11px] font-bold uppercase tracking-wider text-text-muted">Layout</Text>
      <View className="flex-row flex-wrap gap-1.5">
        {STAY_LAYOUTS.map((layout) =>
          chip(layout, x.layout === layout, { layout: x.layout === layout ? undefined : layout }),
        )}
      </View>
      <Text className="mt-1 text-[11px] font-bold uppercase tracking-wider text-text-muted">Furnishing</Text>
      <View className="flex-row flex-wrap gap-1.5">
        {STAY_FURNISHING.map(({ label, value }) =>
          chip(label, x.furnishing === value, { furnishing: x.furnishing === value ? undefined : value }),
        )}
      </View>
    </View>
  );
}
