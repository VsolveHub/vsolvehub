// Ported from frontend/apps/customer/features/project-request/view/parts/visit-plan-chooser.tsx
import { EmptyState, Skeleton, Text } from "@vsolve/mobile-ui";
import { CheckCircle2, Circle } from "lucide-react-native";
import { Pressable, View } from "react-native";

import type { PlanTierView } from "@/features/access/adapters";

/**
 * How many professionals should visit — a control on the final send screen.
 *
 * Choosing **charges nothing**: it bounds the invitation wave and snapshots the price, and the
 * money is taken later, once, when the first professional confirms a time.
 *
 * ## The prices are the server's, and an empty list is the honest answer
 *
 * `available_tiers` is what Operations has priced. This component never prints a price or a
 * "free" label of its own: if no tier is published, nothing can be sold here and the panel
 * says so rather than showing a price nobody approved. The sizes come from the same place.
 */

export interface VisitPlanChooserProps {
  tiers: readonly PlanTierView[];
  /** The chosen size, or null. */
  value: number | null;
  onChange: (planSize: number) => void;
  isLoading?: boolean;
  disabled?: boolean;
}

/** The one-line reason to pick a size. Absent for sizes nobody has a reason for. */
const TIER_NOTE: Record<number, string> = {
  2: "Most people compare two",
  3: "Widest spread of prices",
};

export function VisitPlanChooser({
  tiers,
  value,
  onChange,
  isLoading = false,
  disabled = false,
}: VisitPlanChooserProps) {
  return (
    <View className="gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
      <View>
        <Text accessibilityRole="header" className="text-sm font-bold text-[#0B1B3D]">
          How many estimates do you want?
        </Text>
        <Text className="mt-0.5 text-xs text-slate-500">
          Each professional measures the site and prices it in writing.
        </Text>
      </View>

      {isLoading ? (
        <View className="gap-2" accessibilityLabel="Loading the visit plans">
          {[0, 1, 2].map((row) => (
            <Skeleton key={row} className="h-[58px] w-full rounded-2xl" />
          ))}
        </View>
      ) : tiers.length === 0 ? (
        <EmptyState
          compact
          title="We cannot offer site visits here yet"
          description="Your request still sends, and it costs nothing. We will be in touch about visits."
        />
      ) : (
        <View className="gap-2" accessibilityRole="radiogroup">
          {tiers.map((tier) => {
            const checked = value === tier.planSize;
            const label = tier.planSize === 1 ? "1 professional" : `${tier.planSize} professionals`;
            const note = TIER_NOTE[tier.planSize];
            return (
              <Pressable
                key={tier.planSize}
                accessibilityRole="radio"
                accessibilityState={{ checked, disabled }}
                accessibilityLabel={`${label}, ${tier.priceLabel}`}
                disabled={disabled}
                onPress={() => onChange(tier.planSize)}
                className={`min-h-11 flex-row items-center justify-between gap-3 rounded-2xl p-3.5 shadow-2xs ${
                  checked
                    ? "border-2 border-[#EA580C] bg-[#FFF8F3]"
                    : "border border-slate-200 bg-white active:bg-slate-50"
                } ${disabled ? "opacity-60" : ""}`}
              >
                <View className="min-w-0 flex-1">
                  <Text
                    className={`text-sm ${checked ? "font-bold text-[#0B1B3D]" : "font-semibold text-slate-800"}`}
                  >
                    {label}
                  </Text>
                  {note !== undefined ? (
                    <Text className="mt-0.5 text-xs text-slate-500">{note}</Text>
                  ) : null}
                </View>
                <View className="flex-row items-center gap-2">
                  <Text
                    className={`tabular-nums text-[#0B1B3D] ${checked ? "text-base font-extrabold" : "text-sm font-bold"}`}
                  >
                    {tier.priceLabel}
                  </Text>
                  {checked ? (
                    <CheckCircle2 size={20} color="#EA580C" />
                  ) : (
                    <Circle size={20} color="#CBD5E1" />
                  )}
                </View>
              </Pressable>
            );
          })}
        </View>
      )}

      {value !== null && tiers.length > 0 ? (
        <Text accessibilityRole="text" className="text-sm font-bold text-[#0B1B3D]">
          {value === 1 ? "1 professional selected" : `${value} professionals selected`}
        </Text>
      ) : null}
    </View>
  );
}
