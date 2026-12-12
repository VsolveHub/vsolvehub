"use client";

import { describeError } from "@vsolve/query";
import {
  Button,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  Spinner,
  Textarea,
  formatMoney,
  useToast,
} from "@vsolve/ui";
import { useMemo, useState } from "react";

import {
  useCrewLeadRequests,
  useDecideCrewLead,
  type CrewLeadDecision,
  type CrewLeadRequest,
  type CrewLeadState,
} from "../queries";

/**
 * Work requests: who is asking to take team work (day-hire crews) or visit-then-quote work, and
 * the one decision that lets them. A new applicant's requests are also shown, and can be decided,
 * on their application review.
 *
 * ## What a reviewer is deciding
 *
 * The lead, not their crew. A crew member counts as soon as the lead adds them — name, phone,
 * man/woman, supervisor yes/no — and nobody here checks documents. So a row says who the lead is,
 * which trade, which areas, and how many people are on their roster today (counted from the roster,
 * not taken from their own claim).
 *
 * ## Three lists, because three different jobs arrive here
 *
 * **Waiting** is the queue: Approve, Ask for changes, Reject. **Approved** exists so a lead who
 * should stop receiving work can be reached to Suspend. **Suspended** exists so that decision can be
 * undone. Asking for changes, rejecting and suspending all say why — the lead reads that note as the
 * reason, and the server refuses a blank one, so the dialog asks first.
 */
const REQUESTED_AT = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Kolkata",
});

const TABS: { state: CrewLeadState; label: string }[] = [
  { state: "UNDER_REVIEW", label: "Waiting" },
  { state: "APPROVED", label: "Approved" },
  { state: "SUSPENDED", label: "Suspended" },
];

/** The three decisions that need a sentence to the lead, and what the dialog says about each. */
const NOTE_DECISIONS: Partial<
  Record<
    CrewLeadDecision,
    { title: string; body: string; label: string; placeholder: string; confirm: string; danger: boolean }
  >
> = {
  request_changes: {
    title: "Ask for changes",
    body: "The partner sees this note and can fix it and send the request again.",
    label: "What should they change?",
    placeholder: "Add the areas you can cover",
    confirm: "Send to partner",
    danger: false,
  },
  reject: {
    title: "Reject this request",
    body: "The partner is told this was refused and why. They cannot take this work.",
    label: "Why are you rejecting it?",
    placeholder: "We could not reach this number",
    confirm: "Reject request",
    danger: true,
  },
  suspend: {
    title: "Suspend this work",
    body: "They stop receiving offers for this work, and their committed work is routed. They read this note as the reason.",
    label: "Why are you suspending them?",
    placeholder: "Repeated no-shows on booked days",
    confirm: "Suspend",
    danger: true,
  },
};

const DONE: Record<CrewLeadDecision, string> = {
  approve: "approved",
  request_changes: "sent back for changes",
  reject: "rejected",
  suspend: "suspended",
  reinstate: "reinstated",
};

export function CrewLeadReview({
  onOpenPartner,
}: {
  onOpenPartner?: (partnerId: string) => void;
} = {}) {
  const [tab, setTab] = useState<CrewLeadState>("UNDER_REVIEW");
  const waiting = useCrewLeadRequests("UNDER_REVIEW");
  const approved = useCrewLeadRequests("APPROVED");
  const suspended = useCrewLeadRequests("SUSPENDED");
  const queue = { UNDER_REVIEW: waiting, APPROVED: approved, SUSPENDED: suspended }[tab];
  const decide = useDecideCrewLead();
  const toast = useToast();

  const [search, setSearch] = useState("");
  const [asking, setAsking] = useState<{ row: CrewLeadRequest; action: CrewLeadDecision } | null>(null);
  const [note, setNote] = useState("");

  const counts: Record<CrewLeadState, number | null> = {
    UNDER_REVIEW: waiting.data?.results.length ?? null,
    APPROVED: approved.data?.results.length ?? null,
    SUSPENDED: suspended.data?.results.length ?? null,
  };

  const allRows = useMemo(() => queue.data?.results ?? [], [queue.data?.results]);
  const rows = useMemo(() => {
    const term = search.trim().toLocaleLowerCase("en-IN");
    if (term === "") return allRows;
    return allRows.filter(
      (row) =>
        row.partner_name.toLocaleLowerCase("en-IN").includes(term) ||
        row.trade_name.toLocaleLowerCase("en-IN").includes(term) ||
        row.service_name.toLocaleLowerCase("en-IN").includes(term) ||
        row.group_name.toLocaleLowerCase("en-IN").includes(term),
    );
  }, [allRows, search]);

  const submit = (row: CrewLeadRequest, action: CrewLeadDecision, text: string, after?: () => void) => {
    decide.mutate(
      { capabilityId: row.id, action, note: text },
      {
        onSuccess: () => {
          toast.notify(`${row.partner_name} ${DONE[action]}.`);
          after?.();
        },
      },
    );
  };

  const dialog = asking === null ? null : (NOTE_DECISIONS[asking.action] ?? null);

  return (
    <section aria-labelledby="crew-lead-queue-title" className="space-y-4">
      <div className="rounded-card border border-info-line bg-info-surface p-4 text-xs text-info-text sm:text-sm">
        <strong>Work requests:</strong> team work (crew leads) and visit-then-quote work. A partner
        gets offers for a service only once you approve it. A crew counts as soon as the lead adds
        them, so there are no crew documents to check here. New applicants&apos; requests also show on
        their application.
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
        <div role="tablist" aria-label="Work request lists" className="flex items-center gap-1.5">
          {TABS.map((entry) => {
            const isSelected = tab === entry.state;
            const count = counts[entry.state];
            return (
              <button
                key={entry.state}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => {
                  setTab(entry.state);
                  setSearch("");
                  decide.reset();
                }}
                className={[
                  "rounded-full px-3 py-1.5 text-xs font-semibold transition-colors",
                  isSelected
                    ? "bg-navy-900 text-text-inverse"
                    : "border border-line bg-surface text-text hover:bg-surface-sunken",
                ].join(" ")}
              >
                {entry.label} ({count ?? "…"})
              </button>
            );
          })}
        </div>
        <input
          type="search"
          aria-label="Search partner or work"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search partner or work…"
          autoComplete="off"
          className="h-9 w-full rounded-control border border-line bg-surface px-3 text-xs text-text focus:border-navy-700 focus:outline-none sm:w-64"
        />
      </div>

      <h2 id="crew-lead-queue-title" className="sr-only">
        {TABS.find((entry) => entry.state === tab)?.label} work requests
      </h2>

      {decide.isError && asking === null ? (
        <ErrorState
          inline
          severity="error"
          title="We could not save that decision"
          message={describeError(decide.error, "mutation").message}
        />
      ) : null}

      {queue.isPending ? (
        <p className="flex items-center gap-2 text-sm text-text-secondary" aria-live="polite">
          <Spinner size="sm" />
          Loading work requests…
        </p>
      ) : queue.isError ? (
        <ErrorState
          title="We could not load work requests"
          message="Nothing has changed. Check your connection and try again."
          actionLabel="Try again"
          onAction={() => void queue.refetch()}
        />
      ) : allRows.length === 0 ? (
        <EmptyState
          title={
            tab === "UNDER_REVIEW"
              ? "No work requests are waiting"
              : tab === "APPROVED"
                ? "No approved work requests yet"
                : "No suspended work requests"
          }
          description={
            tab === "UNDER_REVIEW"
              ? "A partner who asks for team or project work appears here until you decide."
              : tab === "APPROVED"
                ? "Work you approve appears here, so it can be suspended later."
                : "Work you suspend appears here, so a suspension can be undone."
          }
        />
      ) : rows.length === 0 ? (
        <EmptyState
          compact
          title="No matching work requests"
          description="Try a different partner or work name."
          action={
            <Button variant="outline" onClick={() => setSearch("")}>
              Clear search
            </Button>
          }
        />
      ) : (
        <ul className="m-0 grid list-none grid-cols-1 gap-3 p-0 md:grid-cols-2">
          {rows.map((row) => (
            <li key={row.id}>
              <LeadCard
                row={row}
                tab={tab}
                busy={decide.isPending && decide.variables?.capabilityId === row.id}
                onOpenPartner={onOpenPartner}
                onApprove={() => {
                  decide.reset();
                  submit(row, "approve", "");
                }}
                onReinstate={() => {
                  decide.reset();
                  submit(row, "reinstate", "");
                }}
                onAsk={(action) => {
                  decide.reset();
                  setNote("");
                  setAsking({ row, action });
                }}
              />
            </li>
          ))}
        </ul>
      )}

      {asking !== null && dialog !== null ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !decide.isPending) setAsking(null);
          }}
          title={`${dialog.title}: ${asking.row.partner_name}`}
          description={dialog.body}
          footer={
            <>
              <Button
                variant="ghost"
                disabled={decide.isPending}
                onClick={() => setAsking(null)}
              >
                Cancel
              </Button>
              <Button
                variant={dialog.danger ? "danger" : "primary"}
                loading={decide.isPending}
                loadingLabel="Saving"
                disabled={note.trim() === ""}
                onClick={() => submit(asking.row, asking.action, note.trim(), () => setAsking(null))}
              >
                {dialog.confirm}
              </Button>
            </>
          }
        >
          <Field label={dialog.label} required>
            <Textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder={dialog.placeholder}
              rows={3}
              maxLength={2000}
            />
          </Field>
          {decide.isError ? (
            <ErrorState
              inline
              severity="error"
              className="mt-3"
              title="We could not save that decision"
              message={describeError(decide.error, "mutation").message}
            />
          ) : null}
        </Dialog>
      ) : null}
    </section>
  );
}

function LeadCard({
  row,
  tab,
  busy,
  onOpenPartner,
  onApprove,
  onReinstate,
  onAsk,
}: {
  row: CrewLeadRequest;
  tab: CrewLeadState;
  busy: boolean;
  onOpenPartner?: (partnerId: string) => void;
  onApprove: () => void;
  onReinstate: () => void;
  onAsk: (action: CrewLeadDecision) => void;
}) {
  const areas = row.areas.map((area) => area.name).join(", ");
  const crew =
    row.crew_size === 0
      ? "No crew added yet"
      : `${row.crew_size} ${row.crew_size === 1 ? "person" : "people"} on the roster`;
  const tone =
    tab === "APPROVED"
      ? "border-success-line bg-success-surface text-success-text"
      : tab === "SUSPENDED"
        ? "border-danger-line bg-danger-surface text-danger-text"
        : "border-warning-line bg-warning-surface text-warning-text";

  return (
    <article className="flex h-full flex-col gap-3 rounded-card border border-line bg-surface p-4 shadow-card">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-text">
            {onOpenPartner ? (
              <button
                type="button"
                onClick={() => onOpenPartner(row.partner_id)}
                className="text-left text-text-link hover:underline"
              >
                {row.partner_name} →
              </button>
            ) : (
              row.partner_name
            )}
          </h3>
          <p className="mt-0.5 text-xs text-text-secondary">
            <strong className="text-text">{row.service_name}</strong>
            {row.trade_name && row.trade_name !== "Standard" ? ` · ${row.trade_name}` : ""}
          </p>
          <p className="text-xs text-text-muted">
            {row.category_name} · {row.group_name} ·{" "}
            {row.archetype === "A3_TIME_BLOCK" ? "Team work, paid per day" : "Visit, then quote"}
          </p>
          {row.application_status !== "APPROVED" ? (
            <p className="mt-1 text-xs font-semibold text-warning-text">
              New applicant: their application is still being reviewed.
            </p>
          ) : null}
        </div>
        <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${tone}`}>
          {tab === "APPROVED" ? "Approved" : tab === "SUSPENDED" ? "Suspended" : "Waiting"}
        </span>
      </div>

      <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs text-text-secondary">
        <dt>Areas</dt>
        <dd className="m-0 font-medium text-text">{areas === "" ? "Not set" : areas}</dd>
        {row.archetype === "A3_TIME_BLOCK" ? (
          <>
            <dt>Crew</dt>
            <dd className="m-0 font-medium text-text">
              {crew}
              {row.max_crew_size === null ? "" : ` · says up to ${row.max_crew_size}`}
            </dd>
          </>
        ) : (
          <>
            <dt>Biggest job</dt>
            <dd className="m-0 font-medium text-text">
              {row.max_project_value_paise === null
                ? "Not given"
                : formatMoney(row.max_project_value_paise)}
            </dd>
          </>
        )}
        <dt>Asked</dt>
        <dd className="m-0 font-medium text-text">
          <time dateTime={row.requested_at}>{REQUESTED_AT.format(new Date(row.requested_at))}</time>
        </dd>
      </dl>

      {row.review_notes.trim() !== "" ? (
        <p className="text-xs leading-5 text-text-secondary">
          <span className="font-semibold text-text">Last note:</span> {row.review_notes}
        </p>
      ) : null}

      <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-line pt-2">
        {tab === "UNDER_REVIEW" ? (
          <>
            <Button size="sm" loading={busy} loadingLabel="Approving" onClick={onApprove}>
              Approve
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onAsk("request_changes")}>
              Ask for changes
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="text-danger-text"
              disabled={busy}
              onClick={() => onAsk("reject")}
            >
              Reject
            </Button>
          </>
        ) : tab === "APPROVED" ? (
          <Button
            size="sm"
            variant="outline"
            className="text-danger-text"
            disabled={busy}
            onClick={() => onAsk("suspend")}
          >
            Suspend
          </Button>
        ) : (
          <Button size="sm" loading={busy} loadingLabel="Reinstating" onClick={onReinstate}>
            Reinstate
          </Button>
        )}
      </div>
    </article>
  );
}
