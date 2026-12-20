"use client";

import { friendlyErrorMessage } from "@vsolve/query";
import { Button, Card, Dialog, ErrorState } from "@vsolve/ui";
import type { ReactNode } from "react";

/** The pieces the Wallets, V Coins and Referrals tabs share, so the three read the same way. */

export interface SummaryTile {
  label: string;
  value: string;
  note: string;
}

export function SummaryTiles({
  tiles,
  error,
  onRetry,
}: {
  /** Undefined while loading. */
  tiles: SummaryTile[] | undefined;
  error: unknown;
  onRetry: () => void;
}) {
  if (error) {
    return (
      <ErrorState
        severity="warning"
        title="The totals could not be loaded"
        message={friendlyErrorMessage(error)}
        actionLabel="Try again"
        onAction={onRetry}
      />
    );
  }
  return (
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-3">
      {(tiles ?? []).map((tile) => (
        <Card key={tile.label} padding="md">
          <dt className="text-sm text-text-secondary">{tile.label}</dt>
          <dd className="mt-1 text-2xl font-bold tracking-tight tabular-nums text-navy-900">{tile.value}</dd>
          <dd className="mt-0.5 text-xs text-text-secondary">{tile.note}</dd>
        </Card>
      ))}
    </dl>
  );
}

/** One rule in plain words, with the button that changes it. */
export function RuleRow({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0 flex-1 basis-64">
        <h3 className="text-sm font-semibold text-navy-900">{title}</h3>
        <div className="mt-0.5 text-sm text-text-secondary">{children}</div>
      </div>
      {action}
    </div>
  );
}

/** A form in a dialog: Cancel, Save, and why a save was refused. */
export function FormDialog({
  title,
  description,
  onClose,
  onSave,
  saveLabel = "Save",
  saving,
  canSave,
  error,
  errorMessage,
  wide = false,
  children,
}: {
  title: string;
  description?: string;
  onClose: () => void;
  onSave: () => void;
  saveLabel?: string;
  saving: boolean;
  canSave: boolean;
  error: unknown;
  /** What usually causes a refusal here. Without it, the server's own message is shown. */
  errorMessage?: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !saving) onClose();
      }}
      title={title}
      description={description}
      className={wide ? "sm:max-w-2xl" : undefined}
      footer={
        <>
          <Button variant="outline" disabled={saving} onClick={onClose}>
            Cancel
          </Button>
          <Button loading={saving} loadingLabel="Saving" disabled={!canSave} onClick={onSave}>
            {saveLabel}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 pb-3">
        {children}
        {error ? (
          <ErrorState
            inline
            severity="warning"
            title="Not saved"
            message={errorMessage ?? friendlyErrorMessage(error)}
          />
        ) : null}
      </div>
    </Dialog>
  );
}
