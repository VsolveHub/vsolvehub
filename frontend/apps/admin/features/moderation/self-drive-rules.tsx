"use client";

import { type Schemas } from "@vsolve/api-client";
import { friendlyErrorMessage } from "@vsolve/query";
import { Button, Card, Dialog, ErrorState, Field, Input, Spinner, formatMoney } from "@vsolve/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import {
  fetchOpsSelfDriveRules,
  scheduleOpsSelfDriveRules,
  withdrawOpsSelfDriveRules,
} from "./queries";

type RulesVersion = Schemas["SelfDriveRulesVersion"];
type RuleValues = Omit<
  Schemas["SelfDriveRulesScheduleRequest"],
  "approval_reference" | "effective_from"
>;

const RULES_KEY = ["ops", "self-drive-rules"] as const;
const DAY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Asia/Kolkata",
});
/** `YYYY-MM-DD` in India, where the rules start at midnight. */
const ISO_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" });

const formatDay = (iso: string) => DAY.format(new Date(iso));
const startOfDay = (day: string) => `${day}T00:00:00+05:30`;

/** The form as typed. The late fee is in rupees here and in paise everywhere else. */
interface Draft {
  grace: string;
  lateFee: string;
  cancelHours: string;
  refundPercent: string;
  carAge: string;
  twoWheelerAge: string;
  gap: string;
  inspect: string;
  reply: string;
  from: string;
  reference: string;
}

type DraftKey = keyof Draft;

const NUMBER_FIELDS: readonly { key: DraftKey; label: string; hint?: string }[] = [
  { key: "grace", label: "Free time after the return time", hint: "Minutes" },
  { key: "lateFee", label: "Starting late fee", hint: "₹ an hour" },
  {
    key: "cancelHours",
    label: "Free cancellation ends",
    hint: "Hours before collection. 0 means any time before handover.",
  },
  { key: "refundPercent", label: "Rent refunded after that", hint: "Percent" },
  { key: "carAge", label: "Minimum age for a car", hint: "Years" },
  { key: "twoWheelerAge", label: "Minimum age for a bike or scooter", hint: "Years" },
  { key: "gap", label: "Gap between two bookings", hint: "Minutes, for checking and cleaning" },
  { key: "inspect", label: "Partner must inspect within", hint: "Hours after return" },
  { key: "reply", label: "Customer must reply to a charge within", hint: "Hours" },
];

function draftFrom(current: RulesVersion | null): Draft {
  const text = (value: number | undefined) => (value === undefined ? "" : String(value));
  return {
    grace: text(current?.grace_minutes),
    lateFee: text(current ? current.late_fee_per_hour_paise / 100 : undefined),
    cancelHours: text(current?.free_cancel_hours),
    refundPercent: text(current?.late_cancel_refund_percent),
    carAge: text(current?.minimum_age_car),
    twoWheelerAge: text(current?.minimum_age_two_wheeler),
    gap: text(current?.booking_gap_minutes),
    inspect: text(current?.inspection_hours),
    reply: text(current?.charge_reply_hours),
    from: "",
    reference: "",
  };
}

function valuesFrom(draft: Draft): RuleValues {
  return {
    grace_minutes: Number(draft.grace),
    late_fee_per_hour_paise: Number(draft.lateFee) * 100,
    free_cancel_hours: Number(draft.cancelHours),
    late_cancel_refund_percent: Number(draft.refundPercent),
    minimum_age_car: Number(draft.carAge),
    minimum_age_two_wheeler: Number(draft.twoWheelerAge),
    booking_gap_minutes: Number(draft.gap),
    inspection_hours: Number(draft.inspect),
    charge_reply_hours: Number(draft.reply),
  };
}

type DraftErrors = Partial<Record<DraftKey, string>>;

function errorsIn(draft: Draft, today: string): DraftErrors {
  const errors: DraftErrors = {};
  for (const { key } of NUMBER_FIELDS) {
    if (!/^\d{1,5}$/.test(draft[key].trim())) errors[key] = "Use a whole number, 0 or more.";
  }
  if (!errors.refundPercent && Number(draft.refundPercent) > 100) {
    errors.refundPercent = "The refund can’t be more than 100%.";
  }
  for (const key of ["carAge", "twoWheelerAge"] as const) {
    if (!errors[key] && (Number(draft[key]) < 18 || Number(draft[key]) > 100)) {
      errors[key] = "The minimum age must be 18 or more.";
    }
  }
  for (const key of ["inspect", "reply"] as const) {
    if (!errors[key] && Number(draft[key]) < 1) errors[key] = "Give at least 1 hour.";
  }
  if (!draft.from) errors.from = "Choose a start date.";
  else if (draft.from < today) errors.from = "Choose today or a later date.";
  if (!draft.reference.trim()) errors.reference = "Add the approval reference.";
  return errors;
}

function ruleRows(rules: RuleValues): readonly (readonly [string, string])[] {
  return [
    ["Free time after the return time", `${rules.grace_minutes} minutes`],
    ["Starting late fee", `${formatMoney(rules.late_fee_per_hour_paise)} an hour`],
    [
      "Cancellation",
      rules.free_cancel_hours > 0
        ? `Full refund until ${rules.free_cancel_hours} hours before collection, then ${rules.late_cancel_refund_percent}% of the rent`
        : "Full refund any time before handover",
    ],
    ["Minimum age for a car", `${rules.minimum_age_car} years`],
    ["Minimum age for a bike or scooter", `${rules.minimum_age_two_wheeler} years`],
    ["Gap between two bookings", `${rules.booking_gap_minutes} minutes`],
    ["Partner must inspect within", `${rules.inspection_hours} hours of return`],
    ["Customer must reply to a charge within", `${rules.charge_reply_hours} hours`],
  ];
}

function RuleList({ rules }: { rules: RuleValues }) {
  return (
    <dl className="divide-y divide-line text-sm">
      {ruleRows(rules).map(([label, value]) => (
        <div key={label} className="flex flex-wrap justify-between gap-x-6 gap-y-0.5 py-2.5">
          <dt className="text-text-secondary">{label}</dt>
          <dd className="font-semibold text-text tabular-nums sm:text-right">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function versionLine(version: RulesVersion, verb: "From" | "Starts"): string {
  return [
    `Version ${version.version}`,
    `${verb} ${formatDay(version.effective_from)}`,
    `Approval ${version.approval_reference}`,
    ...(version.created_by_name ? [`Added by ${version.created_by_name}`] : []),
  ].join(" · ");
}

/**
 * The self-drive rules, versioned like the rental fee: a change is a new version with an approval
 * reference and a start date. Bookings keep the rules they were made under.
 */
export function SelfDriveRules() {
  const queryClient = useQueryClient();
  const rules = useQuery({ queryKey: RULES_KEY, queryFn: fetchOpsSelfDriveRules });
  const [step, setStep] = useState<"closed" | "edit" | "confirm">("closed");
  const [draft, setDraft] = useState<Draft>(() => draftFrom(null));
  const [errors, setErrors] = useState<DraftErrors>({});
  const today = ISO_DAY.format(new Date());

  const schedule = useMutation({
    mutationFn: () =>
      scheduleOpsSelfDriveRules({
        ...valuesFrom(draft),
        approval_reference: draft.reference.trim(),
        // Midnight today has already passed, so "today" means now.
        ...(draft.from > today ? { effective_from: startOfDay(draft.from) } : {}),
      }),
    onSuccess: (overview) => {
      queryClient.setQueryData(RULES_KEY, overview);
      setStep("closed");
    },
  });
  const withdraw = useMutation({
    mutationFn: withdrawOpsSelfDriveRules,
    onSuccess: (overview) => queryClient.setQueryData(RULES_KEY, overview),
  });

  if (rules.isPending) {
    return (
      <p className="flex items-center gap-2 text-sm text-text-secondary">
        <Spinner size="sm" /> Loading the self-drive rules…
      </p>
    );
  }
  if (rules.isError || !rules.data) {
    return (
      <ErrorState
        title="The self-drive rules could not be loaded"
        message="Nothing has changed. Try again."
        actionLabel="Try again"
        onAction={() => void rules.refetch()}
      />
    );
  }

  const { current, upcoming, history } = rules.data;
  const nextVersion = Math.max(0, ...[current, ...upcoming].map((v) => v?.version ?? 0)) + 1;

  const openEditor = () => {
    setDraft(draftFrom(current));
    setErrors({});
    schedule.reset();
    setStep("edit");
  };
  const change = (key: DraftKey, value: string) => {
    setDraft((before) => ({ ...before, [key]: value }));
    setErrors(({ [key]: _cleared, ...rest }) => rest);
  };
  const check = () => {
    const found = errorsIn(draft, today);
    setErrors(found);
    if (Object.keys(found).length === 0) {
      schedule.reset();
      setStep("confirm");
    }
  };
  const close = (open: boolean) => {
    if (!open && !schedule.isPending) setStep("closed");
  };

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <Card padding="md">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-text">Rules in force</h2>
            <p className="mt-1 text-sm text-text-secondary">
              {current ? versionLine(current, "From") : "No rules are set, so vehicles can’t be booked."}
            </p>
          </div>
          <Button size="sm" onClick={openEditor} disabled={upcoming.length > 0}>
            New version
          </Button>
        </div>
        {current ? (
          <div className="mt-3 border-t border-line">
            <RuleList rules={current} />
          </div>
        ) : null}
        <p className="mt-3 rounded-control bg-surface-sunken px-3.5 py-3 text-sm text-text">
          A new version applies to new bookings only. Bookings already made keep the rules they
          started with.
        </p>
        <p className="mt-3 text-xs text-text-secondary">
          Partners can set their own late fee for each vehicle. The starting late fee is filled in
          for them.
        </p>
      </Card>

      {upcoming.map((version) => (
        <Card key={version.id} padding="md">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-base font-bold text-text">Scheduled version</h2>
              <p className="mt-1 text-sm text-text-secondary">{versionLine(version, "Starts")}</p>
            </div>
            <Button
              size="sm"
              variant="outline"
              loading={withdraw.isPending && withdraw.variables === version.id}
              onClick={() => withdraw.mutate(version.id)}
            >
              Withdraw
            </Button>
          </div>
          <div className="mt-3 border-t border-line">
            <RuleList rules={version} />
          </div>
        </Card>
      ))}
      {withdraw.isError ? (
        <p role="alert" className="text-sm text-danger-text">
          {friendlyErrorMessage(withdraw.error)}
        </p>
      ) : null}

      {history.length > 0 ? (
        <details className="rounded-[var(--radius-card)] border border-line bg-surface shadow-card">
          <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-semibold text-text sm:px-6">
            Earlier versions ({history.length})
          </summary>
          <ul className="divide-y divide-line border-t border-line px-4 sm:px-6">
            {history.map((version) => (
              <li key={version.id} className="py-3">
                <p className="text-sm font-semibold text-text">{versionLine(version, "From")}</p>
                <RuleList rules={version} />
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {step === "edit" ? (
        <Dialog
          open
          onOpenChange={close}
          title="New version of the rules"
          className="max-w-2xl"
          footer={
            <>
              <Button variant="outline" onClick={() => setStep("closed")}>
                Go back
              </Button>
              <Button onClick={check}>Check changes</Button>
            </>
          }
        >
          <div className="grid gap-4 pb-3 sm:grid-cols-2">
            {NUMBER_FIELDS.map(({ key, label, hint }) => (
              <Field
                key={key}
                label={label}
                description={hint}
                descriptionPlacement="after"
                error={errors[key]}
                required
                showOptional={false}
              >
                <Input
                  inputMode="numeric"
                  value={draft[key]}
                  onChange={(event) => change(key, event.target.value)}
                />
              </Field>
            ))}
            <Field label="Starts on" error={errors.from} required showOptional={false}>
              <Input
                type="date"
                min={today}
                value={draft.from}
                onChange={(event) => change("from", event.target.value)}
              />
            </Field>
            <Field label="Approval reference" error={errors.reference} required showOptional={false}>
              <Input
                value={draft.reference}
                maxLength={120}
                onChange={(event) => change("reference", event.target.value)}
              />
            </Field>
          </div>
        </Dialog>
      ) : null}

      {step === "confirm" ? (
        <Dialog
          open
          onOpenChange={close}
          dismissable={!schedule.isPending}
          title="Check before saving"
          description={
            draft.from > today
              ? `Version ${nextVersion} starts on ${formatDay(startOfDay(draft.from))}.`
              : `Version ${nextVersion} starts now.`
          }
          footer={
            <>
              <Button variant="outline" disabled={schedule.isPending} onClick={() => setStep("edit")}>
                Edit
              </Button>
              <Button
                loading={schedule.isPending}
                loadingLabel="Saving"
                onClick={() => schedule.mutate()}
              >
                Save version
              </Button>
            </>
          }
        >
          <RuleList rules={valuesFrom(draft)} />
          <p className="py-3 text-sm text-text-secondary">
            This applies to new bookings from that date.
          </p>
          {schedule.isError ? (
            <p role="alert" className="pb-3 text-sm text-danger-text">
              {friendlyErrorMessage(schedule.error)}
            </p>
          ) : null}
        </Dialog>
      ) : null}
    </div>
  );
}
