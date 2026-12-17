"use client";

import { friendlyErrorMessage } from "@vsolve/query";
import { Badge, Button, Card, EmptyState, ErrorState, LoadMore, Spinner } from "@vsolve/ui";
import { useState } from "react";

import { rupees, useCoupons, type OpsCoupon } from "../queries";
import { CouponCreate } from "./coupon-create";

const STATUS: Record<
  OpsCoupon["status"],
  { label: string; tone: "neutral" | "success" | "warning" }
> = {
  DRAFT: { label: "Draft", tone: "neutral" },
  ACTIVE: { label: "Active", tone: "success" },
  PAUSED: { label: "Paused", tone: "warning" },
  ENDED: { label: "Ended", tone: "neutral" },
};

const DATE = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });

function day(value: string): string {
  return DATE.format(new Date(value));
}

export function CouponsPanel() {
  const [creating, setCreating] = useState(false);

  if (creating) return <CouponCreate onClose={() => setCreating(false)} />;
  return (
    <div className="grid gap-4">
      <div className="flex justify-end">
        <Button onClick={() => setCreating(true)}>New coupon</Button>
      </div>
      <CouponList />
    </div>
  );
}

function CouponList() {
  const coupons = useCoupons();

  if (coupons.isLoading) return <Spinner />;
  if (coupons.error && coupons.items.length === 0) {
    return (
      <ErrorState
        severity="warning"
        title="Coupons could not be loaded"
        message={friendlyErrorMessage(coupons.error)}
        actionLabel="Try again"
        onAction={() => void coupons.refetch()}
      />
    );
  }
  if (coupons.items.length === 0) {
    return <EmptyState title="No coupons yet" description="Coupons you create appear here." />;
  }

  return (
    <div className="grid gap-4">
      <Card padding="md">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead>
              <tr className="border-b border-line text-xs uppercase tracking-wide text-text-muted">
                <th scope="col" className="py-2 pr-4 font-semibold">Code</th>
                <th scope="col" className="py-2 pr-4 font-semibold">Status</th>
                <th scope="col" className="py-2 pr-4 text-right font-semibold">Uses</th>
                <th scope="col" className="py-2 pr-4 text-right font-semibold">Spent / Budget</th>
                <th scope="col" className="py-2 font-semibold">Dates</th>
              </tr>
            </thead>
            <tbody>
              {coupons.items.map((coupon) => (
                <tr key={coupon.id} className="border-b border-line last:border-0">
                  <td className="py-3 pr-4">
                    <p className="font-semibold text-navy-900">{coupon.code}</p>
                    <p className="text-xs text-text-secondary">{coupon.title}</p>
                  </td>
                  <td className="py-3 pr-4">
                    <Badge tone={STATUS[coupon.status].tone}>{STATUS[coupon.status].label}</Badge>
                  </td>
                  <td className="py-3 pr-4 text-right tabular-nums">
                    {coupon.total_uses != null ? `${coupon.uses} / ${coupon.total_uses}` : coupon.uses}
                  </td>
                  <td className="py-3 pr-4 text-right tabular-nums">
                    {rupees(coupon.spent_paise)} /{" "}
                    {coupon.budget_paise != null ? rupees(coupon.budget_paise) : "No limit"}
                  </td>
                  <td className="py-3 whitespace-nowrap">
                    {day(coupon.starts_at)} – {day(coupon.ends_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <LoadMore hasMore={coupons.hasMore} loading={coupons.loadingMore} onLoadMore={coupons.loadMore} />
    </div>
  );
}
