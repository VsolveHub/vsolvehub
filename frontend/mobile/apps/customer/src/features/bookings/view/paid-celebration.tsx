// Ported from frontend/apps/customer/features/bookings/view/paid-celebration.tsx
import { useSetWhatsAppUpdates, useWhatsAppUpdates } from "@vsolve/mobile-core";
import { describeError } from "@vsolve/query/native";
import { Button, COLOR_TOKENS, Dialog, Text, WhatsAppUpdatesSwitch } from "@vsolve/mobile-ui";
import LottieView from "lottie-react-native";
import { CheckCircle2 } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, View } from "react-native";

import { Money } from "@/features/payment/view/money";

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

async function reduceMotionEnabled(): Promise<boolean> {
  try {
    return await AccessibilityInfo.isReduceMotionEnabled();
  } catch {
    return false;
  }
}

/**
 * "Booking confirmed" (S8): once, on the booking screen, right after this app paid for it.
 * When is `shouldCelebratePaid`; the flag is set as it opens, so it never shows again.
 */
export function PaidCelebration({
  group,
  onShowingChange,
}: {
  group: BookingGroup;
  /** Lets the screen hold its own dialogs back while this one shows: one dialog at a time. */
  onShowingChange?: (showing: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  // The "shown" read is async; this keeps a group re-read from starting a second check meanwhile.
  const checking = useRef(false);
  // ...and a re-read that lands during the check (PAYMENT_PENDING → BOOKED on return from the
  // payment page) is judged from here once the read is back, never dropped: a booked group is
  // not polled again, so nothing else would re-run the check.
  const latestGroup = useRef(group);
  useEffect(() => {
    latestGroup.current = group;
  });

  useEffect(() => {
    if (open || checking.current || !readPayStarted(group.id)) return;
    checking.current = true;
    void (async () => {
      const celebrated = await readPaidCelebrated(group.id);
      const current = latestGroup.current;
      if (shouldCelebratePaid({ group: current, payStarted: readPayStarted(current.id), celebrated })) {
        void markPaidCelebrated(group.id);
        setReducedMotion(await reduceMotionEnabled());
        setOpen(true);
        AccessibilityInfo.announceForAccessibility("Booking confirmed");
      }
      checking.current = false;
    })();
  }, [group, open]);

  useEffect(() => {
    onShowingChange?.(open);
  }, [open, onShowingChange]);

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
      <View className="items-center gap-4">
        <View className="size-24" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {reducedMotion ? (
            <View testID="paid-tick-static">
              <CheckCircle2 size={96} strokeWidth={1.5} color={COLOR_TOKENS.successText} />
            </View>
          ) : (
            <LottieView source={paidCheckAnimation} autoPlay loop={false} style={{ width: 96, height: 96 }} />
          )}
        </View>

        {/* Not "paid ₹X": coins or wallet may have covered part of it. */}
        <Text className="text-base font-semibold text-text">
          Total <Money value={total} className="text-base font-semibold text-text" />
        </Text>

        {first !== undefined ? (
          <View className="w-full rounded-control bg-surface-sunken p-4">
            <Text className="text-sm font-semibold text-text">
              {visits > 1 ? `${visits} visits booked` : bookingTitle(group)}
            </Text>
            <Text className="mt-1 text-sm text-text-secondary">
              {visits > 1
                ? `First visit ${formatBookingDate(first.starts_at)}`
                : `${formatBookingDate(first.starts_at)} · ${arrivalWindow(first)}`}
            </Text>
            {name !== null ? <Text className="mt-1 text-sm text-text-secondary">With {name}</Text> : null}
          </View>
        ) : null}

        <Text className="text-center text-sm text-text-secondary">
          Your start code shows here when {name ?? "your professional"} arrives.
        </Text>

        <WhatsAppRow />

        <Button size="xl" className="w-full" onPress={() => setOpen(false)}>
          View my booking
        </Button>
      </View>
    </Dialog>
  );
}

/** The WhatsApp switch, only for a customer who has not turned it on. */
function WhatsAppRow() {
  const saved = useWhatsAppUpdates();
  const save = useSetWhatsAppUpdates();
  const optedIn = saved.data === true;

  if (saved.isPending || saved.isError) return null;
  // Already on before the popup opened: nothing to ask. Turned on here: keep the switch so it can be undone.
  if (optedIn && !save.isSuccess) return null;

  return (
    <View className="w-full gap-1">
      <WhatsAppUpdatesSwitch
        value={optedIn}
        onValueChange={(enabled) => save.mutate({ enabled, source: "booking_page" })}
        disabled={save.isPending}
        label="Also on WhatsApp from V Solve Hub"
        hint="With a link to track your booking."
      />
      {save.isError ? (
        <Text className="text-xs text-danger-text">{describeError(save.error, "mutation").message}</Text>
      ) : null}
    </View>
  );
}
