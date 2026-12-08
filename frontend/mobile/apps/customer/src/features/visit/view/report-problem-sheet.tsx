// Ported from frontend/apps/customer/features/visit/view/report-problem-dialog.tsx (a Sheet on the phone)
import { describeError } from "@vsolve/query/native";
import { Button, ErrorState, MultiChoiceChips, Sheet, Text, Textarea } from "@vsolve/mobile-ui";
import { useState } from "react";
import { View } from "react-native";

import { DISPUTE_PROBLEMS, clipText, disputeReason, noteRoom, type DisputeProblem } from "../dispute-report";
import { useDisputeCompletion, type Visit } from "../queries";
import type { OutcomeRow } from "./completion-decision";

const PROBLEM_OPTIONS = DISPUTE_PROBLEMS.map((problem) => ({ value: problem, label: problem }));

function isProblem(value: string): value is DisputeProblem {
  return (DISPUTE_PROBLEMS as readonly string[]).includes(value);
}

/**
 * "Something is not right" (S4). Chips instead of an empty box, "Which job?" only when there is
 * more than one, an optional note, and Send off until a chip is picked.
 */
export function ReportProblemSheet({
  visit,
  rows,
  open,
  onClose,
}: {
  visit: Visit;
  rows: readonly OutcomeRow[];
  open: boolean;
  onClose: () => void;
}) {
  const dispute = useDisputeCompletion();
  const [problems, setProblems] = useState<DisputeProblem[]>([]);
  const [jobs, setJobs] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const busy = dispute.isPending;
  const name = visit.partner_display_name?.trim() || null;
  const room = noteRoom(problems);

  const send = () =>
    dispute.mutate(
      {
        bookingId: visit.id,
        expectedVersion: visit.version,
        disputeReason: disputeReason(problems, note),
        ...(jobs.length > 0 ? { disputedOutcomeIds: jobs } : {}),
      },
      { onSuccess: onClose },
    );

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
      dismissable={!busy}
      title="What is not right?"
      description="Tap all that apply."
    >
      <View className="gap-5">
        <MultiChoiceChips
          label="What is not right?"
          name="dispute-problems"
          options={PROBLEM_OPTIONS}
          value={problems}
          onChange={(next) => setProblems(next.filter(isProblem))}
          disabled={busy}
        />

        {rows.length >= 2 ? (
          <View className="gap-2">
            <Text className="text-xs font-semibold uppercase tracking-wide text-text-muted">Which job?</Text>
            <MultiChoiceChips
              label="Which job?"
              name="dispute-jobs"
              options={rows.map((row) => ({ value: row.id, label: row.label }))}
              value={jobs}
              onChange={setJobs}
              disabled={busy}
            />
          </View>
        ) : null}

        <View className="gap-1">
          <Text className="text-sm font-semibold text-text">Anything else? (optional)</Text>
          <Textarea
            accessibilityLabel="Anything else? (optional)"
            rows={3}
            maxLength={room}
            editable={!busy}
            value={note}
            onChangeText={(text) => setNote(clipText(text, room))}
          />
        </View>

        <Text className="text-sm leading-6 text-text-secondary">
          We hold {name ? `${name}'s` : "your professional's"} payment until we sort this out with you.
        </Text>

        {dispute.isError ? (
          <ErrorState
            inline
            title="We could not send that"
            message={describeError(dispute.error, "mutation").message}
          />
        ) : null}

        <Button
          size="xl"
          className="w-full"
          disabled={problems.length === 0 || busy}
          loading={busy}
          loadingLabel="Sending"
          onPress={send}
        >
          Send report
        </Button>
      </View>
    </Sheet>
  );
}
