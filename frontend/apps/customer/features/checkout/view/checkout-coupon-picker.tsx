"use client";

import { usePaymentOffers, type PaymentBox, type PaymentReference } from "@vsolve/query";
import { Button, formatMoney } from "@vsolve/ui";
import { Tag } from "lucide-react";
import { useState } from "react";

import { getApiClient } from "@/lib/api/browser";
import { CouponSheet } from "@/features/payment/view/pay-box";

export function CheckoutCouponPicker({ box, reference }: { box: PaymentBox; reference: PaymentReference | null }) {
  const [open, setOpen] = useState(false);
  const offers = usePaymentOffers(getApiClient(), reference, reference !== null);
  const coupon = box.preview?.coupon;

  return (
    <section className="rounded-card border border-line bg-white p-4" aria-label="Coupon">
      {coupon ? (
        <div className="flex items-center justify-between gap-3 text-sm">
          <span className="font-semibold text-text">{coupon.code} · Save {formatMoney(coupon.discount_paise)}</span>
          <Button size="sm" variant="ghost" onClick={() => { setOpen(false); box.removeCoupon(); }}>Remove</Button>
        </div>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="flex min-h-11 w-full items-center justify-between gap-3 text-sm font-semibold text-text">
          <span className="flex items-center gap-2"><Tag className="size-4 text-action" aria-hidden />Apply coupon</span>
          <span className="text-xs font-medium text-text-secondary">{offers.isPending ? "Loading offers…" : `${offers.data?.length ?? 0} offers`}</span>
        </button>
      )}
      {box.preview?.coupon_error ? <p className="mt-2 text-sm text-critical" role="alert">{box.preview.coupon_error.message}</p> : null}
      {box.error ? <p className="mt-2 text-sm text-critical" role="alert">{box.error.message} <button type="button" className="font-semibold underline" onClick={() => void box.refetch()}>Try again</button></p> : null}
      <CouponSheet box={box} reference={reference!} open={open && coupon === null} onClose={() => setOpen(false)} />
    </section>
  );
}
