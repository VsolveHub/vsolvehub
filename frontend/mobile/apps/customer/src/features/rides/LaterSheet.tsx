// The "When?" sheet (Taxi brief §5.2). All JavaScript: no native date picker.
import { Button, Sheet, Text } from "@vsolve/mobile-ui";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { bookableDays, bookableTimes, dayLabel, timeLabel, type BookAhead } from "./later";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  limits: BookAhead;
  /** The chosen pickup time, or null for now. */
  value: Date | null;
  onChange: (value: Date | null) => void;
  /** False for a return time: it is always later. */
  allowNow?: boolean;
  /** Count the times from this moment (the leave time) instead of now. */
  from?: Date;
  title?: string;
}

function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      className={`min-h-11 justify-center rounded-full border px-4 active:opacity-80 ${
        selected ? "border-selected bg-selected" : "border-line bg-surface"
      }`}
    >
      <Text className={`text-sm font-semibold ${selected ? "text-white" : "text-text"}`}>{label}</Text>
    </Pressable>
  );
}

function WhenForm({ onOpenChange, limits, value, onChange, allowNow = true, from }: Omit<Props, "open" | "title">) {
  const [today] = useState(() => new Date());
  const now = from ?? today;
  const [later, setLater] = useState(!allowNow || value !== null);
  const [chosen, setChosen] = useState<Date | null>(value);

  const days = bookableDays(now, limits);
  const day = days.find((d) => d.toDateString() === chosen?.toDateString()) ?? days[0] ?? null;
  const times = day ? bookableTimes(day, now, limits) : [];
  const time = times.find((t) => t.getTime() === chosen?.getTime()) ?? times[0] ?? null;

  function done() {
    onChange(later ? time : null);
    onOpenChange(false);
  }

  return (
    <View className="gap-3">
      {allowNow ? (
        <View className="flex-row gap-2">
          <Chip label="Now" selected={!later} onPress={() => setLater(false)} />
          <Chip label="Later" selected={later} onPress={() => setLater(true)} />
        </View>
      ) : null}

      {later ? (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {days.map((d) => (
              <Chip
                key={d.toDateString()}
                label={dayLabel(d, today)}
                selected={d.toDateString() === day?.toDateString()}
                onPress={() => setChosen(bookableTimes(d, now, limits)[0] ?? null)}
              />
            ))}
          </ScrollView>
          <ScrollView className="max-h-56 rounded-card border border-line" nestedScrollEnabled>
            {times.map((t) => {
              const selected = t.getTime() === time?.getTime();
              return (
                <Pressable
                  key={t.getTime()}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  onPress={() => setChosen(t)}
                  className={`min-h-11 items-center justify-center ${selected ? "bg-action-surface" : ""}`}
                >
                  <Text className={`text-base ${selected ? "font-bold text-text" : "text-text-muted"}`}>
                    {timeLabel(t)}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
          {allowNow ? (
            <Text className="text-sm text-text-muted">
              We assign your captain 1 hour before. Free to cancel until then.
            </Text>
          ) : null}
        </>
      ) : null}

      <Button size="lg" block onPress={done}>
        Done
      </Button>
    </View>
  );
}

export function LaterSheet({ open, title = "When?", ...form }: Props) {
  return (
    <Sheet open={open} onOpenChange={form.onOpenChange} title={title}>
      {/* Mounted only while open, so it starts from the current choice and the current time. */}
      {open ? <WhenForm {...form} /> : null}
    </Sheet>
  );
}
