"use client";

import { Button, Input, useT } from "@vsolve/ui";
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
    <div className="my-4 flex flex-col gap-3 rounded-control border border-line bg-surface p-4">
      {scheduled && <Button disabled={busy || (paused && !agreed)} variant="outline" loading={profile.isPending}
        onClick={() => profile.mutate({ scheduled_paused: !paused })}>
        {t(paused ? "prefs.resume" : "prefs.pause")}
      </Button>}
      {scheduled && paused && !agreed && <p className="text-sm text-text-secondary">{t("prefs.agreeNeeded")}</p>}
      <Button variant="outline" disabled={busy} onClick={() => setOpen(!open)}>{t("prefs.off")}</Button>
      <p className="text-sm text-text-secondary">{t("prefs.keep")}</p>
      {open && <>
        {days.length > 0 && <p className="text-sm">{t("prefs.offDates", { dates: days.join(", ") })}</p>}
        {(["from", "to"] as const).map(part => (
          <div key={part} className="flex flex-col gap-1">
            <p className="text-sm font-semibold">{t("prefs." + part)}</p>
            <Input type="date" disabled={busy} min={part === "to" ? start : undefined} aria-label={t("prefs." + part)}
              value={part === "from" ? start : last} onChange={e => choose(part, e.target.value)} />
          </div>
        ))}
        {!!start && (invalid || special) && <p className="text-danger-text">{t(invalid ? "prefs.range" : "prefs.special")}</p>}
        <Button disabled={busy || invalid || special} onClick={() => change(true)}>{t("prefs.take")}</Button>
        <Button variant="outline" disabled={busy || invalid} onClick={() => change(false)}>{t("prefs.clear")}</Button>
        {leave.isSuccess && <p className="text-sm">{t("prefs.saved")}</p>}
      </>}
      {(leave.isError || profile.isError) && <p role="alert" className="text-danger-text">{t("prefs.error")}</p>}
    </div>
  );
}
