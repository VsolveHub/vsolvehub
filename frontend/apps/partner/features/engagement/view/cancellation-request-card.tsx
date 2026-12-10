"use client";

import { awaitsPartnerAnswer, describeError } from "@vsolve/query";
import { Button, ConfirmAction, useT } from "@vsolve/ui";
import { useState } from "react";

import { useDecideCancellation, useLiveCancellation } from "../cancellation-queries";

/**
 * "The customer wants to cancel": the only place a professional can answer. Without it the
 * Customer's cancellation waits until it lapses into an Operations case.
 *
 * Renders nothing when there is no cancellation, which is almost always.
 */
export function CancellationRequestCard({ requirementId }: { readonly requirementId: string }) {
  const t = useT();
  const live = useLiveCancellation(requirementId);
  const decide = useDecideCancellation(requirementId);
  const [answer, setAnswer] = useState<"agree" | "disagree" | null>(null);
  const cancellation = live.data;

  if (!cancellation) return null;

  if (cancellation.status === "DISPUTED") {
    return (
      <p
        role="status"
        className="rounded-card border border-warning-line bg-warning-surface p-4 text-sm font-semibold leading-6 text-warning-text"
      >
        {t("work.cancellation.review")}
      </p>
    );
  }

  if (!awaitsPartnerAnswer(cancellation)) return null;

  const open = (next: "agree" | "disagree") => {
    decide.reset();
    setAnswer(next);
  };

  return (
    <section
      aria-label={t("work.cancellation.title")}
      className="flex flex-col gap-3 rounded-card border border-warning-line bg-warning-surface p-4"
    >
      <div>
        <h2 className="text-base font-bold text-text">{t("work.cancellation.title")}</h2>
        <p className="mt-1 text-sm leading-6 text-text-secondary">{t("work.cancellation.body")}</p>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button variant="danger" onClick={() => open("agree")}>
          {t("work.cancellation.agree")}
        </Button>
        <Button variant="outline" onClick={() => open("disagree")}>
          {t("work.cancellation.disagree")}
        </Button>
      </div>
      <ConfirmAction
        open={answer !== null}
        onOpenChange={(next) => {
          if (!next) setAnswer(null);
        }}
        title={t(answer === "disagree" ? "work.cancellation.disagreeTitle" : "work.cancellation.agreeTitle")}
        consequence={t(answer === "disagree" ? "work.cancellation.disagreeBody" : "work.cancellation.agreeBody")}
        confirmLabel={t(answer === "disagree" ? "work.cancellation.disagree" : "work.cancellation.agree")}
        cancelLabel={t("work.cancellation.back")}
        destructive={answer !== "disagree"}
        pending={decide.isPending}
        onConfirm={() =>
          decide.mutate(
            { cancellationId: cancellation.id, confirm: answer === "agree" },
            { onSuccess: () => setAnswer(null) },
          )
        }
      >
        {decide.isError ? (
          <p role="alert" className="text-sm font-semibold text-danger-text">
            {describeError(decide.error, "mutation").message}
          </p>
        ) : null}
      </ConfirmAction>
    </section>
  );
}
