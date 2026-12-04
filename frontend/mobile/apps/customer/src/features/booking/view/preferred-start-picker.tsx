// Ported from frontend/apps/customer/features/booking/view/preferred-start-picker.tsx
import { Button, EmptyState, Text } from "@vsolve/mobile-ui";
import { useState } from "react";
import { View } from "react-native";

import type { WindowsView } from "../adapters";
import { noStartsMessage } from "../adapters/windows";
import { ChoiceCard } from "./choice-card";

/**
 * When the customer would like **one visit** to start: checkout (one per scheduling group) and the
 * reschedule sheet, as on the web.
 *
 * Only instants the server published as bookable are offered. Past, too-soon, full or
 * out-of-hours times are left out, never shown greyed out, and days with nothing bookable are
 * hidden the same way. `footnote` has no default: the two callers promise different things.
 */

export interface PreferredStartPickerProps {
  windows: WindowsView;
  selectedStart: string | null;
  onSelect: (startsAt: string) => void;
  /** The sentence under the grid. Required: see the note above on why there is no default. */
  footnote: string;
}

export function PreferredStartPicker({
  windows,
  selectedStart,
  onSelect,
  footnote,
}: PreferredStartPickerProps) {
  const bookableDays = windows.days.filter((day) =>
    day.windows.some((window) => window.isAvailable),
  );

  const [dayIndex, setDayIndex] = useState<number | null>(() => {
    if (selectedStart) {
      const idx = bookableDays.findIndex((d) =>
        d.windows.some((w) => w.startsAt === selectedStart),
      );
      if (idx !== -1) return idx;
    }
    return bookableDays.length > 0 ? 0 : null;
  });

  if (bookableDays.length === 0) {
    const message = noStartsMessage(windows.days);
    return <EmptyState title={message.title} description={message.description} />;
  }

  const day = dayIndex === null ? null : bookableDays[dayIndex];
  const availableWindows = day === null ? [] : day.windows.filter((window) => window.isAvailable);

  return (
    <View>
      <View>
        <Text className="text-sm font-semibold text-text">Pick a day</Text>
        <View className="mt-2 flex-row flex-wrap gap-2">
          {bookableDays.map((candidate, index) => {
            const isSelected = dayIndex === index;
            return (
              <Button
                key={candidate.label}
                variant={isSelected ? "primary" : "outline"}
                size="sm"
                accessibilityState={{ selected: isSelected }}
                onPress={() => setDayIndex(index)}
              >
                {candidate.label}
              </Button>
            );
          })}
        </View>
      </View>

      {day === null ? (
        <Text className="mt-4 text-sm text-text-secondary">
          Choose a day to see start times. Nothing is preselected.
        </Text>
      ) : (
        <View className="mt-6">
          <Text className="text-sm font-semibold text-text">Pick a start time on {day.label}</Text>
          <View className="mt-2 gap-2">
            {availableWindows.map((window) => (
              <ChoiceCard
                key={window.startsAt}
                name="preferred-start"
                value={window.startsAt}
                checked={selectedStart === window.startsAt}
                onSelect={onSelect}
                title={window.label}
                description={
                  [window.durationLabel, window.scarcityLabel].filter(Boolean).join(" · ") || null
                }
              />
            ))}
          </View>
        </View>
      )}

      <Text className="mt-4 text-sm text-text-secondary">{footnote}</Text>
    </View>
  );
}
