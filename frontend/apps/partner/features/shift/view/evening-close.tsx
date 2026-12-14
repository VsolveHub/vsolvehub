"use client";

import { Button, ErrorState, QuantityStepper, cn, formatMoney, useT } from "@vsolve/ui";
import {
  attendanceCeiling,
  describeError,
  isAmendmentRequired,
  isPolicyUnavailable,
  isStageTransitionNotAllowed,
  shiftAddOns,
  shiftOvertime,
} from "@vsolve/query";
import { useId, useState } from "react";
import { Check, ChevronDown, Plus } from "lucide-react";

import { Pictogram } from "@/components/pictogram";

import {
  useProposeShiftExtra,
  useRecordShiftAttendance,
  type ShiftCommandScope,
  type ShiftDay,
} from "../queries";
import { ExtraHoursPicker } from "./extra-hours-picker";

/**
 * Evening close — who came, extra hours, today's amount, one send.
 *
 * The server takes only a **count** (`SIM-02` refuses a per-worker roll call:
 * the workers mostly do not carry smartphones and the supervisor does), so the
 * tap grid is a way of counting, not a check-in — `present_count` is the number
 * of ticked names and nothing per person leaves the phone. With no crew named
 * the grid gives way to a stepper against the booked ceiling.
 *
 * Money is per-worker paise the server published on the day; the lines here
 * multiply it by the count in front of the supervisor, and the settled figure
 * is still the server's `amount_paise` once the customer answers. Overtime is
 * a proposal at the published hourly rate — unapproved overtime is not paid,
 * which is why the base amount and extras needing approval are shown separately.
 *
 * `shift_ended_at` is never captured here: the server settles at the standard
 * shift and flags the day for review, which is a note and not a dispute.
 */

export const WHO_CAME_ID = "who-came";

export interface EveningCloseProps {
  readonly day: ShiftDay;
  readonly scope: ShiftCommandScope;
  readonly canConfirm: boolean;
  readonly canPropose: boolean;
  readonly customerFirstName: string;
  /** True while the two-step send is in flight or the overtime step needs a retry. */
  readonly onBusy: (busy: boolean) => void;
}

/** The amendment reason the customer reads: "2 extra hours on Day 3". */
function overtimeReason(t: ReturnType<typeof useT>, hours: number, dayName: string): string {
  return t("work.eveningClose.overtimeReason", { count: hours, day: dayName });
}

const CHIP =
  "flex min-h-11 items-center gap-2 rounded-control border px-3 py-2 text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring";

function crewKey(member: ShiftDay["crew"][number], index: number): string {
  return member.membership_id ?? `${member.display_name}#${index}`;
}

export function EveningClose({ day, scope, canConfirm, canPropose, customerFirstName, onBusy }: EveningCloseProps) {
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
  const dayName =
    day.day_label.trim() === ""
      ? t("work.shiftDay.dayPosition", { position: day.position })
      : day.day_label;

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

  // The count went through but the overtime did not: say so, offer the retry,
  // and let the supervisor move on without it.
  if (overtimeFailed) {
    return (
      <section className="flex flex-col gap-3">
        <p className="text-sm font-semibold text-text">
          {t("work.eveningClose.sentTo", {
            present,
            expected: expected ?? present,
            name: customerFirstName,
          })}
        </p>
        <ExtraFailure error={propose.error} />
        <Button
          type="button"
          block
          onClick={() => {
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
          loading={propose.isPending}
          loadingLabel={t("work.eveningClose.sending")}
        >
          {t("work.eveningClose.retryOvertime", { hours: overtimeHours })}
        </Button>
        <Button type="button" variant="ghost" block onClick={() => onBusy(false)}>
          {t("work.eveningClose.skipOvertime")}
        </Button>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-5" aria-labelledby="close-heading">
      <h2 id="close-heading" className="text-lg font-semibold text-text">
        {t("work.eveningClose.heading", { day: dayName })}
      </h2>

      <div id={WHO_CAME_ID} className="flex scroll-mt-4 flex-col gap-3 rounded-xl border border-line bg-surface p-4">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">{t("work.eveningClose.whoCame")}</p>
          <p className="text-sm font-semibold tabular-nums text-text">
            {expected === null
              ? present
              : t("work.eveningClose.presentOfExpected", { present, expected })}
          </p>
        </div>
        {crew.length > 0 ? (
          <div className="grid gap-2">
            {crew.map((member, index) => {
              const key = crewKey(member, index);
              const came = !absent.includes(key);
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={came}
                  disabled={record.isPending || !canConfirm}
                  onClick={() => setAbsent(came ? [...absent, key] : absent.filter((id) => id !== key))}
                  className={cn(
                    CHIP,
                    came
                      ? "border-selected/30 bg-selected-surface font-semibold text-text"
                      : "border-line-strong bg-surface text-text-secondary line-through",
                  )}
                >
                  <span className="min-w-0 flex-1 break-words text-left">{member.display_name}</span>
                  <Pictogram name={came ? "yes" : "no"} size="xs" className={came ? "text-action" : "text-text-muted"} />
                </button>
              );
            })}
          </div>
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
      </div>

      {overtime.hourlyPaise === null ? null : (
        <div className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">{t("work.eveningClose.extraHoursQ")}</p>
          <ExtraHoursPicker
            label={t("work.eveningClose.extraHoursLabel")}
            name="overtime-hours"
            hours={hours}
            onChange={setHours}
            disabled={record.isPending || propose.isPending || !canPropose}
          />
          {overtimeHours > 0 ? (
            <div className="rounded-lg border border-line bg-surface-sunken px-3 py-3">
              <p className="text-xs leading-5 text-text-secondary">
                {t("work.eveningClose.overtimeBreakdown", {
                  hours: overtimeHours,
                  present,
                  rate: formatMoney(overtime.hourlyPaise ?? 0),
                })}
              </p>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold tabular-nums text-text">{formatMoney(overtimePaise)}</p>
                <span className="rounded-full border border-warning-line bg-warning-surface px-2 py-1 text-[11px] font-medium text-warning-text">{t("work.eveningClose.approvalRequired")}</span>
              </div>
            </div>
          ) : null}
        </div>
      )}

      <ExtrasDisclosure day={day} scope={scope} canPropose={canPropose && !record.isPending && !propose.isPending} customerFirstName={customerFirstName} addOnsOnly />

      <section aria-labelledby="day-amount-heading" className="rounded-xl border border-line bg-surface p-4">
        <h3 id="day-amount-heading" className="mb-3 text-xs font-semibold uppercase tracking-wide text-text-muted">{t("work.eveningClose.todaysAmount")}</h3>
        <dl className="space-y-3 text-sm">
          <div className="flex items-start justify-between gap-3">
            <dt className="text-text-secondary">{t("work.eveningClose.baseDayAmount")}<span className="mt-1 block text-xs text-text-muted">{present} &times; {formatMoney(day.per_worker_paise)}</span></dt>
            <dd className="shrink-0 font-semibold tabular-nums text-text">{formatMoney(basePaise)}</dd>
          </div>
          {overtimeHours > 0 ? (
            <div className="flex items-start justify-between gap-3 border-t border-line pt-3">
              <dt className="text-text-secondary">{t("work.eveningClose.overtimeLine", { hours: overtimeHours })}<span className="mt-1 block text-xs text-warning-text">{t("work.eveningClose.approvalRequired")}</span></dt>
              <dd className="shrink-0 font-medium tabular-nums text-text-secondary">{formatMoney(overtimePaise)}</dd>
            </div>
          ) : null}
        </dl>
        <p className="mt-3 border-t border-line pt-3 text-xs leading-5 text-text-secondary">{t("work.eveningClose.reviewNote", { name: customerFirstName })}</p>
      </section>

      {canConfirm ? (
        <Button
          type="button"
          block
          size="lg"
          onClick={() => void send()}
          loading={record.isPending || propose.isPending}
          loadingLabel={t("work.eveningClose.sending")}
          disabled={record.isPending || propose.isPending}
        >
          {t("work.eveningClose.sendSummary")}
        </Button>
      ) : (
        <p className="text-sm text-text-secondary">{t("work.eveningClose.cannotConfirm")}</p>
      )}

      {record.isError ? <AttendanceFailure error={record.error} /> : null}

    </section>
  );
}

/**
 * Add-ons from the frozen card, and — after the day is recorded — overtime.
 *
 * No amount box: the server prices every extra from the card frozen at booking.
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
  const addOnGroup = useId();
  const propose = useProposeShiftExtra(scope);
  const addOns = shiftAddOns(day);
  const overtime = shiftOvertime(day);
  const offersOvertime = !addOnsOnly && overtime.hourlyPaise !== null;

  const [code, setCode] = useState<string | null>(null);
  const [workerDays, setWorkerDays] = useState(1);
  const [hours, setHours] = useState(0);

  if (!canPropose || (addOns.length === 0 && !offersOvertime)) return null;

  const dayName =
    day.day_label.trim() === ""
      ? t("work.shiftDay.dayPosition", { position: day.position })
      : day.day_label;
  const chosen = addOns.find((addOn) => addOn.code === code) ?? null;

  return (
    <details className="group rounded-xl border border-line bg-surface">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-xl px-4 py-3 text-sm font-semibold text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring [&::-webkit-details-marker]:hidden">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface-sunken text-text-secondary"><Plus className="size-4" aria-hidden /></span>
        <span className="min-w-0 flex-1">{offersOvertime ? t("work.eveningClose.extras.summaryWithOvertime") : t("work.eveningClose.extras.sectionTitle")}</span>
        {chosen !== null ? <span className="size-2 shrink-0 rounded-full bg-action" aria-hidden /> : null}
        <ChevronDown className="size-4 shrink-0 text-text-muted transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="flex flex-col gap-4 border-t border-line p-4">
        <p className="text-xs leading-5 text-text-secondary">{t("work.eveningClose.extras.description", { name: customerFirstName })}</p>
        {offersOvertime ? (
          <div className="flex flex-col gap-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">{t("work.eveningClose.extras.extraHours")}</p>
            <ExtraHoursPicker
              label={t("work.eveningClose.extraHoursLabel")}
              name="late-overtime-hours"
              hours={hours}
              onChange={setHours}
              disabled={propose.isPending}
            />
            {hours > 0 ? (
              <Button
                type="button"
                variant="secondary"
                onClick={() =>
                  propose.mutate(
                    {
                      kind: "OVERTIME",
                      hours,
                      addOnCode: "",
                      workerDays: 0,
                      reason: overtimeReason(t, hours, dayName),
                    },
                    { onSuccess: () => setHours(0) },
                  )
                }
                loading={propose.isPending}
                loadingLabel={t("work.eveningClose.sending")}
              >
                {t("work.eveningClose.extras.askHours", { name: customerFirstName, hours })}
              </Button>
            ) : null}
          </div>
        ) : null}

        {addOns.length === 0 ? null : (
          <div className="flex flex-col gap-2">
            <fieldset className="min-w-0 space-y-2">
              <legend className="sr-only">{t("work.eveningClose.extras.whichAddOn")}</legend>
              {addOns.map((addOn) => (
                <label key={addOn.code} className={cn(
                  "flex min-h-16 cursor-pointer items-center gap-3 rounded-lg border px-3 py-3 transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus-ring has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60",
                  code === addOn.code ? "border-action/40 bg-action-soft" : "border-line bg-surface hover:bg-surface-hover",
                )}>
                  <input type="radio" name={addOnGroup} value={addOn.code} checked={code === addOn.code} onChange={() => setCode(addOn.code)} disabled={propose.isPending} className="peer sr-only" />
                  <span aria-hidden className={cn("grid size-5 shrink-0 place-items-center rounded-full border", code === addOn.code ? "border-action bg-action text-white" : "border-line-strong bg-surface")}>
                    {code === addOn.code ? <Check className="size-3" strokeWidth={2.5} /> : null}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-sm font-medium leading-5 text-text">{addOnTitle(addOn.code)}</span>
                    <span className="mt-1 block text-xs leading-5 text-text-secondary">{t("work.eveningClose.extras.perWorkerDay", { amount: formatMoney(addOn.ratePaise) })}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            {chosen === null ? null : (
              <div className="mt-2 space-y-3 rounded-lg border border-line bg-surface-sunken p-3">
                <div className="flex items-start justify-between gap-3">
                  <p className="min-w-0 break-words text-sm font-semibold text-text">{addOnTitle(chosen.code)}</p>
                  <span className="shrink-0 text-sm font-semibold tabular-nums text-text">{formatMoney(chosen.ratePaise * workerDays)}</span>
                </div>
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
                  type="button"
                  variant="secondary"
                  block
                  className="min-h-11 whitespace-normal text-center"
                  onClick={() =>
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
                  loading={propose.isPending}
                  loadingLabel={t("work.eveningClose.sending")}
                >
                  {t("work.eveningClose.extras.requestApproval", {
                    name: customerFirstName,
                    amount: formatMoney(chosen.ratePaise * workerDays),
                  })}
                </Button>
              </div>
            )}
          </div>
        )}

        {propose.isSuccess ? <p className="text-sm text-text-secondary">{t("work.eveningClose.extras.sent", { name: customerFirstName })}</p> : null}
        {propose.isError ? <ExtraFailure error={propose.error} /> : null}
      </div>
    </details>
  );
}

function addOnTitle(code: string): string {
  const label = code.replace(/[_-]+/g, " ").replace(/ per worker day$/i, "").trim();
  return label.charAt(0).toUpperCase() + label.slice(1);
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
    <ErrorState
      title={presentation.title}
      message={presentation.message}
      severity={presentation.severity}
      reference={presentation.reference}
    />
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
    <ErrorState
      title={presentation.title}
      message={presentation.message}
      severity={presentation.severity}
      reference={presentation.reference}
    />
  );
}
