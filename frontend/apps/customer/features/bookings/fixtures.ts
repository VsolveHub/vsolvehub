import type { Schemas } from "@vsolve/api-client";

/**
 * Contract-shaped Booking Group fixtures.
 *
 * Annotated with the generated types, so a field the client invents, renames or
 * drops is a compile error rather than a test that passes against a shape Django
 * never sends.
 */

export function money(amountPaise: number): Schemas["Money"] {
  return { amount_paise: amountPaise, currency: "INR" };
}

export function unitLine(overrides: Partial<Schemas["FulfilmentUnitLine"]> = {}) {
  return {
    id: "unit-line-1",
    position: 0,
    kind: "SERVICE",
    code: "task.fan-installation",
    label: "Fan installation",
    quantity: 1,
    amount: money(24900),
    ...overrides,
  } satisfies Schemas["FulfilmentUnitLine"];
}

export function unit(overrides: Partial<Schemas["FulfilmentUnit"]> = {}) {
  return {
    id: "fu-1",
    position: 0,
    status: "MATCHING",
    version: 1,
    starts_at: "2026-08-04T10:00:00Z",
    arrival_window_minutes: 60,
    estimated_duration_minutes: 45,
    state_deadline: null,
    // Null while the unit is `MATCHING`: there is no visit to open until the
    // group has been paid for. A test wanting the "Track this visit" link
    // supplies both a booked status and an id, so the two cannot drift apart.
    booking_id: null,
    // Null for the same reason `booking_id` is: nobody is assigned until the
    // group has been paid for, and a fixture that names a professional early
    // would let a test assert a card the product must not render.
    booking_status: null,
    professional: null,
    lines: [unitLine()],
    total: money(31742),
    ...overrides,
  } satisfies Schemas["FulfilmentUnit"];
}

/** A payment summary with nothing paid yet, as Django sends it before the first payment. */
export function paymentSummary(overrides: Partial<Schemas["PaymentSummary"]> = {}): Schemas["PaymentSummary"] {
  return {
    currency: "INR",
    status: "NOT_PAID",
    bill_paise: 0,
    coupon_code: "",
    coupon_discount_paise: 0,
    coins_used: 0,
    coin_value_paise: 0,
    wallet_paise: 0,
    online_paise: 0,
    customer_paid_paise: 0,
    due_paise: 0,
    cash_refunded_paise: 0,
    wallet_refunded_paise: 0,
    online_refunded_paise: 0,
    coins_returned: 0,
    coins_expired: 0,
    coupon_refund_share_paise: 0,
    gross_refunded_paise: 0,
    refund_pending_paise: 0,
    payments: [],
    refunds: [],
    ...overrides,
  };
}

/**
 * One paid payment. By default the reference booking: a ₹358.93 bill, coupon SAVE100 (−₹100.00),
 * so the Customer paid ₹258.93.
 */
export function paidSummary(
  payment: Partial<Schemas["SummaryPayment"]> = {},
  overrides: Partial<Schemas["PaymentSummary"]> = {},
): Schemas["PaymentSummary"] {
  const paid: Schemas["SummaryPayment"] = {
    id: "payment-1",
    label: "Booking",
    purpose: "BOOKING_GROUP",
    status: "PAID",
    bill_paise: 35_893,
    coupon_code: "SAVE100",
    coupon_discount_paise: 10_000,
    coins_used: 0,
    coin_value_paise: 0,
    wallet_paise: 0,
    online_paise: 25_893,
    customer_paid_paise: 25_893,
    paid_at: "2026-08-03T09:20:00Z",
    is_duplicate: false,
    ...payment,
  };
  return paymentSummary({
    status: "PAID",
    bill_paise: paid.bill_paise,
    coupon_code: paid.coupon_code,
    coupon_discount_paise: paid.coupon_discount_paise,
    coins_used: paid.coins_used,
    coin_value_paise: paid.coin_value_paise,
    wallet_paise: paid.wallet_paise,
    online_paise: paid.online_paise,
    customer_paid_paise: paid.customer_paid_paise,
    payments: [paid],
    ...overrides,
  });
}

/** What a booking waiting to be paid still costs. */
export function pendingPayment(overrides: Partial<Schemas["PendingPayment"]> = {}): Schemas["PendingPayment"] {
  return {
    currency: "INR",
    bill_paise: 31742,
    coupon_code: "",
    coupon_discount_paise: 0,
    coupon_error: "",
    payment_attempt_id: null,
    to_pay_paise: 31742,
    ...overrides,
  };
}

export function group(overrides: Partial<Schemas["BookingGroup"]> = {}): Schemas["BookingGroup"] {
  return {
    id: "group-1",
    status: "MATCHING",
    version: 1,
    confirmation_policy: "ALL_OR_NOTHING",
    expires_at: "2026-08-03T09:30:00Z",
    server_now: "2026-08-03T09:00:00Z",
    recovery_action: "WAIT",
    next_transition_at: "2026-08-03T09:05:00Z",
    // Contract 1.14.0. A group carries its own checkout so payment is reachable
    // after a reload or from another device; `order_id` is null until capture.
    checkout_id: "checkout-1",
    checkout_version: 1,
    payment_summary: paymentSummary(),
    pending_payment: pendingPayment(),
    order_id: null,
    service_address: {
      label: "Home",
      line1: "Flat 402, Lotus Residency",
      line2: "",
      landmark: "City bakery",
      locality: "Gachibowli",
      city: "Hyderabad",
      state: "Telangana",
      postal_code: "500032",
    },
    units: [unit()],
    // Contract: an instant booking says so; a fixture is a scheduled one unless a test says not.
    booking_mode: "SCHEDULED",
    created_at: "2026-08-03T09:00:00Z",
    updated_at: "2026-08-03T09:00:00Z",
    ...overrides,
  } satisfies Schemas["BookingGroup"];
}

export function groupPage(overrides: Partial<Schemas["BookingGroupPage"]> = {}) {
  return {
    next: null,
    previous: null,
    results: [group()],
    ...overrides,
  } satisfies Schemas["BookingGroupPage"];
}

/**
 * A refusal shaped the way the transport delivers one.
 *
 * `openapi-fetch` resolves for an HTTP error and puts the body on `error`; only
 * a failure of `fetch` itself rejects. A mock that rejects with a 409 simulates
 * the network dying, not a 409, and every `error.code` branch under test
 * silently stops matching.
 */
export function refusal(code: string, status = 409, details: unknown = null) {
  return {
    data: undefined,
    error: {
      error: { code, message: "Refused.", details, retryable: false, request_id: "req_1" },
    },
    response: new Response(null, { status }),
  };
}
