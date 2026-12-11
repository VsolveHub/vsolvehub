// Ported from frontend/apps/partner/features/stays/view/visiting-hours.tsx
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { COLOR_TOKENS, Dialog, Text, cn, useT } from "@vsolve/mobile-ui";
import { Check, Clock, Copy, Plus, Trash2, X } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";

import {
  WEEKDAY_NAMES,
  clockText,
  clockWindow,
  dayLabel,
  type StayProperty,
  type VisitSlotInput,
  type VisitSlotRow,
} from "../model";
import { setPartnerVisitingHours } from "../queries";
import { roomError } from "./room-management-ui";
import { Button, Input } from "./stays-controls";

type SlotRow = { key: string; weekday: number; start: string; end: string };
type Translate = ReturnType<typeof useT>;

export type VisitingHoursControls = { save: () => void; saving: boolean; saved: boolean; error: string | null };

const hhmm = (value: string) => value.slice(0, 5);
let nextKey = 0;
const newKey = () => `slot-${(nextKey += 1)}`;
const dayKey = (weekday: number) => `stays.weekday.${WEEKDAY_NAMES[weekday]!.toLowerCase()}`;

function findOverlap(rows: SlotRow[], t: Translate): string | null {
  const sorted = [...rows].sort((a, b) => a.weekday - b.weekday || a.start.localeCompare(b.start));
  for (let i = 1; i < sorted.length; i += 1) {
    const prev = sorted[i - 1]!;
    const cur = sorted[i]!;
    if (prev.weekday === cur.weekday && cur.start < prev.end) {
      return t("stays.visitingHours.overlap", {
        day: t(dayKey(cur.weekday)),
        first: clockWindow(prev.start, prev.end),
        second: clockWindow(cur.start, cur.end),
      });
    }
  }
  return null;
}

/**
 * The owner's weekly visiting hours for one property. `frame` draws the form together with its
 * save control, so a setup page can put Save in its bottom bar.
 */
export function VisitingHours({
  property,
  onSaved,
  frame,
}: {
  property: Pick<StayProperty, "id" | "visits_enabled" | "visit_slots" | "visit_blocked_dates">;
  onSaved?: () => void;
  frame: (form: ReactNode, controls: VisitingHoursControls) => ReactNode;
}) {
  const t = useT();
  const qc = useQueryClient();
  const [enabled, setEnabled] = useState(property.visits_enabled ?? true);
  const [rows, setRows] = useState<SlotRow[]>(() =>
    (property.visit_slots ?? []).map((slot: VisitSlotRow) => ({
      key: slot.id,
      weekday: slot.weekday,
      start: hhmm(slot.start_time),
      end: hhmm(slot.end_time),
    })),
  );
  const [blocked, setBlocked] = useState<string[]>(property.visit_blocked_dates ?? []);
  const [newBlocked, setNewBlocked] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [picking, setPicking] = useState<{ key: string; field: "start" | "end"; label: string } | null>(null);

  const save = useMutation({
    mutationFn: () =>
      setPartnerVisitingHours(property.id, {
        visits_enabled: enabled,
        slots: rows.map<VisitSlotInput>((row) => ({ weekday: row.weekday, start_time: row.start, end_time: row.end })),
        blocked_dates: blocked,
      }),
    onSuccess: async () => {
      setSaved(true);
      setError(null);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["partner-stay-properties"] }),
        qc.invalidateQueries({ queryKey: ["partner-stays"] }),
      ]);
      onSaved?.();
    },
    onError: (reason) => setError(roomError(reason)),
  });

  function edit(next: SlotRow[]) {
    setSaved(false);
    setRows(next);
  }

  function addSlot(weekday: number) {
    const sameDay = rows.filter((row) => row.weekday === weekday).sort((a, b) => a.end.localeCompare(b.end));
    const after = sameDay.at(-1)?.end ?? "10:00";
    const [h = 10, m = 0] = after.split(":").map(Number);
    const endHour = Math.min(h + 1, 23);
    edit([
      ...rows,
      {
        key: newKey(),
        weekday,
        start: `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`,
        end: `${String(endHour).padStart(2, "0")}:${String(endHour === 23 ? 59 : m).padStart(2, "0")}`,
      },
    ]);
  }

  function copyToAllDays(weekday: number) {
    const template = rows.filter((row) => row.weekday === weekday);
    edit([
      ...template,
      ...WEEKDAY_NAMES.flatMap((_, day) =>
        day === weekday ? [] : template.map((row) => ({ ...row, key: newKey(), weekday: day })),
      ),
    ]);
  }

  function onSave() {
    const bad = rows.find((row) => !row.start || !row.end || row.end <= row.start);
    if (bad) return setError(t("stays.visitingHours.endBeforeStart", { day: t(dayKey(bad.weekday)) }));
    const overlap = findOverlap(rows, t);
    if (overlap) return setError(overlap);
    if (enabled && rows.length === 0) return setError(t("stays.visitingHours.needSlot"));
    setError(null);
    save.mutate();
  }

  const validDayOff = /^\d{4}-\d{2}-\d{2}$/.test(newBlocked.trim());
  const picked = picking ? rows.find((row) => row.key === picking.key) : undefined;

  const form = (
    <View className="gap-4">
      <Pressable
        accessibilityRole="switch"
        accessibilityState={{ checked: enabled }}
        onPress={() => {
          setSaved(false);
          setEnabled((on) => !on);
        }}
        className={cn("h-9 flex-row items-center gap-2 self-start rounded-full border pl-1 pr-3", enabled ? "border-success-line bg-success-surface" : "border-line bg-surface")}
      >
        <View className={cn("size-7 rounded-full", enabled ? "bg-success-text" : "border border-line bg-surface")} />
        <Text className={cn("text-xs font-bold", enabled ? "text-success-text" : "text-text-secondary")}>
          {enabled ? t("stays.visitingHours.on") : t("stays.visitingHours.off")}
        </Text>
      </Pressable>

      <View className="rounded-card border border-line bg-surface">
        {WEEKDAY_NAMES.map((_, weekday) => {
          const name = t(dayKey(weekday));
          const daySlots = rows.filter((row) => row.weekday === weekday).sort((a, b) => a.start.localeCompare(b.start));
          const open = daySlots.length > 0;
          return (
            <View key={weekday} className={cn("gap-3 p-3", weekday > 0 && "border-t border-line")}>
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: open }}
                onPress={() => (open ? edit(rows.filter((row) => row.weekday !== weekday)) : addSlot(weekday))}
                className="min-h-9 flex-row items-center gap-2.5"
              >
                <View className={cn("size-4 items-center justify-center rounded border", open ? "border-navy-900 bg-navy-900" : "border-line-strong bg-surface")}>
                  {open ? <Check size={12} strokeWidth={3} color={COLOR_TOKENS.textInverse} /> : null}
                </View>
                <Text className={cn("text-sm font-bold", open ? "text-navy-900" : "text-text-muted")}>{name}</Text>
              </Pressable>

              {!open ? <Text className="text-sm text-text-muted">{t("stays.visitingHours.unavailable")}</Text> : null}
              {daySlots.map((row, index) => (
                <View key={row.key} className="flex-row flex-wrap items-center gap-2">
                  <TimeButton label={t("stays.visitingHours.startLabel", { day: name })} value={row.start} onPress={(label) => setPicking({ key: row.key, field: "start", label })} />
                  <Text className="text-text-muted">–</Text>
                  <TimeButton label={t("stays.visitingHours.endLabel", { day: name })} value={row.end} onPress={(label) => setPicking({ key: row.key, field: "end", label })} />
                  <RoundButton label={t("stays.visitingHours.removeSlot", { day: name, time: clockText(row.start) })} onPress={() => edit(rows.filter((r) => r.key !== row.key))}>
                    <Trash2 size={16} color={COLOR_TOKENS.textSecondary} />
                  </RoundButton>
                  {index === 0 ? (
                    <>
                      <RoundButton label={t("stays.visitingHours.addSlotAria", { day: name })} onPress={() => addSlot(weekday)}>
                        <Plus size={16} color={COLOR_TOKENS.textSecondary} />
                      </RoundButton>
                      <RoundButton label={t("stays.visitingHours.copyAria", { day: name })} onPress={() => copyToAllDays(weekday)}>
                        <Copy size={16} color={COLOR_TOKENS.textSecondary} />
                      </RoundButton>
                    </>
                  ) : null}
                </View>
              ))}
            </View>
          );
        })}
      </View>
      <Text className="-mt-2 text-xs text-text-secondary">
        {t("stays.visitingHours.hintTick")} + {t("stays.visitingHours.hintAdd")} ⧉ {t("stays.visitingHours.hintCopy")}
      </Text>

      <View className="gap-2">
        <Text className="text-sm font-semibold text-navy-900">{t("stays.visitingHours.daysOff")}</Text>
        <Text className="text-xs text-text-secondary">{t("stays.visitingHours.daysOffHint")}</Text>
        {blocked.length ? (
          <View className="flex-row flex-wrap gap-2">
            {blocked.map((day) => (
              <Pressable
                key={day}
                accessibilityRole="button"
                accessibilityLabel={t("stays.visitingHours.removeDayOff", { day: dayLabel(day) })}
                onPress={() => {
                  setSaved(false);
                  setBlocked((current) => current.filter((d) => d !== day));
                }}
                className="min-h-9 flex-row items-center gap-1 rounded-full border border-line bg-surface px-3"
              >
                <Text className="text-xs font-semibold text-text">{dayLabel(day)}</Text>
                <X size={14} color={COLOR_TOKENS.textSecondary} />
              </Pressable>
            ))}
          </View>
        ) : null}
        <View className="flex-row items-center gap-2">
          <View className="w-40">
            <Input accessibilityLabel={t("stays.visitingHours.addDayOffAria")} placeholder={t("screens.yyyyMmDd")} value={newBlocked} onChangeText={setNewBlocked} />
          </View>
          <Button
            size="sm"
            variant="ghost"
            disabled={!validDayOff}
            onPress={() => {
              setSaved(false);
              setBlocked((current) => [...new Set([...current, newBlocked.trim()])].sort());
              setNewBlocked("");
            }}
          >
            {t("stays.visitingHours.addDayOff")}
          </Button>
        </View>
      </View>

      {picking && picked ? (
        <TimeDialog
          label={picking.label}
          value={picked[picking.field]}
          onChange={(value) => edit(rows.map((row) => (row.key === picking.key ? { ...row, [picking.field]: value } : row)))}
          onClose={() => setPicking(null)}
        />
      ) : null}
    </View>
  );

  return frame(form, { save: onSave, saving: save.isPending, saved, error });
}

function TimeButton({ label, value, onPress }: { label: string; value: string; onPress: (label: string) => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => onPress(label)} className="min-h-9 flex-row items-center gap-1.5 rounded-full border border-line bg-surface px-3">
      <Clock size={12} color={COLOR_TOKENS.textSecondary} />
      <Text className="text-xs font-bold text-navy-900">{clockText(value)}</Text>
    </Pressable>
  );
}

function RoundButton({ label, onPress, children }: { label: string; onPress: () => void; children: ReactNode }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={4} className="size-9 items-center justify-center rounded-full">
      {children}
    </Pressable>
  );
}

const HOURS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const MINUTES = [0, 15, 30, 45];

function TimeDialog({ label, value, onChange, onClose }: { label: string; value: string; onChange: (value: string) => void; onClose: () => void }) {
  const t = useT();
  const [h = 10, minute = 0] = value.split(":").map(Number);
  const hour12 = h % 12 || 12;
  const pm = h >= 12;
  const set = (nextHour: number, nextMinute: number, nextPm: boolean) =>
    onChange(`${String((nextHour % 12) + (nextPm ? 12 : 0)).padStart(2, "0")}:${String(nextMinute).padStart(2, "0")}`);
  const choice = (key: string, text: string, on: boolean, onPress: () => void) => (
    <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPress} className={cn("min-h-11 min-w-12 items-center justify-center rounded-control px-3", on ? "bg-navy-900" : "bg-surface-sunken")}>
      <Text className={cn("text-sm font-semibold", on ? "text-white" : "text-text")}>{text}</Text>
    </Pressable>
  );
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()} title={label}>
      <View className="gap-4 py-2">
        <Text className="text-xs font-bold uppercase tracking-wider text-text-muted">{t("common.timePicker.hour")}</Text>
        <View className="flex-row flex-wrap gap-1.5">{HOURS.map((hour) => choice(`h${hour}`, String(hour), hour === hour12, () => set(hour, minute, pm)))}</View>
        <Text className="text-xs font-bold uppercase tracking-wider text-text-muted">{t("common.timePicker.minutes")}</Text>
        <View className="flex-row flex-wrap gap-1.5">{MINUTES.map((m) => choice(`m${m}`, `:${String(m).padStart(2, "0")}`, m === minute, () => set(hour12, m, pm)))}</View>
        <View className="flex-row gap-1.5">{(["AM", "PM"] as const).map((p) => choice(p, p, (p === "PM") === pm, () => set(hour12, minute, p === "PM")))}</View>
        <Button onPress={onClose}>{t("screens.done", { clockText: clockText(value) })}</Button>
      </View>
    </Dialog>
  );
}
