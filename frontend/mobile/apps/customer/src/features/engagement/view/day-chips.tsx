// Ported from frontend/apps/customer/features/engagement/view/day-chips.tsx
import { realDays } from "@vsolve/query/native";
import { Text, cn } from "@vsolve/mobile-ui";
import { Link } from "expo-router";
import { Pressable, ScrollView } from "react-native";

import { stageHref } from "@/lib/routes";

import type { StageView } from "../adapters";

/**
 * The A3 days as chips — one per shift-day, each linking to that day's controls. The state on
 * each chip is decided once in the adapter from the engagement's own `shift_summary`; a stage
 * without a summary shows its date and nothing else rather than a state this screen guessed.
 */
export function DayChips({
  engagementId,
  days,
  className,
}: {
  engagementId: string;
  days: readonly StageView[];
  className?: string;
}) {
  // Only the days that were booked: a cancelled extra is not a day anyone is coming for.
  const real = realDays(days);
  if (real.length === 0) return null;

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      className={className}
      contentContainerClassName="gap-2 pb-1"
    >
      {real.map((day) => (
        <DayChip key={day.stageId} engagementId={engagementId} day={day} />
      ))}
    </ScrollView>
  );
}

export function DayChip({ engagementId, day }: { engagementId: string; day: StageView }) {
  const chip = day.shiftSummary?.chip ?? null;
  const state = chip?.state ?? null;
  const needsYou = chip?.needsYou === true;
  const plain = state === null || (!needsYou && state !== "paid" && state !== "disputed");

  return (
    <Link href={stageHref(engagementId, day.stageId) as never} asChild>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={`${day.label}, ${day.scheduledOn ?? "Date to be confirmed"}${chip !== null ? `, ${chip.label}` : ""}`}
        className={cn(
          "min-h-14 min-w-[136px] shrink-0 justify-center rounded-card border px-3 py-2 active:bg-surface-hover",
          state === "paid" ? "border-success-line bg-success-surface" : null,
          state === "disputed" ? "border-danger-line bg-danger-surface" : null,
          needsYou ? "border-warning-line bg-warning-surface" : null,
          plain ? "border-line bg-surface" : null,
        )}
      >
        <Text className="text-xs font-bold uppercase tracking-[0.9px] text-text-muted">{day.label}</Text>
        <Text className="text-sm font-bold text-text">{day.scheduledOn ?? "Date to be confirmed"}</Text>
        {chip !== null ? (
          <Text
            className={cn(
              "mt-0.5 text-xs font-semibold",
              state === "paid" ? "text-success-text" : null,
              state === "disputed" ? "text-danger-text" : null,
              needsYou ? "text-warning-text" : null,
              !needsYou && state !== "paid" && state !== "disputed" ? "text-text-secondary" : null,
            )}
          >
            {chip.label}
          </Text>
        ) : (
          <Text className="mt-0.5 text-xs font-semibold text-text-secondary">{day.amountLabel}</Text>
        )}
      </Pressable>
    </Link>
  );
}
