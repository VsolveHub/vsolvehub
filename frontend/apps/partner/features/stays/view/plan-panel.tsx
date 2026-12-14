"use client";

import { useState } from "react";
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
  type FeaturedSlot,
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
 * The host's plan, how many properties are live against the limit, and the featured slots.
 * Free hosts keep a few properties live; Growth Host lifts the limit and includes slots; any
 * host can buy more slots. Every number comes from the server.
 */
export function PlanPanel({ properties }: { properties: StayProperty[] }) {
  const t = useT();
  const queryClient = useQueryClient();
  const plan = useQuery({ queryKey: HOST_PLAN_KEY, queryFn: fetchHostPlan });
  const slots = useQuery({
    queryKey: FEATURED_SLOTS_KEY,
    queryFn: fetchFeaturedSlots,
  });
  const [busy, setBusy] = useState<"plan" | "slot" | null>(null);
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
    start: () => Promise<string | null | undefined>,
  ) => {
    setMessage(null);
    setBusy(kind);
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

  if (!plan.data) {
    return plan.error ? (
      <p className="text-sm text-danger-text">
        {friendlyErrorMessage(plan.error)}
      </p>
    ) : null;
  }

  const { subscription, usage, available_plans: plans } = plan.data;
  const growth = plans[0];
  const inGrace = subscription?.status === "GRACE";
  const limitText =
    usage.property_limit === null || usage.property_limit === undefined
      ? t("stays.plans.usageUnlimited", { n: usage.active_properties })
      : t("stays.plans.usageLimited", {
          n: usage.active_properties,
          limit: usage.property_limit,
        });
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
            {inGrace ? (
              <Badge tone="warning">{t("stays.plans.grace")}</Badge>
            ) : null}
          </h2>
          <p className="text-sm text-text-secondary">{limitText}</p>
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
        {growth ? (
          <Button
            onClick={() =>
              pay(
                "plan",
                async () => (await buyHostPlan(growth.id)).payment_attempt_id,
              )
            }
            loading={busy === "plan"}
            disabled={busy !== null}
          >
            {subscription
              ? t("stays.plans.renew", {
                  price: formatMoney(growth.price_paise),
                })
              : t("stays.plans.upgrade", {
                  price: formatMoney(growth.price_paise),
                })}
          </Button>
        ) : null}
      </div>
      <PlanBenefits data={plan.data} />

      <div className="mt-5 border-t border-line pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-text">
            <Sparkles className="size-4 text-amber-600" aria-hidden />
            {t("stays.plans.featuredHeading")}
          </h3>
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              pay(
                "slot",
                async () => (await buyFeaturedSlot()).payment_attempt_id,
              )
            }
            loading={busy === "slot"}
            disabled={busy !== null}
          >
            {t("stays.plans.buySlot", {
              price: formatMoney(plan.data.featured_slot_price_paise),
              days: plan.data.featured_slot_days,
            })}
          </Button>
        </div>
        <p className="mt-1 text-xs text-text-secondary">
          {t("stays.plans.featuredHelp")}
        </p>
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
 * The plan at a glance on the stays Home dashboard: plan name, how many properties it allows,
 * when it ends (or the grace notice), and a way to upgrade or renew. Paying and featured slots
 * stay on Your properties (`PlanPanel`), where the strip links.
 */
export function PlanStrip() {
  const t = useT();
  const plan = useQuery({ queryKey: HOST_PLAN_KEY, queryFn: fetchHostPlan });
  if (!plan.data) return null;
  const { subscription, usage, available_plans: plans } = plan.data;
  const growth = plans[0];
  const inGrace = subscription?.status === "GRACE";
  const limitText =
    usage.property_limit === null || usage.property_limit === undefined
      ? t("stays.plans.usageUnlimited", { n: usage.active_properties })
      : t("stays.plans.usageLimited", { n: usage.active_properties, limit: usage.property_limit });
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
          {limitText}
          {subscription
            ? ` · ${
                inGrace
                  ? t("stays.plans.graceUntil", { date: dateText(subscription.grace_ends_at) })
                  : t("stays.plans.renewsOn", { date: dateText(subscription.ends_at) })
              }`
            : ""}
        </p>
        {!subscription && growth ? (
          <p className="mt-0.5 text-xs font-semibold text-text">
            {t("stays.plans.growthPitch", { slots: growth.included_featured_slots ?? 0 })}{" "}
            <Link href={PLAN_TAB_HREF} className="text-text-link underline">
              {t("stays.plans.benefit.seeAll")}
            </Link>
          </p>
        ) : null}
      </div>
      {growth ? (
        <Link href={PLAN_TAB_HREF} className={buttonStyles({ size: "sm" })}>
          {subscription
            ? t("stays.plans.renew", { price: formatMoney(growth.price_paise) })
            : t("stays.plans.upgrade", { price: formatMoney(growth.price_paise) })}
        </Link>
      ) : null}
    </section>
  );
}

type PlanData = Awaited<ReturnType<typeof fetchHostPlan>>;

/**
 * What each plan gives, side by side, so a host knows what they pay for before paying. Every
 * number comes from the server (free limit, plan price and length, included slots, slot price).
 */
export function PlanBenefits({ data }: { data: PlanData }) {
  const t = useT();
  const growth = data.available_plans[0];
  if (!growth) return null;
  const onGrowth = Boolean(data.subscription);
  const unlimited = !growth.max_properties;
  const days = growth.duration_days ?? 30;
  const free = [
    t("stays.plans.benefit.freeProperties", { n: data.free_property_limit }),
    t("stays.plans.benefit.enquiries"),
    t("stays.plans.benefit.bookings"),
    t("stays.plans.benefit.noFeatured"),
  ];
  const paid = [
    unlimited
      ? t("stays.plans.benefit.unlimitedProperties")
      : t("stays.plans.benefit.moreProperties", { n: growth.max_properties ?? 0 }),
    t("stays.plans.benefit.featuredIncluded", { n: growth.included_featured_slots ?? 0 }),
    t("stays.plans.benefit.featuredWhat"),
    t("stays.plans.benefit.everythingFree"),
  ];
  return (
    <div className="mt-4 grid gap-3 sm:grid-cols-2">
      <PlanColumn
        name={t("stays.plans.freeName")}
        price={t("stays.plans.benefit.freePrice")}
        items={free}
        current={!onGrowth}
        currentLabel={t("stays.plans.benefit.current")}
      />
      <PlanColumn
        name={growth.name}
        price={t("stays.plans.benefit.paidPrice", { price: formatMoney(growth.price_paise), days })}
        items={paid}
        current={onGrowth}
        currentLabel={t("stays.plans.benefit.current")}
        highlight
      />
      <div className="text-xs leading-relaxed text-text-secondary sm:col-span-2">
        <p>
          {t("stays.plans.benefit.extraSlot", {
            price: formatMoney(data.featured_slot_price_paise),
            days: data.featured_slot_days,
          })}
        </p>
        <p className="mt-1">
          {t("stays.plans.benefit.whenEnds", { n: data.free_property_limit })}
        </p>
        <p className="mt-1">{t("stays.plans.benefit.noAutoRenew")}</p>
      </div>
    </div>
  );
}

function PlanColumn({
  name,
  price,
  items,
  current,
  currentLabel,
  highlight = false,
}: {
  name: string;
  price: string;
  items: string[];
  current: boolean;
  currentLabel: string;
  highlight?: boolean;
}) {
  return (
    <div
      className={`rounded-[var(--radius-card)] border p-4 ${
        highlight ? "border-action bg-selected-surface" : "border-line bg-surface"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-bold text-text">{name}</p>
        {current ? <Badge tone="success">{currentLabel}</Badge> : null}
      </div>
      <p className="mt-0.5 text-lg font-extrabold text-navy-900">{price}</p>
      <ul className="mt-3 space-y-1.5">
        {items.map((item) => (
          <li key={item} className="flex gap-2 text-sm text-text-secondary">
            <Check className="mt-0.5 size-4 shrink-0 text-success-text" aria-hidden />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
