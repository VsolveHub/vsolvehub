"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { friendlyErrorMessage } from "@vsolve/query";
import { Badge, Button, Select, formatMoney, useT } from "@vsolve/ui";
import { Sparkles } from "lucide-react";

import { completeOrOpenCheckout } from "@/features/payment/standalone-handoff";

import {
  FEATURED_SLOTS_KEY,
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
      {!subscription && growth ? (
        <p className="mt-2 text-xs text-text-secondary">
          {t("stays.plans.growthPitch", {
            slots: growth.included_featured_slots ?? 0,
          })}
        </p>
      ) : null}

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
          <ul className="mt-3 space-y-2">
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
        className="mt-2"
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
