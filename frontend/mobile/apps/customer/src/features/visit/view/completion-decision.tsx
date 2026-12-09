// Ported from frontend/apps/customer/features/visit/view/completion-decision.tsx
import type { Schemas } from "@vsolve/api-client";
import { describeError } from "@vsolve/query/native";
import { Button, COLOR_TOKENS, ErrorState, Text } from "@vsolve/mobile-ui";
import { CheckCircle2 } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { formatBookingDate, formatBookingTime } from "@/features/bookings/view/booking-format";

import type { Visit, useConfirmCompletion } from "../queries";
import { ReportProblemSheet } from "./report-problem-sheet";

type Outcome = Schemas["WorkOutcomeEnum"];

/** One word for what happened to each job, as the professional reported it. */
export const OUTCOME_WORDS: Record<Outcome, string> = {
  COMPLETED: "Done",
  PARTIAL: "Part done",
  NOT_STARTED: "Not done",
  BLOCKED: "Couldn't do",
  NOT_APPLICABLE: "Not needed",
};

export type OutcomeRow = {
  readonly id: string;
  readonly label: string;
  readonly quantity: number;
  readonly word: string;
  /** The professional's reason, for a job they could not do. */
  readonly reason: string;
};

/**
 * What was done, job by job: each reported outcome matched to its job by `work_task_id`. Only what
 * the server sent: an outcome whose job is not on the visit is left out rather than given a name,
 * and no outcomes means no section, never an invented "Done".
 */
export function outcomeRows(visit: Visit): OutcomeRow[] {
  const outcomes = visit.completion?.outcomes ?? [];
  return outcomes.flatMap((outcome) => {
    const task = visit.work_tasks.find((candidate) => candidate.id === outcome.work_task_id);
    if (!task) return [];
    return [
      {
        id: outcome.id,
        label: task.label,
        quantity: outcome.quantity,
        word: OUTCOME_WORDS[outcome.outcome],
        reason: outcome.outcome === "BLOCKED" ? outcome.reason.trim() : "",
      },
    ];
  });
}

/**
 * "Confirm the work" (S3): the Customer's answer to "the work is done", first on the visit screen.
 * Both answers are full width and the same size on purpose: a quiet "report a problem" beside a
 * prominent Confirm is a nudge past a problem, not a choice.
 */
/**
 * `confirm` is owned by the visit panel, not this card: a successful confirm completes the visit and
 * removes this card, and the panel still has to know it succeeded to open "Thanks for confirming".
 */
export function CompletionDecision({
  visit,
  confirm,
}: {
  visit: Visit;
  confirm: ReturnType<typeof useConfirmCompletion>;
}) {
  const [reporting, setReporting] = useState(false);

  const completion = visit.completion;
  const name = visit.partner_display_name?.trim() || null;
  const rows = outcomeRows(visit);
  const notes = completion?.notes.trim() ?? "";

  return (
    <View className="gap-5 rounded-card border border-warning-line bg-surface p-5 shadow-xs">
      <View className="flex-row items-start gap-3">
        <CheckCircle2 size={24} color={COLOR_TOKENS.successText} />
        <View className="min-w-0 flex-1">
          <Text accessibilityRole="header" className="text-lg font-bold leading-snug text-text">
            {name ? `${name} says the work is done` : "Your professional says the work is done"}
          </Text>
          {completion ? (
            <Text className="mt-0.5 text-sm text-text-secondary">
              Finished {formatBookingTime(completion.submitted_at)}, {formatBookingDate(completion.submitted_at)}
            </Text>
          ) : null}
        </View>
      </View>

      {rows.length > 0 ? (
        <View>
          <Text className="text-xs font-semibold uppercase tracking-wide text-text-muted">What was done</Text>
          <View className="mt-2 gap-2">
            {rows.map((row) => (
              <View key={row.id}>
                <View className="flex-row items-start justify-between gap-3">
                  <Text className="flex-1 text-sm text-text">
                    {row.label}
                    {row.quantity > 1 ? <Text className="text-text-secondary"> × {row.quantity}</Text> : null}
                  </Text>
                  <Text className="text-sm font-semibold text-text">{row.word}</Text>
                </View>
                {row.reason ? <Text className="mt-0.5 text-sm text-text-secondary">{row.reason}</Text> : null}
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {notes ? (
        <View>
          <Text className="text-xs font-semibold uppercase tracking-wide text-text-muted">
            {name ? `Note from ${name}` : "Note from your professional"}
          </Text>
          <Text className="mt-1 text-sm leading-6 text-text">“{notes}”</Text>
        </View>
      ) : null}

      {confirm.isError ? (
        <ErrorState
          inline
          title="We could not record that"
          message={describeError(confirm.error, "mutation").message}
        />
      ) : null}

      <View className="gap-3">
        <Button
          size="xl"
          className="w-full"
          loading={confirm.isPending}
          loadingLabel="Confirming"
          disabled={confirm.isPending}
          onPress={() => confirm.mutate({ bookingId: visit.id, expectedVersion: visit.version })}
        >
          Yes, the work is done
        </Button>
        <Button
          size="xl"
          variant="outline"
          className="w-full"
          disabled={confirm.isPending}
          onPress={() => setReporting(true)}
        >
          Something is not right
        </Button>
      </View>

      {completion ? (
        <Text className="text-sm leading-6 text-text-secondary">
          No answer by {formatBookingTime(completion.responds_by)}, {formatBookingDate(completion.responds_by)}? We
          confirm it for you.
        </Text>
      ) : null}

      <ReportProblemSheet visit={visit} rows={rows} open={reporting} onClose={() => setReporting(false)} />
    </View>
  );
}
