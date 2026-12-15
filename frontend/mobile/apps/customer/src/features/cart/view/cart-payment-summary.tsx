import { COLOR_TOKENS, Sheet, Text, formatMoney } from "@vsolve/mobile-ui";
import { ChevronRight } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import type { Cart } from "@/features/checkout/queries";

type CartEstimate = NonNullable<Cart["estimate"]>;
type CartVisit = CartEstimate["visits"][number];
type CartLine = Cart["items"][number];

/**
 * The cart's payment summary: one row per professional, each opening to what it is made of.
 *
 * Every professional's trip is a visit priced on its own — its own minimum visit charge and its own
 * platform fee (`apps.pricing.visit_price` on the server). The rows are `estimate.visits`, named as
 * the slot picker and the checkout name them; which services share a professional is the server's
 * answer and is never worked out here. Tapping a row opens the breakdown: each service, the top-up
 * when one applies, the platform fee, the visit total and the GST inside it. The flat fee is stated
 * per visit under the rows, so a second professional's fee is never a surprise at checkout.
 */
export function CartPaymentSummary({ estimate, items }: { estimate: CartEstimate; items: CartLine[] }) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const open = estimate.visits.find((visit) => visit.key === openKey) ?? null;
  const perVisitFee = estimate.platform_fee_per_visit;

  return (
    <View>
      <Text className="mb-1 text-base font-bold text-navy-900">Payment summary</Text>

      <View>
        {estimate.visits.map((visit) => (
          <Pressable
            key={visit.key}
            accessibilityRole="button"
            accessibilityLabel={`${visit.label}, ${formatMoney(visit.total.amount_paise)}. Show the breakdown`}
            onPress={() => setOpenKey(visit.key)}
            className="flex-row items-center justify-between gap-3 border-b border-line/60 py-3 active:opacity-70"
          >
            <View className="min-w-0 flex-1 flex-row items-center gap-1">
              <Text className="shrink text-sm font-semibold text-navy-900 underline">{visit.label}</Text>
              <ChevronRight size={14} color={COLOR_TOKENS.textMuted} />
            </View>
            <Text className="shrink-0 text-sm font-bold text-navy-900 tabular-nums">
              {formatMoney(visit.total.amount_paise)}
            </Text>
          </Pressable>
        ))}
      </View>

      <View className="mt-3 flex-row items-baseline justify-between gap-3">
        <Text className="min-w-0 flex-1 text-base font-bold text-navy-900">Amount to pay</Text>
        <Text className="shrink-0 text-lg font-extrabold text-navy-900 tabular-nums">
          {formatMoney(estimate.total.amount_paise)}
        </Text>
      </View>
      <View className="mt-0.5 flex-row items-baseline justify-between gap-3">
        <Text className="min-w-0 flex-1 text-xs text-text-muted">
          {estimate.tax_included ? "Includes GST" : "Taxes"}
        </Text>
        <Text className="shrink-0 text-xs text-text-muted tabular-nums">{formatMoney(estimate.tax.amount_paise)}</Text>
      </View>

      {perVisitFee ? (
        <View className="mt-3 rounded-xl bg-surface-sunken px-3 py-2">
          <Text className="text-xs leading-relaxed text-text-secondary">
            Platform fee: {formatMoney(perVisitFee.amount_paise)} per professional visit.
            {estimate.visits.length > 1
              ? ` Your cart needs ${estimate.visits.length} professionals, so ${estimate.visits.length} visits.`
              : ""}
          </Text>
        </View>
      ) : null}

      <Sheet
        open={open !== null}
        onOpenChange={(next) => {
          if (!next) setOpenKey(null);
        }}
        title={open?.label ?? ""}
        description="What this professional's visit costs"
      >
        {open ? <VisitBreakdown visit={open} items={items} /> : null}
      </Sheet>
    </View>
  );
}

function VisitBreakdown({ visit, items }: { visit: CartVisit; items: CartLine[] }) {
  const lines = items.filter((item) => visit.cart_item_ids.includes(item.id));
  return (
    <View className="gap-3 pb-2">
      {lines.map((item) => (
        <Row
          key={item.id}
          label={item.quantity > 1 ? `${item.service_name} × ${item.quantity}` : item.service_name}
          value={item.amount ? formatMoney(item.amount.amount_paise) : "—"}
        />
      ))}
      {visit.minimum_visit_topup.amount_paise > 0 ? (
        <Row
          label="Minimum visit charge"
          hint="The work is under the minimum for a visit"
          value={formatMoney(visit.minimum_visit_topup.amount_paise)}
        />
      ) : null}
      <Row label="Platform fee" value={formatMoney(visit.platform_fee.amount_paise)} />
      <View className="border-t border-line pt-3">
        <Row label="Visit total" value={formatMoney(visit.total.amount_paise)} strong />
        <Text className="mt-1 text-xs text-text-muted">{visit.tax_included ? "Includes GST" : "Taxes"} {formatMoney(visit.tax.amount_paise)}</Text>
      </View>
    </View>
  );
}

function Row({ label, value, hint, strong = false }: { label: string; value: string; hint?: string; strong?: boolean }) {
  return (
    <View className="flex-row items-baseline justify-between gap-3">
      <View className="min-w-0 flex-1">
        <Text className={strong ? "text-base font-bold text-navy-900" : "text-sm text-text-secondary"}>{label}</Text>
        {hint ? <Text className="text-xs text-text-muted">{hint}</Text> : null}
      </View>
      <Text
        className={
          strong
            ? "shrink-0 text-base font-extrabold text-navy-900 tabular-nums"
            : "shrink-0 text-sm font-semibold text-navy-900 tabular-nums"
        }
      >
        {value}
      </Text>
    </View>
  );
}
