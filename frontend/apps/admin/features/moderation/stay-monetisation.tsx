"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { friendlyErrorMessage, usePagedList } from "@vsolve/query";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  LoadMore,
  Sheet,
  formatMoney,
} from "@vsolve/ui";
import { useState, type FormEvent } from "react";

import { rupeesToPaise } from "./model/bookings";
import { fetchOpsStayPlans } from "./queries";
import {
  CONTACT_PLANS_KEY,
  PRICING_HISTORY_KEY,
  SETTINGS_KEY,
  SUBSCRIPTIONS_KEY,
  UNLOCKS_KEY,
  createContactPlan,
  fetchContactPlans,
  fetchPricingHistoryPage,
  fetchSettings,
  fetchSubscriptionsPage,
  fetchUnlocksPage,
  replaceUnlockCredit,
  updateContactPlan,
  updateSettings,
  type ContactPlanBody,
  type MonetisationSettings,
  type OpsContactPlan,
} from "./stay-monetisation-queries";

function wholeNumber(raw: string): number | null {
  return /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : null;
}

function dateText(value: string | null | undefined): string {
  return value
    ? new Date(value).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "—";
}

/**
 * Everything Ops tunes about Stays money besides host plans: the plans guests buy to see owner
 * contacts, the rule numbers, contacts guests reported as wrong, and who is paying.
 */
export function StayMonetisation() {
  return (
    <div className="flex flex-col gap-8">
      <ContactPlans />
      <Rules />
      <PricingHistory />
      <ReportedContacts />
      <Subscriptions />
    </div>
  );
}

// --- guest contact plans -----------------------------------------------------------------------

type PlanDraft = {
  code: string;
  name: string;
  price: string;
  credits: string;
  days: string;
  isActive: boolean;
};

const EMPTY_PLAN: PlanDraft = {
  code: "",
  name: "",
  price: "",
  credits: "",
  days: "30",
  isActive: true,
};

export function validateContactPlanDraft(
  draft: PlanDraft,
  isNew: boolean,
): { body: ContactPlanBody } | { error: string } {
  const price = rupeesToPaise(draft.price);
  const credits = wholeNumber(draft.credits);
  const days = wholeNumber(draft.days);
  if (isNew && !/^[a-z0-9_-]+$/i.test(draft.code.trim())) {
    return {
      error:
        "The code is letters, numbers, dashes or underscores, for example smart-search.",
    };
  }
  if (!draft.name.trim())
    return { error: "Give the plan a name guests will recognise." };
  if (price === null || price <= 0)
    return { error: "Type the price in rupees, for example 99." };
  if (!credits)
    return { error: "Type how many owners the plan unlocks, for example 5." };
  if (!days)
    return { error: "Type how many days the plan lasts, for example 30." };
  return {
    body: {
      code: draft.code.trim(),
      name: draft.name.trim(),
      price_paise: price,
      credits,
      validity_days: days,
      is_active: draft.isActive,
    },
  };
}

function ContactPlans() {
  const qc = useQueryClient();
  const plans = useQuery({
    queryKey: CONTACT_PLANS_KEY,
    queryFn: fetchContactPlans,
  });
  const [editing, setEditing] = useState<OpsContactPlan | "new" | null>(null);
  const [draft, setDraft] = useState<PlanDraft>(EMPTY_PLAN);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<PlanDraft>) =>
    setDraft((current) => ({ ...current, ...patch }));

  const open = (plan: OpsContactPlan | "new") => {
    setDraft(
      plan === "new"
        ? EMPTY_PLAN
        : {
            code: plan.code,
            name: plan.name,
            price: String(plan.price_paise / 100),
            credits: String(plan.credits),
            days: String(plan.validity_days),
            isActive: plan.is_active ?? true,
          },
    );
    setError(null);
    setEditing(plan);
  };

  const save = useMutation({
    mutationFn: ({ code, ...rest }: ContactPlanBody) =>
      editing === "new" || editing === null
        ? createContactPlan({ code, ...rest })
        : updateContactPlan(editing.id, rest),
    onSuccess: () => {
      setEditing(null);
      void qc.invalidateQueries({ queryKey: CONTACT_PLANS_KEY });
    },
    onError: (err: unknown) => setError(friendlyErrorMessage(err)),
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const checked = validateContactPlanDraft(draft, editing === "new");
    if ("error" in checked) return setError(checked.error);
    setError(null);
    save.mutate(checked.body);
  }

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-navy-900">
            Guest contact plans
          </h2>
          <p className="text-sm text-text-secondary">
            What guests pay to see owner numbers after their free contacts. A
            new price applies to new purchases only.
          </p>
        </div>
        <Button variant="outline" onClick={() => open("new")}>
          New contact plan
        </Button>
      </div>
      {plans.error ? (
        <p className="text-sm text-danger-text">
          {friendlyErrorMessage(plans.error)}
        </p>
      ) : null}
      <ul className="grid gap-3 sm:grid-cols-3">
        {plans.data?.map((plan) => (
          <li key={plan.id}>
            <Card className="flex h-full flex-col gap-1.5">
              <div className="flex items-start justify-between gap-2">
                <p className="font-semibold text-navy-900">{plan.name}</p>
                <Badge tone={plan.is_active ? "success" : "neutral"}>
                  {plan.is_active ? "Offered" : "Off"}
                </Badge>
              </div>
              <p className="text-lg font-bold text-navy-900">
                {formatMoney(plan.price_paise)}
              </p>
              <p className="text-sm text-text-secondary">
                {plan.credits} {plan.credits === 1 ? "owner" : "owners"} ·{" "}
                {plan.validity_days} days
              </p>
              <div className="mt-auto pt-1">
                <Button size="sm" variant="outline" onClick={() => open(plan)}>
                  Edit
                </Button>
              </div>
            </Card>
          </li>
        ))}
      </ul>

      <Sheet
        side="end"
        open={editing !== null}
        onOpenChange={(next) => (next ? null : setEditing(null))}
        title={editing === "new" ? "New contact plan" : "Edit contact plan"}
        description="Prices are in rupees. Guests see the name, price, owners and days."
        footer={
          <>
            <Button
              variant="ghost"
              disabled={save.isPending}
              onClick={() => setEditing(null)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="contact-plan-form"
              loading={save.isPending}
            >
              Save plan
            </Button>
          </>
        }
      >
        <form
          id="contact-plan-form"
          className="flex flex-col gap-4 py-3"
          onSubmit={onSubmit}
          noValidate
        >
          {editing === "new" ? (
            <Field
              label="Code"
              required
              description="Fixed once saved. Used in reports."
            >
              <Input
                value={draft.code}
                maxLength={40}
                onChange={(e) => set({ code: e.target.value })}
              />
            </Field>
          ) : null}
          <Field label="Name" required>
            <Input
              value={draft.name}
              maxLength={80}
              onChange={(e) => set({ name: e.target.value })}
            />
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Price (₹)" required>
              <Input
                inputMode="decimal"
                value={draft.price}
                onChange={(e) => set({ price: e.target.value })}
              />
            </Field>
            <Field label="Owners" required>
              <Input
                inputMode="numeric"
                value={draft.credits}
                onChange={(e) => set({ credits: e.target.value })}
              />
            </Field>
            <Field label="Days" required>
              <Input
                inputMode="numeric"
                value={draft.days}
                onChange={(e) => set({ days: e.target.value })}
              />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={draft.isActive}
              onChange={(e) => set({ isActive: e.target.checked })}
            />
            Offer this plan to guests
          </label>
          {error ? (
            <p role="alert" className="text-sm text-danger-text">
              {error}
            </p>
          ) : null}
        </form>
      </Sheet>
    </section>
  );
}

// --- rules -------------------------------------------------------------------------------------

export type RulesDraft = {
  free: string;
  daily: string;
  properties: string;
  rooms: string;
  grace: string;
  trialPlan: string;
  trialDays: string;
  gstOn: boolean;
  gstRate: string;
  slotPrice: string;
  slotDays: string;
  shortPrice: string;
  shortDays: string;
};

type RulesBody = Partial<Omit<MonetisationSettings, "updated_at">>;

function rulesFrom(settings: MonetisationSettings): RulesDraft {
  return {
    free: String(settings.free_contacts ?? 2),
    daily: String(settings.daily_unlock_limit ?? 20),
    properties: String(settings.free_property_limit ?? 1),
    rooms: String(settings.free_room_limit ?? 2),
    grace: String(settings.grace_days ?? 0),
    trialPlan: settings.trial_plan ?? "",
    trialDays: String(settings.trial_days ?? 30),
    gstOn: settings.gst_enabled ?? true,
    gstRate: String((settings.gst_rate_bps ?? 1800) / 100),
    slotPrice: String((settings.featured_slot_price_paise ?? 0) / 100),
    slotDays: String(settings.featured_slot_days ?? 30),
    shortPrice: String((settings.featured_short_price_paise ?? 0) / 100),
    shortDays: String(settings.featured_short_days ?? 0),
  };
}

/** The rules form, checked and turned into the request body, or the first thing to fix. */
export function validateRules(
  draft: RulesDraft,
): { body: RulesBody } | { error: string } {
  const zeroOk = {
    free_contacts: wholeNumber(draft.free),
    free_property_limit: wholeNumber(draft.properties),
    free_room_limit: wholeNumber(draft.rooms),
    grace_days: wholeNumber(draft.grace),
    trial_days: wholeNumber(draft.trialDays),
  };
  const aboveZero = {
    daily_unlock_limit: wholeNumber(draft.daily),
    featured_slot_price_paise: rupeesToPaise(draft.slotPrice),
    featured_slot_days: wholeNumber(draft.slotDays),
    featured_short_price_paise: rupeesToPaise(draft.shortPrice),
    featured_short_days: wholeNumber(draft.shortDays),
  };
  if (Object.values(zeroOk).some((value) => value === null)) {
    return { error: "Every number is a whole number, 0 or more. Prices are in rupees." };
  }
  if (Object.values(aboveZero).some((value) => value === null || value <= 0)) {
    return {
      error:
        "The daily unlock limit and both featured options need a number above 0.",
    };
  }
  const rate = Number(draft.gstRate.trim());
  if (!/^\d+(\.\d{1,2})?$/.test(draft.gstRate.trim()) || rate > 50) {
    return { error: "Type the GST rate in percent, for example 18." };
  }
  return {
    body: {
      ...(zeroOk as Record<keyof typeof zeroOk, number>),
      ...(aboveZero as Record<keyof typeof aboveZero, number>),
      gst_enabled: draft.gstOn,
      gst_rate_bps: Math.round(rate * 100),
      trial_plan: draft.trialPlan || null,
    },
  };
}

function Rules() {
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: SETTINGS_KEY, queryFn: fetchSettings });
  const plans = useQuery({ queryKey: ["ops-stay-plans"], queryFn: fetchOpsStayPlans });
  const [draft, setDraft] = useState<RulesDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: updateSettings,
    onSuccess: (data) => {
      qc.setQueryData(SETTINGS_KEY, data);
      void qc.invalidateQueries({ queryKey: PRICING_HISTORY_KEY });
      setDraft(null);
      setSaved(true);
    },
    onError: (err: unknown) => setError(friendlyErrorMessage(err)),
  });

  if (!settings.data) {
    return settings.error ? (
      <p className="text-sm text-danger-text">
        {friendlyErrorMessage(settings.error)}
      </p>
    ) : null;
  }
  const current = draft ?? rulesFrom(settings.data);
  const set = (patch: Partial<RulesDraft>) => {
    setSaved(false);
    setDraft({ ...current, ...patch });
  };

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const checked = validateRules(current);
    if ("error" in checked) return setError(checked.error);
    setError(null);
    save.mutate(checked.body);
  }

  const groups: [string, [keyof RulesDraft, string, string][]][] = [
    [
      "Free use",
      [
        ["free", "Free owner contacts per customer", "Once, for life. 0 = none"],
        ["daily", "Contacts a customer can unlock a day", "Stops scraping"],
        ["properties", "Free properties per owner", "Live or in review"],
        ["rooms", "Free rooms per owner", "Across live properties"],
        ["grace", "Days after a plan ends before it drops to free", "0 = the same day"],
      ],
    ],
    [
      "Featured listing",
      [
        ["slotPrice", "Long option price (₹)", "Before GST"],
        ["slotDays", "Long option days", "For example 30"],
        ["shortPrice", "Short option price (₹)", "Before GST"],
        ["shortDays", "Short option days", "For example 7"],
      ],
    ],
  ];

  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-lg font-bold text-navy-900">Rules</h2>
        <p className="text-sm text-text-secondary">
          Changes apply from now on. Customers and owners keep what they already
          paid for. Every change is kept in the change history below.
        </p>
      </div>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        {groups.map(([title, fields]) => (
          <fieldset key={title} className="flex flex-col gap-3">
            <legend className="mb-2 text-sm font-semibold text-navy-900">
              {title}
            </legend>
            <div className="grid gap-3 sm:grid-cols-3">
              {fields.map(([key, label, hint]) => (
                <Field key={key} label={label} description={hint}>
                  <Input
                    inputMode="numeric"
                    value={String(current[key])}
                    onChange={(e) => set({ [key]: e.target.value })}
                  />
                </Field>
              ))}
            </div>
          </fieldset>
        ))}
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-sm font-semibold text-navy-900">
            Free trial for new owners
          </legend>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Plan to try" description="Once per owner. None = no trial">
              <select
                className="h-10 rounded-md border border-border bg-surface px-3 text-sm"
                value={current.trialPlan}
                onChange={(e) => set({ trialPlan: e.target.value })}
              >
                <option value="">No trial</option>
                {plans.data
                  ?.filter((plan) => plan.is_active)
                  .map((plan) => (
                    <option key={plan.id} value={plan.id}>
                      {plan.name}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="Trial days" description="For example 30">
              <Input
                inputMode="numeric"
                value={current.trialDays}
                onChange={(e) => set({ trialDays: e.target.value })}
              />
            </Field>
          </div>
        </fieldset>
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-sm font-semibold text-navy-900">GST</legend>
          <div className="grid items-end gap-3 sm:grid-cols-3">
            <label className="flex h-10 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={current.gstOn}
                onChange={(e) => set({ gstOn: e.target.checked })}
              />
              Add GST to every Stays charge
            </label>
            <Field label="GST rate (%)" description="Shown to buyers before they pay">
              <Input
                inputMode="decimal"
                value={current.gstRate}
                disabled={!current.gstOn}
                onChange={(e) => set({ gstRate: e.target.value })}
              />
            </Field>
          </div>
        </fieldset>
        <div className="flex items-center gap-3">
          <Button
            type="submit"
            loading={save.isPending}
            disabled={draft === null}
          >
            Save rules
          </Button>
          {saved ? (
            <span className="text-sm text-success-text">Saved</span>
          ) : null}
          {error ? (
            <span role="alert" className="text-sm text-danger-text">
              {error}
            </span>
          ) : null}
        </div>
      </form>
    </section>
  );
}

// --- change history ----------------------------------------------------------------------------

const FIELD_LABELS: Record<string, string> = {
  price_paise: "Monthly price",
  quarterly_price_paise: "3-month price",
  annual_price_paise: "Yearly price",
  max_properties: "Properties",
  max_rooms: "Rooms",
  included_featured_slots: "Featured slots",
  free_contacts: "Free contacts",
  daily_unlock_limit: "Daily unlock limit",
  free_property_limit: "Free properties",
  free_room_limit: "Free rooms",
  grace_days: "Grace days",
  trial_plan: "Trial plan",
  trial_days: "Trial days",
  gst_enabled: "GST on",
  gst_rate_bps: "GST rate",
  featured_slot_price_paise: "Featured long price",
  featured_slot_days: "Featured long days",
  featured_short_price_paise: "Featured short price",
  featured_short_days: "Featured short days",
  credits: "Contacts",
  validity_days: "Days",
  is_active: "Offered",
  name: "Name",
};

/** One changed value as a person reads it: money in rupees, the GST rate in percent. */
export function changeValueText(field: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number" && field.endsWith("_paise")) return formatMoney(value);
  if (typeof value === "number" && field === "gst_rate_bps") return `${value / 100}%`;
  return String(value);
}

function PricingHistory() {
  const history = usePagedList(PRICING_HISTORY_KEY, fetchPricingHistoryPage);
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-lg font-bold text-navy-900">Change history</h2>
        <p className="text-sm text-text-secondary">
          Every change to prices, limits, the trial and GST: who changed it, when,
          and from what to what.
        </p>
      </div>
      {history.error ? (
        <p className="text-sm text-danger-text">
          {friendlyErrorMessage(history.error)}
        </p>
      ) : null}
      {history.items.length === 0 && !history.isLoading ? (
        <EmptyState title="No changes yet" description="Saved edits appear here." />
      ) : null}
      <ul className="flex flex-col gap-2">
        {history.items.map((row) => (
          <li key={row.id}>
            <Card className="flex flex-col gap-1">
              <p className="text-sm font-semibold text-navy-900">
                {row.object_name}{" "}
                <span className="font-normal text-text-secondary">
                  · {row.actor_name || row.actor_phone || "Operations"} ·{" "}
                  {new Date(row.created_at).toLocaleString("en-IN")}
                </span>
              </p>
              <ul className="text-sm text-text-secondary">
                {Object.entries(row.changes).map(([field, change]) => (
                  <li key={field}>
                    {FIELD_LABELS[field] ?? field}:{" "}
                    {changeValueText(field, change.old)} →{" "}
                    <span className="text-navy-900">
                      {changeValueText(field, change.new)}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          </li>
        ))}
      </ul>
      <LoadMore
        hasMore={history.hasMore}
        loading={history.loadingMore}
        onLoadMore={history.loadMore}
      />
    </section>
  );
}

// --- reported contacts -------------------------------------------------------------------------

function ReportedContacts() {
  const qc = useQueryClient();
  const [flagged, setFlagged] = useState(true);
  const rows = usePagedList([...UNLOCKS_KEY, flagged], (cursor) =>
    fetchUnlocksPage(cursor, flagged),
  );
  const [rowError, setRowError] = useState<string | null>(null);
  const replace = useMutation({
    mutationFn: replaceUnlockCredit,
    onSuccess: () => {
      setRowError(null);
      void qc.invalidateQueries({ queryKey: UNLOCKS_KEY });
    },
    onError: (err: unknown) => setRowError(friendlyErrorMessage(err)),
  });

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-navy-900">Unlocked contacts</h2>
          <p className="text-sm text-text-secondary">
            Call the owner first. If the number is wrong or a broker answered,
            give the guest the contact back.
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={flagged}
            onChange={(e) => setFlagged(e.target.checked)}
          />
          Reported only
        </label>
      </div>
      {rowError ? <p className="text-sm text-danger-text">{rowError}</p> : null}
      {rows.error ? (
        <p className="text-sm text-danger-text">
          {friendlyErrorMessage(rows.error)}
        </p>
      ) : null}
      {!rows.isLoading && rows.items.length === 0 ? (
        <EmptyState
          compact
          title={flagged ? "Nothing reported" : "No unlocks yet"}
        />
      ) : (
        <div className="overflow-x-auto rounded-card border border-line">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface-sunken text-xs text-text-secondary">
              <tr>
                <th className="px-3 py-2">Guest</th>
                <th className="px-3 py-2">Property</th>
                <th className="px-3 py-2">Unlocked</th>
                <th className="px-3 py-2">Report</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {rows.items.map((row) => (
                <tr key={row.id} className="border-t border-line align-top">
                  <td className="px-3 py-2">
                    {row.customer_name || "Guest"}
                    <div className="text-xs text-text-secondary">
                      {row.customer_phone}
                    </div>
                  </td>
                  <td className="px-3 py-2">{row.property_title}</td>
                  <td className="px-3 py-2">
                    {dateText(row.created_at)}
                    <div className="text-xs text-text-secondary">
                      {row.source === "FREE" ? "Free" : "Plan"}
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    {row.flagged_at ? row.flag_reason || "Reported" : "—"}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {row.credit_replaced_at ? (
                      <Badge tone="success">Credit returned</Badge>
                    ) : row.flagged_at ? (
                      <Button
                        size="sm"
                        variant="outline"
                        loading={
                          replace.isPending && replace.variables === row.id
                        }
                        disabled={replace.isPending}
                        onClick={() => replace.mutate(row.id)}
                      >
                        Give contact back
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.items.length > 0 ? (
        <LoadMore
          hasMore={rows.hasMore}
          loading={rows.loadingMore}
          onLoadMore={rows.loadMore}
          label="Show more"
        />
      ) : null}
    </section>
  );
}

// --- host subscriptions ------------------------------------------------------------------------

const STATUS_TONE = {
  ACTIVE: "success",
  GRACE: "warning",
  EXPIRED: "neutral",
} as const;

function Subscriptions() {
  const rows = usePagedList(SUBSCRIPTIONS_KEY, fetchSubscriptionsPage);
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-lg font-bold text-navy-900">Host subscriptions</h2>
        <p className="text-sm text-text-secondary">
          Paid host plans, newest first.
        </p>
      </div>
      {rows.error ? (
        <p className="text-sm text-danger-text">
          {friendlyErrorMessage(rows.error)}
        </p>
      ) : null}
      {!rows.isLoading && rows.items.length === 0 ? (
        <EmptyState compact title="No paid hosts yet" />
      ) : (
        <div className="overflow-x-auto rounded-card border border-line">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface-sunken text-xs text-text-secondary">
              <tr>
                <th className="px-3 py-2">Host</th>
                <th className="px-3 py-2">Plan</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Ends</th>
              </tr>
            </thead>
            <tbody>
              {rows.items.map((row) => (
                <tr key={row.id} className="border-t border-line">
                  <td className="px-3 py-2">
                    {row.host_name}
                    <div className="text-xs text-text-secondary">
                      {row.host_phone}
                    </div>
                  </td>
                  <td className="px-3 py-2">{row.plan.name}</td>
                  <td className="px-3 py-2">
                    <Badge
                      tone={
                        STATUS_TONE[row.status as keyof typeof STATUS_TONE] ??
                        "neutral"
                      }
                    >
                      {row.status === "GRACE"
                        ? "Grace"
                        : row.status === "ACTIVE"
                          ? "Active"
                          : "Ended"}
                    </Badge>
                  </td>
                  <td className="px-3 py-2">
                    {dateText(
                      row.status === "GRACE" ? row.grace_ends_at : row.ends_at,
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.items.length > 0 ? (
        <LoadMore
          hasMore={rows.hasMore}
          loading={rows.loadingMore}
          onLoadMore={rows.loadMore}
          label="Show more"
        />
      ) : null}
    </section>
  );
}
