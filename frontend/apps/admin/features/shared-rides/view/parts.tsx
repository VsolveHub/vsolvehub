"use client";

import { friendlyErrorMessage } from "@vsolve/query";
import { Badge, Button, Card, Dialog, ErrorState, Field, Textarea, buttonStyles } from "@vsolve/ui";
import { Phone } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";

import { isStepUpRequired, type StepUpSession } from "@/features/finance/queries";
import { StepUpGate } from "@/features/finance/view/step-up-gate";

/** The shortest reason the server accepts. */
export const NOTE_MIN = 4;

export function StatusBadge({ shown }: { shown: { label: string; tone: "success" | "warning" | "danger" | "info" | "neutral" } }) {
  return <Badge tone={shown.tone}>{shown.label}</Badge>;
}

export function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-1 text-sm">
      <dt className="text-text-secondary">{label}</dt>
      <dd className="min-w-0 break-words text-right font-medium text-text">{children}</dd>
    </div>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className="flex min-w-0 flex-col gap-3 p-4">
      <h2 className="font-semibold text-text">{title}</h2>
      {children}
    </Card>
  );
}

export function CallButton({ name, phone }: { name: string; phone: string }) {
  if (!phone) return null;
  return (
    <a
      href={`tel:${phone}`}
      aria-label={`Call ${name}, ${phone}`}
      className={buttonStyles({ variant: "outline", size: "sm", className: "gap-1.5 whitespace-nowrap" })}
    >
      <Phone aria-hidden className="size-3.5" />
      Call {name.split(" ")[0]}
    </a>
  );
}

/** The top of a detail page: what it is, its status, and what can be done about it. */
export function DetailHead({
  title,
  badges,
  sub,
  actions,
}: {
  title: ReactNode;
  badges: ReactNode;
  sub: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold text-navy-900">{title}</h1>
          {badges}
        </div>
        <p className="mt-1 text-sm text-text-secondary">{sub}</p>
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </header>
  );
}

/** The frame of a detail route, with the way back to its list. */
export function DetailPage({ tab, back, children }: { tab: string; back: string; children: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 py-6">
      <Link
        href={`/operations/rides?tab=${tab}`}
        className="inline-flex min-h-11 items-center self-start text-sm font-semibold text-text-link hover:underline"
      >
        ← {back}
      </Link>
      {children}
    </div>
  );
}

export function LoadProblem({ what, error, onRetry }: { what: string; error: unknown; onRetry: () => unknown }) {
  return (
    <ErrorState
      title={`We couldn't load ${what}`}
      message={friendlyErrorMessage(error)}
      actionLabel="Try again"
      onAction={() => void onRetry()}
    />
  );
}

interface Command {
  isPending: boolean;
  error: Error | null;
  reset: () => void;
}

/** One decision: what it does, why, and the fresh confirmation when the server asks for one. */
export function DecisionDialog({
  title,
  description,
  noteLabel = "Reason",
  noteHint,
  noteMax,
  confirmLabel,
  keepLabel = "Go back",
  danger = false,
  command,
  onConfirm,
  onClose,
  children,
}: {
  title: string;
  description: string;
  noteLabel?: string;
  noteHint?: string;
  /** Leave out when no reason is needed. */
  noteMax?: number;
  confirmLabel: string;
  keepLabel?: string;
  danger?: boolean;
  command: Command;
  onConfirm: (note: string) => void;
  onClose: () => void;
  children?: ReactNode;
}) {
  const [note, setNote] = useState("");
  const [session, setSession] = useState<StepUpSession | null>(null);
  const needsStepUp = isStepUpRequired(command.error);
  const ready = noteMax === undefined || note.trim().length >= NOTE_MIN;
  const problem = command.error && !needsStepUp ? friendlyErrorMessage(command.error) : undefined;

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !command.isPending) onClose();
      }}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="outline" disabled={command.isPending} onClick={onClose}>
            {keepLabel}
          </Button>
          <Button
            variant={danger ? "danger" : "primary"}
            disabled={!ready || needsStepUp}
            loading={command.isPending}
            loadingLabel="Saving"
            onClick={() => onConfirm(note.trim())}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {children}
        {noteMax === undefined ? (
          problem ? (
            <p role="alert" className="rounded-lg bg-danger-surface px-3 py-2 text-sm text-danger-text">
              {problem}
            </p>
          ) : null
        ) : (
          <Field label={noteLabel} required description={noteHint} error={problem}>
            <Textarea value={note} rows={3} maxLength={noteMax} onChange={(event) => setNote(event.target.value)} />
          </Field>
        )}
        {needsStepUp ? (
          <StepUpGate
            session={session}
            reason={`This needs a fresh confirmation. Confirm, then press ${confirmLabel} again.`}
            onSteppedUp={(stepped) => {
              setSession(stepped);
              command.reset();
            }}
          />
        ) : null}
      </div>
    </Dialog>
  );
}
