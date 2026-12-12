"use client";

import type { Schemas } from "@vsolve/api-client";
import { describeError } from "@vsolve/query";
import {
  Badge,
  Button,
  Card,
  Dialog,
  ErrorState,
  Field,
  Textarea,
  formatMoney,
  useToast,
} from "@vsolve/ui";
import { useState } from "react";

import { useDecideCrewLead, type CrewLeadDecision } from "@/features/crew-leads/queries";

type WorkRequest = Schemas["PartnerWorkRequest"];

const KIND_LABEL: Record<WorkRequest["work_kind"], string> = {
  FIXED_PRICE: "Fixed price",
  TEAM_WORK: "Team work, paid per day",
  VISIT_AND_QUOTE: "Visit, then quote",
};

const STATUS: Record<
  WorkRequest["status"],
  { label: string; tone: "success" | "info" | "warning" | "danger" | "neutral" }
> = {
  REQUESTED: { label: "Not sent yet", tone: "neutral" },
  UNDER_REVIEW: { label: "Waiting", tone: "warning" },
  CHANGES_REQUIRED: { label: "Sent back", tone: "info" },
  APPROVED: { label: "Approved", tone: "success" },
  SUSPENDED: { label: "Suspended", tone: "danger" },
  REJECTED: { label: "Rejected", tone: "danger" },
  WITHDRAWN: { label: "Withdrawn", tone: "neutral" },
};

const NOTE_DECISIONS: Partial<Record<CrewLeadDecision, { title: string; label: string; confirm: string }>> = {
  request_changes: {
    title: "Ask for changes",
    label: "What should they change? They read this note.",
    confirm: "Send to partner",
  },
  reject: {
    title: "Reject this work",
    label: "Why are you rejecting it? They read this note.",
    confirm: "Reject",
  },
};

/**
 * "Work they asked for": the team and project services on this application, decided in the same
 * review (contract 1.138.0). Each service is approved on its own, because insurance, team size
 * and job size differ by service; "Approve all waiting" is one tap for the common case.
 */
export function WorkRequestsPanel({ requests }: { requests: readonly WorkRequest[] }) {
  const decide = useDecideCrewLead();
  const toast = useToast();
  const [asking, setAsking] = useState<{ row: WorkRequest; action: CrewLeadDecision } | null>(null);
  const [note, setNote] = useState("");
  const [bulk, setBulk] = useState(false);

  if (requests.length === 0) return null;

  const waiting = requests.filter((row) => row.status === "UNDER_REVIEW");
  const groups = new Map<string, WorkRequest[]>();
  for (const row of requests) {
    const key = `${row.category_name} · ${row.group_name} · ${KIND_LABEL[row.work_kind]}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }

  async function approveAll() {
    setBulk(true);
    let approved = 0;
    try {
      // One at a time: each decision is its own audited transition, idempotent by state.
      for (const row of waiting) {
        await decide.mutateAsync({ capabilityId: row.id, action: "approve", note: "" });
        approved += 1;
      }
      toast.notify(`${approved} approved.`);
    } catch {
      // The error shows under the panel; the rows already approved stay approved.
    } finally {
      setBulk(false);
    }
  }

  const dialog = asking === null ? null : (NOTE_DECISIONS[asking.action] ?? null);

  return (
    <Card className="space-y-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold uppercase tracking-wider text-text-secondary">
            Work they asked for
          </h3>
          <p className="mt-1 text-xs text-text-muted">
            Team work and visit-then-quote work. They get offers for a service only once it is
            approved here.
          </p>
        </div>
        {waiting.length > 0 ? (
          <Button size="sm" loading={bulk} loadingLabel="Approving" onClick={() => void approveAll()}>
            Approve all waiting ({waiting.length})
          </Button>
        ) : null}
      </div>

      {decide.isError && asking === null ? (
        <ErrorState
          inline
          severity="error"
          title="We could not save that decision"
          message={describeError(decide.error, "mutation").message}
        />
      ) : null}

      <div className="space-y-3">
        {[...groups.entries()].map(([title, rows]) => (
          <section key={title} className="rounded-control border border-line bg-surface-sunken p-3">
            <h4 className="text-xs font-bold text-text">{title}</h4>
            <ul className="mt-2 list-none space-y-2 p-0">
              {rows.map((row) => {
                const status = STATUS[row.status];
                const busy = decide.isPending && decide.variables?.capabilityId === row.id;
                return (
                  <li
                    key={row.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-line bg-surface p-2.5"
                  >
                    <div className="min-w-0 text-xs">
                      <p className="font-semibold text-text">{row.service_name}</p>
                      {/* Optional since the details step was dropped: shown only when given. */}
                      {row.max_crew_size !== null ? (
                        <p className="text-text-secondary">Team of up to {row.max_crew_size}</p>
                      ) : null}
                      {row.max_project_value_paise !== null ? (
                        <p className="text-text-secondary">
                          Biggest job {formatMoney(row.max_project_value_paise)}
                        </p>
                      ) : null}
                      {row.review_notes ? (
                        <p className="text-text-muted">Last note: {row.review_notes}</p>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={status.tone}>{status.label}</Badge>
                      {row.status === "UNDER_REVIEW" ? (
                        <>
                          <Button
                            size="sm"
                            loading={busy}
                            loadingLabel="Approving"
                            disabled={bulk}
                            onClick={() =>
                              decide.mutate({ capabilityId: row.id, action: "approve", note: "" })
                            }
                          >
                            Approve
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy || bulk}
                            onClick={() => {
                              setNote("");
                              setAsking({ row, action: "request_changes" });
                            }}
                          >
                            Ask for changes
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-danger-text"
                            disabled={busy || bulk}
                            onClick={() => {
                              setNote("");
                              setAsking({ row, action: "reject" });
                            }}
                          >
                            Reject
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

      {asking !== null && dialog !== null ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !decide.isPending) setAsking(null);
          }}
          title={`${dialog.title}: ${asking.row.service_name}`}
          footer={
            <>
              <Button variant="ghost" disabled={decide.isPending} onClick={() => setAsking(null)}>
                Cancel
              </Button>
              <Button
                variant={asking.action === "reject" ? "danger" : "primary"}
                loading={decide.isPending}
                loadingLabel="Saving"
                disabled={note.trim() === ""}
                onClick={() =>
                  decide.mutate(
                    { capabilityId: asking.row.id, action: asking.action, note: note.trim() },
                    { onSuccess: () => setAsking(null) },
                  )
                }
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
    </Card>
  );
}
