// Ported from frontend/apps/partner/features/stays/view/booking-fields.tsx.
import { useState } from "react";
import { Pressable, View } from "react-native";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react-native";
import { cn, COLOR_TOKENS, Sheet, Text, useTranslator } from "@vsolve/mobile-ui";
import { enquiryDate } from "./enquiries-ui";

// Calendar dates are local days, independent of the offset of the device.
function isoDay(date: Date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, "0")).join("-");
}

export function dayAfter(iso: string) {
  const day = new Date(iso + "T12:00:00");
  day.setDate(day.getDate() + 1);
  return isoDay(day);
}

/** Stay lengths have no 30-day horizon. A sheet keeps all weeks visible on a phone. */
export function IsoDateField({
  value, onChange, min, disabled, label,
}: {
  value: string;
  onChange: (day: string) => void;
  min?: string;
  disabled?: boolean;
  label: string;
}) {
  const { locale } = useTranslator();
  const [month, setMonth] = useState<Date | null>(null);
  const open = Boolean(month && !disabled);
  const pick = (day: Date) => {
    onChange(isoDay(day));
    setMonth(null);
  };
  const toggle = () => {
    const start = value || isoDay(new Date());
    const date = new Date((min && min > start ? min : start) + "T12:00:00");
    setMonth(open ? null : new Date(date.getFullYear(), date.getMonth(), 1));
  };
  const title = (date: Date) => date.toLocaleDateString(locale, { month: "long", year: "numeric" });
  const offset = (move: number) => new Date(month!.getFullYear(), month!.getMonth() + move, 1);
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityValue={{ text: value ? enquiryDate(value) : "" }}
        accessibilityState={{ disabled, expanded: open }}
        disabled={disabled}
        className="min-h-11 flex-row items-center justify-between gap-2 rounded-control border border-line-strong bg-surface px-3 py-2 disabled:opacity-50"
        onPress={toggle}
      >
        <Text className={value ? "shrink text-base text-text" : "shrink text-base text-text-muted"}>
          {value ? enquiryDate(value) : "DD/MM/YYYY"}
        </Text>
        <Calendar size={16} color={COLOR_TOKENS.textMuted} />
      </Pressable>
      {open && month && (
        <Sheet open={open} title={label} onOpenChange={next => { if (!next) setMonth(null); }}>
          <View className="flex-row items-center justify-between">
            <Pressable accessibilityRole="button" accessibilityLabel={title(offset(-1))}
              disabled={!!min && isoDay(month) <= min} onPress={() => setMonth(offset(-1))}
              className="size-11 items-center justify-center disabled:opacity-30">
              <ChevronLeft size={18} color={COLOR_TOKENS.text} />
            </Pressable>
            <Text className="shrink font-semibold text-text">{title(month)}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={title(offset(1))}
              onPress={() => setMonth(offset(1))} className="size-11 items-center justify-center">
              <ChevronRight size={18} color={COLOR_TOKENS.text} />
            </Pressable>
          </View>
          <View className="flex-row">
            {Array.from({ length: 7 }, (_, i) => (
              <Text key={i} className="flex-1 text-center text-sm text-text-secondary">
                {new Date(2023, 0, i + 1).toLocaleDateString(locale, { weekday: "narrow" })}
              </Text>
            ))}
          </View>
          {Array.from({ length: 6 }, (_, week) => {
            const start = 1 + week * 7 - month.getDay();
            if (new Date(month.getFullYear(), month.getMonth(), start) >= offset(1)) return null;
            return (
              <View key={week} className="flex-row">
                {Array.from({ length: 7 }, (_, i) => {
                  const date = new Date(month.getFullYear(), month.getMonth(), start + i);
                  if (date.getMonth() !== month.getMonth()) return <View key={i} className="flex-1" />;
                  const iso = isoDay(date);
                  const unavailable = !!min && iso < min;
                  return (
                    <Pressable key={i} accessibilityRole="button" accessibilityLabel={enquiryDate(iso)}
                      accessibilityState={{ selected: iso === value, disabled: unavailable }}
                      disabled={unavailable} onPress={() => pick(date)}
                      className={cn("min-h-11 flex-1 items-center justify-center rounded-control", iso === value && "bg-action", unavailable && "opacity-30")}>
                      <Text className="text-sm font-semibold text-text">{date.getDate()}</Text>
                    </Pressable>
                  );
                })}
              </View>
            );
          })}
        </Sheet>
      )}
    </View>
  );
}
