"use client";

import {
  CUSTOMER_CANCEL_COPY,
  customerCancellationNotice,
  customerCancellationResult,
  describeError,
  type CancellationSubject,
} from "@vsolve/query";
import { Button, ConfirmAction, useToast } from "@vsolve/ui";
import { useState } from "react";

import { useCancelRequirement, useLiveCancellation } from "../cancellation-queries";

/**
 * "Cancel request" / "Cancel project", or, once one is sent and still open, where it stands.
 *
 * When Django cancels at once, a message says what happened to the money and the page re-reads
 * to show the closed record.
 */
export function CancelSection({
  requirementId,
  subject,
}: {
  readonly requirementId: string;
  readonly subject: CancellationSubject;
}) {
  const live = useLiveCancellation(requirementId);
  const cancel = useCancelRequirement(requirementId);
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const copy = CUSTOMER_CANCEL_COPY[subject];

  if (live.isPending) return null;

  if (live.data) {
    return (
      <p
        role="status"
        className="mt-6 rounded-card border border-warning-line bg-warning-surface p-4 text-sm font-semibold leading-6 text-warning-text"
      >
        {customerCancellationNotice(live.data, subject)}
      </p>
    );
  }

  return (
    <div className="mt-6">
      <Button
        variant="outline"
        className="w-full text-danger-text sm:w-auto"
        onClick={() => {
          cancel.reset();
          setOpen(true);
        }}
      >
        {copy.action}
      </Button>
      <ConfirmAction
        open={open}
        onOpenChange={setOpen}
        title={copy.title}
        consequence={copy.consequence}
        confirmLabel={copy.confirm}
        cancelLabel="Go back"
        destructive
        pending={cancel.isPending}
        onConfirm={() =>
          cancel.mutate(undefined, {
            onSuccess: (done) => {
              setOpen(false);
              // Cancelled at once: the page now shows a closed request, so say what happened to
              // the money in plain words before this section goes away.
              if (done.status === "EXECUTED") toast.notify(customerCancellationResult(done), "success");
            },
          })
        }
      >
        {cancel.isError ? (
          <p role="alert" className="text-sm font-semibold text-danger-text">
            {describeError(cancel.error, "mutation").message}
          </p>
        ) : null}
      </ConfirmAction>
    </div>
  );
}
