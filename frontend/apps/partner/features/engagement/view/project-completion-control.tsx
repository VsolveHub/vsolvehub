"use client";

import { codeAttemptsRemaining, isWrongJobCode } from "@vsolve/api-client";
import { Button, Dialog, cn, useT } from "@vsolve/ui";
import { describeError, type Engagement } from "@vsolve/query";
import { CheckCircle2 } from "lucide-react";
import { useState } from "react";

import { CodeInput, wrongCodeMessage } from "@/components/code-input";

import { useCompleteProjectWithCode } from "../queries";

export function ProjectCompletionControl({ engagement }: { readonly engagement: Engagement }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const completion = useCompleteProjectWithCode(engagement.id);
  // From the server (contract 1.124.0), never guessed here.
  const length = engagement.completion_code_length;
  const terminal = ["COMPLETED", "WARRANTY", "CLOSED"].includes(engagement.status);
  const allFunded = engagement.stages.every(
    (stage) => stage.status === "CANCELLED" || stage.funding_state === "FUNDED",
  );

  if (terminal) {
    return (
      <p className="flex items-center gap-2 text-sm font-semibold text-success-text">
        <CheckCircle2 size={18} aria-hidden /> {t("work.projectCompletion.completed")}
      </p>
    );
  }

  if (!allFunded || engagement.status === "DISPUTED" || engagement.status === "CANCELLED") {
    return null;
  }

  const wrongCode = isWrongJobCode(completion.error);
  const message = wrongCode
    ? wrongCodeMessage(t, codeAttemptsRemaining(completion.error))
    : completion.isError
      ? describeError(completion.error, "mutation").message
      : t("work.projectCompletion.codeDescription");

  const submit = (digits: string) => {
    if (digits.length !== length || completion.isPending) return;
    completion.mutate(
      { code: digits },
      {
        onSuccess: () => {
          setOpen(false);
          setCode("");
        },
        // Cleared so the next try is four deliberate taps; see `ArrivalCodeEntry`.
        onError: (error) => {
          if (isWrongJobCode(error)) setCode("");
        },
      },
    );
  };

  return (
    <>
      <Button type="button" size="lg" onClick={() => setOpen(true)} className="w-full sm:w-auto">
        {t("work.projectCompletion.endProject")}
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={t("work.projectCompletion.dialogTitle")}
        description={t("work.projectCompletion.dialogDescription")}
        dismissable={!completion.isPending}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={completion.isPending}>
              {t("work.projectCompletion.notYet")}
            </Button>
            <Button
              onClick={() => submit(code)}
              loading={completion.isPending}
              loadingLabel={t("work.projectCompletion.completing")}
              disabled={code.length !== length}
            >
              {t("work.projectCompletion.completeProject")}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="text-sm font-semibold text-text">{t("work.projectCompletion.codeLabel")}</p>
          <CodeInput
            length={length}
            value={code}
            onChange={(next) => {
              setCode(next);
              if (completion.isError) completion.reset();
            }}
            onComplete={submit}
            invalid={completion.isError}
            disabled={completion.isPending}
            label={t("work.projectCompletion.codeLabel")}
            describedBy="project-completion-code-message"
            autoFocus
          />
          <p
            id="project-completion-code-message"
            role={completion.isError ? "alert" : undefined}
            className={cn(
              "text-center text-sm leading-snug",
              completion.isError ? "font-semibold text-danger-text" : "text-text-secondary",
            )}
          >
            {message}
          </p>
        </div>
      </Dialog>
    </>
  );
}
