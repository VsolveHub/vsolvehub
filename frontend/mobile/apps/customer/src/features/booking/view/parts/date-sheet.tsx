// Ported from frontend/apps/customer/features/booking/view/parts/date-sheet.tsx
import { Button, Sheet, Text } from "@vsolve/mobile-ui";
import { useState } from "react";
import { Pressable, ScrollView, View, useWindowDimensions } from "react-native";

import { GridRows } from "./grid-rows";

/**
 * A day picker in a sheet: ten days as tiles, staged until "Use this date".
 *
 * Built from local date parts throughout — `new Date(iso)` shifts the day west of UTC, which on a
 * booking screen means a crew arriving twenty-four hours early.
 */
export interface DateSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** `YYYY-MM-DD`, or null. */
  value: string | null;
  onSelect: (isoDate: string) => void;
  /** How many days to offer. */
  horizonDays?: number;
  /** Where the list starts, counted from today — zero offers today, one starts tomorrow. */
  earliestOffsetDays?: number;
  title?: string;
  description?: string;
}

function toIsoDate(date: Date): string {
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/** The offered days. Each keeps its true distance from today. */
export function offeredDays(
  horizonDays: number,
  earliestOffsetDays: number,
  now: Date = new Date(),
): { iso: string; date: Date; offset: number }[] {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  return Array.from({ length: horizonDays }, (_, index) => {
    const offset = index + earliestOffsetDays;
    const date = new Date(today);
    date.setDate(today.getDate() + offset);
    return { iso: toIsoDate(date), date, offset };
  });
}

const WEEKDAY = new Intl.DateTimeFormat("en-IN", { weekday: "short" });
const WEEKDAY_LONG = new Intl.DateTimeFormat("en-IN", { weekday: "long" });
const MONTH = new Intl.DateTimeFormat("en-IN", { month: "short" });
const DAY_MONTH = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long" });

/** "Today" and "Tomorrow" beat a weekday name; after that the name is clearer. */
function relativeName(offset: number, date: Date): string {
  if (offset === 0) return "Today";
  if (offset === 1) return "Tomorrow";
  return WEEKDAY.format(date);
}

function spokenName(offset: number, date: Date): string {
  if (offset === 0) return "Today";
  if (offset === 1) return "Tomorrow";
  return WEEKDAY_LONG.format(date);
}

export function DateSheet({
  open,
  onOpenChange,
  value,
  onSelect,
  horizonDays = 10,
  earliestOffsetDays = 0,
  title = "Start from",
  description = "The first day you need the crew.",
}: DateSheetProps) {
  const { height: windowHeight } = useWindowDimensions();
  // Staged, so dismissing the sheet leaves the committed value alone.
  const [pending, setPending] = useState<string | null>(value);
  const [wasOpen, setWasOpen] = useState(open);
  // Every opening starts from what is actually committed.
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setPending(value);
  }
  const days = offeredDays(horizonDays, earliestOffsetDays);

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) setPending(value);
        onOpenChange(next);
      }}
      title={title}
      description={description}
      footer={
        <View className="flex-row justify-end gap-2">
          <Button variant="ghost" onPress={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={pending === null}
            onPress={() => {
              if (pending === null) return;
              onSelect(pending);
              onOpenChange(false);
            }}
          >
            Use this date
          </Button>
        </View>
      }
    >
      {/* The sheet caps its height without scrolling; an event's 180 days need their own scroll
          so "Use this date" stays on screen. */}
      <ScrollView style={{ maxHeight: Math.floor(windowHeight * 0.55) }}>
      <View className="pb-1" accessibilityRole="radiogroup" accessibilityLabel="Choose a start day">
        <GridRows columns={3} gapClassName="gap-2">
          {days.map(({ iso, date, offset }) => {
            const checked = pending === iso;
            return (
              <Pressable
                key={iso}
                accessibilityRole="radio"
                accessibilityLabel={`${spokenName(offset, date)}, ${DAY_MONTH.format(date)}`}
                accessibilityState={{ checked }}
                onPress={() => setPending(iso)}
                className={`min-h-[68px] items-center justify-center gap-0.5 rounded-[14px] px-1 py-2 ${
                  checked
                    ? "border-2 border-action-secondary bg-selected-surface"
                    : "border border-line bg-surface active:bg-surface-hover"
                }`}
              >
                <Text
                  className={`text-[11px] font-semibold uppercase tracking-[0.7px] ${
                    checked ? "text-text-link" : "text-text-muted"
                  }`}
                >
                  {relativeName(offset, date)}
                </Text>
                <Text className="text-[17px] font-bold leading-tight tabular-nums text-text">
                  {date.getDate()}
                </Text>
                <Text className="text-[11px] text-text-muted">{MONTH.format(date)}</Text>
              </Pressable>
            );
          })}
        </GridRows>
      </View>
      </ScrollView>
    </Sheet>
  );
}
