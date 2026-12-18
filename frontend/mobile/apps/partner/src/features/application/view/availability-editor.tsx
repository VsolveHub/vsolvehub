// Ported from frontend/apps/partner/features/application/view/availability-editor.tsx
import { simpleWeek, suggestedWeek, toggleDay, validClock } from "@vsolve/query/partner-hours";
import { Choice } from "./choice";
import { Badge, Button, Dialog, Input, Text, TouchTimePicker, useT } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { Clock, Edit2, Plus, Trash2 } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, View } from "react-native";

import { presetPeriods } from "@vsolve/query/native";

import { useApplyDock } from "../model/dock-context";
import { WEEKDAYS, scheduleProblems, weeklyHours, type DraftPeriod, type PeriodProblem } from "../model/schedule";

const PROBLEM_MESSAGES: Record<PeriodProblem, string> = {
  ZERO_LENGTH: "apply.schedule.problem.zeroLength",
  ENDS_BEFORE_START: "apply.schedule.problem.endsBeforeStart",
  OVERLAPS_ANOTHER: "apply.schedule.problem.overlaps",
};

export interface ServiceAreaOption {
  id: string;
  label: string;
}

export interface AvailabilityEditorProps {
  areas: readonly ServiceAreaOption[];
  initialPeriods: readonly DraftPeriod[];
  /** Saves the hours; `onSaved` runs only once the server has accepted them. */
  /** `agreeing`: the partner ticked the scheduled-jobs agreement here (contract 1.143.0). */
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
  /** The step before and after this one, for the layout's Back and Continue buttons. */
  backHref: string;
  nextHref: string;
  nextStepName: string | null;
  /** An older draft had different hours per area; saving writes one set to all of them. */
  differed?: boolean;
  standalone?: boolean;
}

type ModalShiftState = {
  weekday: number;
  weekdayLabel: string;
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
  nextStepName,
  differed = false,
  instantOnly = false,
  agreed = false,
  exempt = false,
  missing = false,
  standalone = false,
}: AvailabilityEditorProps) {
  const t = useT();
  const dayKeys = WEEKDAYS.map(day => "apply.schedule.weekday." + day.toLowerCase());
  const router = useRouter();
  const { registerDock } = useApplyDock();
  const [baseline, setBaseline] = useState<readonly DraftPeriod[]>(initialPeriods);
  const areaId = areas[0]?.id;
  const [periods, setPeriods] = useState<DraftPeriod[]>(() =>
    initialPeriods.length || !areaId || exempt ? [...initialPeriods] : suggestedWeek(areaId));
  const [clock, setClock] = useState<"startsAt" | "endsAt" | null>(null);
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

  const problems = useMemo(() => scheduleProblems(periods), [periods]);
  const hours = weeklyHours(periods);
  const edited = JSON.stringify(periods) !== JSON.stringify(baseline);
  const needsConfirmation = differed && edited;
  const skip = exempt || !areaId;
  const hasProblems = !skip && !onlyInstant && (problems.size > 0 || invalidTime || !periods.length || (needsConfirmation && !confirmed) || (needsAgreement && !consent));
  const hasChanges = !skip && (onlyInstant !== instantOnly || (!onlyInstant && (edited || missing || needsAgreement)));

  const onCommit = useCallback(() => {
    if (hasProblems || isSaving) return;
    if (!hasChanges) return router.push(nextHref as never);
    void onSave(periods, onlyInstant, edited, agreeing).then(() => {
      setBaseline(periods);
      router.push(nextHref as never);
    }).catch(() => { /* mutation errors appear in the dock */ });
  }, [hasChanges, hasProblems, isSaving, nextHref, onSave, periods, onlyInstant, edited, agreeing, router]);

  useEffect(() => {
    if (standalone) return;
    registerDock({
      label: t(hasChanges ? "apply.editor.saveAndContinue" : "common.continue"),
      backHref,
      nextStepName,
      onCommit,
      isSaving,
      proceedDisabled: hasProblems,
      saved: false,
      conflict: false,
      // The dock sits at the bottom of the screen, always in view, so the save error is shown
      // there instead of under the list where it would be scrolled out of sight.
      refusal: saveError ? { title: "We could not save your hours", message: saveError } : null,
      failed: false,
      requestId: null,
      fieldMessages: [],
    });
  }, [standalone, backHref, hasChanges, hasProblems, isSaving, nextStepName, onCommit, registerDock, saveError, t]);

  useEffect(() => {
    return () => registerDock(null);
  }, [registerDock]);

  function remove(key: string) {
    setPeriods((current) => current.filter((period) => period.key !== key));
  }

  function openNewShiftModal(weekday: number) {
    setModalShift({
      weekday,
      weekdayLabel: WEEKDAYS[weekday] ?? "Shift",
      startsAt: "09:00",
      endsAt: "18:00",
      endsNextDay: false,
      serviceAreaId: areas[0]?.id ?? "",
    });
  }

  function openEditShiftModal(period: DraftPeriod) {
    setModalShift({
      weekday: period.weekday,
      weekdayLabel: WEEKDAYS[period.weekday] ?? "Shift",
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
        current.map((period) =>
          period.key === modalShift.existingKey
            ? {
                ...period,
                startsAt: modalShift.startsAt,
                endsAt: modalShift.endsAt,
                endsNextDay: modalShift.endsNextDay,
                serviceAreaId: modalShift.serviceAreaId,
              }
            : period,
        ),
      );
    } else {
      setPeriods((current) => [
        ...current,
        {
          key: `period-${modalShift.weekday}-${Date.now()}`,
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
      <Text className="rounded-control border border-line bg-surface p-4 text-sm text-text-secondary">
        {t(areaId ? "prefs.exempt" : "apply.schedule.noHoursNeededYet")}
      </Text>
    );
  }

  return (
    <View className="flex-col gap-6">
      {standalone && <View className="gap-3">
        {saveError && <Text accessibilityRole="alert" className="text-danger-text">{saveError}</Text>}
        <Button disabled={hasProblems || isSaving} loading={isSaving} onPress={onCommit}>{t("apply.editor.saveAndContinue")}</Button>
      </View>}
      <View className="flex flex-row flex-wrap gap-2">
        <Choice selected={!onlyInstant} label={t("prefs.scheduled")} disabled={isSaving} onPress={() => setMode(false)} />
        <Choice selected={onlyInstant} label={t("prefs.instant")} disabled={isSaving} onPress={() => setMode(true)} />
      </View>
      <Text className="rounded-control bg-action-surface p-3 text-sm text-text">{t(onlyInstant ? "prefs.instantNote" : "prefs.commit")}</Text>
      {!onlyInstant && <>
      {agreed ? (
        <Text className="text-sm text-text-secondary">{t("prefs.agreed")}</Text>
      ) : (
        <View className="gap-1">
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: consent, disabled: isSaving }}
            accessibilityLabel={t("prefs.agree")}
            disabled={isSaving}
            onPress={() => setConsent(!consent)}
            className={
              consent
                ? "min-h-11 flex-row items-start gap-3 rounded-control border border-action bg-selected-surface p-3"
                : "min-h-11 flex-row items-start gap-3 rounded-control border border-line bg-surface p-3"
            }
          >
            <View
              className={
                consent
                  ? "mt-0.5 h-5 w-5 items-center justify-center rounded border border-action bg-action"
                  : "mt-0.5 h-5 w-5 rounded border border-line-strong"
              }
            >
              {consent ? <Text className="text-xs text-action-text">✓</Text> : null}
            </View>
            <Text className="flex-1 text-sm text-text">{t("prefs.agree")}</Text>
          </Pressable>
          {!consent && <Text className="text-xs text-text-secondary">{t("prefs.agreeNeeded")}</Text>}
        </View>
      )}
      {differed ? (
        <Text
          accessibilityLiveRegion="polite"
          className="rounded-control border border-info-line bg-info-surface p-3 text-xs text-info-text"
        >
          {t("apply.schedule.sameHoursNote")}
        </Text>
      ) : null}
      <View className="flex-row items-center justify-between">
        <Text className="text-sm font-bold text-navy-900">{t("apply.schedule.weeklySchedule")}</Text>
        <Badge tone={hours > 0 ? "success" : "neutral"} className="font-bold">
          {hours === 0 ? t("apply.schedule.noHoursSet") : t("apply.schedule.hoursPerWeek", { hours })}
        </Badge>
      </View>

      {needsConfirmation && <Choice label={t("prefs.replace")} selected={confirmed} onPress={() => setConfirmed(!confirmed)} />}
      {!advanced ? (
        <View className="flex flex-col gap-4">
          <View className="flex flex-row flex-wrap gap-2">
            {dayKeys.map((key, weekday) => (
              <Choice key={key} label={t(key)} disabled={isSaving}
                selected={periods.some(p => p.weekday === weekday)}
                onPress={() => {
                  setLastRange(periods[0] ?? lastRange);
                  setPeriods(toggleDay(periods, weekday, areaId, start, end));
                }} />
            ))}
          </View>
          {periods.length === 0 ? <Text className="text-sm text-danger-text">{t("prefs.day")}</Text> :
          <View className="flex flex-row gap-3">
            {(["startsAt", "endsAt"] as const).map(part => (
              <View key={part} className="flex flex-1 flex-col gap-1">
                <Text className="text-sm font-semibold">{t("apply.schedule.modal." + part)}</Text>
                <Button variant="outline" disabled={isSaving} onPress={() => setClock(part)}>
                  {part === "startsAt" ? start : end}
                </Button>
                <TouchTimePicker fullDay open={clock === part} title={t("apply.schedule.modal." + part)}
                  onOpenChange={visible => setClock(visible ? part : null)} value={part === "startsAt" ? start : end}
                  onChange={value => { changeTime(part, value); setClock(null); }} />
              </View>
            ))}
          </View>}
          {(invalidTime || problems.size > 0) && <Text className="text-sm text-danger-text">{t("prefs.invalid")}</Text>}
          <Button variant="outline" onPress={() => setAdvanced(true)}>{t("prefs.advanced")}</Button>
        </View>
      ) : <>
      {simpleWeek(periods) && periods.length > 0 && <Button variant="outline" onPress={() => setAdvanced(false)}>{t("prefs.simple")}</Button>}
      <View className="flex-row flex-wrap items-center gap-2">
        <Pressable
          accessibilityRole="button"
          onPress={() => applyPreset("fulltime")}
          className="min-h-11 items-center justify-center rounded-control border border-line bg-surface px-3 py-1.5"
        >
          <Text className="text-xs font-semibold text-navy-900">{t("apply.schedule.preset.fulltime")}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => applyPreset("weekdays")}
          className="min-h-11 items-center justify-center rounded-control border border-line bg-surface px-3 py-1.5"
        >
          <Text className="text-xs font-semibold text-navy-900">{t("apply.schedule.preset.weekdays")}</Text>
        </Pressable>
        {periods.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => applyPreset("clear")}
            className="min-h-11 items-center justify-center rounded-control border border-line bg-surface px-3 py-1.5"
          >
            <Text className="text-xs font-semibold text-danger-text">{t("common.clearAll")}</Text>
          </Pressable>
        ) : null}
      </View>

      <View className="flex-col gap-2.5">
        {WEEKDAYS.map((weekdayLabel, weekday) => {
          const dayPeriods = periods.filter((period) => period.weekday === weekday);
          const dayHours = dayPeriods.reduce((acc, period) => {
            const start = Number(period.startsAt.split(":")[0]) + Number(period.startsAt.split(":")[1]) / 60;
            const end = Number(period.endsAt.split(":")[0]) + Number(period.endsAt.split(":")[1]) / 60;
            return acc + (period.endsNextDay ? 24 - start + end : Math.max(0, end - start));
          }, 0);
          const isActive = dayPeriods.length > 0;

          return (
            <View
              key={weekdayLabel}
              className={
                isActive
                  ? "rounded-control border border-line bg-surface p-3.5"
                  : "rounded-control border border-line bg-surface-sunken p-3.5"
              }
            >
              <View className="flex-row items-center justify-between gap-3">
                <View className="flex-row items-center gap-2">
                  <Text className="w-24 text-sm font-bold text-navy-900">{weekdayLabel}</Text>
                  {isActive ? (
                    <Text className="text-xs font-semibold text-success-text">{Math.round(dayHours * 10) / 10} hrs</Text>
                  ) : (
                    <Text className="text-xs text-text-muted">{t("apply.schedule.offDuty")}</Text>
                  )}
                </View>

                {!isActive ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => openNewShiftModal(weekday)}
                    className="min-h-11 flex-row items-center gap-1 rounded-full border border-line bg-surface px-3 py-1"
                  >
                    <Plus size={13} color="#00112e" />
                    <Text className="text-xs font-bold text-navy-800">{t("apply.schedule.setShift")}</Text>
                  </Pressable>
                ) : (
                  <View className="flex-row items-center gap-2">
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => openEditShiftModal(dayPeriods[0]!)}
                      className="min-h-11 flex-row items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-1"
                    >
                      <Edit2 size={12} color="#00112e" />
                      <Text className="text-xs font-semibold text-navy-800">{t("common.edit")}</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Clear ${weekdayLabel}`}
                      onPress={() => dayPeriods.forEach((period) => remove(period.key))}
                      className="h-11 w-11 items-center justify-center rounded-full"
                    >
                      <Trash2 size={14} color="#756c5e" />
                    </Pressable>
                  </View>
                )}
              </View>

              {dayPeriods.map((period) => {
                const problem = problems.get(period.key) ?? null;
                return (
                  <View key={period.key} className="mt-2.5 flex-col gap-1 border-t border-line pt-2">
                    <Text className="text-xs font-semibold text-navy-900">
                      {period.startsAt} – {period.endsAt} {period.endsNextDay ? "(Next day)" : ""}
                    </Text>
                    {problem ? (
                      <Text accessibilityRole="alert" className="text-xs font-semibold text-danger-text">
                        ⚠️ {t(PROBLEM_MESSAGES[problem])}
                      </Text>
                    ) : null}
                  </View>
                );
              })}
            </View>
          );
        })}
      </View>

      <Dialog
        open={modalShift !== null}
        onOpenChange={(open) => {
          if (!open) setModalShift(null);
        }}
        title={modalShift ? `Set Shift: ${modalShift.weekdayLabel}` : "Set Shift"}
        footer={
          <View className="flex-row items-center gap-2.5">
            <Button variant="outline" onPress={() => setModalShift(null)}>
              {t("common.cancel")}
            </Button>
            <Button disabled={!modalShift || !validClock(modalShift.startsAt) || !validClock(modalShift.endsAt)} onPress={saveModalShift}>{t("apply.schedule.modal.saveShift")}</Button>
          </View>
        }
      >
        {modalShift ? (
          <View className="flex-col gap-4">
            <View className="flex-row items-center gap-2">
              <Clock size={16} color="#c2410c" />
              <Text className="text-base font-bold text-navy-900">{t("screens.setShift", { weekdayLabel: modalShift.weekdayLabel })}</Text>
            </View>
            <View className="flex-row gap-3">
              <View className="flex-1 flex-col gap-1">
                <Text className="text-xs font-bold text-navy-900">{t("apply.schedule.modal.startsAt")}</Text>
                <Input
                  value={modalShift.startsAt}
                  onChangeText={(value) => setModalShift({ ...modalShift, startsAt: value })}
                />
              </View>
              <View className="flex-1 flex-col gap-1">
                <Text className="text-xs font-bold text-navy-900">{t("apply.schedule.modal.endsAt")}</Text>
                <Input
                  value={modalShift.endsAt}
                  onChangeText={(value) => setModalShift({ ...modalShift, endsAt: value })}
                />
              </View>
            </View>
            <View className="flex-row flex-wrap items-center gap-2">
              <Text className="text-xs font-semibold text-text-muted">{t("apply.schedule.modal.preset")}</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  setModalShift({ ...modalShift, startsAt: "09:00", endsAt: "18:00", endsNextDay: false })
                }
                className="min-h-11 items-center justify-center rounded-full border border-line px-2.5"
              >
                <Text className="text-xs font-semibold">{t("apply.schedule.modal.preset1")}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  setModalShift({ ...modalShift, startsAt: "10:00", endsAt: "19:00", endsNextDay: false })
                }
                className="min-h-11 items-center justify-center rounded-full border border-line px-2.5"
              >
                <Text className="text-xs font-semibold">{t("apply.schedule.modal.preset2")}</Text>
              </Pressable>
            </View>
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: modalShift.endsNextDay }}
              onPress={() => setModalShift({ ...modalShift, endsNextDay: !modalShift.endsNextDay })}
              className="flex-row items-center gap-2"
            >
              <View
                className={
                  modalShift.endsNextDay
                    ? "h-4 w-4 items-center justify-center rounded border border-action bg-action"
                    : "h-4 w-4 rounded border border-line-strong"
                }
              >
                {modalShift.endsNextDay ? <Text className="text-xs text-action-text">✓</Text> : null}
              </View>
              <Text className="flex-1 text-xs font-semibold text-text">
                {t("apply.schedule.modal.overnight")}
              </Text>
            </Pressable>
          </View>
        ) : null}
      </Dialog>
      </>}
      </>}

    </View>
  );
}
