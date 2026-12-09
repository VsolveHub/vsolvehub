import {
  attendanceCeiling,
  describeError,
  isAmendmentRequired,
  isPolicyUnavailable,
  isStageTransitionNotAllowed,
  shiftAddOns,
  shiftOvertime,
} from "@vsolve/query/native";
import { Button, ChoiceChips, ErrorState, QuantityStepper, Text, formatMoney, useT } from "@vsolve/mobile-ui";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { Pictogram } from "@/features/work-stack/view/pictogram";

import { useProposeShiftExtra, useRecordShiftAttendance, type ShiftCommandScope, type ShiftDay } from "../queries";
import { ExtraHoursPicker } from "./extra-hours-picker";

/**
 * Evening close — who came, extra hours, today's amount, one send.
 *
 * The server takes only a **count**, so the tap grid is a way of counting, not a check-in:
 * `present_count` is the number of ticked names and nothing per person leaves the phone. With no
 * crew named the grid gives way to a stepper against the booked ceiling.
 *
 * Money is per-worker paise the server published on the day; the lines here multiply it by the
 * count in front of the supervisor, and the settled figure is still the server's `amount_paise`
 * once the customer answers. Overtime is a proposal at the published hourly rate — unapproved
 * overtime is not paid, which is why its line says "pending" and the collect line is a range.
 */

/** The amendment reason the customer reads: "2 extra hours on Day 3". */
function overtimeReason(t: ReturnType<typeof useT>, hours: number, dayName: string): string {
  return t("work.eveningClose.overtimeReason", { count: hours, day: dayName });
}

function crewKey(member: ShiftDay["crew"][number], index: number): string {
  return member.membership_id ?? `${member.display_name}#${index}`;
}

export function EveningClose({
  day,
  scope,
  canConfirm,
  canPropose,
  customerFirstName,
  onBusy,
}: {
  readonly day: ShiftDay;
  readonly scope: ShiftCommandScope;
  readonly canConfirm: boolean;
  readonly canPropose: boolean;
  readonly customerFirstName: string;
  /** True while the two-step send is in flight or the overtime step needs a retry. */
  readonly onBusy: (busy: boolean) => void;
}) {
  const t = useT();
  const record = useRecordShiftAttendance(scope);
  const propose = useProposeShiftExtra(scope);
  const overtime = shiftOvertime(day);
  const ceiling = attendanceCeiling(day);
  const crew = day.crew;

  const [absent, setAbsent] = useState<readonly string[]>([]);
  const [counted, setCounted] = useState<number>(ceiling ?? crew.length);
  const [hours, setHours] = useState(0);
  const [overtimeFailed, setOvertimeFailed] = useState(false);

  const present = crew.length > 0 ? crew.length - absent.length : counted;
  const expected = ceiling ?? (crew.length > 0 ? crew.length : null);
  const basePaise = present * day.per_worker_paise;
  const overtimeHours = overtime.hourlyPaise === null ? 0 : hours;
  const overtimePaise = overtime.hourlyPaise === null ? 0 : overtimeHours * present * overtime.hourlyPaise;
  const dayName = day.day_label.trim() === "" ? t("work.shiftDay.dayPosition", { position: day.position }) : day.day_label;

  const send = async () => {
    onBusy(true);
    setOvertimeFailed(false);
    try {
      await record.mutateAsync({ presentCount: present, shiftEndedAt: null });
    } catch {
      onBusy(false);
      return;
    }
    if (overtimeHours > 0) {
      try {
        await propose.mutateAsync({
          kind: "OVERTIME",
          hours: overtimeHours,
          addOnCode: "",
          workerDays: 0,
          reason: overtimeReason(t, overtimeHours, dayName),
        });
      } catch {
        setOvertimeFailed(true);
        return;
      }
    }
    onBusy(false);
  };

  // The count went through but the overtime did not: say so, offer the retry, and let the
  // supervisor move on without it.
  if (overtimeFailed) {
    return (
      <View className="gap-3">
        <Text className="text-sm font-semibold text-text">
          {t("work.eveningClose.sentTo", { present, expected: expected ?? present, name: customerFirstName })}
        </Text>
        <ExtraFailure error={propose.error} />
        <Button
          loading={propose.isPending}
          loadingLabel={t("work.eveningClose.sending")}
          onPress={() => {
            setOvertimeFailed(false);
            void propose
              .mutateAsync({
                kind: "OVERTIME",
                hours: overtimeHours,
                addOnCode: "",
                workerDays: 0,
                reason: overtimeReason(t, overtimeHours, dayName),
              })
              .then(() => onBusy(false))
              .catch(() => setOvertimeFailed(true));
          }}
        >
          {t("work.eveningClose.retryOvertime", { hours: overtimeHours })}
        </Button>
        <Button variant="ghost" onPress={() => onBusy(false)}>
          {t("work.eveningClose.skipOvertime")}
        </Button>
      </View>
    );
  }

  return (
    <View className="gap-5">
      <Text className="text-lg font-semibold text-text">{t("work.eveningClose.heading", { day: dayName })}</Text>

      <View className="gap-2">
        <View className="flex-row items-center justify-between">
          <Text className="text-xs font-semibold uppercase tracking-wide text-text-muted">{t("work.eveningClose.whoCame")}</Text>
          <Text className="text-sm font-semibold text-text">
            {expected === null ? present : t("work.eveningClose.presentOfExpected", { present, expected })}
          </Text>
        </View>
        {crew.length > 0 ? (
          <View className="flex-row flex-wrap gap-2">
            {crew.map((member, index) => {
              const key = crewKey(member, index);
              const came = !absent.includes(key);
              return (
                <Pressable
                  key={key}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: came, disabled: record.isPending || !canConfirm }}
                  disabled={record.isPending || !canConfirm}
                  onPress={() => setAbsent(came ? [...absent, key] : absent.filter((id) => id !== key))}
                  className={`min-h-11 flex-row items-center gap-2 rounded-control border px-3 py-2 ${
                    came ? "border-selected bg-selected-surface" : "border-line-strong bg-surface"
                  }`}
                >
                  <Text className={came ? "text-sm font-semibold text-text" : "text-sm text-text-secondary line-through"}>
                    {member.display_name}
                  </Text>
                  <Pictogram name={came ? "yes" : "no"} size="xs" className={came ? "text-action" : "text-text-muted"} />
                </Pressable>
              );
            })}
          </View>
        ) : (
          <QuantityStepper
            label={t("work.eveningClose.peopleHere")}
            value={counted}
            onChange={setCounted}
            min={0}
            {...(ceiling === null ? {} : { max: ceiling })}
            decrementLabel={t("work.eveningClose.oneFewer")}
            incrementLabel={t("work.eveningClose.oneMore")}
            disabled={record.isPending || !canConfirm}
          />
        )}
      </View>

      {overtime.hourlyPaise === null ? null : (
        <View className="gap-2">
          <Text className="text-xs font-semibold uppercase tracking-wide text-text-muted">{t("work.eveningClose.extraHoursQ")}</Text>
          <ExtraHoursPicker
            label={t("work.eveningClose.extraHoursLabel")}
            name="overtime-hours"
            hours={hours}
            onChange={setHours}
            disabled={record.isPending || propose.isPending || !canPropose}
          />
          {overtimeHours > 0 ? (
            <Text className="text-sm text-text-secondary">
              {t("work.eveningClose.overtimeMaths", {
                hours: overtimeHours,
                present,
                rate: formatMoney(overtime.hourlyPaise ?? 0),
                amount: formatMoney(overtimePaise),
              })}
            </Text>
          ) : null}
        </View>
      )}

      <View className="gap-1 rounded-control border border-line bg-surface-sunken px-3 py-2">
        <Text className="text-xs font-semibold uppercase tracking-wide text-text-muted">{t("work.eveningClose.todaysAmount")}</Text>
        <View className="flex-row justify-between gap-2">
          <Text className="text-sm text-text-secondary">
            {present} × {formatMoney(day.per_worker_paise)}
          </Text>
          <Text className="text-sm font-semibold text-text">{formatMoney(basePaise)}</Text>
        </View>
        {overtimeHours > 0 ? (
          <View className="flex-row justify-between gap-2">
            <Text className="text-sm text-text-secondary">{t("work.eveningClose.overtimeLine", { hours: overtimeHours })}</Text>
            <Text className="text-sm text-text-secondary">
              {formatMoney(overtimePaise)} <Text className="text-xs">{t("work.eveningClose.pending")}</Text>
            </Text>
          </View>
        ) : null}
        <View className="flex-row justify-between gap-2 border-t border-line pt-1">
          <Text className="text-sm font-semibold text-text">{t("work.eveningClose.collectFrom", { name: customerFirstName })}</Text>
          <Text className="text-sm font-semibold text-text">
            {overtimePaise > 0 ? `${formatMoney(basePaise)}–${formatMoney(basePaise + overtimePaise)}` : formatMoney(basePaise)}
          </Text>
        </View>
      </View>

      {canConfirm ? (
        <Button
          size="lg"
          loading={record.isPending || propose.isPending}
          loadingLabel={t("work.eveningClose.sending")}
          disabled={record.isPending || propose.isPending}
          onPress={() => void send()}
        >
          {t("work.eveningClose.sendTo", { name: customerFirstName })}
        </Button>
      ) : (
        <Text className="text-sm text-text-secondary">{t("work.eveningClose.cannotConfirm")}</Text>
      )}

      {record.isError ? <AttendanceFailure error={record.error} /> : null}

      <ExtrasDisclosure day={day} scope={scope} canPropose={canPropose} customerFirstName={customerFirstName} addOnsOnly />
    </View>
  );
}

/**
 * Add-ons from the frozen card, and — after the day is recorded — overtime. No amount box: the
 * server prices every extra from the card frozen at booking.
 */
export function ExtrasDisclosure({
  day,
  scope,
  canPropose,
  customerFirstName,
  addOnsOnly = false,
}: {
  readonly day: ShiftDay;
  readonly scope: ShiftCommandScope;
  readonly canPropose: boolean;
  readonly customerFirstName: string;
  /** The evening screen asks for overtime itself; only add-ons go behind the chevron. */
  readonly addOnsOnly?: boolean;
}) {
  const t = useT();
  const propose = useProposeShiftExtra(scope);
  const addOns = shiftAddOns(day);
  const overtime = shiftOvertime(day);
  const offersOvertime = !addOnsOnly && overtime.hourlyPaise !== null;

  const [open, setOpen] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [workerDays, setWorkerDays] = useState(1);
  const [hours, setHours] = useState(0);

  if (!canPropose || (addOns.length === 0 && !offersOvertime)) return null;

  const dayName = day.day_label.trim() === "" ? t("work.shiftDay.dayPosition", { position: day.position }) : day.day_label;
  const chosen = addOns.find((addOn) => addOn.code === code) ?? null;

  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((current) => !current)}
        className="min-h-11 flex-row items-center gap-1.5 py-1"
      >
        <Text className="text-sm text-text-link">{open ? "▾" : "▸"}</Text>
        <Text className="flex-1 text-sm font-medium text-text-link">
          {offersOvertime ? t("work.eveningClose.extras.summaryWithOvertime") : t("work.eveningClose.extras.summary")}
        </Text>
      </Pressable>
      {open ? (
        <View className="gap-4 py-2">
          {offersOvertime ? (
            <View className="gap-2">
              <Text className="text-xs font-semibold uppercase tracking-wide text-text-muted">{t("work.eveningClose.extras.extraHours")}</Text>
              <ExtraHoursPicker
                label={t("work.eveningClose.extraHoursLabel")}
                name="late-overtime-hours"
                hours={hours}
                onChange={setHours}
                disabled={propose.isPending}
              />
              {hours > 0 ? (
                <Button
                  variant="secondary"
                  loading={propose.isPending}
                  loadingLabel={t("work.eveningClose.sending")}
                  onPress={() =>
                    propose.mutate(
                      { kind: "OVERTIME", hours, addOnCode: "", workerDays: 0, reason: overtimeReason(t, hours, dayName) },
                      { onSuccess: () => setHours(0) },
                    )
                  }
                >
                  {t("work.eveningClose.extras.askHours", { name: customerFirstName, hours })}
                </Button>
              ) : null}
            </View>
          ) : null}

          {addOns.length === 0 ? null : (
            <View className="gap-2">
              <Text className="text-xs font-semibold uppercase tracking-wide text-text-muted">{t("work.eveningClose.extras.addOn")}</Text>
              <ChoiceChips
                label={t("work.eveningClose.extras.whichAddOn")}
                name="add-on-code"
                options={addOns.map((addOn) => ({
                  value: addOn.code,
                  label: `${addOn.code.replace(/[_-]+/g, " ")} · ${t("work.eveningClose.extras.perWorkerDay", { amount: formatMoney(addOn.ratePaise) })}`,
                }))}
                value={code}
                onChange={setCode}
                disabled={propose.isPending}
              />
              {chosen === null ? null : (
                <>
                  <QuantityStepper
                    label={t("work.eveningClose.extras.workerDays")}
                    value={workerDays}
                    onChange={setWorkerDays}
                    min={1}
                    decrementLabel={t("work.eveningClose.oneFewer")}
                    incrementLabel={t("work.eveningClose.oneMore")}
                    disabled={propose.isPending}
                  />
                  <Button
                    variant="secondary"
                    loading={propose.isPending}
                    loadingLabel={t("work.eveningClose.sending")}
                    onPress={() =>
                      propose.mutate(
                        {
                          kind: "ADD_ON",
                          hours: 0,
                          addOnCode: chosen.code,
                          workerDays,
                          reason: t("work.eveningClose.extras.addOnReason", {
                            addOn: chosen.code.replace(/[_-]+/g, " "),
                            workerDays,
                            day: dayName,
                          }),
                        },
                        { onSuccess: () => setCode(null) },
                      )
                    }
                  >
                    {t("work.eveningClose.extras.askAmount", {
                      name: customerFirstName,
                      amount: formatMoney(chosen.ratePaise * workerDays),
                    })}
                  </Button>
                </>
              )}
            </View>
          )}

          {propose.isSuccess ? (
            <Text className="text-sm text-text-secondary">{t("work.eveningClose.extras.sent", { name: customerFirstName })}</Text>
          ) : null}
          {propose.isError ? <ExtraFailure error={propose.error} /> : null}
        </View>
      ) : null}
    </View>
  );
}

function AttendanceFailure({ error }: { readonly error: unknown }) {
  const t = useT();
  const presentation = describeError(error, "mutation");
  if (isStageTransitionNotAllowed(error)) {
    return (
      <ErrorState
        title={t("work.eveningClose.moved.title")}
        message={t("work.eveningClose.moved.message")}
        severity="warning"
        reference={presentation.reference}
      />
    );
  }
  return (
    <ErrorState title={presentation.title} message={presentation.message} severity={presentation.severity} reference={presentation.reference} />
  );
}

/** `m2_policy_unavailable` is Vsolve's gap: the after-shift window is not set. */
function ExtraFailure({ error }: { readonly error: unknown }) {
  const t = useT();
  const presentation = describeError(error, "mutation");
  if (isPolicyUnavailable(error)) {
    return (
      <ErrorState
        title={t("work.eveningClose.policy.title")}
        message={t("work.eveningClose.policy.message")}
        severity="warning"
        reference={presentation.reference}
      />
    );
  }
  if (isAmendmentRequired(error) || isStageTransitionNotAllowed(error)) {
    return (
      <ErrorState
        title={t("work.eveningClose.noPrice")}
        message={presentation.message}
        severity="warning"
        reference={presentation.reference}
      />
    );
  }
  return (
    <ErrorState title={presentation.title} message={presentation.message} severity={presentation.severity} reference={presentation.reference} />
  );
}
