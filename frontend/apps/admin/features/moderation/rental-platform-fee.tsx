"use client";

import { type Schemas } from "@vsolve/api-client";
import { friendlyErrorMessage } from "@vsolve/query";
import { Badge, Button, Card, Dialog, ErrorState, Field, Input, Spinner, cn } from "@vsolve/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { useState, type ReactNode } from "react";

import { PolicyDrawer } from "../shared/policy-drawer";
import {
  fetchOpsRentalPlatformFee,
  scheduleOpsRentalPlatformFee,
  withdrawOpsRentalPlatformFee,
} from "./queries";

export type RentalFeeVersion = Schemas["RentalPlatformFeeVersion"];

const FEE_KEY = ["ops", "rental-platform-fee"] as const;
const WHEN = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});

export function formatRentalWhen(iso: string): string {
  return WHEN.format(new Date(iso));
}

export function RentalVersionLine({ version, action }: { version: RentalFeeVersion; action?: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
      <div className="min-w-0">
        <p className="font-semibold text-text tabular-nums">
          v{version.version} · {version.percent}%
        </p>
        <p className="mt-0.5 text-xs text-text-secondary sm:text-sm">
          From {formatRentalWhen(version.effective_from)} · Approval {version.approval_reference}
          {version.created_by_name ? ` · Added by ${version.created_by_name}` : ""}
        </p>
      </div>
      {action}
    </li>
  );
}

/**
 * Shared state and mutations for the versioned rental platform fee, consumed both by the
 * unified Commission and tax workspace and by the standalone RentalPlatformFeeForm.
 */
export function useRentalPlatformFee() {
  const queryClient = useQueryClient();
  const fee = useQuery({ queryKey: FEE_KEY, queryFn: fetchOpsRentalPlatformFee });
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [percent, setPercent] = useState("");
  const [reference, setReference] = useState("");
  const [startsLater, setStartsLater] = useState(false);
  const [startsAt, setStartsAt] = useState("");
  const [confirming, setConfirming] = useState(false);

  const schedule = useMutation({
    mutationFn: () =>
      scheduleOpsRentalPlatformFee({
        percent: Number(percent),
        approvalReference: reference.trim(),
        // `datetime-local` has no zone; the browser reads it as local time, as the operator meant.
        effectiveFrom: startsLater && startsAt ? new Date(startsAt).toISOString() : undefined,
      }),
    onSuccess: (overview) => {
      queryClient.setQueryData(FEE_KEY, overview);
      setPercent("");
      setReference("");
      setStartsLater(false);
      setStartsAt("");
      setConfirming(false);
      setDrawerOpen(false);
    },
  });

  const withdraw = useMutation({
    mutationFn: withdrawOpsRentalPlatformFee,
    onSuccess: (overview) => queryClient.setQueryData(FEE_KEY, overview),
  });

  const value = Number(percent);
  const ready =
    percent.trim() !== "" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 100 &&
    reference.trim() !== "" &&
    (!startsLater || startsAt !== "");

  const openEditor = () => {
    schedule.reset();
    setDrawerOpen(true);
  };

  return {
    fee,
    drawerOpen,
    setDrawerOpen,
    openEditor,
    percent,
    setPercent,
    reference,
    setReference,
    startsLater,
    setStartsLater,
    startsAt,
    setStartsAt,
    confirming,
    setConfirming,
    value,
    ready,
    schedule,
    withdraw,
  };
}

export type RentalPlatformFeeState = ReturnType<typeof useRentalPlatformFee>;

export function RentalScheduledCard({
  upcoming,
  withdraw,
}: {
  upcoming: readonly RentalFeeVersion[];
  withdraw: RentalPlatformFeeState["withdraw"];
}) {
  if (upcoming.length === 0) return null;
  return (
    <Card padding="none" className="overflow-hidden">
      <div className="border-b border-line px-4 py-3.5 sm:px-6">
        <h3 className="text-sm font-bold text-text sm:text-base">Scheduled rental fee</h3>
        <p className="mt-0.5 text-xs text-text-secondary">
          Takes effect automatically at the scheduled time. You can withdraw before then.
        </p>
      </div>
      <div className="px-4 py-1 sm:px-6">
        <ul className="divide-y divide-line">
          {upcoming.map((version) => (
            <RentalVersionLine
              key={version.id}
              version={version}
              action={
                <Button
                  size="sm"
                  variant="outline"
                  loading={withdraw.isPending && withdraw.variables === version.id}
                  onClick={() => withdraw.mutate(version.id)}
                >
                  Withdraw
                </Button>
              }
            />
          ))}
        </ul>
        {withdraw.isError ? (
          <p role="alert" className="pb-3 text-sm text-danger-text">
            {friendlyErrorMessage(withdraw.error)}
          </p>
        ) : null}
      </div>
    </Card>
  );
}

export function RentalEarlierVersions({ history }: { history: readonly RentalFeeVersion[] }) {
  if (history.length === 0) return null;
  return (
    <details className="rounded-[var(--radius-card)] border border-line bg-surface shadow-card">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5 text-sm font-semibold text-text sm:px-6 [&::-webkit-details-marker]:hidden">
        <span>Earlier versions</span>
        <span className="text-xs font-medium text-text-muted">
          {history.length} {history.length === 1 ? "ended version" : "ended versions"}
        </span>
      </summary>
      <div className="border-t border-line px-4 py-1 sm:px-6">
        <ul className="divide-y divide-line">
          {history.map((version) => (
            <RentalVersionLine
              key={version.id}
              version={version}
              action={<Badge tone="neutral">Ended</Badge>}
            />
          ))}
        </ul>
      </div>
    </details>
  );
}

export function RentalFeeEditorDrawer({ state }: { state: RentalPlatformFeeState }) {
  const {
    fee,
    drawerOpen,
    setDrawerOpen,
    percent,
    setPercent,
    reference,
    setReference,
    startsLater,
    setStartsLater,
    startsAt,
    setStartsAt,
    confirming,
    setConfirming,
    value,
    ready,
    schedule,
  } = state;
  const current = fee.data?.current;
  const parsedPercent = percent.trim() !== "" && Number.isInteger(value) && value >= 0 && value <= 100;

  return (
    <>
      <PolicyDrawer
        open={drawerOpen}
        onOpenChange={(next) => {
          if (!next && !schedule.isPending) setDrawerOpen(false);
        }}
        eyebrow="Rentals"
        title="Change the fee"
        description="Adds a new version. Bookings already made keep the fee they were made at."
        size="md"
        dismissable={!schedule.isPending}
        footer={
          <div className="grid grid-cols-2 gap-2.5">
            <Button
              variant="outline"
              disabled={schedule.isPending}
              onClick={() => setDrawerOpen(false)}
              className="w-full"
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!ready}
              onClick={() => setConfirming(true)}
              className="w-full"
            >
              Review change
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-5">
          {/* Now -> New version diff summary */}
          <div className="flex items-center justify-between gap-3 rounded-control border border-line bg-surface-sunken px-3.5 py-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-text-muted">Now</p>
              <p className="truncate text-sm font-bold text-text tabular-nums">
                {current ? `v${current.version} · ${current.percent}%` : "No fee"}
              </p>
            </div>
            <ArrowRight aria-hidden className="h-4 w-4 shrink-0 text-text-muted" />
            <div className="min-w-0 text-right">
              <p className="text-xs font-semibold text-text-muted">New version</p>
              <p className="truncate text-sm font-bold text-text tabular-nums">
                {parsedPercent ? `${value}% of daily rate` : "Percent of daily rate"}
              </p>
            </div>
          </div>

          <Field
            label="Percent"
            required
            showOptional={false}
            description="Added on top of the daily rental rate."
          >
            <div className="relative">
              <Input
                inputMode="numeric"
                placeholder="e.g. 2"
                value={percent}
                className="pr-8"
                onChange={(event) => setPercent(event.target.value)}
              />
              <span
                aria-hidden
                className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm font-medium text-text-muted"
              >
                %
              </span>
            </div>
          </Field>

          <Field
            label="Approval reference"
            required
            showOptional={false}
            description="From Finance, e.g. FIN-2026-14."
          >
            <Input
              placeholder="FIN-2026-14"
              value={reference}
              maxLength={120}
              onChange={(event) => setReference(event.target.value)}
            />
          </Field>

          <fieldset className="flex flex-col gap-2.5">
            <legend className="mb-1 text-sm font-semibold text-text">Takes effect</legend>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <label
                className={cn(
                  "relative flex cursor-pointer flex-col rounded-control border p-3 transition-colors",
                  "has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus-ring",
                  !startsLater
                    ? "border-text bg-surface-sunken ring-1 ring-inset ring-text"
                    : "border-line bg-surface hover:border-line-strong",
                )}
              >
                <input
                  type="radio"
                  name="fee-start"
                  checked={!startsLater}
                  onChange={() => setStartsLater(false)}
                  className="sr-only"
                />
                <span className="text-sm font-bold text-text">Now</span>
                <span className="mt-0.5 text-xs text-text-secondary">Applies to new bookings</span>
              </label>

              <label
                className={cn(
                  "relative flex cursor-pointer flex-col rounded-control border p-3 transition-colors",
                  "has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus-ring",
                  startsLater
                    ? "border-text bg-surface-sunken ring-1 ring-inset ring-text"
                    : "border-line bg-surface hover:border-line-strong",
                )}
              >
                <input
                  type="radio"
                  name="fee-start"
                  checked={startsLater}
                  onChange={() => setStartsLater(true)}
                  className="sr-only"
                />
                <span className="text-sm font-bold text-text">Later</span>
                <span className="mt-0.5 text-xs text-text-secondary">Pick a date</span>
              </label>
            </div>

            {startsLater ? (
              <Input
                type="datetime-local"
                aria-label="Takes effect at"
                value={startsAt}
                onChange={(event) => setStartsAt(event.target.value)}
                className="mt-1"
              />
            ) : null}
          </fieldset>
        </div>
      </PolicyDrawer>

      {confirming ? (
        <Dialog
          open
          onOpenChange={(next) => {
            if (!next && !schedule.isPending) setConfirming(false);
          }}
          title={`Set the rental fee to ${value}%?`}
          description={
            startsLater && startsAt
              ? `From ${formatRentalWhen(startsAt)}, under approval ${reference.trim()}. You can withdraw it until then.`
              : `From now, under approval ${reference.trim()}. New bookings are charged ${value}% straight away.`
          }
          footer={
            <>
              <Button variant="outline" disabled={schedule.isPending} onClick={() => setConfirming(false)}>
                Cancel
              </Button>
              <Button loading={schedule.isPending} loadingLabel="Saving" onClick={() => schedule.mutate()}>
                Add version
              </Button>
            </>
          }
        >
          {schedule.isError ? (
            <p role="alert" className="text-sm text-danger-text">
              {friendlyErrorMessage(schedule.error)}
            </p>
          ) : null}
        </Dialog>
      ) : null}
    </>
  );
}

/**
 * The rental platform fee, versioned like the crew and project fees. A change is a new version
 * with a Finance approval reference and a start time; earlier versions are kept, so what was
 * charged when, and who approved it, always has an answer. Bookings keep the fee they were made at.
 */
export function RentalPlatformFeeForm() {
  const state = useRentalPlatformFee();
  const { fee, openEditor, withdraw } = state;

  if (fee.isPending) {
    return (
      <p className="flex items-center gap-2 text-sm text-text-secondary">
        <Spinner size="sm" /> Loading the rental fee…
      </p>
    );
  }
  if (fee.isError || !fee.data) {
    return <ErrorState title="The rental fee could not be loaded" message="Nothing has changed. Try again." />;
  }

  const data = fee.data;

  return (
    <div className="flex flex-col gap-4">
      <Card padding="md">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-text">In force now</h3>
            <p className="mt-1 text-sm text-text-secondary">
              Added on top of the daily rate. The refundable deposit is not included.
            </p>
          </div>
          <Button size="sm" variant="outline" onClick={openEditor}>
            {data.current ? "Change fee…" : "Set fee…"}
          </Button>
        </div>

        {data.current ? (
          <ul className="mt-2 border-t border-line pt-1">
            <RentalVersionLine version={data.current} />
          </ul>
        ) : (
          <p className="mt-3 text-sm text-text">No fee is set, so customers are not charged one.</p>
        )}
      </Card>

      <RentalScheduledCard upcoming={data.upcoming} withdraw={withdraw} />
      <RentalEarlierVersions history={data.history} />
      <RentalFeeEditorDrawer state={state} />
    </div>
  );
}
