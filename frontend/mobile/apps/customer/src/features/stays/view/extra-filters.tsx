import { useState, type ReactNode } from "react";
import { View, Pressable } from "react-native";
import { Text, TouchDatePicker } from "@vsolve/mobile-ui";
import {
  STAY_AMENITY_FILTERS,
  STAY_FLOORS,
  STAY_FURNISHING,
  STAY_LAYOUTS,
  STAY_LENGTHS,
  STAY_RADII,
  STAY_RULE_FILTERS,
  STAY_SHARING,
  type StayExtraFilters,
} from "../model";
import { addDaysIso, todayIso } from "../pickup-time";

const shown = (iso: string) => iso.split("-").reverse().join("/");

export function ExtraFilters({
  children,
  extras: x,
  onChange,
  ac,
  onAcChange,
  food,
  onFoodChange,
  showDistance = false,
}: {
  children?: ReactNode;
  extras?: StayExtraFilters;
  onChange?: (next: StayExtraFilters) => void;
  /** The page's own AC choice: true, false (non-AC) or unset. */
  ac?: boolean;
  onAcChange?: (ac?: boolean) => void;
  /** The page's own meals choice: true (included), false (no food) or unset. */
  food?: boolean;
  onFoodChange?: (food?: boolean) => void;
  /** Only with a searched point does a distance mean anything. */
  showDistance?: boolean;
}) {
  const [picking, setPicking] = useState<"in" | "out" | null>(null);
  if (!x || !onChange) return <View className="flex-row flex-wrap gap-1.5">{children}</View>;
  const update = onChange;
  const filters = x;
  function chip(label: string, selected: boolean, patch: Partial<StayExtraFilters>, onPress?: () => void) {
    return (
      <Pressable
        key={label}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        onPress={onPress ?? (() => update({ ...filters, ...patch }))}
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
        {onAcChange ? chip("Non-AC", ac === false, {}, () => onAcChange(ac === false ? undefined : false)) : null}
        {chip("Attached bathroom", x.attachedBathroom, { attachedBathroom: !x.attachedBathroom, sharedBathroom: false })}
        {chip("Shared bathroom", Boolean(x.sharedBathroom), { sharedBathroom: !x.sharedBathroom, attachedBathroom: false })}
        {chip("Available now", x.availableNow, { availableNow: !x.availableNow })}
      </View>
      {onFoodChange ? (
        <>
          <Text className="mt-1 border-t border-line/70 pt-3 text-[11px] font-bold uppercase tracking-wider text-text-muted">Food plan</Text>
          <View className="flex-row flex-wrap gap-1.5">
            {chip("Meals included", food === true, {}, () => onFoodChange(food === true ? undefined : true))}
            {chip("Breakfast", x.amenities.includes("breakfast"), {
              amenities: x.amenities.includes("breakfast")
                ? x.amenities.filter((a) => a !== "breakfast")
                : [...x.amenities, "breakfast"],
            })}
            {chip("No food", food === false, {}, () => onFoodChange(food === false ? undefined : false))}
          </View>
        </>
      ) : null}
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
      <Text className="mt-1 text-[11px] font-bold uppercase tracking-wider text-text-muted">Room sharing</Text>
      <View className="flex-row flex-wrap gap-1.5">
        {STAY_SHARING.map(({ label, value }) =>
          chip(label, x.sharing === value, { sharing: x.sharing === value ? undefined : value }),
        )}
      </View>
      <Text className="mt-1 text-[11px] font-bold uppercase tracking-wider text-text-muted">Floor</Text>
      <View className="flex-row flex-wrap gap-1.5">
        {STAY_FLOORS.map(({ label, value }) =>
          chip(label, x.floor === value, { floor: x.floor === value ? undefined : value }),
        )}
      </View>
      <Text className="mt-1 text-[11px] font-bold uppercase tracking-wider text-text-muted">Dates</Text>
      <View className="flex-row flex-wrap gap-1.5">
        {chip(x.checkIn ? `Move-in ${shown(x.checkIn)}` : "Move-in date", Boolean(x.checkIn), {}, () => setPicking("in"))}
        {x.checkIn
          ? chip(x.checkOut ? `Move-out ${shown(x.checkOut)}` : "Move-out date", Boolean(x.checkOut), {}, () =>
              setPicking("out"),
            )
          : null}
        {x.checkIn ? chip("Clear dates", false, { checkIn: undefined, checkOut: undefined }) : null}
      </View>
      <Text className="mt-1 text-[11px] font-bold uppercase tracking-wider text-text-muted">Rules & safety</Text>
      <View className="flex-row flex-wrap gap-1.5">
        {STAY_RULE_FILTERS.map(({ key, label }) => {
          const rules = x.rules ?? [];
          const on = rules.includes(key);
          return chip(label, on, { rules: on ? rules.filter((rule) => rule !== key) : [...rules, key] });
        })}
      </View>
      <Text className="mt-1 text-[11px] font-bold uppercase tracking-wider text-text-muted">Stay duration</Text>
      <View className="flex-row flex-wrap gap-1.5">
        {STAY_LENGTHS.map(({ label, value }) =>
          chip(label, x.stayLength === value, { stayLength: x.stayLength === value ? undefined : value }),
        )}
      </View>
      {showDistance ? (
        <>
          <Text className="mt-1 text-[11px] font-bold uppercase tracking-wider text-text-muted">Distance</Text>
          <View className="flex-row flex-wrap gap-1.5">
            {STAY_RADII.map((km) =>
              chip(`Within ${km} km`, x.radiusKm === km, { radiusKm: x.radiusKm === km ? undefined : km }),
            )}
          </View>
        </>
      ) : null}
      <TouchDatePicker
        open={picking === "in"}
        onOpenChange={(open) => setPicking(open ? "in" : null)}
        value={x.checkIn ?? todayIso()}
        minDate={todayIso()}
        title="Move-in date"
        onChange={(checkIn) =>
          update({
            ...filters,
            checkIn,
            checkOut: filters.checkOut && filters.checkOut > checkIn ? filters.checkOut : undefined,
          })
        }
      />
      <TouchDatePicker
        open={picking === "out"}
        onOpenChange={(open) => setPicking(open ? "out" : null)}
        value={x.checkOut ?? addDaysIso(x.checkIn ?? todayIso(), 1)}
        minDate={addDaysIso(x.checkIn ?? todayIso(), 1)}
        title="Move-out date"
        onChange={(checkOut) => update({ ...filters, checkOut })}
      />
    </View>
  );
}
