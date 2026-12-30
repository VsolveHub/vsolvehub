// Ported from frontend/apps/customer/features/self-drive/dates-sheet.tsx
import { COLOR_TOKENS, Text, cn } from "@vsolve/mobile-ui";
import { dayNumber, monthCells, monthTitle } from "@vsolve/query/day-calendar";
import {
  QUICK_DAYS,
  dayName,
  daysLabel,
  hoursLabel,
  rentalDay,
  type RentalTimes,
  type VehicleDiary,
} from "@vsolve/query/self-drive";
import { useRentalDates, type RentalDates } from "@vsolve/query/self-drive-dates";
import { ChevronLeft, ChevronRight, Clock, Store, type LucideIcon } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { MainButton, BottomSheet as Sheet } from "@/features/pickup-drop";

import { Chips, Heading, LinkButton, Note, Period, Row } from "./kit";

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];
const CELL = { width: `${100 / 7}%` } as const;
const QUICK = [
  ...QUICK_DAYS.map((days) => ({ value: String(days), label: daysLabel(days) })),
  { value: "custom", label: "Custom" },
];

/** 1, 2 or 3 days, or Custom. */
export function QuickDays({
  days,
  onDays,
  round,
}: {
  days: number | null;
  onDays: (days: number | null) => void;
  round?: boolean;
}) {
  const quick = QUICK_DAYS.some((item) => item === days);
  return (
    <Chips
      label="Rental length"
      equal
      round={round}
      options={QUICK}
      chosen={quick ? String(days) : "custom"}
      onChoose={(value) => onDays(value === "custom" ? null : Number(value))}
    />
  );
}

function MonthButton({ label, icon: Icon, enabled, onPress }: { label: string; icon: LucideIcon; enabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !enabled }}
      disabled={!enabled}
      onPress={onPress}
      className={cn("size-11 items-center justify-center rounded-full active:bg-info-surface", !enabled && "opacity-30")}
    >
      <Icon size={20} color={COLOR_TOKENS.textLink} />
    </Pressable>
  );
}

function Month({ dates, diary }: { dates: RentalDates; diary: VehicleDiary | null }) {
  const { range } = dates;
  return (
    <View className="gap-1">
      <View className="flex-row items-center justify-between">
        <MonthButton label="Previous month" icon={ChevronLeft} enabled={dates.canGoBack} onPress={() => dates.turnMonth(-1)} />
        <Heading>{monthTitle(dates.month)}</Heading>
        <MonthButton label="Next month" icon={ChevronRight} enabled={dates.canGoOn} onPress={() => dates.turnMonth(1)} />
      </View>
      <View className="flex-row flex-wrap">
        {WEEKDAYS.map((name, index) => (
          <View key={`name-${index}`} style={CELL} className="items-center py-2">
            <Text className="text-xs font-bold text-text-muted">{name}</Text>
          </View>
        ))}
        {monthCells(dates.month).map((day, index) => {
          if (day === null) return <View key={index} style={CELL} />;
          const state = rentalDay(day, diary);
          const chosen = day === range.start || day === range.end;
          const between = range.end !== null && day > range.start && day < range.end;
          const off = state === "past" || state === "taken";
          return (
            <View key={index} style={CELL} className="p-px">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={dayName(day, state, chosen)}
                accessibilityState={{ selected: chosen, disabled: off }}
                disabled={off}
                onPress={() => dates.tap(day)}
                className={cn(
                  "h-11 items-center justify-center rounded-xl",
                  chosen ? "bg-navy-700" : between ? "bg-info-surface" : state === "taken" ? "bg-surface-sunken" : "active:bg-info-surface",
                  state === "past" && "opacity-40",
                )}
              >
                <Text
                  className={cn(
                    "text-sm font-bold",
                    chosen ? "text-text-inverse" : between ? "text-text-link" : state === "free" ? "text-text" : "text-text-muted",
                  )}
                >
                  {dayNumber(day)}
                </Text>
              </Pressable>
            </View>
          );
        })}
      </View>
      <View className="flex-row justify-center gap-4 pt-1">
        <Legend dot="bg-navy-700" label="Selected" />
        <Legend dot="bg-warm-300" label="Unavailable" />
      </View>
    </View>
  );
}

function Legend({ dot, label }: { dot: string; label: string }) {
  return (
    <View className="flex-row items-center gap-1.5">
      <View className={cn("size-2.5 rounded-full", dot)} />
      <Text className="text-xs text-text-secondary">{label}</Text>
    </View>
  );
}

function StepBar({ step }: { step: 1 | 2 }) {
  return (
    <View className="flex-row items-center gap-3">
      <Text className="text-sm font-bold text-text-link">{`Step ${step} of 2`}</Text>
      <View className="h-[5px] flex-1 overflow-hidden rounded-full bg-surface-sunken">
        <View className="h-full rounded-full bg-navy-700" style={{ width: step === 1 ? "50%" : "100%" }} />
      </View>
    </View>
  );
}

function Times({ dates, diary, hostName }: { dates: RentalDates; diary: VehicleDiary | null; hostName?: string }) {
  return (
    <>
      {diary && hostName ? <Row icon={Store} title={hostName} detail={hoursLabel(diary, dates.range.start)} /> : null}
      {dates.parts.map((part) => (
        <View key={part.title} accessibilityRole="radiogroup" accessibilityLabel={part.title} className="gap-2">
          <Heading>{part.title}</Heading>
          <View className="-mx-[3px] flex-row flex-wrap">
            {part.slots.map((slot) => {
              const chosen = slot.time === dates.time;
              // A closed return day can be explained; a passed or booked time cannot be chosen.
              const off = slot.problem === "passed" || slot.problem === "booked";
              return (
                <View key={slot.time} className="w-1/3 p-[3px]">
                  <Pressable
                    accessibilityRole="radio"
                    accessibilityState={{ checked: chosen, disabled: off }}
                    disabled={off}
                    onPress={() => dates.setTime(slot.time)}
                    className={cn(
                      "min-h-touch items-center justify-center rounded-xl border px-1",
                      chosen ? "border-navy-700 bg-navy-700" : "border-line bg-surface active:bg-surface-hover",
                      off && "opacity-40",
                    )}
                  >
                    <Text className={cn("text-sm font-semibold", chosen ? "text-text-inverse" : "text-text")}>{slot.label}</Text>
                  </Pressable>
                </View>
              );
            })}
          </View>
        </View>
      ))}
      {dates.timeNote ? (
        <Note tone={dates.timeNote.tone} icon={dates.timeNote.tone === "info" ? Clock : undefined}>
          {dates.timeNote.text}
        </Note>
      ) : null}
    </>
  );
}

/** C12 and C13. The rental dates, then the collection time. */
export function DatesSheet({
  open,
  times,
  diary = null,
  hostName,
  onClose,
  onConfirm,
}: {
  open: boolean;
  times: RentalTimes;
  /** The vehicle's own booked days and hours, on its page. */
  diary?: VehicleDiary | null;
  hostName?: string;
  onClose: () => void;
  onConfirm: (times: RentalTimes) => void;
}) {
  const dates = useRentalDates(times, diary);
  const first = dates.step === 1;
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={first ? "Rental dates" : "Collection time"}
      footer={
        first ? (
          <MainButton disabled={!dates.canChooseTime} onPress={dates.toTimes}>
            {dates.days === null ? "Select time" : `Select time · ${daysLabel(dates.days)}`}
          </MainButton>
        ) : dates.closed ? (
          <MainButton onPress={dates.toDates}>
            Change dates
          </MainButton>
        ) : (
          <MainButton disabled={!dates.chosen} onPress={() => dates.chosen && onConfirm(dates.chosen)}>
            Confirm dates
          </MainButton>
        )
      }
    >
      <View className="gap-4 pb-3">
        <StepBar step={dates.step} />
        {first ? (
          <>
            <Period start={dates.range.start} end={dates.range.end} time={dates.time} />
            <QuickDays days={dates.days} onDays={dates.setDays} />
            {dates.dateNote ? <Note tone={dates.dateNote.tone}>{dates.dateNote.text}</Note> : null}
            <Month dates={dates} diary={diary} />
          </>
        ) : (
          <>
            <LinkButton label="Change dates" icon={ChevronLeft} onPress={dates.toDates} className="self-start px-0" />
            <Times dates={dates} diary={diary} hostName={hostName} />
          </>
        )}
      </View>
    </Sheet>
  );
}
