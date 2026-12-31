"use client";

import { friendlyErrorMessage } from "@vsolve/query";
import { Button, Card, ErrorState, Field, Input, Spinner } from "@vsolve/ui";
import { useState } from "react";

import { isStepUpRequired, type StepUpSession } from "@/features/finance/queries";
import { StepUpGate } from "@/features/finance/view/step-up-gate";

import { RULE_FIELDS, RULE_GROUPS, changesOf, fieldProblem, valuesOf, type RuleValues } from "../model";
import { useSaveRules, useSharedRules, type SharedRules as Rules } from "../queries";

const WHEN = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

function RulesForm({ current }: { current: Rules | null }) {
  const save = useSaveRules();
  const [values, setValues] = useState<RuleValues>(() => valuesOf(current));
  const [session, setSession] = useState<StepUpSession | null>(null);
  const needsStepUp = isStepUpRequired(save.error);
  const invalid = RULE_FIELDS.some((field) => fieldProblem(field, values[field.name]));
  const changes = invalid ? null : changesOf(values, current);

  return (
    <div className="flex flex-col gap-4">
      {current === null ? (
        <p className="rounded-lg bg-warning-surface px-3 py-2 text-sm text-warning-text">
          Shared trips stay closed until these rules are saved once. The numbers below are a starting point: check
          each one before you save.
        </p>
      ) : (
        <p className="text-sm text-text-secondary">
          Version {current.version}. New bookings use a change at once; bookings already made keep their rules.
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-3">
        {RULE_GROUPS.map((group) => (
          <Card key={group.title} className="flex flex-col gap-3 p-4">
            <h2 className="font-semibold text-text">{group.title}</h2>
            {group.fields.map((field) => (
              <Field key={field.name} label={field.label} required error={fieldProblem(field, values[field.name])}>
                <Input
                  inputMode="decimal"
                  value={values[field.name]}
                  onChange={(e) => {
                    save.reset();
                    setValues({ ...values, [field.name]: e.target.value });
                  }}
                />
              </Field>
            ))}
          </Card>
        ))}
      </div>
      {needsStepUp ? (
        <StepUpGate
          session={session}
          reason="Saving the rules needs a fresh confirmation. Confirm, then press Save again."
          onSteppedUp={(stepped) => {
            setSession(stepped);
            save.reset();
          }}
        />
      ) : save.error ? (
        <p role="alert" className="rounded-lg bg-danger-surface px-3 py-2 text-sm text-danger-text">
          {friendlyErrorMessage(save.error)}
        </p>
      ) : null}
      {save.isSuccess ? <p role="status" className="text-sm font-semibold text-success-text">Rules saved.</p> : null}
      <div>
        <Button
          disabled={changes === null}
          loading={save.isPending}
          loadingLabel="Saving"
          onClick={() => changes && save.mutate(changes)}
        >
          {current ? "Save changes" : "Save the first rules"}
        </Button>
      </div>
    </div>
  );
}

/** Operations › Rides › Shared rules: what shared trips charge and how long they wait. */
export function SharedRules() {
  const rules = useSharedRules();
  if (rules.isPending) return <Spinner />;
  if (rules.isError) {
    return (
      <ErrorState
        title="We couldn't load the shared trip rules"
        message={friendlyErrorMessage(rules.error)}
        actionLabel="Try again"
        onAction={() => void rules.refetch()}
      />
    );
  }
  const { current, history } = rules.data;
  return (
    <div className="flex flex-col gap-4">
      {/* Keyed by version, so a save shows what the server now holds. */}
      <RulesForm key={current?.version ?? 0} current={current} />
      {history.length ? (
        <Card className="p-4">
          <h2 className="mb-2 font-semibold text-text">Changes</h2>
          <ol className="flex flex-col gap-2 text-sm">
            {history.map((row) => (
              <li key={row.version} className="flex flex-wrap gap-x-3">
                <span className="w-44 shrink-0 text-text-secondary">{WHEN.format(new Date(row.created_at))}</span>
                <span className="font-medium text-text">{row.note}</span>
                <span className="text-text-secondary">by {row.created_by_name}</span>
              </li>
            ))}
          </ol>
        </Card>
      ) : null}
    </div>
  );
}
