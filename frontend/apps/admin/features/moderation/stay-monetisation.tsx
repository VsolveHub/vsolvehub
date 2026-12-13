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
import {
  CONTACT_PLANS_KEY,
  SETTINGS_KEY,
  SUBSCRIPTIONS_KEY,
  UNLOCKS_KEY,
  createContactPlan,
  fetchContactPlans,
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

type RulesDraft = Record<
  "free" | "daily" | "properties" | "grace" | "slotPrice" | "slotDays",
  string
>;

function rulesFrom(settings: MonetisationSettings): RulesDraft {
  return {
    free: String(settings.free_contacts ?? 3),
    daily: String(settings.daily_unlock_limit ?? 20),
    properties: String(settings.free_property_limit ?? 2),
    grace: String(settings.grace_days ?? 7),
    slotPrice: String((settings.featured_slot_price_paise ?? 0) / 100),
    slotDays: String(settings.featured_slot_days ?? 30),
  };
}

function Rules() {
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: SETTINGS_KEY, queryFn: fetchSettings });
  const [draft, setDraft] = useState<RulesDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: updateSettings,
    onSuccess: (data) => {
      qc.setQueryData(SETTINGS_KEY, data);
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
    const numbers = {
      free_contacts: wholeNumber(current.free),
      daily_unlock_limit: wholeNumber(current.daily),
      free_property_limit: wholeNumber(current.properties),
      grace_days: wholeNumber(current.grace),
      featured_slot_price_paise: rupeesToPaise(current.slotPrice),
      featured_slot_days: wholeNumber(current.slotDays),
    };
    if (Object.values(numbers).some((value) => value === null || value <= 0)) {
      return setError(
        "Every rule is a whole number above 0, and the slot price is in rupees.",
      );
    }
    setError(null);
    save.mutate(numbers as Required<{ [K in keyof typeof numbers]: number }>);
  }

  const fields: [keyof RulesDraft, string, string][] = [
    ["free", "Free contacts per guest", "Once, for life"],
    ["daily", "Contacts a guest can unlock a day", "Stops scraping"],
    ["properties", "Free host properties", "Live or in review"],
    ["grace", "Grace days after a plan ends", "Nothing pauses meanwhile"],
    ["slotPrice", "Featured slot price (₹)", "Per slot"],
    ["slotDays", "Featured slot days", "Per purchase"],
  ];

  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-lg font-bold text-navy-900">Rules</h2>
        <p className="text-sm text-text-secondary">
          Changes apply from now on. Guests and hosts keep what they already
          have.
        </p>
      </div>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
        <div className="grid gap-3 sm:grid-cols-3">
          {fields.map(([key, label, hint]) => (
            <Field key={key} label={label} description={hint}>
              <Input
                inputMode="numeric"
                value={current[key]}
                onChange={(e) => set({ [key]: e.target.value })}
              />
            </Field>
          ))}
        </div>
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
