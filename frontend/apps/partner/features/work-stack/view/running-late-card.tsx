"use client";

import { serverClock } from "@vsolve/api-client";
import { describeError } from "@vsolve/query";
import { Badge, buttonStyles, cn, useT } from "@vsolve/ui";
import { useState } from "react";

import { useRequestMoreTime, type PartnerVisit } from "@/features/work/queries";

import { moreTimeView, type MoreTimeOption } from "../model/more-time";

function clock(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  return new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit" }).format(at);
}

/**
 * Running late, on the job page (owner decision, 1 December 2026): the same states as the app.
 * The page always has a way forward — say how late you will be, see the customer's answer, or hand
 * the job back (the `ReleaseAction` further down) — and the server decides each state.
 */
export function RunningLateCard({ visit }: { readonly visit: PartnerVisit }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const view = moreTimeView(visit, serverClock.now());

  if (view.kind === "hidden") return null;
  const options = "options" in view ? view.options : [];
  const picker =
    open && options.length > 0 ? (
      <MoreTimePicker
        visit={visit}
        options={options}
        beforeStart={view.kind === "offer" && view.beforeStart}
        onDone={() => setOpen(false)}
      />
    ) : null;
  const askButton = (label: string, primary: boolean) =>
    options.length > 0 && !open ? (
      <button
        type="button"
        className={buttonStyles({ variant: primary ? "primary" : "outline", size: primary ? "lg" : "md", className: "w-full" })}
        onClick={() => setOpen(true)}
      >
        {label}
      </button>
    ) : null;

  switch (view.kind) {
    case "offer":
      return view.closed ? (
        <section className="flex flex-col gap-3 rounded-card border border-warning-line bg-warning-surface p-4">
          <h3 className="text-base font-extrabold text-text">{t("work.moreTime.askTitle")}</h3>
          <p className="text-sm leading-relaxed text-text-secondary">{t("work.moreTime.askHint")}</p>
          {askButton(t("work.moreTime.askButton"), true)}
          {picker}
        </section>
      ) : (
        <section className="flex flex-col gap-2 rounded-card border border-line bg-surface p-4">
          <p className="text-sm font-semibold text-text">{t("work.moreTime.runningLate")}</p>
          <p className="text-xs leading-5 text-text-secondary">{t("work.moreTime.runningLateHint")}</p>
          {askButton(t("work.moreTime.runningLate"), false)}
          {picker}
        </section>
      );
    case "waiting":
      return (
        <p role="status" className="rounded-card border border-info-line bg-info-surface px-4 py-3 text-sm font-semibold text-info-text">
          {t("work.moreTime.waiting", { time: clock(view.arriveBy) })}
          {view.answerBy ? ` ${t("work.moreTime.waitingUntil", { time: clock(view.answerBy) })}` : ""}
        </p>
      );
    case "allowed":
      return (
        <p role="status" className="rounded-card bg-success-surface px-4 py-3 text-sm font-semibold text-success-text">
          {t("work.moreTime.allowed", { time: clock(view.arriveBy) })}
        </p>
      );
    case "told":
      return (
        <section className="flex flex-col gap-2 rounded-card border border-line bg-surface p-4">
          <p className="text-sm font-semibold text-text">{t("work.moreTime.told", { time: clock(view.arriveBy) })}</p>
          {askButton(t("work.moreTime.runningLate"), false)}
          {picker}
        </section>
      );
    case "expired":
      return (
        <section className="flex flex-col gap-2 rounded-card border border-warning-line bg-warning-surface p-4">
          <p className="text-sm font-semibold leading-5 text-text">{t("work.moreTime.expired")}</p>
          {askButton(t("work.moreTime.askButton"), false)}
          {picker}
        </section>
      );
    case "stuck":
      return (
        <p role="status" className="rounded-card border border-warning-line bg-warning-surface px-4 py-3 text-sm font-semibold leading-5 text-text">
          {view.reason === "NO_ASKS_LEFT" ? t("work.moreTime.noAsksLeft") : t("work.moreTime.tooLate")}
        </p>
      );
  }
}

function MoreTimePicker({
  visit,
  options,
  beforeStart,
  onDone,
}: {
  readonly visit: PartnerVisit;
  readonly options: readonly MoreTimeOption[];
  readonly beforeStart: boolean;
  readonly onDone: () => void;
}) {
  const t = useT();
  const ask = useRequestMoreTime();
  const [picked, setPicked] = useState<number | null>(null);

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-bold text-text">{t("work.moreTime.sheetTitle")}</legend>
      {beforeStart ? <p className="text-xs text-text-secondary">{t("work.moreTime.tellEarly")}</p> : null}
      {options.map((option) => {
        const selected = picked === option.minutes;
        return (
          <label
            key={option.minutes}
            className={cn(
              "flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border px-4 py-2",
              selected ? "border-action bg-action-soft" : "border-line bg-surface hover:bg-surface-sunken",
            )}
          >
            <input
              type="radio"
              name={`more-time-${visit.id}`}
              className="sr-only"
              checked={selected}
              onChange={() => setPicked(option.minutes)}
            />
            <span className="min-w-0 flex-1">
              <span className="block text-base font-bold text-text">{t("work.moreTime.option", { time: clock(option.arrive_by) })}</span>
              <span className="block text-xs text-text-secondary">{t("work.moreTime.optionPlus", { minutes: String(option.minutes) })}</span>
            </span>
            {option.needs_customer_ok ? <Badge tone="warning">{t("work.moreTime.needsOk")}</Badge> : null}
          </label>
        );
      })}
      <button
        type="button"
        className={buttonStyles({ size: "lg", className: "w-full" })}
        disabled={picked === null || ask.isPending}
        onClick={() =>
          picked !== null &&
          ask.mutate({ bookingId: visit.id, expectedVersion: visit.version, minutes: picked }, { onSuccess: onDone })
        }
      >
        {t("work.moreTime.send")}
      </button>
      {ask.error ? (
        <p role="alert" className="text-sm text-danger-text">
          {describeError(ask.error, "mutation").message}
        </p>
      ) : null}
    </fieldset>
  );
}
