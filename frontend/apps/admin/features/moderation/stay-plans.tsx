"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { friendlyErrorMessage } from "@vsolve/query";
import { Badge, Button, Card, EmptyState, Field, Input, Sheet, Textarea, formatMoney } from "@vsolve/ui";
import { useState, type FormEvent } from "react";

import { rupeesToPaise } from "./model/bookings";
import {
  createOpsStayPlan,
  fetchOpsStayPlans,
  updateOpsStayPlan,
  type OpsStaySubscriptionPlan,
  type StayPlanDraft,
} from "./queries";
import { PRICING_HISTORY_KEY } from "./stay-monetisation-queries";

export type Draft = {
  code: string;
  name: string;
  price: string;
  quarterly: string;
  annual: string;
  durationDays: string;
  maxProperties: string;
  maxRooms: string;
  featuredSlots: string;
  details: string;
  isActive: boolean;
};

const EMPTY: Draft = {
  code: "",
  name: "",
  price: "",
  quarterly: "",
  annual: "",
  durationDays: "30",
  maxProperties: "0",
  maxRooms: "0",
  featuredSlots: "0",
  details: "",
  isActive: true,
};

function toDraft(plan: OpsStaySubscriptionPlan): Draft {
  return {
    code: plan.code,
    name: plan.name,
    price: String((plan.price_paise ?? 0) / 100),
    quarterly: plan.quarterly_price_paise ? String(plan.quarterly_price_paise / 100) : "",
    annual: plan.annual_price_paise ? String(plan.annual_price_paise / 100) : "",
    durationDays: String(plan.duration_days ?? 30),
    maxProperties: String(plan.max_properties ?? 0),
    maxRooms: String(plan.max_rooms ?? 0),
    featuredSlots: String(plan.included_featured_slots ?? 0),
    details: plan.details ?? "",
    isActive: plan.is_active ?? true,
  };
}

function wholeNumber(raw: string): number | null {
  return /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : null;
}

/** The form, checked and turned into the request body, or the first thing to fix. */
export function validatePlanDraft(
  draft: Draft,
  isNew: boolean,
): { body: StayPlanDraft } | { error: string } {
  const price = rupeesToPaise(draft.price);
  const duration = wholeNumber(draft.durationDays);
  const quarterly = draft.quarterly.trim() ? rupeesToPaise(draft.quarterly) : null;
  const annual = draft.annual.trim() ? rupeesToPaise(draft.annual) : null;
  const maxProperties = wholeNumber(draft.maxProperties);
  const maxRooms = wholeNumber(draft.maxRooms);
  const featuredSlots = wholeNumber(draft.featuredSlots);
  if (isNew && !/^[a-z0-9_-]+$/i.test(draft.code.trim())) {
    return { error: "The code is letters, numbers, dashes or underscores, for example pro-monthly." };
  }
  if (!draft.name.trim()) return { error: "Give the plan a name hosts will recognise." };
  if (price === null) return { error: "Type the price in rupees, for example 499." };
  if (!duration) return { error: "Type how many days the plan lasts, for example 30." };
  if (draft.quarterly.trim() && !quarterly)
    return { error: "Type the 3-month price in rupees, or leave it empty to not sell it." };
  if (draft.annual.trim() && !annual)
    return { error: "Type the yearly price in rupees, or leave it empty to not sell it." };
  if (maxProperties === null) return { error: "Type how many properties it allows. 0 means no limit." };
  if (maxRooms === null) return { error: "Type how many rooms it allows. 0 means no limit." };
  if (featuredSlots === null) return { error: "Type how many featured slots it includes, or 0." };
  return {
    body: {
      code: draft.code.trim(),
      name: draft.name.trim(),
      price_paise: price,
      quarterly_price_paise: quarterly,
      annual_price_paise: annual,
      duration_days: duration,
      max_properties: maxProperties,
      max_rooms: maxRooms,
      included_featured_slots: featuredSlots,
      details: draft.details.trim(),
      is_active: draft.isActive,
    },
  };
}

/** The plans stay hosts subscribe to: price, length and how many properties each allows. */
export function StayPlans() {
  const qc = useQueryClient();
  const plans = useQuery({ queryKey: ["ops-stay-plans"], queryFn: fetchOpsStayPlans });
  const [editing, setEditing] = useState<OpsStaySubscriptionPlan | "new" | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [error, setError] = useState<string | null>(null);

  const open = (plan: OpsStaySubscriptionPlan | "new") => {
    setDraft(plan === "new" ? EMPTY : toDraft(plan));
    setError(null);
    setEditing(plan);
  };

  const save = useMutation({
    mutationFn: (body: StayPlanDraft) =>
      editing === "new" || editing === null
        ? createOpsStayPlan(body)
        : updateOpsStayPlan(editing.id, {
            name: body.name,
            price_paise: body.price_paise,
            quarterly_price_paise: body.quarterly_price_paise,
            annual_price_paise: body.annual_price_paise,
            duration_days: body.duration_days,
            max_properties: body.max_properties,
            max_rooms: body.max_rooms,
            included_featured_slots: body.included_featured_slots,
            details: body.details,
            is_active: body.is_active,
          }),
    onSuccess: () => {
      setEditing(null);
      void qc.invalidateQueries({ queryKey: ["ops-stay-plans"] });
      void qc.invalidateQueries({ queryKey: PRICING_HISTORY_KEY });
    },
    onError: (err: unknown) => setError(friendlyErrorMessage(err)),
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const checked = validatePlanDraft(draft, editing === "new");
    if ("error" in checked) return setError(checked.error);
    setError(null);
    save.mutate(checked.body);
  }

  const set = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }));

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="text-lg font-bold text-navy-900">Plans owners can buy</h2>
          <p className="text-sm text-text-secondary">
            Prices are before GST. Turning a plan off hides it from new owners; current owners keep it
            until it ends.
          </p>
        </div>
        <Button onClick={() => open("new")}>New plan</Button>
      </div>

      {plans.isLoading ? <p className="text-sm text-text-secondary">Loading…</p> : null}
      {plans.error ? <p className="text-sm text-danger-text">{friendlyErrorMessage(plans.error)}</p> : null}
      {plans.data && plans.data.length === 0 ? (
        <EmptyState title="No plans yet" description="Create the first plan hosts can subscribe to." />
      ) : null}

      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {plans.data?.map((plan) => (
          <li key={plan.id}>
            <Card className="flex h-full flex-col gap-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-navy-900">{plan.name}</p>
                  <p className="text-xs text-text-muted">{plan.code}</p>
                </div>
                <Badge tone={plan.is_active ? "success" : "neutral"}>
                  {plan.is_active ? "Offered" : "Turned off"}
                </Badge>
              </div>
              <p className="text-lg font-bold text-navy-900">
                {formatMoney(plan.price_paise ?? 0)}
                <span className="text-sm font-normal text-text-secondary"> / {plan.duration_days} days</span>
              </p>
              {plan.quarterly_price_paise || plan.annual_price_paise ? (
                <p className="text-sm text-text-secondary">
                  {plan.quarterly_price_paise ? `${formatMoney(plan.quarterly_price_paise)} / 3 months` : ""}
                  {plan.quarterly_price_paise && plan.annual_price_paise ? " · " : ""}
                  {plan.annual_price_paise ? `${formatMoney(plan.annual_price_paise)} / year` : ""}
                </p>
              ) : null}
              <p className="text-sm text-text-secondary">
                {plan.max_properties ? `Up to ${plan.max_properties} ${plan.max_properties === 1 ? "property" : "properties"}` : "Unlimited properties"}
                {plan.max_rooms ? ` · ${plan.max_rooms} rooms` : " · unlimited rooms"}
                {plan.included_featured_slots ? ` · ${plan.included_featured_slots} featured ${plan.included_featured_slots === 1 ? "slot" : "slots"}` : ""}
              </p>
              {plan.details ? <p className="text-sm">{plan.details}</p> : null}
              <div className="mt-auto pt-2">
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
        title={editing === "new" ? "New host plan" : "Edit host plan"}
        description="Prices are in rupees. Hosts see the name, price and details."
        footer={
          <>
            <Button variant="ghost" disabled={save.isPending} onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button type="submit" form="stay-plan-form" loading={save.isPending}>
              Save plan
            </Button>
          </>
        }
      >
        <form id="stay-plan-form" className="flex flex-col gap-4 py-3" onSubmit={onSubmit} noValidate>
          {editing === "new" ? (
            <Field label="Code" required description="Fixed once saved. Used in reports.">
              <Input value={draft.code} maxLength={40} placeholder="pro-monthly" onChange={(e) => set({ code: e.target.value })} />
            </Field>
          ) : null}
          <Field label="Name" required>
            <Input value={draft.name} maxLength={80} placeholder="Pro" onChange={(e) => set({ name: e.target.value })} />
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Monthly price (₹)" required description="Before GST">
              <Input inputMode="decimal" value={draft.price} onChange={(e) => set({ price: e.target.value })} />
            </Field>
            <Field label="3-month price (₹)" description="Empty = not sold">
              <Input inputMode="decimal" value={draft.quarterly} onChange={(e) => set({ quarterly: e.target.value })} />
            </Field>
            <Field label="Yearly price (₹)" description="Empty = not sold">
              <Input inputMode="decimal" value={draft.annual} onChange={(e) => set({ annual: e.target.value })} />
            </Field>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <Field label="Days" required description="Monthly plan">
              <Input inputMode="numeric" value={draft.durationDays} onChange={(e) => set({ durationDays: e.target.value })} />
            </Field>
            <Field label="Properties" required description="0 = no limit">
              <Input inputMode="numeric" value={draft.maxProperties} onChange={(e) => set({ maxProperties: e.target.value })} />
            </Field>
            <Field label="Rooms" required description="0 = no limit">
              <Input inputMode="numeric" value={draft.maxRooms} onChange={(e) => set({ maxRooms: e.target.value })} />
            </Field>
            <Field label="Featured slots" required description="Included">
              <Input inputMode="numeric" value={draft.featuredSlots} onChange={(e) => set({ featuredSlots: e.target.value })} />
            </Field>
          </div>
          <Field label="Details">
            <Textarea value={draft.details} onChange={(e) => set({ details: e.target.value })} />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={draft.isActive} onChange={(e) => set({ isActive: e.target.checked })} />
            Offer this plan to hosts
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
