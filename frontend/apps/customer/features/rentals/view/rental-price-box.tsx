import { useQuery } from "@tanstack/react-query";
import { Info } from "lucide-react";
import { describeError } from "@vsolve/query";
import { formatMoney } from "@vsolve/ui";

import { calculateRentalDays, type RentalAsset } from "../model";
import { fetchRentalEstimate } from "../queries";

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
    <div className="space-y-2.5 rounded-control border border-line bg-surface-sunken p-4 text-xs">
      <div className="flex justify-between gap-3 text-text-secondary">
        <span>Rental duration</span>
        <span className="text-right font-semibold tabular-nums text-text">
          {days} day{days === 1 ? "" : "s"} × {formatMoney(asset.daily_rate_paise)}
          {quantity > 1 ? ` × ${quantity}` : ""}
        </span>
      </div>

      {isPricedBelow
        ? null
        : estimate.data?.lines.map((line) => (
            <div key={line.code} className="flex justify-between gap-3 text-text-secondary">
              <span>{line.label}</span>
              <span className="font-semibold tabular-nums text-text">{formatMoney(line.amount_paise)}</span>
            </div>
          ))}

      <div className="flex justify-between gap-3 text-text-secondary">
        <span>Transport</span>
        <span className="text-right font-semibold text-text">
          {isDelivery ? "Quoted by the owner" : "Free (self pickup)"}
        </span>
      </div>

      {isPricedBelow ? null : estimate.data ? (
        <div className="flex items-center justify-between gap-3 border-t border-line pt-2.5 text-sm font-bold text-text">
          <span>{isDelivery ? "Total before transport" : "Total"}</span>
          <span className="text-base tabular-nums text-action">{formatMoney(estimate.data.total_paise)}</span>
        </div>
      ) : estimate.isError ? (
        <p role="alert" className="text-text-secondary">
          {describeError(estimate.error, "read").message}{" "}
          <button
            type="button"
            className="font-semibold text-text-link"
            onClick={() => void estimate.refetch()}
          >
            Try again
          </button>
        </p>
      ) : estimate.isFetching ? (
        <p className="text-text-secondary">Working out the price…</p>
      ) : null}

      <p className="flex items-start gap-1.5 pt-1 text-[11px] text-text-secondary">
        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        The refundable deposit comes back after the item is returned and its condition is checked.
      </p>
    </div>
  );
}
