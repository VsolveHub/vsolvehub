"use client";

import { describeError } from "@vsolve/query";
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Spinner,
  useToast,
} from "@vsolve/ui";
import { useMemo, useState } from "react";

import {
  useCorrectCrewGender,
  useCrewVerificationQueue,
  useVerifyCrewDocuments,
  type CrewVerificationRow,
  type QueueState,
} from "../queries";
import { CrewDocumentReviewPanel } from "./crew-document-review-panel";
import { CrewGenderCorrectionDialog } from "./crew-gender-correction-dialog";

/**
 * Crew document review: the screen behind `PartnerCrewMembership.documents_verified_at`.
 *
 * ## Why this exists as a reviewed surface and not a toggle
 *
 * That column decides whether a named person may be sent to a stranger's home. `assign_crew`
 * refuses an unverified worker outright and `verified_roster_size` counts only verified
 * memberships when it sizes a vendor's roster against a customer's headcount — so this screen is
 * simultaneously a safety gate and the reason a vendor does or does not get offered work.
 *
 * ## Two tabs, because two different jobs arrive here
 *
 * **Waiting** is the backlog. **Checked** exists because `verify_crew_documents` has always been
 * able to withdraw a verification and no screen could reach a verified membership to do it — a
 * supported operation with no way in is an operation that does not exist. Withdrawing takes a
 * named person off jobs they may already be assigned to, so it asks for a reason and says so.
 *
 * ## Verifying a document, not a person
 *
 * "Verify ID" opens the person's documents: approving the last required kind verifies the
 * membership server-side, through the same audited command. The direct "record a check" button
 * survives for the offline path — a review completed in person is a real thing that happened —
 * and is shown instead of "Verify ID" only when there is no file to review.
 *
 * The layout follows the unified Partners preview: a banner, pill tabs with live counts, a search
 * box, and two-column cards.
 */
const ADDED_DATE = new Intl.DateTimeFormat("en-IN", {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Kolkata",
});

const GENDER_LABELS: Record<string, string> = {
  "": "Not recorded",
  MAN: "Man",
  WOMAN: "Woman",
  OTHER: "Other",
  UNDISCLOSED: "Prefers not to say",
};

const TABS: { state: QueueState; label: string }[] = [
  { state: "PENDING", label: "Waiting" },
  { state: "VERIFIED", label: "Checked" },
];

export function CrewVerificationWorkspace({
  onOpenPartner,
}: {
  onOpenPartner?: (partnerId: string) => void;
} = {}) {
  const [tab, setTab] = useState<QueueState>("PENDING");
  const pendingQueue = useCrewVerificationQueue("PENDING");
  const verifiedQueue = useCrewVerificationQueue("VERIFIED");
  const queue = tab === "PENDING" ? pendingQueue : verifiedQueue;
  const verify = useVerifyCrewDocuments();
  const correctGender = useCorrectCrewGender();
  const toast = useToast();

  const [search, setSearch] = useState("");
  const [reviewing, setReviewing] = useState<CrewVerificationRow | null>(null);
  const [correcting, setCorrecting] = useState<CrewVerificationRow | null>(null);
  const [withdrawing, setWithdrawing] = useState<CrewVerificationRow | null>(null);
  const [withdrawReason, setWithdrawReason] = useState("");

  const counts: Record<QueueState, number | null> = {
    PENDING: pendingQueue.data?.memberships.length ?? null,
    VERIFIED: verifiedQueue.data?.memberships.length ?? null,
  };

  const allRows = useMemo(() => queue.data?.memberships ?? [], [queue.data?.memberships]);
  const rows = useMemo(() => {
    const term = search.trim().toLocaleLowerCase("en-IN");
    if (term === "") return allRows;
    return allRows.filter(
      (row) =>
        row.crew_member_name.toLocaleLowerCase("en-IN").includes(term) ||
        row.partner_name.toLocaleLowerCase("en-IN").includes(term),
    );
  }, [allRows, search]);

  return (
    <section aria-labelledby="crew-document-queue-title" className="space-y-4">
      <div className="rounded-card border border-info-line bg-info-surface p-4 text-xs text-info-text sm:text-sm">
        <strong>Crew document verification:</strong> Operations verifies individual crew member IDs
        before an agency partner can assign them to customer work. Click any agency link to open
        that partner&apos;s full unified record.
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
        <div role="tablist" aria-label="Crew document queues" className="flex items-center gap-1.5">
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
          aria-label="Search crew or agency"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search crew or agency…"
          autoComplete="off"
          className="h-9 w-full rounded-control border border-line bg-surface px-3 text-xs text-text focus:border-navy-700 focus:outline-none sm:w-64"
        />
      </div>

      <h2 id="crew-document-queue-title" className="sr-only">
        {tab === "PENDING" ? "Waiting for document checks" : "Already checked"}
      </h2>

      {queue.isPending ? (
        <p className="flex items-center gap-2 text-sm text-text-secondary" aria-live="polite">
          <Spinner size="sm" />
          Loading crew records…
        </p>
      ) : queue.isError ? (
        <ErrorState
          title="We could not load the crew document queue"
          message="Nothing has changed. Check your connection and try again."
          actionLabel="Try again"
          onAction={() => void queue.refetch()}
        />
      ) : allRows.length === 0 ? (
        <EmptyState
          title={
            tab === "PENDING" ? "No crew documents are waiting" : "Nobody has been checked yet"
          }
          description={
            tab === "PENDING"
              ? "New active crew members appear here until an Operations reviewer checks them."
              : "People cleared by Operations appear here, so a check that turns out to be wrong can be withdrawn."
          }
        />
      ) : rows.length === 0 ? (
        <EmptyState
          compact
          title="No matching crew members"
          description="Try a different person or partner name."
          action={
            <Button variant="outline" onClick={() => setSearch("")}>
              Clear search
            </Button>
          }
        />
      ) : (
        <ul className="m-0 grid list-none grid-cols-1 gap-3 p-0 md:grid-cols-2">
          {rows.map((row) => (
            <li key={row.membership_id}>
              <QueueCard
                row={row}
                tab={tab}
                onOpenPartner={onOpenPartner}
                onReview={() => setReviewing(row)}
                onCorrectGender={() => {
                  correctGender.reset();
                  setCorrecting(row);
                }}
                onWithdraw={() => {
                  verify.reset();
                  setWithdrawReason("");
                  setWithdrawing(row);
                }}
                onRecordOffline={() => {
                  verify.reset();
                  verify.mutate(
                    { membershipId: row.membership_id, verified: true, reason: "" },
                    {
                      onSuccess: () =>
                        toast.notify(`${row.crew_member_name}’s check is recorded.`),
                    },
                  );
                }}
                recording={verify.isPending}
              />
            </li>
          ))}
        </ul>
      )}

      <CrewDocumentReviewPanel
        row={reviewing}
        open={reviewing !== null}
        onOpenChange={(open) => {
          if (!open) setReviewing(null);
        }}
      />

      <CrewGenderCorrectionDialog
        key={correcting?.membership_id ?? "none"}
        row={correcting}
        open={correcting !== null}
        onOpenChange={(open) => {
          if (!open && !correctGender.isPending) {
            correctGender.reset();
            setCorrecting(null);
          }
        }}
        pending={correctGender.isPending}
        error={
          correctGender.isError ? describeError(correctGender.error, "mutation").message : null
        }
        onSubmit={(gender, reason) => {
          if (correcting === null) return;
          correctGender.mutate(
            { membershipId: correcting.membership_id, gender, reason },
            {
              onSuccess: () => {
                toast.notify(`Updated ${correcting.crew_member_name}’s gender.`);
                setCorrecting(null);
              },
            },
          );
        }}
      />

      {/* Withdrawal is a reason-first dialog rather than a confirm, because the reason is not
          optional and a `ConfirmAction` whose primary button is disabled until a textarea is
          filled reads as broken. */}
      {withdrawing !== null ? (
        <Card className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-lg border-danger-line p-4 shadow-lg sm:inset-x-auto sm:right-6">
          <h2 className="text-sm font-bold text-text">
            Withdraw {withdrawing.crew_member_name}’s check?
          </h2>
          <p className="mt-1 text-sm leading-6 text-text-secondary">
            They stop being eligible for crew assignment immediately. If they are already named on
            an upcoming shift, {withdrawing.partner_name} will have to replace them. Your reason is
            recorded and sent to the partner.
          </p>
          <Field label="Why are you withdrawing it?" className="mt-3" required>
            <Input
              value={withdrawReason}
              onChange={(event) => setWithdrawReason(event.target.value)}
              placeholder="Their ID expired last month"
              autoComplete="off"
            />
          </Field>
          {verify.isError ? (
            <ErrorState
              inline
              severity="error"
              className="mt-3"
              title="We could not withdraw this check"
              message={describeError(verify.error, "mutation").message}
            />
          ) : null}
          <div className="mt-4 flex flex-wrap gap-3">
            <Button
              variant="danger"
              loading={verify.isPending}
              loadingLabel="Withdrawing"
              disabled={withdrawReason.trim() === ""}
              onClick={() =>
                verify.mutate(
                  {
                    membershipId: withdrawing.membership_id,
                    verified: false,
                    reason: withdrawReason.trim(),
                  },
                  {
                    onSuccess: () => {
                      toast.notify(`Withdrew clearance for ${withdrawing.crew_member_name}.`);
                      setWithdrawing(null);
                    },
                  },
                )
              }
            >
              Confirm withdrawal
            </Button>
            <Button
              variant="ghost"
              disabled={verify.isPending}
              onClick={() => setWithdrawing(null)}
            >
              Cancel
            </Button>
          </div>
        </Card>
      ) : null}
    </section>
  );
}

function QueueCard({
  row,
  tab,
  onOpenPartner,
  onReview,
  onCorrectGender,
  onWithdraw,
  onRecordOffline,
  recording,
}: {
  row: CrewVerificationRow;
  tab: QueueState;
  onOpenPartner?: (partnerId: string) => void;
  onReview: () => void;
  onCorrectGender: () => void;
  onWithdraw: () => void;
  onRecordOffline: () => void;
  recording: boolean;
}) {
  const hasFiles = row.documents_pending > 0 || row.documents_approved > 0;
  const cleared = tab === "VERIFIED";

  return (
    <article className="flex h-full flex-col gap-3 rounded-card border border-line bg-surface p-4 shadow-card">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-text">{row.crew_member_name}</h3>
          <p className="mt-0.5 text-xs text-text-secondary">
            Agency:{" "}
            {onOpenPartner ? (
              <button
                type="button"
                onClick={() => onOpenPartner(row.partner_id)}
                className="font-semibold text-text-link hover:underline"
              >
                {row.partner_name} →
              </button>
            ) : (
              <span className="font-semibold text-text">{row.partner_name}</span>
            )}
          </p>
        </div>
        <span
          className={[
            "shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-semibold",
            cleared
              ? "border-success-line bg-success-surface text-success-text"
              : "border-warning-line bg-warning-surface text-warning-text",
          ].join(" ")}
        >
          {cleared ? "Cleared" : "Waiting"}
        </span>
      </div>

      <p className="text-xs text-text-secondary">
        Gender:{" "}
        <strong className="text-text">{GENDER_LABELS[row.gender] ?? row.gender}</strong> · Added{" "}
        <time dateTime={row.added_at}>{ADDED_DATE.format(new Date(row.added_at))}</time>
        {row.is_supervisor ? " · Supervisor" : ""}
      </p>

      {/* "Nothing uploaded" is the partner's move and no amount of reviewing will produce a
          document; a pending count is ours. */}
      {tab === "PENDING" && !hasFiles ? (
        <p className="text-xs leading-5 text-text-secondary">
          {row.partner_name} has not sent any identity documents for this person yet.
        </p>
      ) : tab === "PENDING" && row.documents_pending > 0 ? (
        <p className="text-xs text-text-secondary">
          {row.documents_pending} to review
        </p>
      ) : null}

      <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-line pt-2">
        {tab === "PENDING" ? (
          hasFiles ? (
            <Button size="sm" onClick={onReview}>
              Verify ID
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              loading={recording}
              loadingLabel="Recording"
              onClick={onRecordOffline}
            >
              Record an offline check
            </Button>
          )
        ) : (
          <Button size="sm" variant="outline" className="text-danger-text" onClick={onWithdraw}>
            Withdraw check
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={onCorrectGender}>
          Correct gender
        </Button>
        {tab === "VERIFIED" && hasFiles ? (
          <Button size="sm" variant="ghost" onClick={onReview}>
            View documents
          </Button>
        ) : null}
      </div>
    </article>
  );
}
