// Ported from frontend/apps/customer/features/checkout/view/order-summary.tsx
import { Text, formatMoney } from "@vsolve/mobile-ui";
import { Image } from "expo-image";
import { View } from "react-native";

import { useServiceDetail } from "@/features/catalog/client-queries";
import type { Cart, GroupQuote, SchedulingGroup } from "../queries";
import { formatServiceDuration } from "./duration";
import type { PaymentPreview } from "@vsolve/query/native";

export interface OrderSummaryProps {
  cart: Cart;
  groups: readonly SchedulingGroup[];
  quote: GroupQuote | null;
  couponPreview?: PaymentPreview | null;
}

/**
 * What is being booked and, once every visit has a time, what it costs, in one card. The amount
 * to pay and the confirm button live in the checkout's bottom bar, not here.
 */
export function OrderSummary({ cart, groups, quote, couponPreview = null }: OrderSummaryProps) {
  return quote === null ? <UnpricedSummary cart={cart} groups={groups} /> : <PricedSummary quote={quote} couponPreview={couponPreview} />;
}

function ServiceItemRow({ item }: { item: Cart["items"][number] }) {
  const detail = useServiceDetail(item.service_slug);
  const imageUrl = detail.data?.cover?.url ?? "";

  return (
    <View className="flex-row items-center gap-3">
      <View className="size-12 items-center justify-center overflow-hidden rounded-xl bg-warm-100">
        {imageUrl !== "" ? (
          <Image
            source={{ uri: imageUrl }}
            contentFit={
              imageUrl.includes("/Service Cover/") || imageUrl.includes("/Service%20Cover/")
                ? "contain"
                : "cover"
            }
            style={{ width: "100%", height: "100%" }}
          />
        ) : (
          <View className="size-full items-center justify-center bg-surface-sunken">
            <Text className="text-xs font-bold text-text-muted">VS</Text>
          </View>
        )}
      </View>
      <View className="min-w-0 flex-1">
        <Text className="text-sm font-semibold text-text">
          {item.service_name}
        </Text>
        {item.variant_name ? (
          <Text className="mt-0.5 text-xs text-text-secondary">
            {item.variant_name}
          </Text>
        ) : null}
      </View>
      {item.quantity > 1 ? (
        <Text className="shrink-0 text-sm font-medium text-text-secondary">× {item.quantity}</Text>
      ) : null}
    </View>
  );
}

function UnpricedSummary({ cart, groups }: { cart: Cart; groups: readonly SchedulingGroup[] }) {
  // One section per visit once the server has grouped the cart; until then, the plain list.
  const sections =
    groups.length > 0
      ? groups.map((g) => ({
          key: g.key,
          heading: g.label,
          note: g.estimated_duration_minutes ? `About ${formatServiceDuration(g.estimated_duration_minutes)}` : null,
          items: cart.items.filter((item) => g.cart_item_ids.includes(item.id)),
        }))
      : [{ key: "all", heading: null, note: null, items: cart.items }];

  return (
    <View className="rounded-2xl border border-line bg-surface p-4 shadow-xs">
      <Text className="text-base font-bold text-text">Your services</Text>

      {sections.map((section, index) => (
        <View key={section.key} className={index === 0 ? "mt-3" : "mt-4 border-t border-line/70 pt-4"}>
          {section.heading ? (
            <View className="mb-2.5 flex-row items-baseline justify-between gap-2">
              <Text className="min-w-0 flex-1 text-sm font-semibold text-text">{section.heading}</Text>
              {section.note ? <Text className="shrink-0 text-xs text-text-muted">{section.note}</Text> : null}
            </View>
          ) : null}
          <View className="gap-3">
            {section.items.map((item) => (
              <ServiceItemRow key={item.id} item={item} />
            ))}
          </View>
        </View>
      ))}

      <View className="mt-4 rounded-xl bg-surface-sunken px-3 py-2.5">
        <Text className="text-xs leading-relaxed text-text-secondary">
          We work out the price once every visit has a time — it depends on how many professionals your
          booking needs.
        </Text>
      </View>
    </View>
  );
}

type QuoteLine = GroupQuote["units"][number]["lines"][number];

/**
 * A ₹0 minimum-visit top-up is not a charge, and asking the customer to work out that it means
 * nothing is worse than leaving it out (the same rule as the cart's payment summary).
 */
function isShown(line: QuoteLine): boolean {
  return !(line.kind === "MINIMUM_VISIT_ADJUSTMENT" && line.amount.amount_paise === 0);
}

function formatVisitStart(startsAt: string): string {
  return new Date(startsAt).toLocaleString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

function PricedSummary({ quote, couponPreview }: { quote: GroupQuote; couponPreview: PaymentPreview | null }) {
  const isMultiVisit = quote.units.length > 1;

  return (
    <View className="rounded-2xl border border-line bg-surface p-4 shadow-xs">
      <Text className="text-base font-bold text-text">Payment summary</Text>

      {quote.units.map((unit, index) => (
        <View key={unit.id} className={index === 0 ? "mt-3" : "mt-4 border-t border-line/70 pt-4"}>
          {isMultiVisit ? (
            <View className="flex-row items-baseline justify-between gap-2">
              <Text className="text-sm font-semibold text-text">
                Visit {index + 1} of {quote.units.length}
              </Text>
              <Text className="text-sm font-semibold tabular-nums text-text">
                {formatMoney(unit.total.amount_paise)}
              </Text>
            </View>
          ) : null}
          <Text className={isMultiVisit ? "mt-0.5 text-xs text-text-secondary" : "text-xs text-text-secondary"}>
            {formatVisitStart(unit.starts_at)} · {unit.arrival_window_minutes} min arrival window
          </Text>

          <View className="mt-2.5 gap-2">
            {unit.lines.filter(isShown).map((line) => (
              <View key={line.id} className="flex-row items-start justify-between gap-3">
                <Text className="min-w-0 flex-1 text-sm text-text-secondary">
                  {line.label}
                  {line.quantity > 1 ? <Text className="text-text-muted"> × {line.quantity}</Text> : null}
                </Text>
                <Text className="shrink-0 text-sm tabular-nums text-text">
                  {formatMoney(line.amount.amount_paise)}
                </Text>
              </View>
            ))}
          </View>
        </View>
      ))}

      <View className="mt-4 border-t border-line pt-3">
        <View className="flex-row items-baseline justify-between gap-3">
          <Text className="text-base font-bold text-text">Total bill</Text>
          <View className="items-end">
            {couponPreview?.coupon ? <Text className="text-xs font-semibold text-success-text">{couponPreview.coupon.code} · −{formatMoney(couponPreview.coupon.discount_paise)}</Text> : null}
            <Text className="text-lg font-extrabold tabular-nums text-text">{formatMoney(couponPreview?.to_pay_paise ?? quote.total.amount_paise)}</Text>
          </View>
        </View>
        <Text className="mt-0.5 text-xs text-text-muted">
          {quote.tax_included ? "Includes taxes and charges." : "Taxes are added on top of the price."}
        </Text>
      </View>

      <View className="mt-3 rounded-xl bg-surface-sunken px-3 py-2.5">
        <Text className="text-xs leading-relaxed text-text-secondary">
          You will pay after we have assigned your professionals.
        </Text>
      </View>
    </View>
  );
}
