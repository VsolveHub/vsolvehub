// Ported from frontend/apps/customer/features/project-request/view/parts/visit-plan-chooser.tsx
import { EmptyState, Skeleton, Text } from "@vsolve/mobile-ui";
import { Pressable, View } from "react-native";

import type { PlanTierView } from "@/features/access/adapters";

/**
 * How many professionals should visit — a control on the final send screen.
 *
 * Choosing **charges nothing**: it bounds the invitation wave and snapshots the price, and the
 * money is taken later, once, when the first professional confirms a time. The prices and the
 * sizes are the server's; if no tier is published the panel says so rather than showing a price
 * nobody approved.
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
    <View className="rounded-card border border-info-line bg-info-surface px-3.5 py-4">
      <Text accessibilityRole="header" className="text-base font-extrabold text-text">
        How many estimates do you want?
      </Text>
      <Text className="mt-1 text-sm leading-5 text-navy-800">
        Each professional measures the site and prices it in writing.
      </Text>

      <View className="mt-3">
        {isLoading ? (
          <View className="gap-2" accessibilityLabel="Loading the visit plans">
            {[0, 1, 2].map((row) => (
              <Skeleton key={row} className="h-[58px] w-full rounded-card" />
            ))}
          </View>
        ) : tiers.length === 0 ? (
          // Fail-closed and say so: inventing a tier would be quoting a price nobody set.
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
                  accessibilityLabel={`${label}, ${tier.priceLabel}`}
                  accessibilityState={{ checked, disabled }}
                  disabled={disabled}
                  onPress={() => onChange(tier.planSize)}
                  // The selected border thickens by a pixel and the padding loses one, so the
                  // card does not grow and shift everything under it.
                  className={`flex-row items-center justify-between gap-3 rounded-card bg-surface ${
                    checked
                      ? "border-2 border-action-secondary px-[13px] py-[11px]"
                      : "border border-navy-100 px-3.5 py-3"
                  } ${disabled ? "opacity-60" : ""}`}
                >
                  <View className="min-w-0 flex-1">
                    <Text className={`text-sm text-text ${checked ? "font-bold" : "font-semibold"}`}>
                      {label}
                    </Text>
                    {note !== undefined ? (
                      <Text className="mt-0.5 text-xs text-text-muted">{note}</Text>
                    ) : null}
                  </View>
                  <View className="shrink-0 items-end gap-1">
                    {checked ? (
                      <View className="rounded-full bg-action px-2 py-0.5">
                        <Text className="text-[11px] font-extrabold text-action-text">Selected</Text>
                      </View>
                    ) : null}
                    <Text
                      className={`tabular-nums text-text ${
                        checked ? "text-base font-extrabold" : "text-sm font-bold"
                      }`}
                    >
                      {tier.priceLabel}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}
      </View>

      {value !== null ? (
        <Text className="mt-3 text-sm font-bold text-navy-900">
          {value === 1 ? "1 professional selected" : `${value} professionals selected`}
        </Text>
      ) : null}
    </View>
  );
}
