"use client";

import { friendlyErrorMessage } from "@vsolve/query";
import {
  Badge,
  Button,
  Card,
  ConfirmAction,
  EmptyState,
  ErrorState,
  LoadMore,
  Spinner,
} from "@vsolve/ui";
import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { isStepUpRequired, type StepUpSession } from "@/features/finance/queries";
import { StepUpGate } from "@/features/finance/view/step-up-gate";

import { COUPON_STATUS, couponErrorMessage, type CouponBookingType } from "../coupon-form";
import {
  rupees,
  useChangeCouponStatus,
  useCoupon,
  useCouponBookingTypes,
  useCouponUses,
  type OpsCouponDetail,
  type OpsCouponUse,
} from "../queries";
import { CouponCreate } from "./coupon-create";

const WHEN = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});

const USE_STATUS: Record<NonNullable<OpsCouponUse["status"]>, string> = {
  HELD: "Payment in progress",
  USED: "Used",
  RELEASED: "Not paid",
  RETURNED: "Refunded",
};

/** Where Operations opens what the coupon was used on. */
function linkFor(use: OpsCouponUse): { href: string; label: string } {
  const id = use.reference_id;
  if (id) {
    switch (use.reference_kind) {
      case "BOOKING":
        return { href: `/operations/visits?id=${id}`, label: "Open booking" };
      case "REQUIREMENT":
        return { href: `/operations/requests/${id}`, label: "Open booking" };
      case "RENTAL_BOOKING":
        return { href: `/operations/rentals?tab=bookings&q=${id}`, label: "Open booking" };
    }
  }
  // A fixed-price checkout can hold several visits and has no page of its own.
  return { href: `/operations/customers/${use.customer_id}`, label: "Open customer" };
}

function worksOn(coupon: OpsCouponDetail, types: CouponBookingType[]): string[] {
  return coupon.targets.map((target) => {
    const type = types.find((option) => option.booking_type === target.booking_type);
    const payments = target.payment_kinds.map(
      (kind) => type?.payment_kinds.find((payment) => payment.kind === kind)?.label ?? kind,
    );
    const categoryIds = target.category_ids ?? [];
    const categories = target.all_categories
      ? "All categories"
      : categoryIds
          .map((id) => type?.categories.find((category) => category.id === id)?.name)
          .filter(Boolean)
          .join(", ") || `${categoryIds.length} categories`;
    return `${type?.label ?? target.booking_type}: ${categories} · ${payments.join(", ")}`;
  });
}

function Uses({ couponId }: { couponId: string }) {
  const uses = useCouponUses(couponId);

  return (
    <Card padding="md">
      <h3 className="text-sm font-bold text-text">Who used it</h3>
      {uses.isLoading ? (
        <div className="mt-3">
          <Spinner />
        </div>
      ) : uses.error && uses.items.length === 0 ? (
        <ErrorState
          inline
          className="mt-3"
          severity="warning"
          title="The uses could not be loaded"
          message={friendlyErrorMessage(uses.error)}
          actionLabel="Try again"
          onAction={() => void uses.refetch()}
        />
      ) : uses.items.length === 0 ? (
        <EmptyState title="Nobody has used this coupon yet" />
      ) : (
        <>
          <ul className="mt-2">
            {uses.items.map((use) => {
              const link = linkFor(use);
              return (
                <li
                  key={use.id}
                  className="flex flex-wrap items-center justify-between gap-2 border-b border-line py-3 text-sm last:border-0"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-navy-900">
                      {use.customer_name || "No name given"}
                    </p>
                    <p className="text-xs text-text-secondary">
                      {use.customer_phone} · {WHEN.format(new Date(use.created_at))}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="tabular-nums">
                      {rupees(use.discount_paise)} off {rupees(use.base_paise)}
                    </span>
                    {use.status ? <Badge tone="neutral">{USE_STATUS[use.status]}</Badge> : null}
                    <Link href={link.href} className="font-semibold text-text-link hover:underline">
                      {link.label}
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
          <LoadMore hasMore={uses.hasMore} loading={uses.loadingMore} onLoadMore={uses.loadMore} />
        </>
      )}
    </Card>
  );
}

export function CouponDetail({ couponId, onBack }: { couponId: string; onBack: () => void }) {
  const query = useCoupon(couponId);
  const bookingTypes = useCouponBookingTypes();
  const change = useChangeCouponStatus(couponId);
  const [editing, setEditing] = useState(false);
  const [confirmingEnd, setConfirmingEnd] = useState(false);
  const [session, setSession] = useState<StepUpSession | null>(null);

  if (query.isLoading) return <Spinner />;
  if (!query.data) {
    return (
      <ErrorState
        severity="warning"
        title="This coupon could not be loaded"
        message={friendlyErrorMessage(query.error)}
        actionLabel="Try again"
        onAction={() => void query.refetch()}
      />
    );
  }

  const coupon = query.data;
  if (editing) return <CouponCreate editing={coupon} onClose={() => setEditing(false)} />;

  const { status } = coupon;
  const busy = change.isPending;
  const rows: [string, string][] = [
    ["Customers see", coupon.customer_line],
    [
      "Discount",
      coupon.discount_type === "FLAT"
        ? `${rupees(coupon.flat_paise)} off`
        : `${coupon.percent}% off, maximum ${rupees(coupon.max_discount_paise)}`,
    ],
    ["Minimum amount", coupon.min_amount_paise ? rupees(coupon.min_amount_paise) : "None"],
    ["Starts", WHEN.format(new Date(coupon.starts_at))],
    ["Ends", WHEN.format(new Date(coupon.ends_at))],
    ["Uses", coupon.total_uses ? `${coupon.uses} of ${coupon.total_uses}` : `${coupon.uses}`],
    ["Uses per customer", String(coupon.uses_per_customer ?? 1)],
    [
      "Spent",
      coupon.budget_paise
        ? `${rupees(coupon.spent_paise)} of ${rupees(coupon.budget_paise)}`
        : `${rupees(coupon.spent_paise)}, no budget limit`,
    ],
    ["First booking only", coupon.first_booking_only ? "Yes" : "No"],
    ["Offers list", coupon.show_in_offers ? "Shown" : "Hidden (secret code)"],
  ];

  return (
    <div className="grid gap-4">
      <div>
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ChevronLeft aria-hidden className="size-4" /> All coupons
        </Button>
      </div>

      <Card padding="md">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-lg font-bold text-navy-900">{coupon.code}</h2>
          <Badge tone={COUPON_STATUS[status].tone}>{COUPON_STATUS[status].label}</Badge>
        </div>
        <p className="mt-1 text-sm text-text-secondary">{coupon.title}</p>

        <dl className="mt-4 grid gap-y-2 text-sm sm:grid-cols-[12rem_minmax(0,1fr)]">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-text-secondary">{label}</dt>
              <dd className="font-medium break-words text-text">{value}</dd>
            </div>
          ))}
          <dt className="text-text-secondary">Works on</dt>
          <dd className="grid gap-1 font-medium text-text">
            {worksOn(coupon, bookingTypes.data ?? []).map((line) => (
              <span key={line}>{line}</span>
            ))}
          </dd>
        </dl>

        {change.error ? (
          <ErrorState
            inline
            className="mt-4"
            severity="warning"
            title="The coupon was not changed"
            message={
              isStepUpRequired(change.error)
                ? "Confirm it is you below, then try again."
                : couponErrorMessage(change.error)
            }
          />
        ) : null}

        {status === "ENDED" ? (
          <p className="mt-4 text-sm text-text-secondary">
            This coupon has ended and can&apos;t be changed.
          </p>
        ) : (
          <div className="mt-5 flex flex-wrap gap-2">
            <Button variant="outline" disabled={busy} onClick={() => setEditing(true)}>
              Edit
            </Button>
            {status === "DRAFT" ? (
              <Button disabled={busy} onClick={() => change.mutate("activate")}>
                Activate
              </Button>
            ) : null}
            {status === "PAUSED" ? (
              <Button disabled={busy} onClick={() => change.mutate("resume")}>
                Resume
              </Button>
            ) : null}
            {status === "ACTIVE" ? (
              <Button variant="outline" disabled={busy} onClick={() => change.mutate("pause")}>
                Pause
              </Button>
            ) : null}
            {status === "ACTIVE" || status === "PAUSED" ? (
              <Button variant="danger" disabled={busy} onClick={() => setConfirmingEnd(true)}>
                End
              </Button>
            ) : null}
          </div>
        )}
      </Card>

      {status === "DRAFT" || status === "PAUSED" || isStepUpRequired(change.error) ? (
        <StepUpGate
          session={session}
          onSteppedUp={(stepped) => {
            setSession(stepped);
            change.reset();
          }}
        />
      ) : null}

      <Uses couponId={couponId} />

      <ConfirmAction
        open={confirmingEnd}
        onOpenChange={setConfirmingEnd}
        title={`End ${coupon.code}`}
        consequence="Customers won't be able to use this code any more. An ended coupon can't be started again. If you only want to stop it for a while, pause it instead."
        confirmLabel="End coupon"
        destructive
        pending={change.isPending}
        onConfirm={() => change.mutate("end", { onSettled: () => setConfirmingEnd(false) })}
      />
    </div>
  );
}
