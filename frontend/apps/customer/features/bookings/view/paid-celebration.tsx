"use client";

import { describeError } from "@vsolve/query";
import { Button, Dialog, WhatsAppUpdatesSwitch } from "@vsolve/ui";
import { CheckCircle2 } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";

import { useCommunicationPreferences, useSetCommunicationPreference } from "@/features/account/queries";
import {
  WHATSAPP_UPDATES_ENABLED,
  WHATSAPP_UPDATES_PURPOSE,
  isWhatsAppOptedIn,
} from "@/features/account/view/whatsapp-updates-prompt";
import { Money } from "@/features/checkout/view/money";

import { bookingTitle } from "../model/booking-phase";
import {
  markPaidCelebrated,
  readPaidCelebrated,
  readPayStarted,
  shouldCelebratePaid,
} from "../model/celebrations";
import type { BookingGroup } from "../queries";
import { arrivalWindow, formatBookingDate } from "./booking-format";
import paidCheckAnimation from "./paid-check-lottie.json";

/** The tick, client-only and skipped where a canvas is not available (tests, old browsers). Same as booking-hero.tsx. */
const LottiePlayer = dynamic(
  () => {
    if (typeof window === "undefined") return Promise.resolve(() => null);
    try {
      const canvas = document.createElement("canvas");
      if (!canvas?.getContext?.("2d")) return Promise.resolve(() => null);
    } catch {
      return Promise.resolve(() => null);
    }
    return import("lottie-react").then((mod) => mod.Lottie);
  },
  { ssr: false, loading: () => null },
);

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/**
 * "Booking confirmed" (S8): once, on the booking page, right after this device paid for it.
 * When is `shouldCelebratePaid`; the flag is set as it opens, so a reload never shows it again.
 */
export function PaidCelebration({ group }: { group: BookingGroup }) {
  const [open, setOpen] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) return;
    const show = shouldCelebratePaid({
      group,
      payStarted: readPayStarted(group.id),
      celebrated: readPaidCelebrated(group.id),
    });
    if (!show) return;
    markPaidCelebrated(group.id);
    setReducedMotion(prefersReducedMotion());
    setOpen(true);
  }, [group, open]);

  // Focus the title, so a screen reader starts at "Booking confirmed". Runs after the dialog's own
  // effect has opened it (a child's effects run first).
  useEffect(() => {
    if (!open) return;
    const title = bodyRef.current?.closest("dialog")?.querySelector("h2");
    if (title instanceof HTMLElement) {
      title.tabIndex = -1;
      title.focus();
    }
  }, [open]);

  if (!open) return null;

  const first = group.units[0];
  const visits = group.units.length;
  const total = {
    amount_paise: group.units.reduce((sum, unit) => sum + unit.total.amount_paise, 0),
    currency: first?.total.currency ?? "INR",
  };
  const name = visits === 1 ? first?.professional?.display_name?.trim() || null : null;

  return (
    <Dialog open={open} onOpenChange={setOpen} title="Booking confirmed">
      <div ref={bodyRef} className="flex flex-col items-center gap-4 pb-3 text-center">
        <div className="size-24" aria-hidden>
          {reducedMotion ? (
            <CheckCircle2 data-testid="paid-tick-static" className="size-full text-success-text" strokeWidth={1.5} />
          ) : (
            <LottiePlayer src={paidCheckAnimation} loop={false} autoplay className="size-full" />
          )}
        </div>

        {/* Not "paid ₹X": coins or wallet may have covered part of it. */}
        <p className="text-base font-semibold text-text">
          Total <Money value={total} />
        </p>

        {first !== undefined ? (
          <div className="w-full rounded-control bg-surface-sunken p-4 text-left text-sm">
            <p className="font-semibold text-text">{visits > 1 ? `${visits} visits booked` : bookingTitle(group)}</p>
            <p className="mt-1 text-text-secondary">
              {visits > 1
                ? `First visit ${formatBookingDate(first.starts_at)}`
                : `${formatBookingDate(first.starts_at)} · ${arrivalWindow(first)}`}
            </p>
            {name !== null ? <p className="mt-1 text-text-secondary">With {name}</p> : null}
          </div>
        ) : null}

        <p className="text-sm text-text-secondary">
          Your start code shows here when {name ?? "your professional"} arrives.
        </p>

        {WHATSAPP_UPDATES_ENABLED ? <WhatsAppRow /> : null}

        <Button size="lg" className="w-full" onClick={() => setOpen(false)}>
          View my booking
        </Button>
      </div>
    </Dialog>
  );
}

/** The WhatsApp switch, only for a customer who has not turned it on (as WhatsAppUpdatesPrompt). */
function WhatsAppRow() {
  const preferences = useCommunicationPreferences();
  const save = useSetCommunicationPreference();
  const optedIn = isWhatsAppOptedIn(preferences.data);

  if (preferences.isPending || preferences.isError) return null;
  // Already on before the popup opened: nothing to ask. Turned on here: keep the switch so it can be undone.
  if (optedIn && !save.isSuccess) return null;

  return (
    <div className="w-full text-left">
      <WhatsAppUpdatesSwitch
        checked={optedIn}
        onCheckedChange={(isEnabled) =>
          save.mutate({
            channel: "WHATSAPP",
            purpose: WHATSAPP_UPDATES_PURPOSE,
            isEnabled,
            consentSource: "booking_page",
          })
        }
        disabled={save.isPending}
        label="Also on WhatsApp from V Solve Hub"
        hint="With a link to track your booking."
      />
      {save.isError ? (
        <p role="alert" className="mt-1 text-xs text-danger-text">
          {describeError(save.error, "mutation").message}
        </p>
      ) : null}
    </div>
  );
}
