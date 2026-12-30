// Ported from frontend/apps/customer/features/rentals/view/rental-price-box.tsx
import { useQuery } from "@tanstack/react-query";
import { describeError } from "@vsolve/query/native";
import { COLOR_TOKENS, Text, formatMoney } from "@vsolve/mobile-ui";
import { Info } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { calculateRentalDays, type RentalAsset } from "../model";
import { fetchRentalEstimate } from "../queries";

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row justify-between gap-3">
      <Text className="min-w-0 flex-1 text-xs text-text-secondary">{label}</Text>
      <Text className="shrink-0 text-xs font-semibold tabular-nums text-text">{value}</Text>
    </View>
  );
}

/**
 * What the chosen dates cost. The lines and the total come from the server.
 *
 * `isPricedBelow` is for self pickup: the pay box under this one already lists the same lines with
 * the coupon and V Coins, so only the dates and the transport are shown here.
 */
export function RentalPriceBox({
  asset,
  startDate,
  endDate,
  quantity,
  isDelivery,
  isPricedBelow,
}: {
  asset: Pick<RentalAsset, "id" | "daily_rate_paise">;
  startDate: string;
  endDate: string;
  quantity: number;
  isDelivery: boolean;
  isPricedBelow: boolean;
}) {
  const query = { asset_id: asset.id, start_date: startDate, end_date: endDate, quantity };
  const estimate = useQuery({
    queryKey: ["rental-estimate", query],
    queryFn: () => fetchRentalEstimate(query),
    enabled: !isPricedBelow && startDate !== "" && endDate > startDate,
  });
  const days = calculateRentalDays(startDate, endDate);

  return (
    <View className="gap-2.5 rounded-xl border border-line bg-surface-sunken p-4">
      <Row
        label="Rental duration"
        value={`${days} day${days === 1 ? "" : "s"} × ${formatMoney(asset.daily_rate_paise)}${
          quantity > 1 ? ` × ${quantity}` : ""
        }`}
      />
      {isPricedBelow
        ? null
        : estimate.data?.lines.map((line) => (
            <Row key={line.code} label={line.label} value={formatMoney(line.amount_paise)} />
          ))}
      <Row label="Transport" value={isDelivery ? "Quoted by the owner" : "Free (self pickup)"} />

      {isPricedBelow ? null : estimate.data ? (
        <View className="flex-row items-center justify-between gap-3 border-t border-line pt-2.5">
          <Text className="min-w-0 flex-1 text-sm font-bold text-text">
            {isDelivery ? "Total before transport" : "Total"}
          </Text>
          <Text className="shrink-0 text-base font-bold tabular-nums text-action-strong">
            {formatMoney(estimate.data.total_paise)}
          </Text>
        </View>
      ) : estimate.isError ? (
        <View>
          <Text accessibilityRole="alert" className="text-xs text-text-secondary">
            {describeError(estimate.error, "read").message}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => void estimate.refetch()}
            className="min-h-touch justify-center self-start active:opacity-80"
          >
            <Text className="text-xs font-semibold text-text-link">Try again</Text>
          </Pressable>
        </View>
      ) : estimate.isFetching ? (
        <Text className="text-xs text-text-secondary">Working out the price…</Text>
      ) : null}

      <View className="flex-row items-start gap-1.5 pt-1">
        <Info size={13} color={COLOR_TOKENS.textMuted} />
        <Text className="min-w-0 flex-1 text-[11px] leading-relaxed text-text-secondary">
          The refundable deposit comes back after the item is returned and its condition is checked.
        </Text>
      </View>
    </View>
  );
}
