"use client";

import { Badge, Button, Card, Disclosure, ErrorState, Field, Input, Select, Spinner } from "@vsolve/ui";
import { useState } from "react";

import { bandsToTiers, bandsValid, describeBands, EMPTY_BAND, type BandRow } from "../earn-bands";
import {
  coinCount,
  useCoinGrantRules,
  useCreateCoinGrantRule,
  useSetCoinGrantRuleActive,
  wholeNumber,
  type CoinGrantRule,
  type CoinGrantRuleRequest,
} from "../queries";
import { FormDialog, RuleRow } from "./panel-parts";

type Trigger = NonNullable<CoinGrantRule["grant_trigger"]>;
type Audience = NonNullable<CoinGrantRule["customer_eligibility"]>;

// Referral rewards come from the referral program, and manual grants from Customer lookup,
// so only the two triggers that actually fire are offered here.
const TRIGGER_LABEL: Partial<Record<Trigger, string>> = {
  SIGNUP: "Customer signs up",
  BOOKING_COMPLETED: "Home-service visit completed",
};
const AUDIENCE_LABEL: Record<Audience, string> = {
  ALL_CUSTOMERS: "All customers",
  NEW_CUSTOMER: "New customers (no completed booking yet)",
  EXISTING_CUSTOMER: "Existing customers (1+ completed booking)",
  REACTIVATED_CUSTOMER: "Inactive customers coming back",
};

function describeRule(rule: CoinGrantRule): string {
  if (rule.earn_mode === "FLAT") return coinCount(rule.coins_amount ?? 0);
  const tiers = rule.tiers ?? [];
  if (rule.earn_mode === "TIERED_ORDER_VALUE") return describeBands(tiers);
  // Booking-number rules are no longer offered; older ones still show what they gave.
  return tiers
    .map(
      (t) =>
        `#${t.min_booking_sequence ?? 1}${t.max_booking_sequence != null && t.max_booking_sequence !== t.min_booking_sequence ? `–${t.max_booking_sequence}` : t.max_booking_sequence == null ? "+" : ""}: ${t.coins_amount}`,
    )
    .join(" · ");
}

/** Still giving coins: switched on, and not past its end date. */
export function isEarning(rule: Pick<CoinGrantRule, "is_active" | "expires_at">, now = Date.now()): boolean {
  return Boolean(rule.is_active) && (!rule.expires_at || new Date(rule.expires_at).getTime() > now);
}

/** Shown above the coins list: with no booking rule on, finished bookings quietly earn nothing. */
export function NoBookingRuleWarning() {
  const rules = useCoinGrantRules();
  if (!rules.data || rules.data.some((rule) => rule.grant_trigger === "BOOKING_COMPLETED" && isEarning(rule))) {
    return null;
  }
  return (
    <ErrorState
      inline
      severity="warning"
      title="Bookings give no coins right now"
      message="No booking rule is on. Add one under “How customers earn coins” if finished bookings should earn coins."
    />
  );
}

/** How customers earn: the rules giving coins now, the old ones folded away, and a new-rule form. */
export function EarnRulesPanel() {
  const rules = useCoinGrantRules();
  const toggle = useSetCoinGrantRuleActive();
  const [creating, setCreating] = useState(false);

  if (rules.isPending) return <Spinner />;
  if (rules.isError) {
    return (
      <ErrorState
        severity="warning"
        title="Earn rules could not be loaded"
        message="Try again in a moment."
        actionLabel="Try again"
        onAction={() => void rules.refetch()}
      />
    );
  }

  const earning = rules.data.filter((rule) => isEarning(rule));
  const off = rules.data.filter((rule) => !isEarning(rule));
  // Saving a booking rule switches off the one that is on: one booking rule at a time.
  const bookingRules = earning.filter((rule) => rule.grant_trigger === "BOOKING_COMPLETED");

  const row = (rule: CoinGrantRule) => {
    const ended = Boolean(rule.is_active) && !isEarning(rule);
    return (
      <RuleRow
        key={rule.id}
        title={rule.name}
        action={
          ended ? (
            <Badge tone="neutral">Ended</Badge>
          ) : (
            <Button
              size="sm"
              variant="outline"
              aria-label={`Switch ${rule.is_active ? "off" : "on"} ${rule.name}`}
              loading={toggle.isPending && toggle.variables?.id === rule.id}
              onClick={() => toggle.mutate({ id: rule.id, isActive: !rule.is_active })}
            >
              {rule.is_active ? "Switch off" : "Switch on"}
            </Button>
          )
        }
      >
        <p>
          {TRIGGER_LABEL[rule.grant_trigger ?? "SIGNUP"] ?? rule.grant_trigger}: {describeRule(rule)}
        </p>
        <p className="text-xs">
          {AUDIENCE_LABEL[rule.customer_eligibility ?? "ALL_CUSTOMERS"]}
          {rule.completions_required
            ? ` · usable after ${rule.completions_required} completed ${rule.completions_required === 1 ? "booking" : "bookings"}`
            : ""}
          {rule.expires_at
            ? ` · ${ended ? "ended" : "runs until"} ${new Date(rule.expires_at).toLocaleDateString("en-IN")}`
            : ""}
        </p>
      </RuleRow>
    );
  };

  return (
    <Card padding="md">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-navy-900">How customers earn coins</h2>
        <Button size="sm" onClick={() => setCreating(true)}>
          New rule
        </Button>
      </div>
      {earning.length === 0 ? <p className="text-sm text-text-secondary">No rule is on.</p> : null}
      <div className="divide-y divide-line">{earning.map(row)}</div>
      {off.length > 0 ? (
        <Disclosure summary={`Rules that are off (${off.length})`} className="mt-3">
          <div className="divide-y divide-line">{off.map(row)}</div>
        </Disclosure>
      ) : null}
      {toggle.isError ? (
        <ErrorState
          inline
          className="mt-3"
          severity="warning"
          title="Rule not changed"
          message="An old flat or booking-number booking rule can't be switched back on. Booking coins are given by bill size: create a new rule instead."
        />
      ) : null}
      {creating ? <NewRuleForm replaces={bookingRules} onClose={() => setCreating(false)} /> : null}
    </Card>
  );
}

function NewRuleForm({ replaces, onClose }: { replaces: CoinGrantRule[]; onClose: () => void }) {
  const create = useCreateCoinGrantRule();
  const [name, setName] = useState("");
  const [trigger, setTrigger] = useState<Trigger>("BOOKING_COMPLETED");
  const [audience, setAudience] = useState<Audience>("ALL_CUSTOMERS");
  const [inactiveDays, setInactiveDays] = useState("90");
  const [coins, setCoins] = useState("");
  const [unlockAfter, setUnlockAfter] = useState("0");
  const [expiresOn, setExpiresOn] = useState("");
  const [bands, setBands] = useState<BandRow[]>([EMPTY_BAND]);

  // Booking coins: by bill size only, a random amount within each band's range. Sign-up coins
  // have no bill, so they stay one fixed amount.
  const byBill = trigger === "BOOKING_COMPLETED";
  const amountsValid = byBill ? bandsValid(bands) : (wholeNumber(coins) ?? 0) > 0;
  const canSave =
    name.trim() !== "" &&
    amountsValid &&
    wholeNumber(unlockAfter) != null &&
    (audience !== "REACTIVATED_CUSTOMER" || (wholeNumber(inactiveDays) ?? 0) > 0);

  function setBand(index: number, patch: Partial<BandRow>) {
    setBands(bands.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  function submit() {
    const body: CoinGrantRuleRequest = {
      name: name.trim(),
      grant_trigger: trigger,
      earn_mode: byBill ? "TIERED_ORDER_VALUE" : "FLAT",
      customer_eligibility: audience,
      reactivation_inactive_days: wholeNumber(inactiveDays) ?? 90,
      completions_required: wholeNumber(unlockAfter) ?? 0,
      coins_amount: byBill ? 0 : (wholeNumber(coins) ?? 0),
      expires_at: expiresOn ? new Date(`${expiresOn}T23:59:59+05:30`).toISOString() : null,
      is_active: true,
      ...(byBill ? { tiers: bandsToTiers(bands) } : {}),
    };
    create.mutate(body, { onSuccess: onClose });
  }

  return (
    <FormDialog
      wide
      title="New earn rule"
      description="It starts as soon as you save. Amounts cannot change once it has given coins, so customers keep what they were promised."
      onClose={onClose}
      canSave={canSave}
      saving={create.isPending}
      saveLabel="Create rule"
      error={create.error}
      errorMessage="Check the bill bands do not overlap and every band has its fewest and most coins."
      onSave={submit}
    >
      <div className="grid gap-3 sm:grid-cols-2 sm:items-end">
        <Field label="Name (customers see this)" showOptional={false}>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Diwali bonus" />
        </Field>
        <Field label="When" showOptional={false}>
          <Select
            value={trigger}
            onChange={(e) => setTrigger(e.target.value as Trigger)}
          >
            {Object.entries(TRIGGER_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Who" showOptional={false}>
          <Select value={audience} onChange={(e) => setAudience(e.target.value as Audience)}>
            {Object.entries(AUDIENCE_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        {audience === "REACTIVATED_CUSTOMER" ? (
          <Field label="Inactive for at least (days)" showOptional={false}>
            <Input value={inactiveDays} onChange={(e) => setInactiveDays(e.target.value)} />
          </Field>
        ) : null}
        {byBill ? null : (
          <Field label="Coins" showOptional={false}>
            <Input value={coins} onChange={(e) => setCoins(e.target.value)} placeholder="100" />
          </Field>
        )}
        <Field
          label="Usable after N completed bookings"
          description="0 = usable right away (booking coins also follow the waiting time)."
          showOptional={false}
        >
          <Input value={unlockAfter} onChange={(e) => setUnlockAfter(e.target.value)} />
        </Field>
        <Field label="Runs until" description="Unused coins from this rule expire that day too. Blank = no end.">
          <Input type="date" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} />
        </Field>
      </div>

      {byBill ? (
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
            Coins by bill size
          </h3>
          <p className="mt-1 text-xs text-text-secondary">
            Each finished visit is matched on its own price. It gets a random number of coins
            between the band&apos;s fewest and most, picked once.
          </p>
          {bands.map((row, index) => (
            <div
              key={index}
              className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-[repeat(4,minmax(0,1fr))_auto] sm:items-end"
            >
              <Field label="Bill from ₹" showOptional={false}>
                <Input value={row.from} onChange={(e) => setBand(index, { from: e.target.value })} />
              </Field>
              <Field label="Bill to ₹ (blank = no limit)" showOptional={false}>
                <Input value={row.to} onChange={(e) => setBand(index, { to: e.target.value })} />
              </Field>
              <Field label="Fewest coins" showOptional={false}>
                <Input value={row.fewest} onChange={(e) => setBand(index, { fewest: e.target.value })} />
              </Field>
              <Field label="Most coins" showOptional={false}>
                <Input value={row.most} onChange={(e) => setBand(index, { most: e.target.value })} />
              </Field>
              {bands.length > 1 ? (
                <Button variant="ghost" onClick={() => setBands(bands.filter((_, i) => i !== index))}>
                  Remove
                </Button>
              ) : null}
            </div>
          ))}
          <Button variant="outline" className="mt-2" onClick={() => setBands([...bands, EMPTY_BAND])}>
            Add band
          </Button>
          {replaces.length > 0 ? (
            <p className="mt-3 text-xs text-text-secondary">
              Only one booking rule is on at a time. Creating this one switches off{" "}
              {replaces.map((rule) => `“${rule.name}”`).join(", ")}.
            </p>
          ) : null}
        </div>
      ) : null}
    </FormDialog>
  );
}
