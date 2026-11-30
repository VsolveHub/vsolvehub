// Ported from frontend/apps/customer/features/booking/view/parts/time-sheet.tsx
import { Button, Sheet, Text } from "@vsolve/mobile-ui";
import { useState } from "react";
import { Pressable, ScrollView, View, useWindowDimensions } from "react-native";

import { GridRows } from "./grid-rows";

/** A time picker in a sheet: the offered times as tiles, staged until "Use this time". */
export interface TimeSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** `HH:MM`, or null. */
  value: string | null;
  options: readonly string[];
  format: (time: string) => string;
  onSelect: (time: string) => void;
  title?: string;
  description?: string;
}

export function TimeSheet({
  open,
  onOpenChange,
  value,
  options,
  format,
  onSelect,
  title = "Reporting time",
  description = "When the crew should be at the venue, ready to work.",
}: TimeSheetProps) {
  const { height: windowHeight } = useWindowDimensions();
  const [pending, setPending] = useState<string | null>(value);
  const [wasOpen, setWasOpen] = useState(open);
  // Every opening starts from what is actually committed.
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setPending(value);
  }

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
            Use this time
          </Button>
        </View>
      }
    >
      <ScrollView style={{ maxHeight: Math.floor(windowHeight * 0.55) }}>
        <View
          className="pb-1"
          accessibilityRole="radiogroup"
          accessibilityLabel="Choose a reporting time"
        >
          <GridRows columns={3} gapClassName="gap-2">
            {options.map((time) => {
              const checked = pending === time;
              return (
                <Pressable
                  key={time}
                  accessibilityRole="radio"
                  accessibilityLabel={format(time)}
                  accessibilityState={{ checked }}
                  onPress={() => setPending(time)}
                  className={`min-h-12 items-center justify-center rounded-[14px] px-1 py-2 ${
                    checked
                      ? "border-2 border-action-secondary bg-selected-surface"
                      : "border border-line bg-surface active:bg-surface-hover"
                  }`}
                >
                  <Text
                    className={`text-[15px] font-semibold tabular-nums ${
                      checked ? "text-text" : "text-text-secondary"
                    }`}
                  >
                    {format(time)}
                  </Text>
                </Pressable>
              );
            })}
          </GridRows>
        </View>
      </ScrollView>
    </Sheet>
  );
}
