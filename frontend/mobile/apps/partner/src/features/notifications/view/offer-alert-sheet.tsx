import { useServerCountdown } from "@vsolve/query/native";
import { Button, ErrorState, Sheet, Text, useT } from "@vsolve/mobile-ui";
import { useEffect, type ReactNode } from "react";
import { View } from "react-native";

/**
 * The one offer pop-up shell — the ringing "answer this now" sheet every offer a Partner can win
 * uses: the countdown card, the "action needed" banner, the details and a Decline / Accept footer.
 *
 * Home-service offers and crew offers (A3) render through this, so an offer looks and behaves the
 * same whichever kind it is, and a fix to the pop-up lands once — it is the app's twin of the
 * website's `OfferAlertDialog`. The sound is not here: each caller owns its ringtone, because
 * which builds ring (and which are already ringing natively) differs by offer kind.
 */

export interface OfferAlertButton {
  readonly label: string;
  readonly onPress: () => void;
  readonly disabled?: boolean;
  readonly loading?: boolean;
  readonly loadingLabel?: string;
}

export function OfferAlertSheet({
  title,
  description,
  deadlineIso,
  onExpired,
  alert,
  dismissable,
  onDismiss,
  decline,
  accept,
  error,
  overlays,
  children,
}: {
  readonly title: string;
  readonly description?: string;
  /** Only a deadline the server published — no deadline, no timer. */
  readonly deadlineIso: string | null | undefined;
  readonly onExpired?: () => void;
  readonly alert?: { readonly title: string; readonly message: string } | null;
  /** False while a command is in flight, so a tap outside cannot drop an answer on the floor. */
  readonly dismissable: boolean;
  readonly onDismiss: () => void;
  readonly decline: OfferAlertButton;
  readonly accept: OfferAlertButton;
  readonly error?: { readonly title: string; readonly message: string } | null;
  /** Sheets that sit on top of this one (decline reasons, confirmation). */
  readonly overlays?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <>
      <Sheet
        open
        onOpenChange={(next) => (next ? undefined : onDismiss())}
        title={title}
        description={description}
        dismissable={dismissable}
        footer={
          <View className="gap-2">
            <Button
              size="xl"
              loading={accept.loading}
              loadingLabel={accept.loadingLabel}
              disabled={accept.disabled}
              onPress={accept.onPress}
            >
              {accept.label}
            </Button>
            <Button variant="outline" disabled={decline.disabled} onPress={decline.onPress}>
              {decline.label}
            </Button>
          </View>
        }
      >
        <View className="gap-3">
          {deadlineIso ? <OfferTimer deadlineIso={deadlineIso} onExpired={onExpired} /> : null}
          {alert ? (
            <View className="rounded-card border border-warning-line bg-warning-surface p-4">
              <Text className="font-semibold text-warning-text">{alert.title}</Text>
              <Text className="mt-1 text-sm leading-6 text-warning-text">{alert.message}</Text>
            </View>
          ) : null}
          {children}
          {error ? <ErrorState inline title={error.title} message={error.message} /> : null}
        </View>
      </Sheet>
      {overlays}
    </>
  );
}

function OfferTimer({ deadlineIso, onExpired }: { readonly deadlineIso: string; readonly onExpired?: () => void }) {
  const t = useT();
  const countdown = useServerCountdown(deadlineIso, 1000);

  useEffect(() => {
    if (countdown?.isExpired) onExpired?.();
  }, [countdown?.isExpired, onExpired]);

  if (countdown === null) return null;
  const urgent = !countdown.isExpired && countdown.remainingMs <= 30_000;

  return (
    <View
      accessibilityRole="timer"
      accessibilityLiveRegion="polite"
      accessibilityLabel={countdown.announce}
      className="items-center rounded-card border-2 border-warning-line bg-warning-surface px-4 py-3"
    >
      <Text className="text-xs font-semibold uppercase tracking-wide text-warning-text">
        {t("notifications.liveBooking.timer.label")}
      </Text>
      <Text
        className={`mt-1 text-4xl font-bold ${
          countdown.isExpired ? "text-text-muted" : urgent ? "text-danger-text" : "text-warning-text"
        }`}
      >
        {countdown.isExpired ? "0:00" : countdown.display}
      </Text>
      <Text className="mt-1 text-center text-xs leading-5 text-warning-text">
        {countdown.isExpired
          ? t("notifications.liveBooking.timer.expired")
          : t("notifications.liveBooking.timer.running")}
      </Text>
    </View>
  );
}
