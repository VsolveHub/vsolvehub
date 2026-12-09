"use client";

import { Button, Card, ErrorState, Field, Input, Spinner } from "@vsolve/ui";
import { useEffect, useState } from "react";

import { useLoyaltySettings, useSaveLoyaltySettings, wholeNumber } from "../queries";

/** The two waiting periods (booking coins, referral rewards) and the referral cap. */
export function RewardRulesCard() {
  const settings = useLoyaltySettings();
  const save = useSaveLoyaltySettings();
  const [bookingHold, setBookingHold] = useState("");
  const [referralHold, setReferralHold] = useState("");
  const [monthlyCap, setMonthlyCap] = useState("");

  useEffect(() => {
    if (!settings.data) return;
    setBookingHold(String(settings.data.booking_coins_hold_working_days ?? 0));
    setReferralHold(String(settings.data.referral_hold_working_days ?? 3));
    setMonthlyCap(String(settings.data.referral_monthly_cap ?? 0));
  }, [settings.data]);

  const booking = wholeNumber(bookingHold);
  const referral = wholeNumber(referralHold);
  const cap = wholeNumber(monthlyCap);
  const valid =
    booking != null && booking <= 90 && referral != null && referral <= 90 && cap != null;

  return (
    <Card padding="md">
      <h2 className="text-base font-semibold text-navy-900">Reward waiting periods and referral limit</h2>
      <p className="mt-2 max-w-4xl text-sm leading-relaxed text-text-secondary">
        Counted in working days, Monday to Friday, from when the booking is completed. A refund
        inside the waiting period cancels the reward. 0 means at once.
      </p>
      {settings.isPending ? (
        <Spinner />
      ) : settings.isError ? (
        <ErrorState inline severity="warning" title="Settings could not be loaded" message="Try again." />
      ) : (
        <div className="mt-5 border-t border-line pt-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[repeat(3,minmax(0,1fr))_auto] sm:items-end">
            <Field label="Booking coins usable after (working days, 0–90)" showOptional={false}>
              <Input value={bookingHold} onChange={(e) => setBookingHold(e.target.value)} />
            </Field>
            <Field label="Referral rewards paid after (working days, 0–90)" showOptional={false}>
              <Input value={referralHold} onChange={(e) => setReferralHold(e.target.value)} />
            </Field>
            <Field label="Max referral rewards per person per month" showOptional={false}>
              <Input value={monthlyCap} onChange={(e) => setMonthlyCap(e.target.value)} />
            </Field>
            <Button
              className="w-full whitespace-nowrap sm:w-auto"
              loading={save.isPending}
              disabled={!valid}
              onClick={() =>
                save.mutate({
                  booking_coins_hold_working_days: booking ?? 0,
                  referral_hold_working_days: referral ?? 3,
                  referral_monthly_cap: cap ?? 0,
                })
              }
            >
              Save
            </Button>
          </div>
          <p className="mt-2 text-xs text-text-secondary">
            Monthly limit 0 = no limit; extra rewards wait for next month. Changes apply to bookings
            completed after saving.
          </p>
        </div>
      )}
    </Card>
  );
}
