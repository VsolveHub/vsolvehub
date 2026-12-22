// The "When?" sheet (Taxi brief §5.2) in the preview's look (docs/rides-v3/DECISIONS.md V6):
// Now · Later, day cards, a pickup time field. All JavaScript: no native date picker. The limits
// are the server's `book_ahead`; the server checks the time again when it prices the trip.
import { Button, COLOR_TOKENS, Sheet, Text } from "@vsolve/mobile-ui";
import { ChevronDown, ChevronUp, Clock } from "lucide-react-native";
import { type ComponentRef, useRef, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import {
  aheadText,
  bookableDays,
  bookableTimes,
  dayLabel,
  timeLabel,
  timeOnDay,
  weekdayLabel,
  whenLabel,
  type BookAhead,
} from "./later";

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

// The day cards' width and gap (w-16, gap 8), to bring the chosen day into view; a time row's
// height (h-11), likewise.
const DAY_STEP = 64 + 8;
const TIME_ROW = 44;

function WhenForm({ onOpenChange, limits, value, onChange, allowNow = true, from }: Omit<Props, "open" | "title">) {
  const [today] = useState(() => new Date());
  const now = from ?? today;
  // It opens on Later with the first time, as the preview's sheet does (V17); Now is one tap away.
  const [later, setLater] = useState(true);
  const [chosen, setChosen] = useState<Date | null>(value);
  const [listOpen, setListOpen] = useState(false);
  const daysRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const timesRef = useRef<ComponentRef<typeof ScrollView>>(null);

  const days = bookableDays(now, limits);
  const day = days.find((d) => d.toDateString() === chosen?.toDateString()) ?? days[0] ?? null;
  const times = day ? bookableTimes(day, now, limits) : [];
  const time = times.find((t) => t.getTime() === chosen?.getTime()) ?? times[0] ?? null;
  const dayIndex = day ? days.indexOf(day) : 0;
  const timeIndex = time ? times.indexOf(time) : 0;
  const what = allowNow ? "pickup" : "return";

  function done() {
    onChange(later ? time : null);
    onOpenChange(false);
  }

  return (
    <View className="gap-3">
      {allowNow ? (
        <View accessibilityRole="radiogroup" className="flex-row rounded-2xl bg-surface-sunken p-1">
          {[false, true].map((isLater) => {
            const selected = later === isLater;
            return (
              <Pressable
                key={String(isLater)}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                onPress={() => setLater(isLater)}
                className={`min-h-touch flex-1 items-center justify-center rounded-xl ${selected ? "bg-surface shadow-sm" : ""}`}
              >
                <Text className={`text-sm font-bold ${selected ? "text-text" : "text-text-secondary"}`}>
                  {isLater ? "Later" : "Now"}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {!later ? (
        <Text className="text-base text-text-secondary">We&apos;ll start looking for a captain as soon as you book.</Text>
      ) : (
        <>
          <ScrollView
            ref={daysRef}
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8, paddingVertical: 2 }}
            onLayout={(e) => {
              const width = e.nativeEvent.layout.width;
              daysRef.current?.scrollTo({ x: Math.max(0, dayIndex * DAY_STEP - width / 2 + DAY_STEP / 2), animated: false });
            }}
          >
            {days.map((d) => {
              const selected = d.toDateString() === day?.toDateString();
              return (
                <Pressable
                  key={d.toDateString()}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  accessibilityLabel={dayLabel(d, today)}
                  onPress={() => setChosen(timeOnDay(d, time, now, limits))}
                  className={`w-16 items-center gap-0.5 rounded-2xl border px-1.5 py-2.5 ${
                    selected ? "border-action bg-action-surface" : "border-line bg-surface"
                  }`}
                >
                  <Text className="text-xs font-semibold text-text-secondary">{weekdayLabel(d, today)}</Text>
                  <Text className="text-lg font-extrabold text-text">{String(d.getDate())}</Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <View className="gap-1.5">
            <Text className="text-sm font-bold text-text">{allowNow ? "Pickup time" : "Return time"}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${allowNow ? "Pickup time" : "Return time"}, ${time ? timeLabel(time) : "none"}`}
              accessibilityState={{ expanded: listOpen }}
              disabled={times.length === 0}
              onPress={() => setListOpen((isOpen) => !isOpen)}
              className="min-h-touch-lg flex-row items-center gap-2.5 rounded-2xl border border-line bg-surface-sunken px-3.5 active:bg-surface-hover"
            >
              <Clock size={18} color={COLOR_TOKENS.textMuted} />
              <Text className="flex-1 text-base font-semibold text-text">{time ? timeLabel(time) : "No time left"}</Text>
              {listOpen ? (
                <ChevronUp size={18} color={COLOR_TOKENS.textMuted} />
              ) : (
                <ChevronDown size={18} color={COLOR_TOKENS.textMuted} />
              )}
            </Pressable>
            {listOpen ? (
              <ScrollView
                ref={timesRef}
                className="max-h-56 rounded-2xl border border-line bg-surface"
                nestedScrollEnabled
                onLayout={(e) => {
                  const height = e.nativeEvent.layout.height;
                  timesRef.current?.scrollTo({
                    y: Math.max(0, timeIndex * TIME_ROW - height / 2 + TIME_ROW / 2),
                    animated: false,
                  });
                }}
              >
                {times.map((t) => {
                  const selected = t.getTime() === time?.getTime();
                  return (
                    <Pressable
                      key={t.getTime()}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected }}
                      onPress={() => {
                        setChosen(t);
                        setListOpen(false);
                      }}
                      className={`h-11 items-center justify-center ${selected ? "bg-action-surface" : "active:bg-surface-hover"}`}
                    >
                      <Text className={`text-base ${selected ? "font-bold text-text" : "text-text-secondary"}`}>
                        {timeLabel(t)}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null}
            <Text className="text-xs text-text-muted">{aheadText(limits)}</Text>
          </View>

          {allowNow ? (
            <Text className="text-sm text-text-muted">We assign your captain 1 hour before. Free to cancel until then.</Text>
          ) : null}
        </>
      )}

      {/* No-break spaces in the time: on a narrow phone it breaks after "Set pickup ·", never inside "1:30 AM" (V24). */}
      <Button
        variant="secondary"
        size="xl"
        labelSize="lg"
        block
        className="rounded-2xl"
        disabled={later && time === null}
        onPress={done}
      >
        {later ? (time ? `Set ${what} · ${whenLabel(time).replace(/ /g, "\u00a0")}` : `Set ${what}`) : "Ride now"}
      </Button>
    </View>
  );
}

export function LaterSheet({ open, title = "When do you need a ride?", ...form }: Props) {
  return (
    <Sheet open={open} onOpenChange={form.onOpenChange} title={title}>
      {/* Mounted only while open, so it starts from the current choice and the current time. */}
      {open ? <WhenForm {...form} /> : null}
    </Sheet>
  );
}
