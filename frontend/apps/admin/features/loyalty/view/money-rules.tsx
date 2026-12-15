"use client";

import { friendlyErrorMessage } from "@vsolve/query";
import { Button, Card, ErrorState, Field, Input, Spinner } from "@vsolve/ui";
import { useState } from "react";

import {
  afterWorkingDays,
  rupees,
  signedRupeesToPaise,
  useBurnPolicy,
  useLoyaltySettings,
  useSaveBurnPolicy,
  useSaveLoyaltySettings,
  useSaveTopUpLimits,
  useTopUpLimits,
  wholeNumber,
} from "../queries";
import { FormDialog, RuleRow } from "./panel-parts";

const MAX_WAIT_DAYS = 90;

function ChangeButton({ onClick }: { onClick: () => void }) {
  return (
    <Button size="sm" variant="outline" onClick={onClick}>
      Change
    </Button>
  );
}

function RuleError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <ErrorState
      inline
      severity="warning"
      title="This rule could not be loaded"
      message={friendlyErrorMessage(error)}
      actionLabel="Try again"
      onAction={onRetry}
    />
  );
}

/** Wallets: how much a customer can add in one go. */
export function TopUpLimitsCard() {
  const limits = useTopUpLimits();
  const [open, setOpen] = useState(false);
  return (
    <Card padding="md">
      {limits.isPending ? (
        <Spinner />
      ) : limits.isError ? (
        <RuleError error={limits.error} onRetry={() => void limits.refetch()} />
      ) : (
        <RuleRow title="Top-up limits" action={<ChangeButton onClick={() => setOpen(true)} />}>
          {limits.data
            ? `Customers can add ${rupees(limits.data.min_paise)} to ${rupees(limits.data.max_paise)} at once.`
            : "No limits saved yet."}
        </RuleRow>
      )}
      {open ? (
        <TopUpLimitsForm
          minPaise={limits.data?.min_paise}
          maxPaise={limits.data?.max_paise}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </Card>
  );
}

function TopUpLimitsForm({
  minPaise,
  maxPaise,
  onClose,
}: {
  minPaise: number | undefined;
  maxPaise: number | undefined;
  onClose: () => void;
}) {
  const save = useSaveTopUpLimits();
  const [min, setMin] = useState(minPaise === undefined ? "" : String(minPaise / 100));
  const [max, setMax] = useState(maxPaise === undefined ? "" : String(maxPaise / 100));
  const from = signedRupeesToPaise(min);
  const to = signedRupeesToPaise(max);
  const valid = from !== null && to !== null && from > 0 && from <= to;
  return (
    <FormDialog
      title="Change top-up limits"
      description="The least and most a customer can add to their wallet at once."
      onClose={onClose}
      canSave={valid}
      saving={save.isPending}
      error={save.error}
      onSave={() => {
        if (valid) save.mutate({ min_paise: from, max_paise: to }, { onSuccess: onClose });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Minimum top-up (₹)" showOptional={false}>
          <Input inputMode="decimal" value={min} onChange={(event) => setMin(event.target.value)} />
        </Field>
        <Field label="Maximum top-up (₹)" showOptional={false}>
          <Input inputMode="decimal" value={max} onChange={(event) => setMax(event.target.value)} />
        </Field>
      </div>
    </FormDialog>
  );
}

/** V Coins: what a coin is worth, how much of an order it can pay, and when booking coins unlock. */
export function CoinUseRules() {
  const policy = useBurnPolicy();
  const settings = useLoyaltySettings();
  const [open, setOpen] = useState<"value" | "wait" | null>(null);

  if (policy.isPending || settings.isPending) return <Spinner />;
  if (policy.isError) return <RuleError error={policy.error} onRetry={() => void policy.refetch()} />;
  if (settings.isError) return <RuleError error={settings.error} onRetry={() => void settings.refetch()} />;

  const wait = settings.data.booking_coins_hold_working_days ?? 0;
  return (
    <>
      <div className="divide-y divide-line">
        <RuleRow title="At checkout" action={<ChangeButton onClick={() => setOpen("value")} />}>
          {policy.data
            ? // 100 coins are worth as many rupees as one coin is worth paise.
              `100 coins = ${rupees((policy.data.coin_value_paise ?? 0) * 100)}. Coins can pay up to ${policy.data.max_burn_percent}% of an order.`
            : "Not saved yet."}
        </RuleRow>
        <RuleRow title="Waiting time" action={<ChangeButton onClick={() => setOpen("wait")} />}>
          Booking coins can be used {afterWorkingDays(wait)} the booking is completed.
          {wait > 0 ? " A refund in that time cancels them." : ""}
        </RuleRow>
      </div>
      {open === "value" ? (
        <CoinValueForm
          percent={policy.data?.max_burn_percent}
          coinPaise={policy.data?.coin_value_paise}
          onClose={() => setOpen(null)}
        />
      ) : null}
      {open === "wait" ? <CoinWaitForm days={wait} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

function CoinValueForm({
  percent,
  coinPaise,
  onClose,
}: {
  percent: number | undefined;
  coinPaise: number | undefined;
  onClose: () => void;
}) {
  const save = useSaveBurnPolicy();
  const [share, setShare] = useState(percent === undefined ? "" : String(percent));
  const [value, setValue] = useState(coinPaise === undefined ? "" : String(coinPaise));
  const sharePercent = wholeNumber(share);
  const rupeesPerHundred = wholeNumber(value);
  const valid =
    sharePercent !== null && sharePercent <= 100 && rupeesPerHundred !== null && rupeesPerHundred > 0;
  return (
    <FormDialog
      title="Change how coins are used"
      description="Changes the value of every coin customers already have, starting now."
      onClose={onClose}
      canSave={valid}
      saving={save.isPending}
      error={save.error}
      onSave={() => {
        if (!valid) return;
        save.mutate(
          { max_burn_percent: sharePercent, coin_value_paise: rupeesPerHundred },
          { onSuccess: onClose },
        );
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="100 coins are worth (₹)" showOptional={false}>
          <Input inputMode="numeric" value={value} onChange={(event) => setValue(event.target.value)} />
        </Field>
        <Field label="Most of an order coins can pay (%)" showOptional={false}>
          <Input inputMode="numeric" value={share} onChange={(event) => setShare(event.target.value)} />
        </Field>
      </div>
    </FormDialog>
  );
}

function CoinWaitForm({ days, onClose }: { days: number; onClose: () => void }) {
  const save = useSaveLoyaltySettings();
  const [wait, setWait] = useState(String(days));
  const value = wholeNumber(wait);
  const valid = value !== null && value <= MAX_WAIT_DAYS;
  return (
    <FormDialog
      title="Change the waiting time"
      description="Counted from when the booking is completed, Monday to Friday. Applies to bookings completed after you save."
      onClose={onClose}
      canSave={valid}
      saving={save.isPending}
      error={save.error}
      onSave={() => {
        if (valid) save.mutate({ booking_coins_hold_working_days: value }, { onSuccess: onClose });
      }}
    >
      <Field label="Working days to wait (0 to 90)" description="0 means at once." showOptional={false}>
        <Input inputMode="numeric" value={wait} onChange={(event) => setWait(event.target.value)} />
      </Field>
    </FormDialog>
  );
}

/** Referrals: when a reward is paid, and how many one person can earn in a month. */
export function ReferralPayRule() {
  const settings = useLoyaltySettings();
  const [open, setOpen] = useState(false);
  if (settings.isPending) return <Spinner />;
  if (settings.isError) return <RuleError error={settings.error} onRetry={() => void settings.refetch()} />;

  const wait = settings.data.referral_hold_working_days ?? 0;
  const cap = settings.data.referral_monthly_cap ?? 0;
  return (
    <>
      <RuleRow title="When it pays" action={<ChangeButton onClick={() => setOpen(true)} />}>
        Automatically, {afterWorkingDays(wait)} the friend&apos;s first booking is completed.{" "}
        {cap === 0
          ? "No monthly limit."
          : `One person can earn ${cap} ${cap === 1 ? "reward" : "rewards"} a month; the rest wait for the next month.`}
      </RuleRow>
      {open ? <ReferralPayForm days={wait} cap={cap} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function ReferralPayForm({ days, cap, onClose }: { days: number; cap: number; onClose: () => void }) {
  const save = useSaveLoyaltySettings();
  const [wait, setWait] = useState(String(days));
  const [limit, setLimit] = useState(String(cap));
  const waitDays = wholeNumber(wait);
  const monthly = wholeNumber(limit);
  const valid = waitDays !== null && waitDays <= MAX_WAIT_DAYS && monthly !== null;
  return (
    <FormDialog
      title="Change when referrals pay"
      description="Days are Monday to Friday. A refund while waiting stops the reward. The wait applies to bookings completed after you save."
      onClose={onClose}
      canSave={valid}
      saving={save.isPending}
      error={save.error}
      onSave={() => {
        if (!valid) return;
        save.mutate(
          { referral_hold_working_days: waitDays, referral_monthly_cap: monthly },
          { onSuccess: onClose },
        );
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Working days to wait (0 to 90)" description="0 means at once." showOptional={false}>
          <Input inputMode="numeric" value={wait} onChange={(event) => setWait(event.target.value)} />
        </Field>
        <Field label="Most rewards per person a month" description="0 means no limit." showOptional={false}>
          <Input inputMode="numeric" value={limit} onChange={(event) => setLimit(event.target.value)} />
        </Field>
      </div>
    </FormDialog>
  );
}
