import { COLOR_TOKENS, Text, cn } from "@vsolve/mobile-ui";
import { addDays, addMonths, dayNumber, monthCells, monthOf, monthTitle } from "@vsolve/query/day-calendar";
import { ChevronLeft, ChevronRight, type LucideIcon } from "lucide-react-native";
import { useToday } from "./today";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { Heading, Tag } from "./kit";
import { dayText, longDay, weekday } from "./model";

const WEEK = ["S", "M", "T", "W", "T", "F", "S"];
const CELL = { width: `${100 / 7}%` } as const;

function MonthButton({ label, icon: Icon, off, onPress }: { label: string; icon: LucideIcon; off: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off }}
      disabled={off}
      onPress={onPress}
      className={cn("size-11 items-center justify-center rounded-full active:bg-info-surface", off && "opacity-30")}
    >
      <Icon size={20} color={COLOR_TOKENS.textLink} />
    </Pressable>
  );
}

/** One month at a time, with only the days between `first` and `last` to choose from. */
export function Calendar({
  day,
  first,
  last,
  onChoose,
}: {
  day: string;
  first: string;
  last: string;
  onChoose: (day: string) => void;
}) {
  const [month, setMonth] = useState(() => monthOf(day));
  return (
    <View className="gap-1">
      <View className="flex-row items-center">
        <View className="min-w-0 flex-1">
          <Heading>{monthTitle(month)}</Heading>
        </View>
        <MonthButton
          label="Previous month"
          icon={ChevronLeft}
          off={month <= monthOf(first)}
          onPress={() => setMonth(addMonths(month, -1))}
        />
        <MonthButton
          label="Next month"
          icon={ChevronRight}
          off={month >= monthOf(last)}
          onPress={() => setMonth(addMonths(month, 1))}
        />
        <View className="ml-1">
          <Tag label="One way" />
        </View>
      </View>
      <View className="flex-row flex-wrap">
        {WEEK.map((name, at) => (
          <View key={`${name}${at}`} style={CELL} className="items-center py-2">
            <Text className="text-xs font-bold text-text-muted">{name}</Text>
          </View>
        ))}
        {monthCells(month).map((cell, at) => {
          if (cell === null) return <View key={`blank-${at}`} style={CELL} />;
          const off = cell < first || cell > last;
          const on = cell === day;
          return (
            <View key={cell} style={CELL} className="p-px">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={longDay(cell)}
                accessibilityState={{ selected: on, disabled: off }}
                disabled={off}
                onPress={() => onChoose(cell)}
                className={cn(
                  "h-11 items-center justify-center rounded-xl",
                  on ? "bg-navy-700" : "active:bg-info-surface",
                  off && "opacity-35",
                )}
              >
                <Text className={cn("text-sm font-bold", on ? "text-text-inverse" : "text-text")}>{dayNumber(cell)}</Text>
              </Pressable>
            </View>
          );
        })}
      </View>
    </View>
  );
}

function DayButton({ day, on, today, onPress }: { day: string; on: boolean; today: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={longDay(day)}
      accessibilityState={{ checked: on }}
      onPress={onPress}
      className={cn(
        "min-h-touch-lg flex-1 items-center justify-center gap-0.5 rounded-[13px] border px-1 py-2",
        on ? "border-navy-700 bg-navy-700" : "border-line bg-surface active:bg-surface-hover",
      )}
    >
      <Text className={cn("text-xs", on ? "text-navy-100" : "text-text-secondary")}>{day === today ? "Today" : weekday(day)}</Text>
      <Text className={cn("text-center text-sm font-bold", on ? "text-text-inverse" : "text-text")}>{dayText(day)}</Text>
    </Pressable>
  );
}

/** Five days around the chosen one, as wide as the page. */
export function DateStrip({
  day,
  first,
  last,
  onChoose,
}: {
  day: string;
  first: string;
  last: string;
  onChoose: (day: string) => void;
}) {
  const latestStart = addDays(last, -4);
  let start = addDays(day, -2);
  if (start > latestStart) start = latestStart;
  if (start < first) start = first;
  const days = Array.from({ length: 5 }, (_, at) => addDays(start, at)).filter((each) => each <= last);
  const today = useToday();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Travel date" className="flex-row gap-1.5">
      {days.map((each) => (
        <DayButton key={each} day={each} on={each === day} today={today} onPress={() => onChoose(each)} />
      ))}
    </View>
  );
}
