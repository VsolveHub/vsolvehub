"use client";

import {
  describeError,
  usePaymentOffers,
  type PaymentBox,
  type PaymentReference,
} from "@vsolve/query";
import { Button, Dialog, Input, Skeleton, formatMoney } from "@vsolve/ui";
import { ChevronRight, Coins, Tag, Wallet } from "lucide-react";
import { useState } from "react";

import { getApiClient } from "@/lib/api/browser";

function unlockDate(value: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    timeZone: "Asia/Kolkata",
  }).format(new Date(value));
}

function AmountRow({ label, paise, minus }: { label: string; paise: number; minus?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-text-secondary">{label}</span>
      <span data-numeric className="shrink-0 tabular-nums text-text">
        {minus ? "−" : ""}
        {formatMoney(paise)}
      </span>
    </div>
  );
}

export function CouponSheet({
  box,
  reference,
  open,
  onClose,
}: {
  box: PaymentBox;
  reference: PaymentReference;
  open: boolean;
  onClose: () => void;
}) {
  const [code, setCode] = useState("");
  const offers = usePaymentOffers(getApiClient(), reference, open);
  const refused = box.ready ? (box.preview?.coupon_error ?? null) : null;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="Apply coupon"
    >
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          // React bubbles this through the dialog. The pay box can sit inside a booking form.
          event.stopPropagation();
          if (code.trim()) box.applyCoupon(code);
        }}
      >
        <Input
          aria-label="Coupon code"
          placeholder="Enter code"
          maxLength={20}
          autoCapitalize="characters"
          value={code}
          onChange={(event) => setCode(event.target.value.toUpperCase())}
        />
        <Button type="submit" disabled={!code.trim()} loading={!box.ready && !box.error}>
          Apply
        </Button>
      </form>
      {refused ? (
        <p className="mt-2 text-sm text-critical" role="alert">
          {refused.message}
        </p>
      ) : box.error ? (
        <p className="mt-2 text-sm text-critical" role="alert">
          {describeError(box.error, "read").message}
        </p>
      ) : null}

      <h3 className="mt-5 text-sm font-semibold text-text">Offers for this payment</h3>
      {offers.isPending ? (
        <Skeleton className="mt-3 h-16 w-full" />
      ) : offers.isError ? (
        <div className="mt-2 text-sm text-text-secondary">
          {describeError(offers.error, "read").message}{" "}
          <button
            type="button"
            className="font-semibold text-text-link hover:underline"
            onClick={() => void offers.refetch()}
          >
            Try again
          </button>
        </div>
      ) : offers.data.length === 0 ? (
        <p className="mt-2 text-sm text-text-secondary">No offers for this payment right now.</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {offers.data.map((offer) => (
            <li
              key={offer.code}
              className="flex items-center justify-between gap-3 rounded-xl border border-line p-3"
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold text-text">{offer.title}</p>
                <p className="text-xs text-text-secondary">{offer.customer_line}</p>
                <p className="mt-1 text-xs font-semibold text-emerald-700">
                  {offer.code} · Save {formatMoney(offer.saving_paise)}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                aria-label={`Apply ${offer.code}`}
                onClick={() => box.applyCoupon(offer.code)}
              >
                Apply
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

/** Shown after a payment start is refused because the total is no longer the one on screen. */
export function AmountChangedNotice() {
  return (
    <p className="text-sm text-critical" role="alert">
      The amount changed. Check the new total, then pay. You have not been charged.
    </p>
  );
}

/**
 * The pay box: price, coupon, V Coins, wallet and To pay. The same box on every pay screen.
 *
 * Every figure is from the server's payment preview (`usePaymentBox`). Nothing is worked out here.
 */
export function PayBox({ box, reference }: { box: PaymentBox; reference: PaymentReference }) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const { preview, locked } = box;

  if (preview === null) {
    if (box.error) {
      return (
        <div className="mt-4 text-sm text-text-secondary" role="alert">
          {describeError(box.error, "read").message}{" "}
          <button
            type="button"
            className="font-semibold text-text-link hover:underline"
            onClick={() => void box.refetch()}
          >
            Try again
          </button>
        </div>
      );
    }
    return <Skeleton className="mt-4 h-32 w-full" />;
  }

  const { coins, wallet, coupon } = preview;
  // A quote unlock takes V Coins only.
  const takesCoupon = reference.kind !== "QUOTE_UNLOCK";
  const canChooseCoupon = takesCoupon && reference.kind !== "CHECKOUT";

  return (
    <div
      aria-busy={!box.ready}
      className="mt-4 space-y-3 rounded-xl border border-[#e7e2da] bg-[#FAF9F7] p-4 text-sm"
    >
      <AmountRow label="Price" paise={preview.price_paise} />
      {preview.taxes_and_fee_paise > 0 ? (
        <AmountRow label="Taxes and fee" paise={preview.taxes_and_fee_paise} />
      ) : null}
      {preview.deposit_paise > 0 ? (
        <AmountRow label="Refundable deposit" paise={preview.deposit_paise} />
      ) : null}

      {coupon ? (
        <div className="flex items-baseline justify-between gap-3">
          <span className="min-w-0 text-text-secondary">
            Coupon <span className="font-semibold text-text">{coupon.code}</span>
            {locked || !canChooseCoupon ? null : (
              <>
                {" · "}
                <button
                  type="button"
                  className="font-semibold text-text-link hover:underline"
                  onClick={() => {
                    setSheetOpen(false);
                    box.removeCoupon();
                  }}
                >
                  Remove
                </button>
              </>
            )}
          </span>
          <span data-numeric className="shrink-0 tabular-nums text-emerald-700">
            −{formatMoney(coupon.discount_paise)}
          </span>
        </div>
      ) : canChooseCoupon && !locked ? (
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          className="flex min-h-11 w-full items-center justify-between gap-3 font-semibold text-text"
        >
          <span className="flex items-center gap-2">
            <Tag className="size-4 text-[#EA580C]" aria-hidden />
            Apply coupon
          </span>
          <ChevronRight className="size-4 text-text-muted" aria-hidden />
        </button>
      ) : null}
      {reference.kind === "CHECKOUT" && preview.coupon_error ? (
        <p className="text-sm text-critical" role="alert">{preview.coupon_error.message} Review the updated total before confirming payment.</p>
      ) : null}

      {locked ? (
        coins.applied_coins > 0 ? (
          <AmountRow label={`V Coins (${coins.applied_coins})`} paise={coins.discount_paise} minus />
        ) : null
      ) : coins.allowed && coins.usable_coins > 0 ? (
        <label className="flex min-h-11 items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <Coins className="size-4 text-amber-600" aria-hidden />
            <span>
              <span className="block font-semibold text-text">V Coins</span>
              <span className="text-xs text-text-secondary">
                Use {coins.usable_coins.toLocaleString("en-IN")} · save{" "}
                {formatMoney(coins.saving_paise)}
              </span>
            </span>
          </span>
          <input
            type="checkbox"
            role="switch"
            className="size-5 accent-[#EA580C]"
            checked={box.useCoins}
            onChange={(event) => box.setUseCoins(event.target.checked)}
          />
        </label>
      ) : coins.allowed &&
        coins.spendable_coins === 0 &&
        coins.next_unlock_coins > 0 &&
        coins.next_unlock_at !== null ? (
        <p className="flex items-center gap-2 text-xs text-text-muted">
          <Coins className="size-4" aria-hidden />
          {coins.next_unlock_coins.toLocaleString("en-IN")} V Coins unlock on{" "}
          {unlockDate(coins.next_unlock_at)}
        </p>
      ) : null}

      {locked ? (
        wallet.applied_paise > 0 ? (
          <AmountRow label="Wallet" paise={wallet.applied_paise} minus />
        ) : null
      ) : wallet.allowed && wallet.balance_paise > 0 ? (
        <label className="flex min-h-11 items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <Wallet className="size-4 text-[#EA580C]" aria-hidden />
            <span>
              <span className="block font-semibold text-text">Wallet</span>
              <span className="text-xs text-text-secondary">
                {box.useWallet && wallet.applied_paise > 0
                  ? `Using ${formatMoney(wallet.applied_paise)}`
                  : `Available ${formatMoney(wallet.balance_paise)}`}
              </span>
            </span>
          </span>
          <input
            type="checkbox"
            role="switch"
            className="size-5 accent-[#EA580C]"
            checked={box.useWallet}
            onChange={(event) => box.setUseWallet(event.target.checked)}
          />
        </label>
      ) : null}

      <div className="flex items-baseline justify-between border-t border-[#e7e2da] pt-3">
        <span className="text-base font-bold text-text">To pay</span>
        <span data-numeric className="text-lg font-extrabold tabular-nums text-text">
          {formatMoney(preview.to_pay_paise)}
        </span>
      </div>

      {canChooseCoupon ? <CouponSheet
        box={box}
        reference={reference}
        open={sheetOpen && coupon === null && !locked}
        onClose={() => {
          setSheetOpen(false);
          if (preview.coupon_error) box.removeCoupon();
        }}
      /> : null}
    </div>
  );
}
