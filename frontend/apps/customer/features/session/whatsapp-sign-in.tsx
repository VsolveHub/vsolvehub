"use client";

import { WhatsAppUpdatesSwitch } from "@vsolve/ui";
import { useSyncExternalStore } from "react";

/**
 * The sign-in screen's WhatsApp switch, shared by every way into sign-in (the login page, the
 * header's dialog, the booking flow's login stage).
 *
 * Kept outside React state for the same reason as the pending referral code: `useOtpFlow` reads it
 * at verify time through `readSignInWhatsAppChoice`, wherever the form happened to be rendered.
 * It starts on; Django applies it only to a person who has never made a WhatsApp choice, so it
 * never undoes an earlier "off" (`identity.services.verify_login_otp`).
 */
let choice = true;
const listeners = new Set<() => void>();

export function readSignInWhatsAppChoice(): boolean {
  return choice;
}

function setChoice(value: boolean): void {
  choice = value;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function SignInWhatsAppSwitch() {
  const checked = useSyncExternalStore(subscribe, readSignInWhatsAppChoice, () => true);
  return (
    <WhatsAppUpdatesSwitch
      checked={checked}
      onCheckedChange={setChoice}
      label="Get booking updates on WhatsApp from V Solve Hub"
      hint="Booking confirmations and visit updates. You can turn this off any time in your account."
    />
  );
}
