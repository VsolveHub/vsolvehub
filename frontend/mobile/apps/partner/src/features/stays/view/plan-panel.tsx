import { Pressable, View, useWindowDimensions } from "react-native";

import { Children, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { describeError } from "@vsolve/query/native";
import { Badge, Button, COLOR_TOKENS, Select, Text, formatMoney, useT } from "@vsolve/mobile-ui";
import { Check, Sparkles } from "lucide-react-native";
import { useRouter } from "expo-router";
import { PLAN_TAB_HREF } from "./plan-limit-link";

import {
  buyFromAppStore,
  restoreAppStorePurchases,
  useAppStoreShop,
  useCompleteOrOpenCheckout,
  type AppStoreProduct,
} from "@vsolve/mobile-core";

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
import type { StayProperty } from "../model";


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
  const { width } = useWindowDimensions();
  const queryClient = useQueryClient();
  const completeOrOpenCheckout = useCompleteOrOpenCheckout();
  const shop = useAppStoreShop();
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
      queryClient.invalidateQueries({ queryKey: ["partner-stay-properties"] }),
      queryClient.invalidateQueries({ queryKey: FEATURED_SLOTS_KEY }),
      queryClient.invalidateQueries({ queryKey: HOST_PAYMENTS_KEY }),
      queryClient.invalidateQueries({
        queryKey: ["partner-stays", "properties"],
      }),
    ]);
  };

  /** Pay, then re-read until the server has captured it (or give up and say so). */
  const pay = async (kind: "plan" | "slot", key: string, start: () => Promise<string | null | undefined>) => {
    setMessage(null);
    setBusy(key);
    try {
      const attemptId = await start();
      if (!attemptId) throw new Error(t("stays.plans.payFailed"));
      const result = await completeOrOpenCheckout(attemptId);
      if (result.mode === "pending") {
        setMessage(t("stays.plans.payNotReady"));
        return;
      }
      for (let i = 0; i < 8; i += 1) {
        await refresh();
        const purchaseVisible =
          kind === "plan"
            ? queryClient.getQueryData<typeof plan.data>(HOST_PLAN_KEY)?.subscription?.payment_attempt_id === attemptId
            : queryClient.getQueryData<FeaturedSlot[]>(FEATURED_SLOTS_KEY)?.some((slot) => slot.payment_attempt_id === attemptId);
        if (purchaseVisible) return;
        await sleep(1500);
      }
      setMessage(t("stays.plans.payPending"));
    } catch (error) {
      setMessage(friendlyErrorMessage(error, t("stays.plans.payFailed")));
    } finally {
      setBusy(null);
    }
  };

  /** On iPhone Apple takes the payment, and the server switches the plan on before this returns. */
  const payApple = async (key: string, product: AppStoreProduct) => {
    setMessage(null);
    setBusy(key);
    try {
      const outcome = await buyFromAppStore(product);
      if (outcome === "delivered") await refresh();
      if (outcome === "pending") setMessage(t("stays.plans.applePending"));
      if (outcome === "processing") setMessage(t("stays.plans.appleProcessing"));
    } catch (error) {
      setMessage(friendlyErrorMessage(error, t("stays.plans.payFailed")));
    } finally {
      setBusy(null);
    }
  };

  const restore = async () => {
    setMessage(null);
    setBusy("restore");
    try {
      const count = await restoreAppStorePurchases();
      await refresh();
      setMessage(t(count > 0 ? "stays.plans.restored" : "stays.plans.nothingToRestore"));
    } catch {
      setMessage(t("stays.plans.restoreFailed"));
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
    return plan.error ? <Text accessibilityRole="alert" className="text-sm text-danger-text">{friendlyErrorMessage(plan.error)}</Text> : <Text>{t("common.loading")}</Text>;
  }

  const data = plan.data;
  const { subscription } = data;
  const inGrace = subscription?.status === "GRACE";
  // On iPhone only what Apple sells is offered, at Apple's price.
  const offers = appleOffers(data, shop);
  const live = properties.filter((property) => property.public_state === "PUBLISHED");

  return (
    <View className="rounded-card border border-line bg-surface p-5">
      <View className="flex-row flex-wrap items-start justify-between gap-3">
        <View className="min-w-0 max-w-full shrink">
          <View className="flex-row flex-wrap items-center gap-2">
            <Text className="text-lg font-bold text-text">
              {subscription ? subscription.plan.name : t("stays.plans.freeName")}
            </Text>
            {subscription?.period === "TRIAL" ? <Badge tone="info">{t("stays.plans.trialBadge")}</Badge> : null}
            {inGrace ? <Badge tone="warning">{t("stays.plans.grace")}</Badge> : null}
          </View>
          <Text className="text-sm text-text-secondary">{usageText(data, t)}</Text>
          {subscription ? (
            <Text className="text-xs text-text-secondary">
              {inGrace
                ? t("stays.plans.graceUntil", {
                    date: dateText(subscription.grace_ends_at),
                  })
                : t("stays.plans.renewsOn", {
                    date: dateText(subscription.ends_at),
                  })}
            </Text>
          ) : null}
        </View>
        {data.trial_available && data.trial_plan_name ? (
          <Button onPress={() => trial.mutate()} loading={trial.isPending} disabled={busy !== null}>
            {t("stays.plans.trialStart", {
              plan: data.trial_plan_name,
              days: data.trial_days,
            })}
          </Button>
        ) : null}
      </View>

      <PlanPicker
        data={offers.data}
        applePrice={shop.active ? offers.priceOf : undefined}
        busy={trial.isPending ? "trial" : busy}
        onChoose={(planId, period) => {
          const key = `plan:${planId}:${period}`;
          if (shop.active) {
            const product = shop.find({ kind: "HOST_PLAN", plan_id: planId, period });
            if (product) void payApple(key, product);
            return;
          }
          void pay("plan", key, async () => (await buyHostPlan(planId, period)).payment_attempt_id);
        }}
      />

      <View className="mt-5 border-t border-line pt-4">
        <View className="flex-row items-center gap-1.5">
          <Sparkles size={16} color={COLOR_TOKENS.warningText} />
          <Text className="shrink text-sm font-bold text-text">{t("stays.plans.featuredHeading")}</Text>
        </View>
        <Text className="mt-1 text-xs text-text-secondary">{t("stays.plans.featuredHelp")}</Text>
        <View className="mt-2 flex-row flex-wrap gap-2">
          {offers.data.featured_options.map((option) => (
            <Button
              key={option.days}
              variant="secondary"
              size="sm"
              onPress={() => {
                const key = `slot:${option.days}`;
                const product = shop.find({ kind: "FEATURED_SLOT", days: option.days });
                if (product) void payApple(key, product);
                else if (!shop.active) {
                  void pay("slot", key, async () => (await buyFeaturedSlot(option.days)).payment_attempt_id);
                }
              }}
              loading={busy === `slot:${option.days}`}
              disabled={busy !== null || trial.isPending}
            >
              {t("stays.plans.buySlotGst", {
                days: option.days,
                price: shop.find({ kind: "FEATURED_SLOT", days: option.days })?.displayPrice ?? plusGst(option, t),
              })}
            </Button>
          ))}
        </View>
        {slots.isLoading ? <Text className="mt-3 text-text-secondary">{t("common.loading")}</Text> :
          slots.error ? <Text accessibilityRole="alert" className="mt-3 text-danger-text">{friendlyErrorMessage(slots.error)}</Text> :
          slots.data && slots.data.length > 0 ? (
          <PlanGrid columns={width >= 640 ? 2 : 1} gap={8}>
            {slots.data.map((slot) => (
              <SlotRow key={slot.id} slot={slot} live={live} onChanged={refresh} />
            ))}
          </PlanGrid>
        ) : (
          <Text className="mt-3 text-sm text-text-secondary">{t("stays.plans.noSlots")}</Text>
        )}
      </View>

      {shop.active ? (
        <View className="mt-4 items-start gap-2 border-t border-line pt-4">
          {shop.isError ? <Text className="text-xs text-text-secondary">{t("stays.plans.appleUnavailable")}</Text> : null}
          <Button
            variant="outline"
            size="sm"
            onPress={() => void restore()}
            loading={busy === "restore"}
            disabled={busy !== null || trial.isPending}
          >
            {t("stays.plans.restore")}
          </Button>
        </View>
      ) : null}

      {message ? (
        <Text accessibilityRole="alert" className="mt-3 text-sm font-semibold text-danger-text">
          {message}
        </Text>
      ) : null}
    </View>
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
    mutationFn: (propertyId: string | null) => assignFeaturedSlot(slot.id, propertyId),
    onSuccess: onChanged,
  });
  const locked = Boolean(slot.reassign_available_at) && Boolean(slot.property);
  return (
    <View className="grow min-w-0 rounded-control border border-line p-3">
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        <Text className="text-xs font-semibold text-text-secondary">
          {slot.source === "INCLUDED" ? t("stays.plans.slotIncluded") : t("stays.plans.slotPaid")} ·{" "}
          {t("stays.plans.slotEnds", { date: dateText(slot.ends_at) })}
        </Text>
      </View>
      <Select
        className="mt-2 min-h-10 text-sm"
        placeholder={t("stays.plans.slotPick")}
        value={slot.property ?? ""}
        disabled={assign.isPending}
        onChange={(event) => assign.mutate(event.target.value || null)}
        options={[
          { value: "", label: t("stays.plans.slotEmpty") },
          ...live.map((row) => ({ value: row.id, label: row.title })),
        ]}
      />
      {locked ? (
        <Text className="mt-1 text-xs text-text-secondary">
          {t("stays.plans.slotCooldown", {
            date: dateTimeText(slot.reassign_available_at),
          })}
        </Text>
      ) : null}
      {assign.isError ? (
        <Text accessibilityRole="alert" className="mt-1 text-xs font-semibold text-danger-text">
          {friendlyErrorMessage(assign.error)}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * The plan at a glance on the stays Home dashboard: plan name, what it allows, when it ends,
 * and a link to the plans. Paying and featured listings stay on the plan tab, where it links.
 */
export function PlanStrip() {
  const t = useT();
  const router = useRouter();
  const shop = useAppStoreShop();
  const plan = useQuery({ queryKey: HOST_PLAN_KEY, queryFn: fetchHostPlan });
  if (!plan.data) return plan.error ? (
    <View className="gap-2">
      <Text accessibilityRole="alert" className="text-sm text-danger-text">{friendlyErrorMessage(plan.error)}</Text>
      <Button variant="outline" loading={plan.isFetching} onPress={() => void plan.refetch()}>{t("common.retry")}</Button>
    </View>
  ) : null;
  const data = plan.data;
  const { subscription } = data;
  const inGrace = subscription?.status === "GRACE";
  const offers = appleOffers(data, shop);
  const cheapest = cheapestMonthly(offers.data);
  const cheapestPlan = offers.data.available_plans.find((row) => cheapest && priceFor(row, "MONTHLY") === cheapest);
  const cheapestPrice = cheapest ? (offers.priceOf(cheapestPlan?.id, "MONTHLY") ?? plusGst(cheapest, t)) : "";
  return (
    <View
      accessibilityLabel={t("stays.plans.stripLabel")}
      className="flex-row flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-surface px-4 py-3"
    >
      <View className="min-w-0 max-w-full shrink">
        <View className="flex-row flex-wrap items-center gap-2">
          <Text className="text-sm font-bold text-text">
            {subscription ? subscription.plan.name : t("stays.plans.freeName")}
          </Text>
          {inGrace ? <Badge tone="warning">{t("stays.plans.grace")}</Badge> : null}
        </View>
        <Text className="text-xs text-text-secondary">
          {usageText(data, t)}
          {subscription
            ? ` · ${
                inGrace
                  ? t("stays.plans.graceUntil", { date: dateText(subscription.grace_ends_at) })
                  : t("stays.plans.renewsOn", { date: dateText(subscription.ends_at) })
              }`
            : ""}
        </Text>
        {!subscription && cheapest ? (
          <Text className="mt-0.5 text-xs font-semibold text-text">
            {data.trial_available && data.trial_plan_name
              ? t("stays.plans.trialPitch", { plan: data.trial_plan_name, days: data.trial_days })
              : t("stays.plans.plansFrom", { price: cheapestPrice })}{" "}
            <Text accessibilityRole="link" onPress={() => router.push(PLAN_TAB_HREF)} className="text-text-link underline">
              {t("stays.plans.benefit.seeAll")}
            </Text>
          </Text>
        ) : null}
      </View>
      {offers.data.available_plans.length > 0 ? (
        <Button size="sm" onPress={() => router.push(PLAN_TAB_HREF)}>
          {subscription ? t("stays.plans.renewShort") : t("stays.plans.seePlans")}
        </Button>
      ) : null}
    </View>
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

/**
 * What can be sold on this phone. Off iPhone that is everything the server lists. On iPhone it is
 * only what Apple has on sale, so a price or button never leads anywhere but Apple's payment.
 */
function appleOffers(data: PlanData, shop: ReturnType<typeof useAppStoreShop>) {
  const priceOf = (planId: string | undefined, period: PlanPeriod) =>
    planId ? shop.find({ kind: "HOST_PLAN", plan_id: planId, period })?.displayPrice : undefined;
  if (!shop.active) return { data, priceOf };
  return {
    data: {
      ...data,
      available_plans: data.available_plans
        .map((plan) => ({ ...plan, period_prices: plan.period_prices.filter((row) => priceOf(plan.id, row.period)) }))
        .filter((plan) => plan.period_prices.length > 0),
      featured_options: data.featured_options.filter((option) =>
        shop.find({ kind: "FEATURED_SLOT", days: option.days }),
      ),
    },
    priceOf,
  };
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

/** Same price presentation as the website; checkout retains the full server total. */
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
    plan.max_rooms ? t("stays.plans.benefit.rooms", { n: plan.max_rooms }) : t("stays.plans.benefit.unlimitedRooms"),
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
  applePrice,
  busy,
  onChoose,
}: {
  data: PlanData;
  /** iPhone only: Apple's price, tax included, which replaces ours. */
  applePrice?: (planId: string, period: PlanPeriod) => string | undefined;
  busy: string | null;
  onChoose: (planId: string, period: PlanPeriod) => void;
}) {
  const t = useT();
  const { width } = useWindowDimensions();
  const plans = data.available_plans;
  const periods = offeredPeriods(plans);
  const [period, setPeriod] = useState<PlanPeriod>("MONTHLY");
  if (plans.length === 0) return null;
  const chosen = periods.includes(period) ? period : (periods[0] ?? "MONTHLY");
  const currentId = data.subscription?.plan.id;
  const mostSlots = Math.max(...plans.map((plan) => plan.included_featured_slots ?? 0));
  const free = [
    t("stays.plans.benefit.freeProperties", { n: data.free_property_limit }),
    t("stays.plans.benefit.freeRooms", { n: data.free_room_limit }),
    t("stays.plans.benefit.photos"),
    t("stays.plans.benefit.enquiries"),
  ];
  return (
    <View className="mt-4">
      {periods.length > 1 ? (
        <View accessibilityRole="radiogroup" accessibilityLabel={t("stays.plans.periodLabel")} className="flex-row flex-wrap gap-2">
          {periods.map((value) => (
            <Pressable
              accessibilityRole="radio"
              accessibilityLabel={t(PERIOD_KEY[value])}
              key={value}
              accessibilityState={{ checked: chosen === value }}
              hitSlop={{ top: 4, bottom: 4 }}
              onPress={() => setPeriod(value)}
              className={`min-h-9 justify-center rounded-full border px-3 ${
                chosen === value ? "border-action bg-selected-surface" : "border-line"
              }`}
            >
              <Text className={`text-sm font-semibold ${chosen === value ? "text-text" : "text-text-secondary"}`}>
                {t(PERIOD_KEY[value])}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      <PlanGrid columns={width >= 1280 ? 4 : width >= 768 ? 2 : 1} gap={12}>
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
              price={
                price
                  ? `${applePrice?.(plan.id, chosen) ?? formatMoney(price.base_paise)} ${t(PER_KEY[chosen])}`
                  : t("stays.plans.notSold")
              }
              note={
                !applePrice && price && price.gst_paise > 0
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
                    onPress={() => onChoose(plan.id, chosen)}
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
      </PlanGrid>
      <View className="mt-3">
        <Text className="text-xs leading-relaxed text-text-secondary">
          {t("stays.plans.benefit.whenEndsFree", { n: data.free_property_limit, rooms: data.free_room_limit })}
        </Text>
        <Text className="mt-1 text-xs leading-relaxed text-text-secondary">{t("stays.plans.benefit.noAutoRenew")}</Text>
      </View>
    </View>
  );
}

function PlanGrid({ children, columns, gap }: { children: ReactNode; columns: number; gap: number }) {
  const cards = Children.toArray(children);
  return (
    <View className="mt-3" style={{ gap }}>
      {Array.from({ length: Math.ceil(cards.length / columns) }, (_, row) => (
        <View key={row} className="flex-row" style={{ gap }}>
          {Array.from({ length: columns }, (_, column) => (
            <View key={column} className="flex-1 min-w-0">
              {cards[row * columns + column]}
            </View>
          ))}
        </View>
      ))}
    </View>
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
    <View
      // `grow`, not `flex-1`: its zero basis collapses the card to its padding on a phone.
      className={`grow min-w-0 rounded-card border p-4 ${
        highlight ? "border-action bg-selected-surface" : "border-line bg-surface"
      }`}
    >
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        <Text className="text-sm font-bold text-text">{name}</Text>
        {current ? <Badge tone="success">{currentLabel}</Badge> : null}
      </View>
      <Text className="mt-0.5 text-lg font-extrabold text-navy-900">{price}</Text>
      {note ? <Text className="text-xs text-text-secondary">{note}</Text> : null}
      <View className="mt-3 gap-1.5">
        {items.map((item) => (
          <View key={item} className="flex-row gap-2">
            <Check size={16} color={COLOR_TOKENS.successText} />
            <Text className="shrink text-sm text-text-secondary">{item}</Text>
          </View>
        ))}
      </View>
      <View className="mt-auto">{action}</View>
    </View>
  );
}

function friendlyErrorMessage(error: unknown, fallback = "") {
  return describeError(error, "mutation").message || fallback;
}
