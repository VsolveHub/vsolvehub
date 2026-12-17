"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { friendlyErrorMessage } from "@vsolve/query";
import { Button, Card, ErrorState, Field, Input, Select, Spinner, formatMoney } from "@vsolve/ui";
import { useState, type ReactNode } from "react";

import { FormDialog, RuleRow } from "@/features/loyalty/view/panel-parts";

import { rupeesToPaise } from "./model/bookings";
import { fetchOpsStayPlans } from "./queries";
import {
  PRICING_HISTORY_KEY,
  SETTINGS_KEY,
  fetchSettings,
  updateSettings,
  type MonetisationSettings,
} from "./stay-monetisation-queries";

/**
 * The Stays rules. Each one is a sentence saying what happens today, with its own Change button
 * that opens only the numbers behind that sentence.
 */

type Settings = Required<MonetisationSettings>;
type RulesBody = Partial<Omit<MonetisationSettings, "updated_at">>;

const MAX_GST_PERCENT = 50;

export function wholeNumber(raw: string): number | null {
  return /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : null;
}

function count(value: number, one: string, many = `${one}s`): string {
  return `${value} ${value === 1 ? one : many}`;
}

// --- the sentences -----------------------------------------------------------------------------

export function freeContactsText(free: number): string {
  return free === 0
    ? "Nothing is free. Guests buy a contact plan before they see any owner's number."
    : `Each guest sees ${count(free, "owner's number", "owners' numbers")} free, one time only. After that they buy a contact plan.`;
}

export function dailyLimitText(limit: number): string {
  return `A guest can unlock at most ${count(limit, "new owner")} in 24 hours, free and paid together. This stops people copying every number.`;
}

export function freeListingText(properties: number, rooms: number): string {
  return properties === 0 || rooms === 0
    ? "Owners cannot list anything without a paid plan."
    : `An owner without a plan can have ${count(properties, "property", "properties")} and ${count(rooms, "room")} live. To list more, they buy a plan.`;
}

export function planEndText(days: number): string {
  return `${
    days === 0
      ? "The owner goes back to the free listing the same day."
      : `The owner keeps the plan for ${count(days, "more day")}, then goes back to the free listing.`
  } Extra properties are paused, not deleted.`;
}

type FeaturedRule = Pick<
  Settings,
  | "featured_slot_price_paise"
  | "featured_slot_days"
  | "featured_short_price_paise"
  | "featured_short_days"
>;

/** The server keeps two options. When both are the same, owners are offered just one. */
export function hasTwoFeaturedOptions(rule: FeaturedRule): boolean {
  return (
    rule.featured_slot_price_paise !== rule.featured_short_price_paise ||
    rule.featured_slot_days !== rule.featured_short_days
  );
}

export function featuredText(rule: FeaturedRule, gstOn: boolean): string {
  const option = (paise: number, days: number) =>
    `${formatMoney(paise)}${gstOn ? " + GST" : ""} for ${count(days, "day")}`;
  const main = option(rule.featured_slot_price_paise, rule.featured_slot_days);
  const offer = hasTwoFeaturedOptions(rule)
    ? `${option(rule.featured_short_price_paise, rule.featured_short_days)}, or ${main}`
    : main;
  return `One property shown first in search costs ${offer}. Slots included in a plan are free.`;
}

export function trialText(planName: string | null, days: number): string {
  return planName === null || days === 0
    ? "Off. New owners start on the free listing."
    : `New owners can try ${planName} free for ${count(days, "day")}, one time only.`;
}

export function gstText(on: boolean, bps: number): string {
  if (!on || bps === 0) return "Off. Guests and owners pay the listed price, with no GST added.";
  const example = 10_000;
  return `${bps / 100}% is added to every Stays payment: contact plans, host plans and featured listings. A ${formatMoney(example)} price becomes ${formatMoney(example + (example * bps) / 10_000)}.`;
}

// --- checks ------------------------------------------------------------------------------------

/** The featured form as a request body, or null while something is missing. */
export function featuredBody(draft: {
  price: string;
  days: string;
  two: boolean;
  secondPrice: string;
  secondDays: string;
}): FeaturedRule | null {
  const price = rupeesToPaise(draft.price);
  const days = wholeNumber(draft.days);
  const secondPrice = draft.two ? rupeesToPaise(draft.secondPrice) : price;
  const secondDays = draft.two ? wholeNumber(draft.secondDays) : days;
  if (!price || !days || !secondPrice || !secondDays) return null;
  return {
    featured_slot_price_paise: price,
    featured_slot_days: days,
    featured_short_price_paise: secondPrice,
    featured_short_days: secondDays,
  };
}

/** A GST percent in basis points, or null when it is not a rate we accept. */
export function gstRateBps(raw: string): number | null {
  const text = raw.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(text) || Number(text) > MAX_GST_PERCENT) return null;
  return Math.round(Number(text) * 100);
}

// --- shared pieces -----------------------------------------------------------------------------

function useSaveRules(onSaved: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: RulesBody) => updateSettings(body),
    onSuccess: (data) => {
      qc.setQueryData(SETTINGS_KEY, data);
      void qc.invalidateQueries({ queryKey: PRICING_HISTORY_KEY });
      onSaved();
    },
  });
}

/** A titled card of rules, once the settings are loaded. */
function RulesCard({
  title,
  children,
}: {
  title: string;
  children: (settings: Settings) => ReactNode;
}) {
  const settings = useQuery({ queryKey: SETTINGS_KEY, queryFn: fetchSettings });
  return (
    <Card padding="md">
      <h2 className="mb-3 text-base font-semibold text-navy-900">{title}</h2>
      {settings.isError ? (
        <ErrorState
          inline
          severity="warning"
          title="These rules could not be loaded"
          message={friendlyErrorMessage(settings.error)}
          actionLabel="Try again"
          onAction={() => void settings.refetch()}
        />
      ) : settings.data ? (
        <div className="divide-y divide-line">{children(settings.data as Settings)}</div>
      ) : (
        <Spinner />
      )}
    </Card>
  );
}

/** A rule's sentence and the dialog behind its Change button. */
function Rule({
  title,
  text,
  form,
}: {
  title: string;
  text: string;
  form: (onClose: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <RuleRow
        title={title}
        action={
          <Button
            size="sm"
            variant="outline"
            aria-label={`Change ${title.toLowerCase()}`}
            onClick={() => setOpen(true)}
          >
            Change
          </Button>
        }
      >
        {text}
      </RuleRow>
      {open ? form(() => setOpen(false)) : null}
    </>
  );
}

function NumberInput({
  label,
  hint,
  value,
  onChange,
  valid,
  problem,
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (next: string) => void;
  valid: boolean;
  problem: string;
}) {
  return (
    <Field
      label={label}
      description={hint}
      showOptional={false}
      error={value.trim() !== "" && !valid ? problem : undefined}
    >
      <Input inputMode="decimal" value={value} onChange={(event) => onChange(event.target.value)} />
    </Field>
  );
}

type CountField = {
  key: "free_contacts" | "daily_unlock_limit" | "free_property_limit" | "free_room_limit" | "grace_days";
  label: string;
  hint?: string;
  min: 0 | 1;
};

/** For rules that are only whole numbers. */
function CountsForm({
  title,
  description,
  settings,
  fields,
  onClose,
}: {
  title: string;
  description: string;
  settings: Settings;
  fields: CountField[];
  onClose: () => void;
}) {
  const save = useSaveRules(onClose);
  const [draft, setDraft] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map((field) => [field.key, String(settings[field.key])])),
  );
  const ok = (field: CountField) => {
    const value = wholeNumber(draft[field.key] ?? "");
    return value !== null && value >= field.min;
  };
  return (
    <FormDialog
      title={title}
      description={description}
      onClose={onClose}
      canSave={fields.every(ok)}
      saving={save.isPending}
      error={save.error}
      onSave={() =>
        save.mutate(
          Object.fromEntries(fields.map((field) => [field.key, wholeNumber(draft[field.key] ?? "")])) as RulesBody,
        )
      }
    >
      <div className={fields.length > 1 ? "grid gap-4 sm:grid-cols-2" : "grid gap-4"}>
        {fields.map((field) => (
          <NumberInput
            key={field.key}
            label={field.label}
            hint={field.hint}
            value={draft[field.key] ?? ""}
            valid={ok(field)}
            problem={`Type a whole number, ${field.min} or more.`}
            onChange={(next) => setDraft((current) => ({ ...current, [field.key]: next }))}
          />
        ))}
      </div>
    </FormDialog>
  );
}

// --- guests ------------------------------------------------------------------------------------

export function GuestContactRules() {
  return (
    <RulesCard title="Before a guest pays">
      {(settings) => (
        <>
          <Rule
            title="Free contacts"
            text={freeContactsText(settings.free_contacts)}
            form={(onClose) => (
              <CountsForm
                title="Change free contacts"
                description="Applies to every guest at once, including guests who have already used theirs."
                settings={settings}
                fields={[
                  { key: "free_contacts", label: "Owners' numbers each guest sees free", hint: "0 means none.", min: 0 },
                ]}
                onClose={onClose}
              />
            )}
          />
          <Rule
            title="Daily limit"
            text={dailyLimitText(settings.daily_unlock_limit)}
            form={(onClose) => (
              <CountsForm
                title="Change the daily limit"
                description="Guests on a paid contact plan have this limit too."
                settings={settings}
                fields={[{ key: "daily_unlock_limit", label: "New owners a guest can unlock in 24 hours", min: 1 }]}
                onClose={onClose}
              />
            )}
          />
        </>
      )}
    </RulesCard>
  );
}

// --- owners ------------------------------------------------------------------------------------

export function FreeListingRule() {
  return (
    <RulesCard title="Without a plan">
      {(settings) => (
        <Rule
          title="Free listing"
          text={freeListingText(settings.free_property_limit, settings.free_room_limit)}
          form={(onClose) => (
            <CountsForm
              title="Change the free listing"
              description="What an owner can have live without paying."
              settings={settings}
              fields={[
                { key: "free_property_limit", label: "Properties", hint: "0 means none.", min: 0 },
                { key: "free_room_limit", label: "Rooms in total", hint: "Across all their properties.", min: 0 },
              ]}
              onClose={onClose}
            />
          )}
        />
      )}
    </RulesCard>
  );
}

export function HostPlanRules() {
  const plans = useQuery({ queryKey: ["ops-stay-plans"], queryFn: fetchOpsStayPlans });
  return (
    <RulesCard title="Extras and plan end">
      {(settings) => {
        const trialPlan = plans.data?.find((plan) => plan.id === settings.trial_plan);
        return (
          <>
            <Rule
              title="Featured listing"
              text={featuredText(settings, settings.gst_enabled)}
              form={(onClose) => <FeaturedForm settings={settings} onClose={onClose} />}
            />
            <Rule
              title="When a plan ends"
              text={planEndText(settings.grace_days)}
              form={(onClose) => (
                <CountsForm
                  title="Change what happens when a plan ends"
                  description="Applies to plans bought after you save."
                  settings={settings}
                  fields={[
                    { key: "grace_days", label: "Extra days before the plan stops", hint: "0 means the same day.", min: 0 },
                  ]}
                  onClose={onClose}
                />
              )}
            />
            <Rule
              title="Free trial"
              text={trialText(
                settings.trial_plan ? (trialPlan?.name ?? "a plan") : null,
                settings.trial_days,
              )}
              form={(onClose) => (
                <TrialForm
                  settings={settings}
                  plans={(plans.data ?? []).filter((plan) => plan.is_active || plan.id === settings.trial_plan)}
                  onClose={onClose}
                />
              )}
            />
          </>
        );
      }}
    </RulesCard>
  );
}

function FeaturedForm({ settings, onClose }: { settings: Settings; onClose: () => void }) {
  const save = useSaveRules(onClose);
  const startsWithTwo = hasTwoFeaturedOptions(settings);
  const [draft, setDraft] = useState({
    price: String(settings.featured_slot_price_paise / 100),
    days: String(settings.featured_slot_days),
    two: startsWithTwo,
    secondPrice: startsWithTwo ? String(settings.featured_short_price_paise / 100) : "",
    secondDays: startsWithTwo ? String(settings.featured_short_days) : "",
  });
  const set = (patch: Partial<typeof draft>) => setDraft((current) => ({ ...current, ...patch }));
  const body = featuredBody(draft);
  const priceInput = (label: string, key: "price" | "secondPrice") => (
    <NumberInput
      label={label}
      hint="Before GST."
      value={draft[key]}
      valid={Boolean(rupeesToPaise(draft[key]))}
      problem="Type a price above 0."
      onChange={(next) => set({ [key]: next })}
    />
  );
  const daysInput = (label: string, key: "days" | "secondDays") => (
    <NumberInput
      label={label}
      hint="How long the property stays first."
      value={draft[key]}
      valid={Boolean(wholeNumber(draft[key]))}
      problem="Type a whole number, 1 or more."
      onChange={(next) => set({ [key]: next })}
    />
  );
  return (
    <FormDialog
      title="Change the featured listing"
      description="Applies to new purchases. Slots already bought keep their end date."
      onClose={onClose}
      canSave={body !== null}
      saving={save.isPending}
      error={save.error}
      onSave={() => {
        if (body) save.mutate(body);
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {priceInput("Price (₹)", "price")}
        {daysInput("Days", "days")}
      </div>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" checked={draft.two} onChange={(event) => set({ two: event.target.checked })} />
        Offer a second choice, for example fewer days at a lower price
      </label>
      {draft.two ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {priceInput("Second price (₹)", "secondPrice")}
          {daysInput("Second number of days", "secondDays")}
        </div>
      ) : null}
    </FormDialog>
  );
}

function TrialForm({
  settings,
  plans,
  onClose,
}: {
  settings: Settings;
  plans: { id: string; name: string }[];
  onClose: () => void;
}) {
  const save = useSaveRules(onClose);
  const [plan, setPlan] = useState(settings.trial_plan ?? "");
  const [days, setDays] = useState(String(settings.trial_days || 30));
  const value = wholeNumber(days);
  return (
    <FormDialog
      title="Change the free trial"
      description="Trials already running carry on to their end date."
      onClose={onClose}
      canSave={plan === "" || Boolean(value)}
      saving={save.isPending}
      error={save.error}
      onSave={() =>
        save.mutate(plan && value ? { trial_plan: plan, trial_days: value } : { trial_plan: null })
      }
    >
      <Field label="Plan new owners can try" showOptional={false}>
        <Select value={plan} onChange={(event) => setPlan(event.target.value)}>
          <option value="">No free trial</option>
          {plans.map((row) => (
            <option key={row.id} value={row.id}>
              {row.name}
            </option>
          ))}
        </Select>
      </Field>
      {plan ? (
        <NumberInput
          label="Free days"
          value={days}
          valid={Boolean(value)}
          problem="Type a whole number, 1 or more."
          onChange={setDays}
        />
      ) : null}
    </FormDialog>
  );
}

// --- GST ---------------------------------------------------------------------------------------

export function GstRule() {
  return (
    <RulesCard title="Tax">
      {(settings) => (
        <Rule
          title="GST"
          text={gstText(settings.gst_enabled, settings.gst_rate_bps)}
          form={(onClose) => <GstForm settings={settings} onClose={onClose} />}
        />
      )}
    </RulesCard>
  );
}

function GstForm({ settings, onClose }: { settings: Settings; onClose: () => void }) {
  const save = useSaveRules(onClose);
  const [on, setOn] = useState(settings.gst_enabled);
  const [rate, setRate] = useState(String(settings.gst_rate_bps / 100));
  const bps = gstRateBps(rate);
  return (
    <FormDialog
      title="Change GST"
      description="Applies to new Stays payments. Check with your accountant first."
      onClose={onClose}
      canSave={!on || bps !== null}
      saving={save.isPending}
      error={save.error}
      onSave={() =>
        save.mutate(on && bps !== null ? { gst_enabled: true, gst_rate_bps: bps } : { gst_enabled: false })
      }
    >
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" checked={on} onChange={(event) => setOn(event.target.checked)} />
        Add GST to every Stays payment
      </label>
      {on ? (
        <NumberInput
          label="GST rate (%)"
          value={rate}
          valid={bps !== null}
          problem="Type a percent from 0 to 50, for example 18."
          onChange={setRate}
        />
      ) : null}
    </FormDialog>
  );
}
