"use client";

import { request, type Schemas } from "@vsolve/api-client";
import { Badge, Spinner, formatMoney } from "@vsolve/ui";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import Link from "next/link";

import { BOOKING_KIND_LABEL, bookingHref } from "@/features/customers/queries";
import { partnerActivityKey } from "@/features/partners/queries";
import { getApiClient } from "@/lib/api/browser";

type Activity = Schemas["OperationsPartnerActivity"];

const WHEN = new Intl.DateTimeFormat("en-IN", {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Kolkata",
});

export function usePartnerActivity(partnerId: string) {
  return useQuery({
    queryKey: partnerActivityKey(partnerId),
    queryFn: (): Promise<Activity> =>
      request(() =>
        getApiClient().GET("/api/v1/operations/partners/{partner_id}/activity/", {
          params: { path: { partner_id: partnerId } },
        }),
      ),
  });
}

/**
 * What the partner is owed and their recent work, on their record. Both used to need separate
 * trips: Payouts for the money, and each service's list for their bookings.
 */
export function PartnerActivity({ partnerId }: { partnerId: string }) {
  const activity = usePartnerActivity(partnerId);

  if (activity.isPending) {
    return (
      <p className="flex items-center gap-2 text-sm text-text-secondary">
        <Spinner size="sm" /> Loading money and work…
      </p>
    );
  }
  if (activity.isError || !activity.data) {
    return <p className="text-sm text-danger-text">Their money and bookings could not be loaded.</p>;
  }

  const { balance, bookings } = activity.data;
  const tiles: { label: string; paise: number; danger?: boolean }[] = [
    { label: "Payable now", paise: balance.available_paise },
    { label: "Clearing", paise: balance.clearing_paise },
    { label: "On hold", paise: balance.held_paise, danger: balance.held_paise > 0 },
    { label: "Paid out", paise: balance.paid_paise },
  ];
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {tiles.map((tile) => (
          <div key={tile.label} className="rounded-card border border-line bg-canvas p-3">
            <p className="text-xs text-text-secondary">{tile.label}</p>
            <p
              className={[
                "mt-1 text-base font-bold tabular-nums",
                tile.danger ? "text-danger-text" : "text-text",
              ].join(" ")}
              data-numeric
            >
              {formatMoney(tile.paise)}
            </p>
          </div>
        ))}
      </div>

      {bookings.length === 0 ? (
        <p className="text-xs text-text-secondary">No bookings recorded yet.</p>
      ) : (
        <ul className="m-0 list-none divide-y divide-line rounded-card border border-line bg-canvas p-0">
          {bookings.map((booking) => (
            <li
              key={`${booking.kind}-${booking.id}`}
              className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs"
            >
              <div className="min-w-0">
                <p className="truncate font-bold text-text">{booking.title}</p>
                <p className="text-text-secondary">
                  {BOOKING_KIND_LABEL[booking.kind]} · {WHEN.format(new Date(booking.when))}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone="neutral">{booking.status_label}</Badge>
                <Link
                  href={bookingHref(booking)}
                  className="inline-flex items-center font-semibold text-text-link hover:underline"
                >
                  Open <ChevronRight aria-hidden className="size-4" />
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
