"use client";

import { useServerCountdown } from "@vsolve/query";
import { Button, Dialog, ErrorState, useT } from "@vsolve/ui";
import { AlertTriangle } from "lucide-react";
import { useEffect, type ReactNode } from "react";

/**
 * The one offer pop-up shell — the ringing "answer this now" dialog every offer a Partner can win
 * uses: the countdown, the "action needed" banner, the details, and a Decline / Accept footer.
 *
 * Home-service offers, enquiry invitations and crew offers (A3) all render through this, so an offer
 * looks and behaves the same whichever kind it is and a fix to the pop-up lands once. The sound is
 * not here: the deck in `live-booking-alert.tsx` owns it, because one alarm covers the whole queue.
 */

/** Every button in the pop-up stops the alarm on the first touch, before the click resolves. */
export function bookingActionProps(onUserAction: () => void) {
  return {
    "data-booking-alert-action": true,
    onPointerDown: () => onUserAction(),
  } as const;
}

export function BookingPopupTimer({
  deadlineIso,
  onExpired,
}: {
  deadlineIso: string;
  onExpired?: () => void;
}) {
  const countdown = useServerCountdown(deadlineIso, 1000);
  const t = useT();

  useEffect(() => {
    if (countdown?.isExpired) onExpired?.();
  }, [countdown?.isExpired, onExpired]);

  if (countdown === null) return null;

  return (
    <div
      className="flex flex-col items-center rounded-card border-2 border-warning-line bg-warning-surface px-4 py-4"
      role="timer"
      aria-live="polite"
    >
      <p className="text-xs font-semibold uppercase tracking-wide text-warning-text">
        {t("notifications.liveBooking.timer.label")}
      </p>
      <p
        className={`mt-1 font-mono text-4xl font-bold tabular-nums ${
          countdown.isExpired ? "text-text-muted" : "text-warning-text"
        }`}
      >
        <span aria-hidden>{countdown.isExpired ? "0:00" : countdown.display}</span>
        <span className="sr-only">{countdown.announce}</span>
      </p>
      <p className="mt-1 text-center text-xs leading-5 text-warning-text/90">
        {countdown.isExpired
          ? t("notifications.liveBooking.timer.expired")
          : t("notifications.liveBooking.timer.running")}
      </p>
    </div>
  );
}

export interface OfferAlertButton {
  readonly label: string;
  readonly onPress: () => void;
  readonly disabled?: boolean;
  readonly loading?: boolean;
  readonly loadingLabel?: string;
}

export interface OfferAlertDialogProps {
  readonly title: string;
  readonly description: string;
  /** Other offers queued behind this one. */
  readonly waitingCount: number;
  /** Only a deadline the server published — no deadline, no timer. */
  readonly deadlineIso: string | null | undefined;
  readonly onExpired?: () => void;
  readonly alert?: { readonly title: string; readonly message: string } | null;
  /** False while a command is in flight, so a tap outside cannot drop an answer on the floor. */
  readonly dismissable: boolean;
  readonly onDismiss: () => void;
  readonly onUserAction: () => void;
  readonly decline: OfferAlertButton;
  readonly accept: OfferAlertButton;
  /** A refusal from the server, drawn under the details. */
  readonly error?: { readonly title: string; readonly message: string } | null;
  /** Dialogs that sit on top of this one (decline reasons, confirmation). */
  readonly overlays?: ReactNode;
  readonly children: ReactNode;
}

export function OfferAlertDialog({
  title,
  description,
  waitingCount,
  deadlineIso,
  onExpired,
  alert,
  dismissable,
  onDismiss,
  onUserAction,
  decline,
  accept,
  error,
  overlays,
  children,
}: OfferAlertDialogProps) {
  const t = useT();

  return (
    <>
      <Dialog
        open
        onOpenChange={(next) => {
          if (!next) onDismiss();
        }}
        title={title}
        description={description}
        dismissable={dismissable}
        footer={
          <>
            <Button
              variant="outline"
              onClick={decline.onPress}
              disabled={decline.disabled}
              {...bookingActionProps(onUserAction)}
            >
              {decline.label}
            </Button>
            <Button
              onClick={accept.onPress}
              loading={accept.loading}
              loadingLabel={accept.loadingLabel}
              disabled={accept.disabled}
              {...bookingActionProps(onUserAction)}
            >
              {accept.label}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {waitingCount > 0 ? (
            <p aria-live="polite" className="text-xs font-semibold text-text-secondary">
              {t("notifications.liveBooking.waitingCount", { count: waitingCount })}
            </p>
          ) : null}

          {deadlineIso ? <BookingPopupTimer deadlineIso={deadlineIso} onExpired={onExpired} /> : null}

          {alert ? (
            <div className="flex items-start gap-3 rounded-card border border-warning-line bg-warning-surface p-4">
              <AlertTriangle className="mt-0.5 size-6 shrink-0 text-warning-text" aria-hidden />
              <div className="min-w-0">
                <p className="font-semibold text-warning-text">{alert.title}</p>
                <p className="mt-1 text-sm leading-6 text-warning-text/90">{alert.message}</p>
              </div>
            </div>
          ) : null}

          {children}

          {error ? <ErrorState inline title={error.title} message={error.message} /> : null}
        </div>
      </Dialog>
      {overlays}
    </>
  );
}
