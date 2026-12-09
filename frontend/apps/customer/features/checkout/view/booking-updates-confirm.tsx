"use client";

import { describeError } from "@vsolve/query";
import { Button, WhatsAppUpdatesSwitch } from "@vsolve/ui";
import { useState } from "react";

import {
  useCommunicationPreferences,
  useSetCommunicationPreference,
} from "@/features/account/queries";

const WHATSAPP_PURPOSE = "whatsapp-updates";

/**
 * Where this booking's updates go, confirmed before the booking is.
 *
 * Owner decision, 30 November 2026: checkout shows the saved number and WhatsApp choice, and the
 * customer goes ahead only after pressing OK. SMS always goes to the number (service messages need
 * no opt-in); WhatsApp goes too when the switch is on. It starts at their saved choice, or on when
 * they never made one, and either answer lets them continue: consent is never the price of a
 * booking. OK saves the choice with a receipt that says it was given at checkout.
 */
export function BookingUpdatesConfirm({
  phone,
  confirmed,
  onConfirmed,
  onChange,
}: {
  phone: string;
  confirmed: boolean;
  onConfirmed: () => void;
  onChange: () => void;
}) {
  const preferences = useCommunicationPreferences();
  const save = useSetCommunicationPreference();
  const [choice, setChoice] = useState<boolean | null>(null);
  const saved = preferences.data?.find(
    (item) => item.channel === "WHATSAPP" && item.purpose === WHATSAPP_PURPOSE,
  );
  const whatsApp = choice ?? (saved ? saved.is_enabled !== false : true);

  if (confirmed) {
    return (
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 text-sm text-text-secondary">
          Updates go to{" "}
          <span data-numeric className="font-semibold text-text">
            {phone}
          </span>{" "}
          by SMS{whatsApp ? " and WhatsApp" : ""}.
        </p>
        <button
          type="button"
          onClick={onChange}
          className="shrink-0 text-sm font-semibold text-action-strong hover:underline"
        >
          Change
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-text-secondary">
        SMS updates go to{" "}
        <span data-numeric className="font-semibold text-text">
          {phone}
        </span>.
      </p>
      <WhatsAppUpdatesSwitch
        checked={whatsApp}
        onCheckedChange={setChoice}
        disabled={preferences.isPending || save.isPending}
        label="V Solve Hub on WhatsApp"
        variant="inline"
      />
      <Button
        variant="outline"
        className="w-full"
        loading={save.isPending}
        loadingLabel="Saving"
        disabled={preferences.isPending}
        onClick={() =>
          save.mutate(
            {
              channel: "WHATSAPP",
              purpose: WHATSAPP_PURPOSE,
              isEnabled: whatsApp,
              consentSource: "checkout",
            },
            { onSuccess: onConfirmed },
          )
        }
      >
        Confirm
      </Button>
      {save.isError ? (
        <p role="alert" className="text-xs text-danger-text">
          {describeError(save.error, "mutation").message}
        </p>
      ) : null}
    </div>
  );
}
