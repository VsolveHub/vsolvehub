"use client";

import Link from "next/link";
import { buttonStyles, cn, formatMoney } from "@vsolve/ui";

import type { Cart } from "@/features/checkout/queries";

type CartVisit = NonNullable<Cart["estimate"]>["visits"][number];
type CartLine = Cart["items"][number];

/**
 * What the cart costs, and the one action that follows from it.
 *
 * The cart used to show no money at all — the API published none, so the page could only list
 * names and quantities. A basket that will not say what is in it is a basket nobody checks out
 * of, and the number belongs next to the button that commits to it.
 *
 * ## Every figure is the server's
 *
 * `estimate` is computed by `carts.pricing_preview` with the same policy, the same fee and the
 * same inclusive GST as `create_quote`. Nothing here adds, multiplies or rounds — a second
 * implementation in the browser is how a cart and a checkout start disagreeing about a total.
 *
 * ## Why it is called an estimate
 *
 * A quote needs an address and a chosen arrival window; a cart has neither. Saying "estimate"
 * and naming what is still to come is honest. Showing this as a final price and then producing
 * a different one at checkout is the thing that makes people abandon a booking.
 *
 * ## One row per professional
 *
 * Every professional's trip is a visit priced on its own — its own minimum visit charge and its
 * own platform fee (`apps.pricing.visit_price`). So the summary lists one row per visit, named as
 * the slot picker and the checkout name it, with that visit's total; opening a row shows what it
 * is made of: each service, the top-up if one applies, the platform fee, and the GST inside.
 * Which services share a professional is the server's answer (`estimate.visits`), never derived
 * here. The flat fee is stated per visit under the rows, so a second professional's fee is never
 * a surprise at checkout.
 *
 * The visit top-up appears only when it is charged. A ₹0 line is not a charge, and asking
 * somebody to work out that it means nothing is worse than not showing it.
 */
export function CartSummary({
  cart,
  isAuthenticated,
  inlineButtonRef,
}: {
  cart: Cart;
  isAuthenticated: boolean;
  inlineButtonRef?: React.RefObject<HTMLDivElement | null>;
}) {
  const estimate = cart.estimate;

  return (
    <aside
      aria-labelledby="cart-summary-heading"
      className="rounded-card border border-line bg-surface p-6 shadow-card lg:sticky lg:top-24"
    >
      <h2 id="cart-summary-heading" className="text-lg font-extrabold text-navy-900">
        Payment summary
      </h2>

      {estimate === null || estimate === undefined ? (
        <p className="mt-3 text-sm text-text-secondary leading-relaxed">
          We could not work out a price for this cart just now. You can still continue — the
          exact amount is confirmed at checkout before you pay.
        </p>
      ) : (
        <div className="mt-5 text-sm">
          <ul className="divide-y divide-line/70">
            {estimate.visits.map((visit) => (
              <li key={visit.key}>
                <VisitRow visit={visit} items={cart.items} />
              </li>
            ))}
          </ul>

          <div className="mt-2 flex items-baseline justify-between gap-3 border-t border-line/80 pt-3">
            <span className="text-base font-extrabold text-navy-900">Amount to pay</span>
            <span data-numeric className="text-xl font-extrabold text-navy-900">
              {formatMoney(estimate.total.amount_paise)}
            </span>
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-3">
            <span className="text-xs font-medium text-text-muted">
              {estimate.tax_included ? "Includes GST" : "Taxes"}
            </span>
            <span data-numeric className="text-xs font-medium text-text-muted">
              {formatMoney(estimate.tax.amount_paise)}
            </span>
          </div>

          {estimate.platform_fee_per_visit ? (
            <p className="mt-3 rounded-lg bg-surface-sunken px-3 py-2 text-xs leading-relaxed text-text-secondary">
              Platform fee: {formatMoney(estimate.platform_fee_per_visit.amount_paise)} per
              professional visit.
              {estimate.visits.length > 1
                ? ` Your cart needs ${estimate.visits.length} professionals, so ${estimate.visits.length} visits.`
                : null}
            </p>
          ) : null}
        </div>
      )}

      <div ref={inlineButtonRef} className="mt-6">
        <CartContinueLink isAuthenticated={isAuthenticated} className="w-full" />
      </div>

      <p className="mt-3.5 text-center text-xs text-text-secondary">
        {isAuthenticated
          ? "You pick a time and address next. Nothing is charged until you confirm."
          : "Your cart is saved and will still be here after you log in."}
      </p>
    </aside>
  );
}

/**
 * One professional's visit: the heading and its total, opening to what the total is made of.
 * A native disclosure, so it works with a keyboard and a screen reader and needs no script.
 */
function VisitRow({ visit, items }: { visit: CartVisit; items: CartLine[] }) {
  const lines = items.filter((item) => visit.cart_item_ids.includes(item.id));
  return (
    <details className="group py-2.5">
      <summary className="flex cursor-pointer list-none items-baseline justify-between gap-3 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 font-semibold text-navy-900 underline decoration-dotted decoration-text-muted underline-offset-4">
          {visit.label}
        </span>
        <span data-numeric className="shrink-0 font-bold text-navy-900">
          {formatMoney(visit.total.amount_paise)}
        </span>
      </summary>
      <dl className="mt-2.5 space-y-2 rounded-lg bg-surface-sunken px-3 py-2.5 text-xs">
        {lines.map((item) => (
          <div key={item.id} className="flex items-baseline justify-between gap-3">
            <dt className="min-w-0 text-text-secondary">
              {item.service_name}
              {item.quantity > 1 ? (
                <span className="font-semibold text-navy-700"> × {item.quantity}</span>
              ) : null}
            </dt>
            <dd data-numeric className="shrink-0 font-semibold text-navy-900">
              {item.amount === null || item.amount === undefined
                ? "—"
                : formatMoney(item.amount.amount_paise)}
            </dd>
          </div>
        ))}
        {visit.minimum_visit_topup.amount_paise > 0 ? (
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-text-secondary">
              Minimum visit charge
              <span className="block text-text-muted">The work is under the minimum for a visit</span>
            </dt>
            <dd data-numeric className="font-semibold text-navy-900">
              {formatMoney(visit.minimum_visit_topup.amount_paise)}
            </dd>
          </div>
        ) : null}
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-text-secondary">Platform fee</dt>
          <dd data-numeric className="font-semibold text-navy-900">
            {formatMoney(visit.platform_fee.amount_paise)}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-3 border-t border-line/70 pt-2">
          <dt className="font-bold text-navy-900">Visit total</dt>
          <dd data-numeric className="font-bold text-navy-900">
            {formatMoney(visit.total.amount_paise)}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-text-muted">{visit.tax_included ? "Includes GST" : "Taxes"}</dt>
          <dd data-numeric className="text-text-muted">{formatMoney(visit.tax.amount_paise)}</dd>
        </div>
      </dl>
    </details>
  );
}

function CartContinueLink({
  isAuthenticated,
  className,
}: {
  isAuthenticated: boolean;
  className?: string;
}) {
  return isAuthenticated ? (
    <Link href="/checkout" className={buttonStyles({ size: "lg", className })}>
      Proceed to checkout
    </Link>
  ) : (
    <Link
      href={`/login?next=${encodeURIComponent("/checkout")}`}
      className={buttonStyles({ size: "lg", className })}
    >
      Log in to continue
    </Link>
  );
}

/**
 * The same next step, pinned to the bottom of the screen below `lg`.
 *
 * On a phone the summary sits under the cart lines and the "add to the same visit" rail, so
 * the one button that moves the booking forward was a long scroll away. The cart has no tab
 * bar on phones, so the bottom edge is free; the full itemised summary stays where it was.
 */
export function CartStickyBar({
  cart,
  isAuthenticated,
  visible = true,
}: {
  cart: Cart;
  isAuthenticated: boolean;
  visible?: boolean;
}) {
  const total = cart.estimate?.total ?? null;

  return (
    <div
      aria-hidden={!visible}
      className={cn(
        "fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-4px_16px_rgba(0,0,0,0.06)] backdrop-blur-sm lg:hidden transition-all duration-200",
        visible
          ? "translate-y-0 opacity-100 pointer-events-auto"
          : "translate-y-full opacity-0 pointer-events-none",
      )}
    >
      <div className="mx-auto flex max-w-[1216px] min-w-0 items-center justify-between gap-3 max-[339px]:flex-col max-[339px]:items-stretch max-[339px]:gap-2 sm:gap-4">
        <div className="min-w-0 flex-1">
          {total !== null ? (
            <>
              <span className="block text-xs text-text-secondary">Amount to pay</span>
              <span data-numeric className="block text-lg font-extrabold tabular-nums text-navy-900">
                {formatMoney(total.amount_paise)}
              </span>
            </>
          ) : (
            <span className="text-xs text-text-secondary">Price confirmed at checkout</span>
          )}
        </div>
        <CartContinueLink isAuthenticated={isAuthenticated} className="shrink-0" />
      </div>
    </div>
  );
}
