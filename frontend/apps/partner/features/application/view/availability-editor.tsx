"use client";

import { presetPeriods, simpleWeek, suggestedWeek, toggleDay, validClock } from "@vsolve/query/partner-hours";
import { Choice } from "./choice";
import { Badge, Button, Input, useT } from "@vsolve/ui";
import { Plus, Trash2, X, Clock, Edit2 } from "lucide-react";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { WEEKDAY_KEYS, scheduleProblems, weeklyHours, type DraftPeriod, type PeriodProblem } from "../model/schedule";
import { ApplyDock } from "./apply-shell";

/** Catalogue keys, resolved with `t` at render time. */
const PROBLEM_MESSAGE_KEYS: Record<PeriodProblem, string> = {
  ZERO_LENGTH: "apply.schedule.problem.zeroLength",
  ENDS_BEFORE_START: "apply.schedule.problem.endsBeforeStart",
  OVERLAPS_ANOTHER: "apply.schedule.problem.overlaps",
};

const SHIFT_FALLBACK_KEY = "apply.schedule.shiftFallback";

export interface ServiceAreaOption {
  id: string;
  label: string;
}

export interface AvailabilityEditorProps {
  areas: readonly ServiceAreaOption[];
  initialPeriods: readonly DraftPeriod[];
  /**
   * `agreeing` is true only when the partner ticked the agreement to automatic scheduled jobs in
   * this form: the caller sends `scheduled_consent: true` with the save (contract 1.143.0).
   */
  onSave: (
    periods: readonly DraftPeriod[],
    instantOnly: boolean,
    edited: boolean,
    agreeing: boolean,
  ) => Promise<void>;
  instantOnly?: boolean;
  /** The partner already holds the current agreement (`scheduled_consent_at` is set). */
  agreed?: boolean;
  exempt?: boolean;
  missing?: boolean;
  isSaving?: boolean;
  saveError?: string | null;
  /** Where Back and Continue go: the steps either side of hours, for this Partner's track. */
  backHref: string;
  nextHref: string;
  /** An older draft had different hours per area; saving writes one set to all of them. */
  differed?: boolean;
}

type ModalShiftState = {
  weekday: number;
  /** Catalogue key for the day's name, resolved with `t` at render time. */
  weekdayLabelKey: string;
  startsAt: string;
  endsAt: string;
  endsNextDay: boolean;
  serviceAreaId: string;
  existingKey?: string;
} | null;

export function AvailabilityEditor({
  areas,
  initialPeriods,
  onSave,
  isSaving = false,
  saveError = null,
  backHref,
  nextHref,
  differed = false,
  instantOnly = false,
  agreed = false,
  exempt = false,
  missing = false,
}: AvailabilityEditorProps) {
  const router = useRouter();
  const [baseline, setBaseline] = useState<readonly DraftPeriod[]>(initialPeriods);
  const areaId = areas[0]?.id;
  const [periods, setPeriods] = useState<DraftPeriod[]>(() =>
    initialPeriods.length || !areaId || exempt ? [...initialPeriods] : suggestedWeek(areaId));
  const [advanced, setAdvanced] = useState(!simpleWeek(initialPeriods));
  const [mode, setMode] = useState<boolean | null>(null);
  const onlyInstant = mode ?? instantOnly;
  const [confirmed, setConfirmed] = useState(false);
  // Never pre-ticked: scheduled jobs reach a partner only after they tick this themselves.
  const [consent, setConsent] = useState(false);
  const needsAgreement = !onlyInstant && !agreed;
  const agreeing = needsAgreement && consent;
  const [lastRange, setLastRange] = useState(() => periods[0]);
  const start = periods[0]?.startsAt ?? lastRange?.startsAt ?? "";
  const end = periods[0]?.endsAt ?? lastRange?.endsAt ?? "";
  const invalidTime = periods.some(p => !validClock(p.startsAt) || !validClock(p.endsAt));
  const changeTime = (part: "startsAt" | "endsAt", value: string) =>
    setPeriods(current => current.map(p => ({ ...p, [part]: value })));
  const [observedInitial, setObservedInitial] = useState(initialPeriods);
  // A new server snapshot may update a pristine form, never a draft the partner edited.
  if (JSON.stringify(initialPeriods) !== JSON.stringify(observedInitial)) {
    setObservedInitial(initialPeriods);
    if (JSON.stringify(periods) === JSON.stringify(baseline)) {
      setAdvanced(!simpleWeek(initialPeriods));
      setPeriods([...initialPeriods]);
      setBaseline(initialPeriods);
    }
  }
  const [modalShift, setModalShift] = useState<ModalShiftState>(null);
  const t = useT();
  const [navigatingTo, setNavigatingTo] = useState<string | null>(null);

  const problems = useMemo(() => scheduleProblems(periods), [periods]);
  const hours = weeklyHours(periods);
  const edited = JSON.stringify(periods) !== JSON.stringify(baseline);
  const needsConfirmation = differed && edited;
  const skip = exempt || !areaId;
  const hasProblems = !skip && !onlyInstant && (problems.size > 0 || invalidTime || !periods.length || (needsConfirmation && !confirmed) || (needsAgreement && !consent));
  const hasChanges = !skip && (onlyInstant !== instantOnly || (!onlyInstant && (edited || missing || needsAgreement)));

  async function handleNavigate(href: string) {
    if (hasChanges && !hasProblems) {
      setNavigatingTo(href);
      try {
        await onSave(periods, onlyInstant, edited, agreeing);
        setBaseline(periods);
      } catch {
        setNavigatingTo(null);
        return;
      }
      setNavigatingTo(null);
    }
    router.push(href);
  }

  function remove(key: string) {
    setPeriods((current) => current.filter((period) => period.key !== key));
  }

  function openNewShiftModal(weekday: number) {
    const areaId = areas[0]?.id ?? "";
    setModalShift({
      weekday,
      weekdayLabelKey: WEEKDAY_KEYS[weekday] ?? SHIFT_FALLBACK_KEY,
      startsAt: "09:00",
      endsAt: "18:00",
      endsNextDay: false,
      serviceAreaId: areaId,
    });
  }

  function openEditShiftModal(period: DraftPeriod) {
    setModalShift({
      weekday: period.weekday,
      weekdayLabelKey: WEEKDAY_KEYS[period.weekday] ?? SHIFT_FALLBACK_KEY,
      startsAt: period.startsAt,
      endsAt: period.endsAt,
      endsNextDay: period.endsNextDay,
      serviceAreaId: period.serviceAreaId,
      existingKey: period.key,
    });
  }

  function saveModalShift() {
    if (!modalShift) return;

    if (modalShift.existingKey) {
      setPeriods((current) =>
        current.map((p) =>
          p.key === modalShift.existingKey
            ? {
                ...p,
                startsAt: modalShift.startsAt,
                endsAt: modalShift.endsAt,
                endsNextDay: modalShift.endsNextDay,
                serviceAreaId: modalShift.serviceAreaId,
              }
            : p,
        ),
      );
    } else {
      const newKey = `period-${modalShift.weekday}-${Date.now()}`;
      setPeriods((current) => [
        ...current,
        {
          key: newKey,
          weekday: modalShift.weekday,
          startsAt: modalShift.startsAt,
          endsAt: modalShift.endsAt,
          endsNextDay: modalShift.endsNextDay,
          serviceAreaId: modalShift.serviceAreaId,
        },
      ]);
    }

    setModalShift(null);
  }

  function applyPreset(type: "fulltime" | "weekdays" | "clear") {
    if (areas.length === 0) return;

    if (type === "clear") {
      setPeriods([]);
      return;
    }

    // ScheduleStep expands this one week across the selected areas on save.
    const stamp = Date.now();
    setPeriods(
      presetPeriods(
        type,
        [areas[0]!.id],
      ).map((period) => ({
        ...period,
        key: `preset-${period.serviceAreaId}-${period.weekday}-${stamp}`,
      })),
    );
  }

  if (skip) {
    return (
      <div className="flex flex-col gap-6 pb-24">
        <p className="rounded-control border border-line bg-surface p-4 text-sm text-text-secondary">
          {t(areaId ? "prefs.exempt" : "apply.schedule.noHoursNeededYet")}
        </p>
        <ApplyDock>
          <div className="flex items-center justify-between gap-4">
            <Button variant="outline" onClick={() => router.push(backHref)}>
              {t("common.back")}
            </Button>
            <Button variant="primary" onClick={() => router.push(nextHref)}>
              {t("common.continue")}
            </Button>
          </div>
        </ApplyDock>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 pb-24">
      <div className="flex flex-row flex-wrap gap-2">
        <Choice selected={!onlyInstant} label={t("prefs.scheduled")} disabled={isSaving} onPress={() => setMode(false)} />
        <Choice selected={onlyInstant} label={t("prefs.instant")} disabled={isSaving} onPress={() => setMode(true)} />
      </div>
      <p className="rounded-control bg-action-surface p-3 text-sm text-text">{t(onlyInstant ? "prefs.instantNote" : "prefs.commit")}</p>
      {!onlyInstant && <>
      {agreed ? (
        <p className="text-sm text-text-secondary">{t("prefs.agreed")}</p>
      ) : (
        <div className="flex flex-col gap-1">
          <label className={[
            "flex items-start gap-3 rounded-control border p-3 cursor-pointer",
            consent ? "border-action bg-selected-surface" : "border-line bg-surface",
          ].join(" ")}>
            <input
              type="checkbox"
              checked={consent}
              disabled={isSaving}
              onChange={(event) => setConsent(event.target.checked)}
              className="mt-0.5 h-5 w-5 shrink-0 rounded border-line-strong accent-action"
            />
            <span className="text-sm text-text break-words">{t("prefs.agree")}</span>
          </label>
          {!consent && <p className="text-xs text-text-secondary">{t("prefs.agreeNeeded")}</p>}
        </div>
      )}
      {/* Section Header */}
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-bold text-navy-900">{t("apply.schedule.weeklySchedule")}</h2>
        <Badge tone={hours > 0 ? "success" : "neutral"} className="tabular-nums font-bold">
          {hours === 0 ? t("apply.schedule.noHoursSet") : t("apply.schedule.hoursPerWeek", { hours })}
        </Badge>
      </div>

      {differed ? (
        <p
          role="status"
          className="rounded-control border border-info-line bg-info-surface p-3 text-xs text-info-text"
        >
          {t("apply.schedule.sameHoursNote")}
        </p>
      ) : null}

      {needsConfirmation && <Choice label={t("prefs.replace")} selected={confirmed} onPress={() => setConfirmed(!confirmed)} />}
      {!advanced ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-row flex-wrap gap-2">
            {WEEKDAY_KEYS.map((key, weekday) => (
              <Choice key={key} label={t(key)} disabled={isSaving}
                selected={periods.some(p => p.weekday === weekday)}
                onPress={() => {
                  setLastRange(periods[0] ?? lastRange);
                  setPeriods(toggleDay(periods, weekday, areaId, start, end));
                }} />
            ))}
          </div>
          {periods.length === 0 ? <p className="text-sm text-danger-text">{t("prefs.day")}</p> :
          <div className="flex flex-row gap-3">
            {(["startsAt", "endsAt"] as const).map(part => (
              <div key={part} className="flex flex-1 flex-col gap-1">
                <p className="text-sm font-semibold">{t("apply.schedule.modal." + part)}</p>
                <Input value={part === "startsAt" ? start : end} disabled={isSaving}
                  type="time" aria-label={t("apply.schedule.modal." + part)} maxLength={5}
                  onChange={event => changeTime(part, event.target.value)} />
              </div>
            ))}
          </div>}
          {(invalidTime || problems.size > 0) && <p className="text-sm text-danger-text">{t("prefs.invalid")}</p>}
          <Button variant="outline" onClick={() => setAdvanced(true)}>{t("prefs.advanced")}</Button>
        </div>
      ) : <>
      {simpleWeek(periods) && periods.length > 0 && <Button variant="outline" onClick={() => setAdvanced(false)}>{t("prefs.simple")}</Button>}
      {/* Quick Schedule Presets */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => applyPreset("fulltime")}
          className="inline-flex min-h-11 items-center rounded-control bg-surface px-3 py-1.5 text-xs font-semibold text-navy-900 border border-line hover:border-line-strong transition-colors"
        >
          {t("apply.schedule.preset.fulltime")}
        </button>
        <button
          type="button"
          onClick={() => applyPreset("weekdays")}
          className="inline-flex min-h-11 items-center rounded-control bg-surface px-3 py-1.5 text-xs font-semibold text-navy-900 border border-line hover:border-line-strong transition-colors"
        >
          {t("apply.schedule.preset.weekdays")}
        </button>
        {periods.length > 0 && (
          <button
            type="button"
            onClick={() => applyPreset("clear")}
            className="inline-flex min-h-11 items-center rounded-control bg-surface px-3 py-1.5 text-xs font-semibold text-danger-text border border-line hover:bg-danger-surface transition-colors"
          >
            {t("common.clearAll")}
          </button>
        )}
      </div>

      {/* Weekday List */}
      <div className="flex flex-col gap-2.5">
        {WEEKDAY_KEYS.map((weekdayKey, weekday) => {
          const weekdayLabel = t(weekdayKey);
          const dayPeriods = periods.filter((period) => period.weekday === weekday);
          const dayHours = dayPeriods.reduce((acc, p) => {
            const start = Number(p.startsAt.split(":")[0]) + Number(p.startsAt.split(":")[1]) / 60;
            const end = Number(p.endsAt.split(":")[0]) + Number(p.endsAt.split(":")[1]) / 60;
            return acc + (p.endsNextDay ? 24 - start + end : Math.max(0, end - start));
          }, 0);

          const isActive = dayPeriods.length > 0;

          return (
            <div
              key={weekdayKey}
              className={[
                "rounded-control border p-3.5 transition-colors",
                isActive ? "border-line bg-surface" : "border-line/60 bg-surface-sunken/40",
              ].join(" ")}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-navy-900 w-20 sm:w-28 truncate">
                    {weekdayLabel}
                  </span>
                  {isActive ? (
                    <span className="text-xs font-semibold text-success-text">
                      {t("apply.schedule.dayHours", { hours: Math.round(dayHours * 10) / 10 })}
                    </span>
                  ) : (
                    <span className="text-xs text-text-muted">{t("apply.schedule.offDuty")}</span>
                  )}
                </div>

                {!isActive ? (
                  <button
                    type="button"
                    onClick={() => openNewShiftModal(weekday)}
                    className="inline-flex min-h-11 items-center gap-1 rounded-full border border-line bg-surface px-3 py-1 text-xs font-bold text-navy-800 hover:bg-surface-sunken hover:border-line-strong transition-colors"
                  >
                    <Plus size={13} />
                    <span>{t("apply.schedule.setShift")}</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openEditShiftModal(dayPeriods[0]!)}
                      className="inline-flex min-h-11 items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-1 text-xs font-semibold text-navy-800 hover:bg-surface-sunken transition-colors"
                    >
                      <Edit2 size={12} />
                      <span>{t("common.edit")}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => dayPeriods.forEach((p) => remove(p.key))}
                      className="grid h-11 w-11 place-items-center rounded-full text-text-muted hover:bg-danger-surface hover:text-danger-text transition-colors"
                      aria-label={t("apply.schedule.clearDay", { weekday: weekdayLabel })}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                )}
              </div>

              {/* Active Shifts Summary */}
              {dayPeriods.map((period) => {
                const problem = problems.get(period.key) ?? null;

                return (
                  <div key={period.key} className="mt-2.5 border-t border-line/60 pt-2 flex flex-col gap-1">
                    <div className="flex items-center justify-between text-xs text-text-secondary">
                      <span className="font-semibold text-navy-900">
                        {period.startsAt} – {period.endsAt} {period.endsNextDay && t("apply.schedule.nextDay")}
                      </span>
                    </div>

                    {problem ? (
                      <p role="alert" className="text-xs font-semibold text-danger-text">
                        ⚠️ {t(PROBLEM_MESSAGE_KEYS[problem])}
                      </p>
                    ) : null}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>

      {/* Pop-up Modal Dialog for Setting Shift Hours */}
      {modalShift && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-5 sm:p-6 shadow-2xl flex flex-col gap-5">
            {/* Modal Header with Close (X) button */}
            <div className="flex items-center justify-between border-b border-line pb-3">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-signal-500" />
                <h3 className="text-base font-bold text-navy-900">
                  {t("apply.schedule.modal.setShiftTitle", { weekday: t(modalShift.weekdayLabelKey) })}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalShift(null)}
                className="grid h-11 w-11 place-items-center rounded-full text-text-muted hover:bg-surface-sunken hover:text-text transition-colors"
                aria-label={t("common.close")}
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body - Time Inputs */}
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-bold text-navy-900">{t("apply.schedule.modal.startsAt")}</label>
                  <input
                    type="time"
                    value={modalShift.startsAt}
                    onChange={(e) =>
                      setModalShift({ ...modalShift, startsAt: e.target.value })
                    }
                    className="h-11 rounded-control border border-line-strong bg-surface px-3 text-sm font-semibold text-text focus:border-focus-ring focus:outline-none"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-xs font-bold text-navy-900">{t("apply.schedule.modal.endsAt")}</label>
                  <input
                    type="time"
                    value={modalShift.endsAt}
                    onChange={(e) =>
                      setModalShift({ ...modalShift, endsAt: e.target.value })
                    }
                    className="h-11 rounded-control border border-line-strong bg-surface px-3 text-sm font-semibold text-text focus:border-focus-ring focus:outline-none"
                  />
                </div>
              </div>

              {/* Quick Presets */}
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold text-text-muted">{t("apply.schedule.modal.preset")}</span>
                <button
                  type="button"
                  onClick={() =>
                    setModalShift({ ...modalShift, startsAt: "09:00", endsAt: "18:00", endsNextDay: false })
                  }
                  className="inline-flex min-h-11 items-center rounded-full border border-line px-2.5 py-0.5 text-xs font-semibold hover:bg-surface-sunken"
                >
                  {t("apply.schedule.modal.preset1")}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setModalShift({ ...modalShift, startsAt: "10:00", endsAt: "19:00", endsNextDay: false })
                  }
                  className="inline-flex min-h-11 items-center rounded-full border border-line px-2.5 py-0.5 text-xs font-semibold hover:bg-surface-sunken"
                >
                  {t("apply.schedule.modal.preset2")}
                </button>
              </div>

              {/* Overnight Checkbox */}
              <label className="flex items-center gap-2 text-xs font-semibold text-text cursor-pointer mt-1">
                <input
                  type="checkbox"
                  checked={modalShift.endsNextDay}
                  onChange={(e) =>
                    setModalShift({ ...modalShift, endsNextDay: e.target.checked })
                  }
                  className="h-4 w-4 accent-signal-500 rounded"
                />
                <span>{t("apply.schedule.modal.overnight")}</span>
              </label>
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-end gap-2.5 border-t border-line pt-4">
              <Button
                variant="outline"
                onClick={() => setModalShift(null)}
                className="font-semibold text-xs"
              >
                {t("common.cancel")}
              </Button>
              <Button
                onClick={saveModalShift}
                className="font-bold text-xs"
              >
                {t("apply.schedule.modal.saveShift")}
              </Button>
            </div>
          </div>
        </div>
      )}

      </>}
      </>}
      {/* Validation error */}
      {saveError ? (
        <p role="alert" className="text-sm font-bold text-danger-text">
          ⚠️ {saveError}
        </p>
      ) : null}

      <ApplyDock>
        <div className="flex items-center justify-between gap-2 sm:gap-2.5">
          <Button
            variant="outline"
            size="lg"
            onClick={() => router.push(backHref)}
            disabled={isSaving || navigatingTo !== null}
            loading={navigatingTo === backHref}
            className="shrink-0 font-bold text-sm px-3.5 sm:px-4"
          >
            {t("common.back")}
          </Button>

          <div className="flex items-center gap-2 flex-1 justify-end min-w-0">
            {hasChanges ? (
              <Button
                variant="outline"
                size="lg"
                onClick={() => { void Promise.resolve(onSave(periods, onlyInstant, edited, agreeing)).then(() => setBaseline(periods)).catch(() => {}); }}
                disabled={hasProblems || isSaving || navigatingTo !== null}
                loading={isSaving && navigatingTo === null}
                loadingLabel={t("common.saving")}
                className="hidden sm:inline-flex font-bold text-xs sm:text-sm px-3"
              >
                {t("apply.schedule.saveHours")}
              </Button>
            ) : null}
            <Button
              size="lg"
              onClick={() => void handleNavigate(nextHref)}
              disabled={hasProblems || isSaving || navigatingTo !== null}
              loading={navigatingTo === nextHref}
              loadingLabel={hasChanges ? t("common.saving") : undefined}
              className="font-bold text-xs sm:text-sm px-3 sm:px-5 shadow-md flex-1 sm:flex-initial"
            >
              {hasChanges ? t("apply.editor.saveAndContinue") : t("apply.editor.continue")}
            </Button>
          </div>
        </div>
      </ApplyDock>
    </div>
  );
}
