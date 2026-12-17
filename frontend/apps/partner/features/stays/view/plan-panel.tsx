"use client";

import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { friendlyErrorMessage } from "@vsolve/query";
import { Badge, Button, Select, buttonStyles, formatMoney, useT } from "@vsolve/ui";
import { Check, Sparkles } from "lucide-react";
import Link from "next/link";

import { completeOrOpenCheckout } from "@/features/payment/standalone-handoff";

import {
  FEATURED_SLOTS_KEY,
  HOST_PAYMENTS_KEY,
  HOST_PLAN_KEY,
  assignFeaturedSlot,
  buyFeaturedSlot,
  buyHostPlan,
  fetchFeaturedSlots,
  fetchHostPlan,
  startHostTrial,
  type FeaturedSlot,
  type PlanPeriod,
} from "../plan-queries";
import type { StayProperty } from "../queries";

const BUSINESS_NAME = "Vsolve Hub";
/** Where the plan, featured slots and payments live: a tab on the Stays page. */
export const PLAN_TAB_HREF = "/stays?tab=plan";
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function dateText(value: string | null | undefined): string {
  if (!value) return "";
  return new Date(value).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
  });
}

function dateTimeText(value: string | null | undefined): string {
  if (!value) return "";
  return new Date(value).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

/**
 * The owner's plan, how much of it is used, the plans to move to (monthly, 3 months or a year),
 * the one free trial and featured listings. Every price, limit and option comes from the server;
 * prices show "+ GST"; checkout shows the full amount.
 */
export function PlanPanel({ properties }: { properties: StayProperty[] }) {
  const t = useT();
  const queryClient = useQueryClient();
  const plan = useQuery({ queryKey: HOST_PLAN_KEY, queryFn: fetchHostPlan });
  const slots = useQuery({
    queryKey: FEATURED_SLOTS_KEY,
    queryFn: fetchFeaturedSlots,
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: HOST_PLAN_KEY }),
      queryClient.invalidateQueries({ queryKey: FEATURED_SLOTS_KEY }),
      queryClient.invalidateQueries({ queryKey: HOST_PAYMENTS_KEY }),
      queryClient.invalidateQueries({
        queryKey: ["partner-stays", "properties"],
      }),
    ]);
  };

  /** Pay, then re-read until the server has captured it (or give up and say so). */
  const pay = async (
    kind: "plan" | "slot",
    key: string,
    start: () => Promise<string | null | undefined>,
  ) => {
    setMessage(null);
    setBusy(key);
    try {
      const attemptId = await start();
      if (!attemptId) throw new Error(t("stays.plans.payFailed"));
      const before =
        kind === "plan" ? plan.data?.subscription?.ends_at : slots.data?.length;
      const result = await completeOrOpenCheckout(attemptId, {
        businessName: BUSINESS_NAME,
      });
      if (result.mode === "pending") {
        setMessage(t("stays.plans.payNotReady"));
        return;
      }
      for (let i = 0; i < 8; i += 1) {
        await refresh();
        const after =
          kind === "plan"
            ? queryClient.getQueryData<typeof plan.data>(HOST_PLAN_KEY)
                ?.subscription?.ends_at
            : queryClient.getQueryData<FeaturedSlot[]>(FEATURED_SLOTS_KEY)
                ?.length;
        if (after !== before) return;
        await sleep(1500);
      }
      setMessage(t("stays.plans.payPending"));
    } catch (error) {
      setMessage(friendlyErrorMessage(error, t("stays.plans.payFailed")));
    } finally {
      setBusy(null);
    }
  };

  const trial = useMutation({
    mutationFn: startHostTrial,
    onSuccess: refresh,
    onError: (error: unknown) => setMessage(friendlyErrorMessage(error)),
  });

  if (!plan.data) {
    return plan.error ? (
      <p className="text-sm text-danger-text">
        {friendlyErrorMessage(plan.error)}
      </p>
    ) : null;
  }

  const data = plan.data;
  const { subscription } = data;
  const inGrace = subscription?.status === "GRACE";
  const live = properties.filter(
    (property) => property.public_state === "PUBLISHED",
  );

  return (
    <section
      aria-labelledby="stay-plan-heading"
      className="rounded-[var(--radius-card)] border border-line bg-surface p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2
            id="stay-plan-heading"
            className="flex items-center gap-2 text-lg font-bold text-text"
          >
            {subscription ? subscription.plan.name : t("stays.plans.freeName")}
            {subscription?.period === "TRIAL" ? (
              <Badge tone="info">{t("stays.plans.trialBadge")}</Badge>
            ) : null}
            {inGrace ? (
              <Badge tone="warning">{t("stays.plans.grace")}</Badge>
            ) : null}
          </h2>
          <p className="text-sm text-text-secondary">{usageText(data, t)}</p>
          {subscription ? (
            <p className="text-xs text-text-secondary">
              {inGrace
                ? t("stays.plans.graceUntil", {
                    date: dateText(subscription.grace_ends_at),
                  })
                : t("stays.plans.renewsOn", {
                    date: dateText(subscription.ends_at),
                  })}
            </p>
          ) : null}
        </div>
        {data.trial_available && data.trial_plan_name ? (
          <Button
            onClick={() => trial.mutate()}
            loading={trial.isPending}
            disabled={busy !== null}
          >
            {t("stays.plans.trialStart", {
              plan: data.trial_plan_name,
              days: data.trial_days,
            })}
          </Button>
        ) : null}
      </div>

      <PlanPicker
        data={data}
        busy={busy}
        onChoose={(planId, period) =>
          pay(
            "plan",
            `plan:${planId}:${period}`,
            async () =>
              (await buyHostPlan(planId, period)).payment_attempt_id,
          )
        }
      />

      <div className="mt-5 border-t border-line pt-4">
        <h3 className="flex items-center gap-1.5 text-sm font-bold text-text">
          <Sparkles className="size-4 text-amber-600" aria-hidden />
          {t("stays.plans.featuredHeading")}
        </h3>
        <p className="mt-1 text-xs text-text-secondary">
          {t("stays.plans.featuredHelp")}
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {data.featured_options.map((option) => (
            <Button
              key={option.days}
              variant="secondary"
              size="sm"
              onClick={() =>
                pay(
                  "slot",
                  `slot:${option.days}`,
                  async () =>
                    (await buyFeaturedSlot(option.days)).payment_attempt_id,
                )
              }
              loading={busy === `slot:${option.days}`}
              disabled={busy !== null}
            >
              {t("stays.plans.buySlotGst", {
                days: option.days,
                price: plusGst(option, t),
              })}
            </Button>
          ))}
        </div>
        {slots.data && slots.data.length > 0 ? (
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {slots.data.map((slot) => (
              <SlotRow
                key={slot.id}
                slot={slot}
                live={live}
                onChanged={refresh}
              />
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-text-secondary">
            {t("stays.plans.noSlots")}
          </p>
        )}
      </div>

      {message ? (
        <p role="alert" className="mt-3 text-sm font-semibold text-danger-text">
          {message}
        </p>
      ) : null}
    </section>
  );
}

function SlotRow({
  slot,
  live,
  onChanged,
}: {
  slot: FeaturedSlot;
  live: StayProperty[];
  onChanged: () => Promise<void>;
}) {
  const t = useT();
  const assign = useMutation({
    mutationFn: (propertyId: string | null) =>
      assignFeaturedSlot(slot.id, propertyId),
    onSuccess: onChanged,
  });
  const locked = Boolean(slot.reassign_available_at) && Boolean(slot.property);
  return (
    <li className="rounded-control border border-line p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-text-secondary">
          {slot.source === "INCLUDED"
            ? t("stays.plans.slotIncluded")
            : t("stays.plans.slotPaid")}{" "}
          · {t("stays.plans.slotEnds", { date: dateText(slot.ends_at) })}
        </p>
      </div>
      <Select
        className="mt-2 min-h-10 text-sm"
        aria-label={t("stays.plans.slotPick")}
        value={slot.property ?? ""}
        disabled={assign.isPending}
        onChange={(event) => assign.mutate(event.target.value || null)}
      >
        <option value="">{t("stays.plans.slotEmpty")}</option>
        {live.map((property) => (
          <option key={property.id} value={property.id}>
            {property.title}
          </option>
        ))}
      </Select>
      {locked ? (
        <p className="mt-1 text-xs text-text-secondary">
          {t("stays.plans.slotCooldown", {
            date: dateTimeText(slot.reassign_available_at),
          })}
        </p>
      ) : null}
      {assign.isError ? (
        <p role="alert" className="mt-1 text-xs font-semibold text-danger-text">
          {friendlyErrorMessage(assign.error)}
        </p>
      ) : null}
    </li>
  );
}

/**
 * The plan at a glance on the stays Home dashboard: plan name, what it allows, when it ends,
 * and a link to the plans. Paying and featured listings stay on the plan tab, where it links.
 */
export function PlanStrip() {
  const t = useT();
  const plan = useQuery({ queryKey: HOST_PLAN_KEY, queryFn: fetchHostPlan });
  if (!plan.data) return null;
  const data = plan.data;
  const { subscription } = data;
  const inGrace = subscription?.status === "GRACE";
  const cheapest = cheapestMonthly(data);
  return (
    <section
      aria-label={t("stays.plans.stripLabel")}
      className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-card)] border border-line bg-surface px-4 py-3"
    >
      <div className="min-w-0">
        <p className="flex items-center gap-2 text-sm font-bold text-text">
          {subscription ? subscription.plan.name : t("stays.plans.freeName")}
          {inGrace ? <Badge tone="warning">{t("stays.plans.grace")}</Badge> : null}
        </p>
        <p className="text-xs text-text-secondary">
          {usageText(data, t)}
          {subscription
            ? ` · ${
                inGrace
                  ? t("stays.plans.graceUntil", { date: dateText(subscription.grace_ends_at) })
                  : t("stays.plans.renewsOn", { date: dateText(subscription.ends_at) })
              }`
            : ""}
        </p>
        {!subscription && cheapest ? (
          <p className="mt-0.5 text-xs font-semibold text-text">
            {data.trial_available && data.trial_plan_name
              ? t("stays.plans.trialPitch", { plan: data.trial_plan_name, days: data.trial_days })
              : t("stays.plans.plansFrom", { price: plusGst(cheapest, t) })}{" "}
            <Link href={PLAN_TAB_HREF} className="text-text-link underline">
              {t("stays.plans.benefit.seeAll")}
            </Link>
          </p>
        ) : null}
      </div>
      {data.available_plans.length > 0 ? (
        <Link href={PLAN_TAB_HREF} className={buttonStyles({ size: "sm" })}>
          {subscription ? t("stays.plans.renewShort") : t("stays.plans.seePlans")}
        </Link>
      ) : null}
    </section>
  );
}

type PlanData = Awaited<ReturnType<typeof fetchHostPlan>>;
type Plan = PlanData["available_plans"][number];
type PeriodPrice = Plan["period_prices"][number];
type Translate = ReturnType<typeof useT>;

const PERIODS: PlanPeriod[] = ["MONTHLY", "QUARTERLY", "ANNUAL"];
const PERIOD_KEY: Record<PlanPeriod, string> = {
  MONTHLY: "stays.plans.period.monthly",
  QUARTERLY: "stays.plans.period.quarterly",
  ANNUAL: "stays.plans.period.annual",
};
const PER_KEY: Record<PlanPeriod, string> = {
  MONTHLY: "stays.plans.per.monthly",
  QUARTERLY: "stays.plans.per.quarterly",
  ANNUAL: "stays.plans.per.annual",
};

/** "2 of 3 properties · 12 of 30 rooms", with "no limit" where the plan has none. */
export function usageText(data: PlanData, t: Translate): string {
  const { usage } = data;
  const props =
    usage.property_limit === null || usage.property_limit === undefined
      ? t("stays.plans.usageUnlimited", { n: usage.active_properties })
      : t("stays.plans.usageLimited", { n: usage.active_properties, limit: usage.property_limit });
  const rooms =
    usage.room_limit === null || usage.room_limit === undefined
      ? t("stays.plans.roomsUnlimited", { n: usage.active_rooms })
      : t("stays.plans.roomsLimited", { n: usage.active_rooms, limit: usage.room_limit });
  return `${props} · ${rooms}`;
}

/** The plan's price for a period with its GST, or undefined when it is not sold for it. */
export function priceFor(plan: Plan, period: PlanPeriod): PeriodPrice | undefined {
  return plan.period_prices.find((row) => row.period === period);
}

/** The periods at least one plan is sold for, in the order an owner reads them. */
export function offeredPeriods(plans: Plan[]): PlanPeriod[] {
  return PERIODS.filter((period) => plans.some((plan) => priceFor(plan, period)));
}

function cheapestMonthly(data: PlanData): PeriodPrice | null {
  const prices = data.available_plans
    .map((plan) => priceFor(plan, "MONTHLY"))
    .filter((price): price is PeriodPrice => price !== undefined);
  return prices.sort((a, b) => a.base_paise - b.base_paise)[0] ?? null;
}

/** "₹99 + GST": the price before GST, with no GST amount or rate (owner decision, 17 December 2026). */
export function plusGst(price: { base_paise: number; gst_paise: number }, t: Translate): string {
  const base = formatMoney(price.base_paise);
  return price.gst_paise > 0 ? `${base} ${t("stays.plans.gstNote")}` : base;
}

/** What one plan gives, in the owner's words. */
export function planItems(plan: Plan, t: Translate): string[] {
  const caps = new Set(Array.isArray(plan.capabilities) ? (plan.capabilities as string[]) : []);
  const items = [
    plan.max_properties
      ? t("stays.plans.benefit.moreProperties", { n: plan.max_properties })
      : t("stays.plans.benefit.unlimitedProperties"),
    plan.max_rooms
      ? t("stays.plans.benefit.rooms", { n: plan.max_rooms })
      : t("stays.plans.benefit.unlimitedRooms"),
    t("stays.plans.benefit.photos"),
  ];
  if (caps.has("priority_listing")) items.push(t("stays.plans.benefit.priority"));
  if (plan.included_featured_slots) {
    items.push(t("stays.plans.benefit.featuredIncluded", { n: plan.included_featured_slots }));
  }
  if (caps.has("lead_analytics") || caps.has("advanced_analytics")) {
    items.push(t("stays.plans.benefit.analytics"));
  }
  return items;
}

/**
 * Free and every plan side by side, for the period the owner picks, so they see what they get
 * and its price plus GST.
 */
function PlanPicker({
  data,
  busy,
  onChoose,
}: {
  data: PlanData;
  busy: string | null;
  onChoose: (planId: string, period: PlanPeriod) => void;
}) {
  const t = useT();
  const plans = data.available_plans;
  const periods = offeredPeriods(plans);
  const [period, setPeriod] = useState<PlanPeriod>("MONTHLY");
  if (plans.length === 0) return null;
  const chosen = periods.includes(period) ? period : (periods[0] ?? "MONTHLY");
  const currentId = data.subscription?.plan.id;
  // The plan with the most featured slots stands out.
  const mostSlots = Math.max(...plans.map((plan) => plan.included_featured_slots ?? 0));
  const free = [
    t("stays.plans.benefit.freeProperties", { n: data.free_property_limit }),
    t("stays.plans.benefit.freeRooms", { n: data.free_room_limit }),
    t("stays.plans.benefit.photos"),
    t("stays.plans.benefit.enquiries"),
  ];
  return (
    <div className="mt-4">
      {periods.length > 1 ? (
        <div role="radiogroup" aria-label={t("stays.plans.periodLabel")} className="flex flex-wrap gap-2">
          {periods.map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={chosen === value}
              onClick={() => setPeriod(value)}
              className={`min-h-9 rounded-full border px-3 text-sm font-semibold ${
                chosen === value ? "border-action bg-selected-surface text-text" : "border-line text-text-secondary"
              }`}
            >
              {t(PERIOD_KEY[value])}
            </button>
          ))}
        </div>
      ) : null}
      <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <PlanColumn
          name={t("stays.plans.freeName")}
          price={t("stays.plans.benefit.freePrice")}
          items={free}
          current={!data.subscription}
          currentLabel={t("stays.plans.benefit.current")}
        />
        {plans.map((plan) => {
          const price = priceFor(plan, chosen);
          const key = `plan:${plan.id}:${chosen}`;
          return (
            <PlanColumn
              key={plan.id}
              name={plan.name}
              price={price ? `${formatMoney(price.base_paise)} ${t(PER_KEY[chosen])}` : t("stays.plans.notSold")}
              note={
                price && price.gst_paise > 0
                  ? t("stays.plans.gstNote")
                  : undefined
              }
              items={planItems(plan, t)}
              current={plan.id === currentId}
              currentLabel={t("stays.plans.benefit.current")}
              highlight={mostSlots > 0 && plan.included_featured_slots === mostSlots}
              action={
                price ? (
                  <Button
                    size="sm"
                    className="mt-3 w-full"
                    onClick={() => onChoose(plan.id, chosen)}
                    loading={busy === key}
                    disabled={busy !== null}
                  >
                    {plan.id === currentId ? t("stays.plans.renewShort") : t("stays.plans.choose", { plan: plan.name })}
                  </Button>
                ) : null
              }
            />
          );
        })}
      </div>
      <div className="mt-3 text-xs leading-relaxed text-text-secondary">
        <p>{t("stays.plans.benefit.whenEndsFree", { n: data.free_property_limit, rooms: data.free_room_limit })}</p>
        <p className="mt-1">{t("stays.plans.benefit.noAutoRenew")}</p>
      </div>
    </div>
  );
}

function PlanColumn({
  name,
  price,
  note,
  items,
  current,
  currentLabel,
  highlight = false,
  action,
}: {
  name: string;
  price: string;
  note?: string;
  items: string[];
  current: boolean;
  currentLabel: string;
  highlight?: boolean;
  action?: ReactNode;
}) {
  return (
    <div
      className={`flex flex-col rounded-[var(--radius-card)] border p-4 ${
        highlight ? "border-action bg-selected-surface" : "border-line bg-surface"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-bold text-text">{name}</p>
        {current ? <Badge tone="success">{currentLabel}</Badge> : null}
      </div>
      <p className="mt-0.5 text-lg font-extrabold text-navy-900">{price}</p>
      {note ? <p className="text-xs text-text-secondary">{note}</p> : null}
      <ul className="mt-3 space-y-1.5">
        {items.map((item) => (
          <li key={item} className="flex gap-2 text-sm text-text-secondary">
            <Check className="mt-0.5 size-4 shrink-0 text-success-text" aria-hidden />
            <span>{item}</span>
          </li>
        ))}
      </ul>
      <div className="mt-auto">{action}</div>
    </div>
  );
}
