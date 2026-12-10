"use client";

import { Badge, Button, Card, ConfirmAction, EmptyState, cn, useT } from "@vsolve/ui";
import { useState } from "react";

import { AsyncSection, type AsyncState } from "@/components/async-section";
import { Pictogram } from "@/components/pictogram";

import type { CrewRow, RosterView } from "../adapters/roster";
import { crewGenderLabel } from "./crew-gender";

/**
 * The crew roster: who you can send, and who can report attendance.
 *
 * Closes the roster half of `M2-FE-107` / `FLOW-07`.
 *
 * ## Reached at first assignment, never from registration
 *
 * Nothing in `/apply` links here. A workforce agency signs up, browses demand,
 * accepts an enquiry and quotes without naming a single worker; the roster is
 * asked for when a shift needs filling, which is also the first moment the
 * Partner knows who is going. Asking at registration means guessing, and a
 * guessed roster is one nobody maintains.
 *
 * ## The supervisor line is not decoration
 *
 * A3 attendance is one supervisor action — "n of m present today" — so a roster
 * with no supervisor has nobody who can file it. Saying that here, before a
 * shift starts, is the difference between a two-minute fix and a phone call at
 * seven in the morning from a site.
 *
 * ## Removed people stay findable
 *
 * Seasonal labour is the normal case. Someone let go in March comes back in September, and
 * "Add back" reinstates their membership rather than creating a second one — but only if the
 * Partner can find them. A person who never worked a day can be deleted for good; anybody who
 * did stays on the removed list because that day still reads their name, and the server says so.
 *
 * ## Nobody checks documents
 *
 * A person counts toward the roster the moment the lead adds them, so there is no "documents
 * checked" state to show and no upload to ask for. The avatar is initials on a gradient circle,
 * the same fallback-avatar pattern the customer app's `ProfileMark` uses.
 */

export interface CrewRosterProps {
  readonly state: AsyncState<RosterView>;
  readonly onAdd: () => void;
  readonly onArchive: (membershipId: string) => void;
  readonly onEdit: (row: CrewRow) => void;
  readonly onRestore: (membershipId: string) => void;
  readonly onDelete: (membershipId: string) => void;
  readonly archivingId?: string | null;
  readonly restoringId?: string | null;
  readonly deletingId?: string | null;
  /** Set when removing was refused — a future assignment, most often. */
  readonly archiveError?: { readonly membershipId: string; readonly message: string } | null;
  /** Set when adding back or deleting was refused — a person who worked a day, for a delete. */
  readonly removedError?: { readonly membershipId: string; readonly message: string } | null;
  readonly onRetry?: () => void;
  readonly className?: string;
}

export function CrewRoster({
  state,
  onAdd,
  onArchive,
  onEdit,
  onRestore,
  onDelete,
  archivingId = null,
  restoringId = null,
  deletingId = null,
  archiveError = null,
  removedError = null,
  onRetry,
  className,
}: CrewRosterProps) {
  const t = useT();
  return (
    <AsyncSection
      state={state}
      label={t("crew.roster.loading")}
      onRetry={onRetry}
      className={className}
      isEmpty={(view) => view.isEmpty}
      empty={
        <EmptyState
          icon={<Pictogram name="crew" size="md" />}
          title={t("crew.roster.emptyTitle")}
          description={t("crew.roster.emptyDescription")}
          action={<Button onClick={onAdd}>{t("crew.roster.addSomeone")}</Button>}
        />
      }
    >
      {(view) => (
        <div className={cn("flex flex-col gap-4", className)}>
          {view.canReportAttendance ? null : (
            <Card
              aria-live="polite"
              className="flex items-start gap-3 border-warning-line bg-warning-surface p-4 text-sm leading-6 text-text-secondary"
            >
              <Pictogram name="later" size="sm" className="mt-0.5 shrink-0 text-warning-text" />
              <p>
                <strong className="font-semibold text-warning-text">
                  {t("crew.roster.noSupervisorBold")}
                </strong>{" "}
                {t("crew.roster.noSupervisorBody")}
              </p>
            </Card>
          )}

          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-text">
              {t("crew.roster.heading", { count: view.active.length })}
            </h2>
            <Button onClick={onAdd}>
              {t("crew.roster.addSomeone")}
            </Button>
          </div>

          <GenderGapNotice count={view.genderUnrecordedCount} />

          <ul className="grid list-none grid-cols-1 min-[420px]:grid-cols-2 gap-3 p-0">
            {view.active.map((row) => (
              <li key={row.membershipId}>
                <CrewCard
                  row={row}
                  pending={archivingId === row.membershipId}
                  error={
                    archiveError?.membershipId === row.membershipId ? archiveError.message : null
                  }
                  onArchive={() => onArchive(row.membershipId)}
                  onEdit={() => onEdit(row)}
                />
              </li>
            ))}
          </ul>

          {view.archived.length > 0 ? (
            <details className="rounded-card border border-line bg-surface p-4">
              <summary className="cursor-pointer text-sm font-semibold text-text">
                {t("crew.roster.removedSummary", { count: view.archived.length })}
              </summary>
              <p className="mt-2 text-sm leading-6 text-text-secondary">
                {t("crew.roster.removedHint")}
              </p>
              <ul className="mt-3 flex list-none flex-col gap-3 p-0">
                {view.archived.map((row) => (
                  <li key={row.membershipId}>
                    <RemovedPerson
                      row={row}
                      restoring={restoringId === row.membershipId}
                      deleting={deletingId === row.membershipId}
                      error={
                        removedError?.membershipId === row.membershipId
                          ? removedError.message
                          : null
                      }
                      onRestore={() => onRestore(row.membershipId)}
                      onDelete={() => onDelete(row.membershipId)}
                    />
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      )}
    </AsyncSection>
  );
}

/* ---------------------------------------------------------------------------
   The avatar: initials on a gradient circle
   --------------------------------------------------------------------------- */

/** First letter of up to the first two words, same slicing `ProfileMark` (customer app) uses. */
function initialsFor(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function CrewAvatar({
  name,
  removed = false,
  size = "md",
}: {
  name: string;
  removed?: boolean;
  size?: "sm" | "md";
}) {
  const initials = initialsFor(name);

  return (
    <span
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center rounded-full font-bold text-surface",
        size === "md" ? "h-14 w-14 text-base" : "h-9 w-9 text-xs",
        // A removed person gets the same gradient formula in muted warm neutrals rather than the
        // vivid navy of an active one — "not currently on the roster", through tokens already in
        // tokens.css, not a new colour.
        removed
          ? "bg-[linear-gradient(150deg,var(--color-warm-300)_0%,var(--color-warm-500)_100%)]"
          : "bg-[linear-gradient(150deg,var(--color-navy-300)_0%,var(--color-navy-500)_100%)]",
      )}
    >
      {initials || <Pictogram name="crew" size={size === "md" ? "md" : "sm"} />}
    </span>
  );
}

/* ---------------------------------------------------------------------------
   One person, active: Edit · Remove
   --------------------------------------------------------------------------- */

function CrewCard({
  row,
  pending,
  error,
  onArchive,
  onEdit,
}: {
  row: CrewRow;
  pending: boolean;
  error: string | null;
  onArchive: () => void;
  onEdit: () => void;
}) {
  const t = useT();
  const [confirming, setConfirming] = useState(false);

  return (
    <Card className="flex flex-col items-center gap-2.5 p-4 text-center">
      <CrewAvatar name={row.name} />

      <div className="min-w-0">
        <p className="text-sm font-semibold text-text">{row.name}</p>
        {/* Masked at the server. A roster read on a shared site phone is a contact export
            waiting to happen, and the Partner who needs the full number already has it. */}
        <p className="text-xs text-text-muted">{row.phoneMasked}</p>
      </div>

      <div className="flex flex-wrap justify-center gap-1.5">
        {row.isSupervisor ? <Badge tone="info">{t("crew.roster.supervisorBadge")}</Badge> : null}
        {/* Only the gap is called out. A recorded gender is not news and a badge for it on
            every card would bury the one row that needs attention. */}
        {row.gender === "" ? null : (
          <Badge tone="neutral">{crewGenderLabel(row.gender, t)}</Badge>
        )}
      </div>

      {error ? (
        <p role="alert" className="text-xs text-danger-text">
          {error}
        </p>
      ) : null}

      <div className="mt-auto flex flex-wrap justify-center gap-2 pt-1">
        <Button variant="outline" onClick={onEdit}>
          {row.gender === "" ? t("crew.roster.editDetails") : t("common.edit")}
        </Button>
        <Button
          variant="ghost"
          loading={pending}
          loadingLabel={t("crew.roster.removing")}
          onClick={() => setConfirming(true)}
        >
          {t("crew.roster.remove")}
        </Button>
      </div>

      <ConfirmAction
        open={confirming}
        onOpenChange={setConfirming}
        title={t("crew.roster.removeConfirmTitle", { name: row.name })}
        consequence={t("crew.roster.removeConsequence")}
        confirmLabel={t("crew.roster.remove")}
        pending={pending}
        onConfirm={() => {
          setConfirming(false);
          onArchive();
        }}
      />
    </Card>
  );
}

/* ---------------------------------------------------------------------------
   One person, removed: Add back · Delete
   --------------------------------------------------------------------------- */

function RemovedPerson({
  row,
  restoring,
  deleting,
  error,
  onRestore,
  onDelete,
}: {
  row: CrewRow;
  restoring: boolean;
  deleting: boolean;
  error: string | null;
  onRestore: () => void;
  onDelete: () => void;
}) {
  const t = useT();
  const [confirming, setConfirming] = useState(false);
  const busy = restoring || deleting;

  return (
    <div className="flex flex-col gap-2 rounded-control border border-line p-3">
      <div className="flex items-center gap-2.5 text-sm text-text-secondary">
        <CrewAvatar name={row.name} removed size="sm" />
        <span className="min-w-0">
          {row.name} <span className="text-text-muted">· {row.phoneMasked}</span>
        </span>
      </div>

      {error ? (
        <p role="alert" className="text-xs leading-5 text-danger-text">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          disabled={busy}
          loading={restoring}
          loadingLabel={t("crew.roster.addingBack")}
          onClick={onRestore}
        >
          {t("crew.roster.addBack")}
        </Button>
        <Button
          variant="ghost"
          disabled={busy}
          loading={deleting}
          loadingLabel={t("crew.roster.deleting")}
          onClick={() => setConfirming(true)}
        >
          {t("crew.roster.delete")}
        </Button>
      </div>

      <ConfirmAction
        open={confirming}
        onOpenChange={setConfirming}
        title={t("crew.roster.deleteConfirmTitle", { name: row.name })}
        consequence={t("crew.roster.deleteConsequence")}
        confirmLabel={t("crew.roster.delete")}
        pending={deleting}
        onConfirm={() => {
          setConfirming(false);
          onDelete();
        }}
      />
    </div>
  );
}

/**
 * The one roster gap with a consequence a Partner cannot see coming.
 *
 * Customers booking event staff ask for a number of men and a number of women. A worker with
 * nothing recorded fills the headcount and no gendered slot, so a roster of blanks passes dispatch
 * — which is deliberately forgiving about unknowns — and is then refused at accept, or at
 * assignment on the day.
 *
 * Stated as a count with the consequence attached rather than as a red banner. Nothing is broken:
 * the Partner keeps every job that does not ask for a mix, and this is work they are quietly
 * missing out on rather than a fault to fix before they can continue.
 */
function GenderGapNotice({ count }: { readonly count: number }) {
  const t = useT();
  if (count === 0) return null;

  return (
    <p className="rounded-card border border-warning-line bg-warning-surface px-3.5 py-3 text-sm leading-6 text-warning-text">
      <span className="font-bold">{t("crew.roster.genderGap", { count })}</span>{" "}
      {t("crew.roster.genderGapBody")}
    </p>
  );
}
