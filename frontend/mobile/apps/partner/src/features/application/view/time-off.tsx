// Ported from frontend/apps/partner/features/application/view/time-off.tsx
import { Button, Text, TouchDatePicker, useT } from "@vsolve/mobile-ui";
import { View } from "react-native";
import type { Schemas } from "@vsolve/api-client";
import { useState } from "react";
import { useUpdatePartnerProfile } from "../../profile/queries";
import { useTimeOff } from "../queries";

export function TimeOff({ schedule, paused, scheduled, disabled, agreed = false }: {
  schedule: Schemas["PartnerSchedule"];
  paused: boolean;
  scheduled: boolean;
  disabled: boolean;
  /** Resuming needs the current agreement to automatic scheduled jobs; the form below asks. */
  agreed?: boolean;
}) {
  const t = useT();
  const profile = useUpdatePartnerProfile();
  const leave = useTimeOff();
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [picker, setPicker] = useState<"from" | "to" | null>(null);
  const busy = disabled || leave.isPending || profile.isPending;
  const last = end || start;
  const invalid = !start || last < start || Date.parse(last) - Date.parse(start) > 365 * 86400000;
  const special = schedule.exceptions.some(e => e.is_available && e.date >= start && e.date <= last);
  const days = [...new Set(schedule.exceptions.filter(e => !e.is_available).map(e => e.date))].sort();
  const change = (on_leave: boolean) => leave.mutate({ starts_on: start, ends_on: last, on_leave });
  function choose(part: "from" | "to", value: string) {
    leave.reset();
    if (part === "from") {
      setStart(value);
      setEnd("");
    } else setEnd(value);
  }
  return (
    <View className="my-4 flex flex-col gap-3 rounded-control border border-line bg-surface p-4">
      {scheduled && <Button disabled={busy || (paused && !agreed)} variant="outline" loading={profile.isPending}
        onPress={() => profile.mutate({ scheduled_paused: !paused })}>
        {t(paused ? "prefs.resume" : "prefs.pause")}
      </Button>}
      {scheduled && paused && !agreed && <Text className="text-sm text-text-secondary">{t("prefs.agreeNeeded")}</Text>}
      <Button variant="outline" disabled={busy} onPress={() => setOpen(!open)}>{t("prefs.off")}</Button>
      <Text className="text-sm text-text-secondary">{t("prefs.keep")}</Text>
      {open && <>
        {days.length > 0 && <Text className="text-sm">{t("prefs.offDates", { dates: days.join(", ") })}</Text>}
        {(["from", "to"] as const).map(part => (
          <View key={part} className="flex flex-col gap-1">
            <Text className="text-sm font-semibold">{t("prefs." + part)}</Text>
            <Button variant="outline" disabled={busy} onPress={() => setPicker(part)}>
              {(part === "from" ? start : last) || t("prefs.pick")}
            </Button>
            <TouchDatePicker daysAhead={366} minDate={part === "to" ? start : undefined} open={picker === part} onOpenChange={visible => setPicker(visible ? part : null)}
              title={t("prefs." + part)} value={part === "from" ? start : last}
              onChange={value => { choose(part, value); setPicker(null); }} />
          </View>
        ))}
        {!!start && (invalid || special) && <Text className="text-danger-text">{t(invalid ? "prefs.range" : "prefs.special")}</Text>}
        <Button disabled={busy || invalid || special} onPress={() => change(true)}>{t("prefs.take")}</Button>
        <Button variant="outline" disabled={busy || invalid} onPress={() => change(false)}>{t("prefs.clear")}</Button>
        {leave.isSuccess && <Text className="text-sm">{t("prefs.saved")}</Text>}
      </>}
      {(leave.isError || profile.isError) && <Text accessibilityRole="alert" className="text-danger-text">{t("prefs.error")}</Text>}
    </View>
  );
}
