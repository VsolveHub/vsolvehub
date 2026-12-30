import { serverClock } from "@vsolve/api-client";

import type { PaymentAttempt } from "./outcome";

/**
 * Handing the customer to the payment provider, and the line this module will
 * not cross.
 *
 * ## The widget reports; it does not decide
 *
 * Razorpay Checkout calls `handler` on what it believes was a success and
 * `ondismiss` when the customer closes it. Neither is an outcome. The money moves
 * when Razorpay says so to Django, over a signed webhook, and Django reduces that
 * monotonically. So both callbacks here do exactly one thing — tell the screen to
 * re-read the attempt — and neither carries a status, an amount or a payment id
 * into application state.
 *
 * This is why `openProviderCheckout` resolves to a bare `"closed"` rather than
 * anything resembling a result. There is no shape it could return that a caller
 * would be entitled to believe.
 *
 * ## Why the script is loaded here and not in a layout
 *
 * `checkout.js` is a third-party script on the money path. Loading it on every
 * page would put it on the catalog, the cart and the marketing pages, where it
 * has no business running. It is fetched once, on demand, by the one screen that
 * hands over — and never at all in an environment with no interactive provider.
 */

/** Providers this client can actually open a widget for. */
const INTERACTIVE_PROVIDERS = ["razorpay"] as const;

export type InteractiveProvider = (typeof INTERACTIVE_PROVIDERS)[number];

const RAZORPAY_SCRIPT_SRC = "https://checkout.razorpay.com/v1/checkout.js";

/**
 * Whether this attempt's provider has a widget this client knows how to open.
 *
 * `fake` is the deliberate `false`. The fake provider exists so backend tests and
 * local development can exercise capture without a Razorpay account; it has no
 * customer-facing surface, and inventing a "Simulate payment" button for it would
 * put a control that fabricates a financial outcome into the production bundle.
 */
export function isInteractiveProvider(provider: string): provider is InteractiveProvider {
  return (INTERACTIVE_PROVIDERS as readonly string[]).includes(provider);
}

/** Everything the widget needs, or `null` when the attempt cannot be handed off. */
export interface HandoffTarget {
  provider: InteractiveProvider;
  publicKey: string;
  providerOrderId: string;
  amountPaise: number;
  currency: string;
  /** The attempt's server deadline; Checkout is closed before it (`checkoutTimeoutSeconds`). */
  expiresAt: string | null;
}

/** The only states in which Razorpay can still take this payment. */
const OPEN_STATUSES: ReadonlySet<PaymentAttempt["status"]> = new Set(["PROVIDER_PENDING", "CREATED"]);

export function handoffTarget(attempt: PaymentAttempt): HandoffTarget | null {
  if (!isInteractiveProvider(attempt.provider)) return null;
  // Over, or already covered by a coupon, V Coins or the wallet: nothing to open Razorpay for.
  if (!OPEN_STATUSES.has(attempt.status) || attempt.razorpay_amount_paise <= 0) return null;
  if (
    !attempt.provider_public_key ||
    !attempt.provider_order_id ||
    attempt.provider_order_id.trim() === ""
  ) {
    return null;
  }

  return {
    provider: attempt.provider,
    publicKey: attempt.provider_public_key,
    providerOrderId: attempt.provider_order_id,
    // What the customer pays online: the bill less any coupon, V Coins and wallet share. Razorpay
    // charges what its own order says, and this is the same number from Django.
    amountPaise: attempt.razorpay_amount_paise,
    currency: attempt.amount.currency,
    expiresAt: attempt.expires_at,
  };
}

/**
 * How long Checkout may stay open: the seconds left on the attempt, minus a
 * safety margin, by the server's clock.
 *
 * A booking's Partner holds expire with the attempt. A Customer who sat on an
 * open Checkout past that deadline could still pay — and the money would land
 * on a group that had already released its Partners. Django refunds that case
 * (`capture_after_terminal`), but the better outcome is that Checkout closes
 * itself first, so the margin leaves room for the payment to reach Django
 * while the holds are still live.
 *
 * `null` when the attempt carries no deadline (some standalone charges), and
 * Checkout opens without a timeout. Zero or less means the window has already
 * closed and Checkout must not open at all.
 */
export const CHECKOUT_TIMEOUT_MARGIN_SECONDS = 30;

export function checkoutTimeoutSeconds(
  expiresAt: string | null,
  serverNowMs: number,
): number | null {
  if (expiresAt === null) return null;
  const deadlineMs = Date.parse(expiresAt);
  if (!Number.isFinite(deadlineMs)) return null;
  return Math.floor((deadlineMs - serverNowMs) / 1000) - CHECKOUT_TIMEOUT_MARGIN_SECONDS;
}

/** Resolves once, when the widget is no longer on screen. Never a result. */
/**
 * How the Razorpay window ended: `paid` when its success handler ran, `closed` when it was
 * dismissed. `paid` is the widget's word, not the server's: capture is confirmed by the webhook,
 * so a caller re-reads the server either way (and never offers Pay again in between).
 */
export type HandoffEnded = "paid" | "closed";

interface RazorpayOptions {
  key: string;
  order_id: string;
  amount: number;
  currency: string;
  name: string;
  /** Seconds before Checkout closes itself; Razorpay's own option. */
  timeout?: number;
  handler: () => void;
  modal: { ondismiss: () => void };
}

interface RazorpayInstance {
  open: () => void;
}

type RazorpayConstructor = new (options: RazorpayOptions) => RazorpayInstance;

declare global {
  interface Window {
    Razorpay?: RazorpayConstructor;
  }
}

let scriptPromise: Promise<void> | null = null;

/**
 * Loads the provider script once per page.
 *
 * The promise is cached rather than the boolean: two components mounting in the
 * same tick would otherwise both see "not loaded" and append two script tags.
 * A failure clears the cache so a retry can genuinely retry.
 */
function loadRazorpayScript(): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("The payment provider can only be opened in a browser."));
  }
  if (window.Razorpay) return Promise.resolve();
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = RAZORPAY_SCRIPT_SRC;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error("The payment provider could not be reached."));
    };
    document.head.appendChild(script);
  });

  return scriptPromise;
}

/**
 * Opens the provider's checkout and resolves when it closes.
 *
 * Both the success handler and the dismiss handler resolve identically. That is
 * the whole design: the caller's only correct response to either is to re-read
 * the attempt from Django, and giving it two paths would invite it to trust one.
 */
export async function openProviderCheckout(
  target: HandoffTarget,
  options: { businessName: string },
): Promise<HandoffEnded> {
  if (!target.providerOrderId || !target.publicKey) {
    throw new Error("Payment order ID or public key is missing.");
  }

  const timeout = checkoutTimeoutSeconds(target.expiresAt, serverClock.now());
  if (timeout !== null && timeout <= 0) {
    throw new Error("This payment window has closed. Refresh to see where your booking stands.");
  }

  await loadRazorpayScript();

  const Razorpay = window.Razorpay;
  if (!Razorpay) {
    throw new Error("The payment provider did not load correctly.");
  }

  return new Promise<HandoffEnded>((resolve) => {
    let settled = false;
    const end = (ended: HandoffEnded) => {
      // The widget can fire both handler and ondismiss for one session. Resolving
      // twice is harmless to the promise but would run the caller's re-read twice.
      if (settled) return;
      settled = true;
      resolve(ended);
    };

    new Razorpay({
      key: target.publicKey,
      order_id: target.providerOrderId,
      amount: target.amountPaise,
      currency: target.currency,
      name: options.businessName,
      ...(timeout === null ? {} : { timeout }),
      handler: () => end("paid"),
      modal: { ondismiss: () => end("closed") },
    }).open();
  });
}
