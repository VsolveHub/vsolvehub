"use client";

import { Badge, Card, EmptyState, ErrorState, Spinner } from "@vsolve/ui";

import { maskId } from "@/features/shared/identifiers";
import {
  eligibilityEntries,
  hasRankingSnapshot,
  dispatchFailure,
  type Attempt,
} from "../model/commands";
import { useDispatchExplanation } from "../queries";

/**
 * Why dispatch offered this visit to the Partners it did.
 *
 * ## This screen is the version guard
 *
 * Every command on this surface carries `expected_unit_version`, and this is the
 * only published read that supplies it. So the version is shown, prominently,
 * next to the status it belongs to: an operator deciding to pull a Partner off a
 * job is deciding about the state on this screen, and the guard is what makes
 * that literally true rather than approximately true.
 *
 * ## The ranking is reported, not interpreted
 *
 * `apps/assignments/ranking.py` still orders candidates by Partner UUID —
 * explainability landed with BE-07, the business ranking did not. So the factors
 * are rendered as sent, the policy and its version are printed, and nothing here
 * describes the order as a quality judgement. A console that said "best match"
 * over a UUID sort would be inventing a claim the platform cannot make yet.
 *
 * An attempt with no snapshot is said to have none. Rendering an empty `ranked`
 * list as "no candidates were found" would tell an operator dispatch found
 * nobody when it simply did not record who it found.
 */

const TIME = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});

function Moment({ value }: { value: string }) {
  return (
    <time dateTime={value} data-numeric>
      {TIME.format(new Date(value))}
    </time>
  );
}

function summarizeExclusionReasons(
  excluded: Attempt["excluded"],
): { reason: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const candidate of excluded) {
    for (const reason of candidate.reasons) {
      counts.set(reason, (counts.get(reason) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count);
}

function AttemptCard({ attempt }: { attempt: Attempt }) {
  const eligibility = eligibilityEntries(attempt);
  const exclusionSummary = summarizeExclusionReasons(attempt.excluded);

  return (
    <li className="min-w-0 rounded-card border border-line bg-surface p-3.5 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="text-sm font-bold text-text break-words">
            Attempt <span data-numeric>#{attempt.rank}</span> · Partner{" "}
            <span data-numeric className="font-mono text-xs sm:text-sm">
              {maskId(attempt.partner_id)}
            </span>
          </h4>
          <p className="mt-0.5 text-xs text-text-secondary">
            Offered <Moment value={attempt.created_at} />
          </p>
        </div>
        <Badge tone={attempt.offer_status === null ? "neutral" : "info"} className="shrink-0">
          {attempt.offer_status === null
            ? "no offer made"
            : attempt.offer_status.toLowerCase().replace(/_/g, " ")}
        </Badge>
      </div>

      {eligibility.length > 0 ? (
        <dl className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {eligibility.map((entry) => (
            <div
              key={entry.key}
              className="flex min-w-0 items-center justify-between gap-2 rounded-control border border-line bg-surface-sunken/60 px-3 py-2 text-xs"
            >
              <dt className="truncate text-text-secondary">{entry.key.replace(/_/g, " ")}</dt>
              <dd className="min-w-0 break-words text-right font-semibold text-text" data-numeric>
                {entry.value}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}

      {!hasRankingSnapshot(attempt) ? (
        <p className="mt-3 rounded-control border border-line bg-surface-sunken/40 p-3 text-xs leading-5 text-text-secondary sm:text-sm">
          No ranking snapshot was recorded for this attempt, so who else was
          considered is not known. That is a gap in the record, not a dispatch
          that found nobody.
        </p>
      ) : (
        <div className="mt-3 flex flex-col gap-3">
          <div className="rounded-control border border-line bg-surface-sunken/40 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h5 className="text-xs font-semibold text-text-secondary">
                Considered, in the order dispatch used
              </h5>
              <span className="text-xs font-medium text-text-muted tabular-nums">
                {attempt.ranked.length}
              </span>
            </div>
            {attempt.ranked.length === 0 ? (
              <p className="mt-1.5 text-xs text-text-secondary sm:text-sm">
                None recorded in this attempt.
              </p>
            ) : (
              <ol className="mt-2 grid list-none grid-cols-1 gap-1.5 p-0 sm:grid-cols-2 lg:grid-cols-3">
                {attempt.ranked.map((candidate) => (
                  <li
                    key={candidate.partner_id}
                    data-numeric
                    className="flex min-w-0 items-center gap-2 rounded-control border border-line bg-surface px-2.5 py-1.5 text-xs text-text"
                  >
                    <span className="shrink-0 font-semibold text-text-muted">
                      {candidate.rank}.
                    </span>
                    <span className="min-w-0 truncate font-mono font-medium">
                      {maskId(candidate.partner_id)}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>

          <div className="rounded-control border border-line bg-surface-sunken/40 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h5 className="text-xs font-semibold text-text-secondary">Ruled out</h5>
              <span className="text-xs font-medium text-text-muted tabular-nums">
                {attempt.excluded.length}
              </span>
            </div>

            {exclusionSummary.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {exclusionSummary.map((item) => (
                  <span
                    key={item.reason}
                    className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-0.5 text-xs font-medium text-text-secondary"
                  >
                    <span>{item.reason}</span>
                    <span className="font-semibold text-text tabular-nums">{item.count}</span>
                  </span>
                ))}
              </div>
            ) : null}

            {attempt.excluded.length === 0 ? (
              <p className="mt-1.5 text-xs text-text-secondary sm:text-sm">
                Nobody was ruled out.
              </p>
            ) : (
              <div className="mt-2.5 max-h-64 overflow-y-auto pr-1 [scrollbar-width:thin] [scrollbar-color:var(--color-line)_transparent]">
                <ul className="grid list-none grid-cols-1 gap-1.5 p-0 sm:grid-cols-2 lg:grid-cols-3">
                  {attempt.excluded.map((candidate) => (
                    <li
                      key={candidate.partner_id}
                      className="min-w-0 rounded-control border border-line bg-surface px-2.5 py-2 text-xs text-text-secondary"
                    >
                      <span data-numeric className="block truncate font-mono font-semibold text-text">
                        {maskId(candidate.partner_id)}
                      </span>
                      <span className="mt-0.5 block break-words leading-snug text-text-secondary">
                        {candidate.reasons.join(", ")}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

export function DispatchExplanation({ unitId }: { unitId: string | null }) {
  const explanation = useDispatchExplanation(unitId);

  if (unitId === null) {
    return (
      <Card className="p-5">
        <p className="text-sm text-text-secondary">
          Paste a fulfilment unit id to see who dispatch offered this visit to,
          and why.
        </p>
      </Card>
    );
  }

  if (explanation.isPending) {
    return (
      <p className="flex items-center gap-2 py-8 text-text-secondary">
        <Spinner size="sm" />
        Reading the dispatch record…
      </p>
    );
  }

  if (explanation.isError) {
    const failure = dispatchFailure(explanation.error);
    return (
      <ErrorState
        title={failure?.title ?? "We could not read this visit"}
        message={failure?.message ?? "Nothing has changed. Check your connection and try again."}
        actionLabel="Try again"
        onAction={() => void explanation.refetch()}
      />
    );
  }

  const data = explanation.data;

  return (
    <Card className="min-w-0 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-base font-bold text-text">
            Visit <span data-numeric className="font-mono">{maskId(data.fulfilment_unit_id)}</span>
          </h3>
          <p className="mt-1 text-xs text-text-secondary sm:text-sm">
            {/* The number every command below is guarded on. */}
            Version <span data-numeric className="font-semibold text-text">{data.unit_version}</span> · read at{" "}
            <Moment value={data.server_now} />
          </p>
        </div>
        <Badge tone="neutral" className="shrink-0">
          {data.unit_status.toLowerCase().replace(/_/g, " ")}
        </Badge>
      </div>

      <p className="mt-3 text-xs leading-5 text-text-secondary sm:text-sm sm:leading-6">
        Dispatch policy <span data-numeric className="font-medium text-text">{data.policy}</span>, version{" "}
        <span data-numeric className="font-medium text-text">{data.policy_version}</span>. The order below is the
        order dispatch used — it is a record of what happened, not a ranking of
        who was best.
      </p>

      <div className="mt-4 flex items-center justify-between gap-2">
        <h4 className="text-sm font-bold text-text">
          Attempts (<span data-numeric>{data.attempts.length}</span>)
        </h4>
      </div>

      {data.attempts.length === 0 ? (
        <div className="mt-3">
          <EmptyState
            title="Dispatch has not offered this visit to anyone yet"
            description="There is no attempt on record. If the visit has been waiting, running recovery will tell you whether the sweep can move it."
          />
        </div>
      ) : (
        <ul className="mt-3 flex list-none flex-col gap-3 p-0">
          {data.attempts.map((attempt) => (
            <AttemptCard key={attempt.attempt_id} attempt={attempt} />
          ))}
        </ul>
      )}
    </Card>
  );
}
