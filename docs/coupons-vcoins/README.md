# Coupons, and V Coins on every payment: build brief

This brief adds coupons, and lets customers use V Coins on every payment they make. Every rule in
it has been approved by the owner. Build exactly this. If something in the code disagrees with the
brief, ask before inventing a third rule.

Start from `main` at **63ebae47** (the pricing and GST release, contract 1.140.0). The numbers
below use that pricing.

## 1. Where we are today

- **Coupons don't exist.** There is no coupon code in the backend, the website or the apps. The
  legal pages already mention coupons (payment policy §59, refund policy §84).
  - The old `m3-changes` branch has a `MarketingCoupon` table and an Ops "create coupon" button.
    It has no payment logic. **Don't merge it or copy from it.**
- **V Coins can be spent only on fixed-price bookings.** The "Use V Coins" switch is on the booking
  page and the Pay screen (website and app). Every other payment goes through
  `initiate_standalone_payment_attempt`, which has no coins option.
- **The switch hides when the customer has 0 spendable coins.** Customers with coins still waiting
  to unlock see nothing.
- **Coins used on a payment are lost on any refund.** The code says "burned coins are never
  restored".
- The coin rule already works and Ops can edit it: at most **20%** of a payment, and
  **1 coin = ₹0.10**.

## 2. The rules

### 2.1 Who pays for a discount

**VSolveHub pays for every coupon and every V Coin.** The partner's pay never changes. It is
always worked out from the price, never from what the customer paid.

| Booking type | Partner gets (unchanged) |
|---|---|
| Fixed price | Job price − 20% commission |
| Crew | Wages go directly to the crew lead. A coupon can never touch wages. |
| Project | Each pro gets 80% of their visit share. Stages are funded at full value. |
| Rental | The owner's rent share |

### 2.2 GST: tax stays on the full price

A coupon and V Coins are **ways to pay**, not price cuts. Taxes are worked out on the full price,
exactly as today. The tax lines on the invoice don't change. The receipt gets a new
**"How you paid"** section (section 2.9).

### 2.3 The order money is taken in

1. **Coupon**
2. **V Coins**: at most 20% of what is left after the coupon, and never on a deposit
3. **Wallet**: fixed-price bookings only, as today
4. **Razorpay** collects the rest

If nothing is left (for example a 100% coupon), the payment is **₹0**. It is marked paid at once,
with no Razorpay order. Fixed-price bookings already do this (`payments.py`, the
`gateway_amount_paise == 0` branch). Every other payment must do the same.

### 2.4 Creating a coupon (Ops)

The coupon gets a new **Coupons** tab in the existing Loyalty workspace. Creating, activating,
editing and resuming a coupon need a recent Ops step-up (OTP), the same rule as coin adjustments.
Pausing and ending don't, so spending can be stopped at once.

| Step | Fields |
|---|---|
| 1. Details | **Code** (4–20 letters or digits, stored in capitals, never case-sensitive, unique) · **Title** · **Customer line** (the sentence customers see) |
| 2. **Booking types** | Tick one or more: **Fixed price · Crew · Project · Rental**. **Stays** is shown greyed out with "No online payment yet". Under each ticked type, **"All categories" is selected by default.** Ops can switch to "Choose categories" and untick some. |
| 3. Payments | For each ticked type, which of its payments the coupon works on (section 2.5). **All ticked by default.** |
| 4. Discount | **Flat ₹ off**, or **% off with a maximum ₹** (the maximum is required) · **Minimum amount** (optional) |
| 5. Limits | Start and end date and time (both required) · uses per customer (default 1) · total uses (optional) · total ₹ budget (optional) · **First booking only** · **Show in offers list** (on), or a **secret code** for campaigns |
| 6. Review | A summary, plus the table of what VSolveHub earns on each type (section 2.6), so Ops can see when a coupon costs more than we earn. Then **Activate**. |

How the categories behave:
- The category list for a type holds only the categories that have at least one active service of
  that type. Construction, for example, appears under Fixed price, Crew and Project.
- **"All categories" also covers categories added later.** Once Ops unticks any category, the
  coupon keeps exactly the categories that are ticked. The screen must say this in one line.

The coupon's status runs **Draft → Active ⇄ Paused → Ended**. A coupon past its end date counts as
ended.

Once any use exists, these are locked: the discount, the minimum, the booking types, the
categories and the payments. Ops can still change the dates, the limits (never below what has been
used), the offers-list setting, and pause or end the coupon. Every use stores a snapshot of the
rules it was given.

The coupon screen lists each coupon's code, status, uses, ₹ spent / budget and dates. A coupon's
detail page lists every use, with a link to the booking.

### 2.5 What a coupon takes money off

The discount comes off **the service's own price**, never off anything added on top: fees, tax
added on top, deposits or transport.

| Booking type | Payments (step 3) | Discount is worked out on |
|---|---|---|
| Fixed price | **Booking** · **Extra work** | The price of the services in the coupon's categories: their `SERVICE` lines, plus a visit's minimum top-up only when every service in that visit is covered. Never the ₹29 fee or the tax lines. |
| Crew | **Booking fee** | The whole fee (₹50 per worker per day, GST inside) |
| Project | **Visit plan** · **Stage payment** · **Material advance** · **Extra work** | That payment's amount |
| Rental | **Rent** | The rent only |

- **One use = one payment.** On a project, the customer chooses which payment to use it on. If Ops
  wants "10% off every stage", they raise "uses per customer".
- The **minimum amount** is checked against the same amount the discount is worked out on. A cart
  can total more than the minimum and still not qualify (test A4).
- The discount is never more than the amount it is worked out on. % discounts round down to the
  paisa.

### 2.6 What VSolveHub earns (shown on the review step)

| Type | Our share |
|---|---|
| Fixed price | 20% (minimum ₹20, maximum ₹500) + ₹29 per visit |
| Visit plan | 20% of the plan price |
| Crew | The whole booking fee (less the lead's travel compensation if it's forfeited) |
| Project stages | Commission under the commercial policy (10% today, under review) |
| Rental | The platform fee |

### 2.7 Checks when a coupon is applied

The server checks everything again when the payment starts. The client never decides a discount.

| Check | Error code | Customer sees |
|---|---|---|
| Code exists | `coupon_not_found` | "This code doesn't exist." |
| Started / not ended / not paused | `coupon_not_started`, `coupon_expired`, `coupon_paused` | "This offer starts on {date}." / "This offer has ended." |
| Booking type and category | `coupon_not_for_service` | "This code isn't for this service." |
| Payment ticked | `coupon_not_for_payment` | "This code isn't for this payment." |
| Minimum amount | `coupon_min_amount` | "Add ₹{x} more to use this code." |
| Uses per customer | `coupon_used_up` | "You've already used this code." |
| Total uses or budget left | `coupon_ended` | "This offer has ended." |
| First booking only | `coupon_first_booking_only` | "This code is for your first booking." |
| Not booking yourself | `coupon_self_booking` | "This code can't be used on this booking." |

- **First booking** means the customer has no `CustomerCompletion` of any type, and no other
  first-booking coupon held or used.
- **Booking yourself** means the assigned partner, crew lead, vendor or rental owner has the same
  phone number as the customer.
- **Uses and budget** count held and used uses. Lock the coupon row (`select_for_update`) while
  checking, so two payments at once can't overrun a limit.
- A coupon held before its end date is honoured if the payment completes within that payment's
  normal window.

A coupon use goes **Held** (payment started) → **Used** (payment captured), or **Released**
(payment failed or expired), or **Returned** (refunded, section 2.8). Hold, use and release happen
in the same functions that already hold, burn and release coins (`loyalty_funding.py`).

### 2.8 Refunds

The **coupon share** and the **coin share** of a refund are worked out in proportion, each rounded
down to the paisa or the coin. The card (or wallet) takes the remainder, capped at what it still
holds. The existing `split_refund_amounts` already does this for coins; extend it to coupons.

- **Coupon:** its share is never paid out as cash.
  - **Whole payment refunded, nothing kept:** the coupon use becomes **Returned** and stops
    counting, so the customer can use the code again while it is still valid.
  - **Anything kept** (a cancellation fee, a used visit share): the coupon counts as used.
- **V Coins: new rule.** The coin share of a refund goes **back to the customer as coins**.
  - The coins return to the grants they came from, the grant that expires last first, with
    their **original expiry date**.
  - Coins from a grant that has already expired are not returned.
  - Add a `RETURN` kind to the coin ledger.
- **Deposits are always refunded in full, as cash.** The coupon and coins never come off the
  deposit, so a deposit refund carries no coupon or coin share (test F5).
- A refund whose cash part is ₹0 must not call Razorpay.

### 2.9 Customer screens

One **pay box**, the same on the website and the app, on every pay screen in section 2.10:

```
Price                         ₹499.00
Taxes and fee                  ₹77.13      (fixed price only; tap for details, as today)
Coupon  FLAT50  · Remove      −₹50.00      (or "Apply coupon  >")
V Coins  ○  Use 1,000 · save ₹100          (switch, off by default)
Wallet   ○  …                              (fixed price only, as today)
─────────────────────────────────────
To pay                        ₹426.13
```

- **Apply coupon** opens a sheet with a code box and **"Offers for this payment"**. That list
  holds the public coupons that pass every check for this payment, each with "Save ₹x", biggest
  saving first. Errors use the wording in section 2.7.
- **V Coins row:**
  - With spendable coins: the switch.
  - With 0 spendable coins but some waiting: a grey line, "120 V Coins unlock on 18 Dec".
  - With no coins at all: hidden.
- **When To pay is ₹0**, the button says "Confirm", not "Pay".
- **The box shows only what the server's payment preview returns.** Today both clients work out
  wallet and coin amounts themselves (`loyaltyPaymentAmounts`). Remove that maths and use the
  preview.
- **The receipt** keeps the tax lines as they are and adds "How you paid":
  `Coupon FLAT50 ₹50.00 · V Coins (1,000) ₹100.00 · Wallet ₹0.00 · Paid online ₹426.13`.
  Credit notes show where a refund went: card, wallet, or coins returned.
- **The Coins page** (website and app) says "Use V Coins on any payment, up to 20% of the amount".
  Today it says only "at checkout".
- **Partners see nothing different.** Offers, job screens and earnings never show the customer's
  coupon or coins.

### 2.10 Which payments take coupons and V Coins

One list in the backend, used by the preview, payment start, refunds and reports.

| Payment (`PaymentAttempt.Purpose`) | Coupon | V Coins | Starts in |
|---|---|---|---|
| Fixed-price booking (`BOOKING_GROUP`) | ✅ | ✅ already | [`commerce/views.py`](../../backend/apps/commerce/views.py) `PaymentAttemptCollectionView` |
| Fixed-price extra work (`SCOPE_AMENDMENT_REVISION`) | ✅ | ✅ | [`fulfilment/amendments.py`](../../backend/apps/fulfilment/amendments.py#L223) `approve_scope_amendment` (creates the attempt by hand today; move it to `initiate_standalone_payment_attempt`) |
| Crew booking fee (`M2_BOOKING_FEE`) | ✅ | ✅ | [`requirements/booking_fees.py`](../../backend/apps/requirements/booking_fees.py#L216) `create_booking_fee_checkout` |
| Quote unlock (`M2_QUOTE_UNLOCK`) | — | ✅ | [`requirements/access/unlock.py`](../../backend/apps/requirements/access/unlock.py#L63) `create_unlock_checkout` |
| Visit plan (`M2_VISIT_PLAN`) | ✅ | ✅ | [`requirements/access/visit_plans.py`](../../backend/apps/requirements/access/visit_plans.py#L527) `create_visit_plan_checkout` |
| Stage payment / material advance (`M2_STAGE_FUNDING`, `M2_MATERIAL_ADVANCE`) | ✅ | ✅ | [`requirements/engagements/funding.py`](../../backend/apps/requirements/engagements/funding.py#L31) `create_stage_funding_checkout` |
| Project extra work (`M2_SCOPE_AMENDMENT`) | ✅ | ✅ | [`requirements/amendments.py`](../../backend/apps/requirements/amendments.py#L469) `accept_engagement_amendment` |
| Rental (`A7_RENTAL_BOOKING`) | ✅ rent | ✅ all but the deposit | [`rental/services.py`](../../backend/apps/rental/services.py#L1007) `create_booking` (self pickup), [`rental/transport.py`](../../backend/apps/rental/transport.py) (delivery: payment starts when the customer accepts the transport quote) |

**Never:**
- **Wallet top-up:** coins would become wallet cash, and the V Coins policy (§33) forbids
  converting coins to cash.
- **Deposits** (`A7_RENTAL_DEPOSIT`, and the deposit part of a rental payment): they come back as
  cash.
- **Captain pass, host plans, job-post plans and premium listings:** partners or employers pay
  these, not customers.
- **Ride fares:** paid to the captain directly.
- **Stays:** no online payment yet.

## 3. Test cases: exact expected numbers

These are the acceptance tests. Every number must match to the paisa. Write a test for each row.
Coin rule for all rows: 20% maximum, 1 coin = ₹0.10. The coin maximum is worked out as
floor(amount after the coupon × 20%) in paise, then divided by 10 and rounded down to whole coins.

### Fixed price

| # | Case | Coupon | Coins | To pay | Partner gets | Tax on the invoice |
|---|---|---|---|---|---|---|
| A1 | ₹499 job (total ₹576.13), FLAT50 | ₹50.00 | — | **₹526.13** | ₹399.20 | ₹48.13 (unchanged) |
| A2 | A1 + a customer with 1,000 coins | ₹50.00 | 1,000 coins = ₹100.00 (maximum 1,052) | **₹426.13** | ₹399.20 | ₹48.13 |
| A3 | 20% off, maximum ₹100, on a ₹499 job / a ₹1,299 job (₹1,444.93) | ₹99.80 / ₹100.00 | — | **₹476.33 / ₹1,344.93** | ₹399.20 / ₹1,039.20 | unchanged |
| A4 | Cart: cleaning ₹499 + electrical ₹149 (total ₹772.16). 10% off, Cleaning category only | ₹49.90 | — | **₹722.26** | unchanged | unchanged |
| A5 | A4's coupon with a ₹500 minimum | refused, `coupon_min_amount` (cleaning is ₹499, although the cart is ₹772.16) | | | | |

### Visit plan, crew, project, rental

| # | Case | Coupon | Coins | To pay | Partner gets |
|---|---|---|---|---|---|
| B1 | Visit plan, 2 pros, ₹129. "Free visit": 100%, maximum ₹199 | ₹129.00 | — | **₹0**, marked paid with no Razorpay order | ₹51.60 each |
| B2 | Visit plan ₹129, no coupon, customer has 500 coins | — | 258 coins = ₹25.80 | **₹103.20** | ₹51.60 each |
| C1 | Crew fee, 4 workers × 3 days = ₹600 (GST inside ₹91.53). ₹100 off | ₹100.00 | — | **₹500.00** | Wages untouched. The invoice still shows ₹91.53 GST inside. |
| C2 | C1 + 1,000 coins | ₹100.00 | 1,000 coins = ₹100.00 | **₹400.00** | as C1 |
| D1 | Stage payment ₹20,000. ₹1,000 off, minimum ₹10,000, payments ticked: stage only | ₹1,000.00 | — | **₹19,000.00** | Stage funded at ₹20,000 |
| D2 | D1's coupon on a ₹129 visit plan | refused, `coupon_not_for_payment` | | | |
| E1 | Rental: rent ₹1,000 + platform fee ₹100 + deposit ₹2,000 = ₹3,100. 10% off (maximum ₹500); customer has 5,000 coins | ₹100.00 | 2,000 coins = ₹200.00 (20% of ₹1,000: rent + fee − coupon, no deposit) | **₹2,800.00** | Owner's rent share unchanged |

### Refunds

| # | Case | Cash refund | Coupon | Coins |
|---|---|---|---|---|
| F1 | A1 paid (₹526.13), cancelled free before the visit | **₹526.13** | Returned | — |
| F2 | A1 paid, cancellation fee ₹99 kept (refund value ₹477.13) | **₹435.73** | Share ₹41.40 (5,000 × 47,713 ÷ 57,613, rounded down); counts as used | — |
| F3 | B2 paid; one pro doesn't come, one share refunded (₹64.50) | **₹51.60** | — | **129 coins** back (258 × 6,450 ÷ 12,900), original expiry |
| F4 | B1 paid (₹0); one share refunded | **₹0**, no Razorpay call | Counts as used | — |
| F5 | E1's deposit refunded after return | **₹2,000.00** | none | none |

### Limits and timing

| # | Case | Expected |
|---|---|---|
| G1 | Total uses 100, 99 used; two customers pay at once | One succeeds; the other gets `coupon_ended` |
| G2 | Budget ₹1,000, ₹980 held or used; FLAT50 | `coupon_ended` |
| G3 | 1 use per customer; payment started, then failed | Released; the customer can use it again |
| G4 | First booking only; the customer has one completed rental | `coupon_first_booking_only` |
| G5 | The assigned partner's phone = the customer's phone | `coupon_self_booking` (coins still allowed) |
| G6 | Coupon for Fixed price with "All categories"; a new category is added later | Covered |
| G7 | Same coupon after Ops unticks one category | Only the ticked categories are covered; new ones are not |
| G8 | Edit the discount of a coupon with one use | Refused; dates and limits can still change |
| G9 | Partner earnings for A2, B1, C2, D1, E1 | Exactly the "Partner gets" column. **No payout may read `gateway_amount_paise`.** |

## 4. What to change, in order

All money is integer paise. Do the backend first, then the screens.

### Backend

| # | Task | Where |
|---|---|---|
| 1 | **One list of customer payments.** For each purpose in section 2.10, it gives the booking type, the payment kind, whether coupons and coins are allowed, and from a payment reference (before an attempt exists) the services with their discount base, the coin base (no deposit), the deposit, and the phone numbers of the partners on it. Everything below reads this list; nothing repeats it. | new `commerce/services/customer_payments.py` |
| 2 | **Payment record.** Add `coupon_discount_paise` (default 0) to `PaymentAttempt`, update its check constraint, `gateway_amount_paise` (= amount − wallet − coins − coupon) and the serializer. Add `coupon_share_paise`, `coin_share_paise` and `coins_returned` to `Refund`. | [`commerce/models.py`](../../backend/apps/commerce/models.py) |
| 3 | **Coupon data** in the loyalty app, beside V Coins. `Coupon`, `CouponTarget` (one row per booking type: `all_categories`, the chosen categories, the ticked payment kinds) and `CouponUse` (customer, attempt **one-to-one**, type, payment kind, base, discount, status, rule snapshot). Database constraints for every bound in section 2.4. | [`loyalty/models.py`](../../backend/apps/loyalty/models.py) |
| 4 | **Funding in one place.** Turn `quote_checkout_funding` / `reserve_` / `capture_` / `release_checkout_funding` into payment-funding functions: coupon first (checks from section 2.7, coupon row locked), then coins on what's left, then wallet. Hold, use and release the coupon use alongside the coins. | [`commerce/services/loyalty_funding.py`](../../backend/apps/commerce/services/loyalty_funding.py) |
| 5 | **Every payment start takes `coupon_code` and `coin_burn_amount`.** `initiate_standalone_payment_attempt` gets the customer, the payment reference, the coupon and the coins. Add both fields to every request in section 2.10, and move `approve_scope_amendment` onto `initiate_standalone_payment_attempt`. | [`commerce/services/payments.py`](../../backend/apps/commerce/services/payments.py#L194), each start function in section 2.10, and its view and serializer |
| 6 | **₹0 payments.** When `gateway_amount_paise == 0`, capture at once with no provider order, then run that purpose's normal after-capture step. Move the per-purpose after-capture branch out of `apply_provider_payment` into one function, and call it from both places. | [`commerce/services/capture.py`](../../backend/apps/commerce/services/capture.py#L394), [`payments.py`](../../backend/apps/commerce/services/payments.py#L164) |
| 7 | **Payment preview** `POST /api/v1/customer/payment-preview/`. The body is the payment reference (kind + id; for a self-pickup rental, the `rentals/book` fields, because no booking exists yet), `coupon_code` and `use_coins`. It returns every line of the pay box in section 2.9, the coupon error if any, spendable, pending and next-unlock coins, and To pay. Payment start re-checks; if anything changed, it refuses with 409 and the fresh preview. Keep `customer/coins/preview-burn/` for the Coins page. | [`loyalty/views.py`](../../backend/apps/loyalty/views.py) or `commerce/views.py` |
| 8 | **Offers** `GET /api/v1/customer/coupons/offers/?…payment reference` lists the coupons from section 2.9 with their saving. | loyalty |
| 9 | **Refunds.** Extend `split_refund_amounts` with the coupon share. Return the coin share as coins (`RETURN` kind, original expiry, skip expired grants). Return the coupon use on a whole refund with nothing kept. Keep deposits cash-only, and send no Razorpay call for ₹0. Cover all three refund paths. | [`loyalty_funding.py`](../../backend/apps/commerce/services/loyalty_funding.py#L91), [`commerce/services/refunds.py`](../../backend/apps/commerce/services/refunds.py), [`capture.py`](../../backend/apps/commerce/services/capture.py) automatic refund, [`loyalty/services/coins.py`](../../backend/apps/loyalty/services/coins.py) |
| 10 | **Ops API**: `GET /ops/coupons/booking-types/` (types with live flag, payment kinds and categories), list/create, detail/edit, `activate` / `pause` / `resume` / `end`, and `uses`. Use `IsOperationsUser`, plus `HasRecentOperationsStepUp` for create, activate, edit and resume, and record who changed what. | [`loyalty/ops_views.py`](../../backend/apps/loyalty/ops_views.py) (pattern: coin adjustments) |
| 11 | **Receipts**: the "How you paid" section, and credit notes showing where the money went. Tax lines unchanged. | [`commerce/documents/sources.py`](../../backend/apps/commerce/documents/sources.py) |
| 12 | **Reports**: coupon cost and coin cost per day, per coupon and per payment type, in the payments report and the money views. Card + wallet + coupon + coins must equal the amount on every payment. | [`ops_reports/reports.py`](../../backend/apps/ops_reports/reports.py), [`requirements/ops_money.py`](../../backend/apps/requirements/ops_money.py) |
| 13 | **Legal text.** V Coins policy §21 ("any payment, up to 20%") and §28 (the coin return rule); payment policy §59 and refund policy §84 (the coupon rules in section 2.8). Then move `EFFECTIVE_DATE`, which sets `DOCUMENTS_VERSION`. **Don't touch the partner consent version.** | [`legal/documents/`](../../backend/apps/legal/documents/), [`legal/company.py`](../../backend/apps/legal/company.py) |
| 14 | Regenerate the API contract, take the next free version (main is at 1.140.0; `rides/v2` and `feat/stays-monetisation` also want numbers, so check main before you open the PR), and add a CHANGELOG entry. | `contracts/openapi/` (commands in [`AGENTS.md`](../../AGENTS.md)) |

### Screens

| Where | Change |
|---|---|
| Shared logic | One preview and offers hook in `@vsolve/query`, used by the website and the app. No money maths in the clients. |
| Customer website | Replace [`checkout-loyalty-options.tsx`](../../frontend/apps/customer/features/payment/view/checkout-loyalty-options.tsx) with the pay box from section 2.9, and put it on every pay screen: the booking page and `/bookings/[id]/pay`, fixed-price extra work, the crew fee screen, the visit plan, stage payments and project extra work, and rentals (book and delivery accept). The calls start in `features/access`, `crew`, `engagement`, `visit` and `rentals` `queries.ts`. |
| Customer app (`frontend/mobile`) | The same, in the same places (its `checkout-loyalty-options.tsx` and the matching `features/*`). **The app must look like the website.** |
| Coins page | The new wording and the grey "unlock on" line, on the website and in the app. |
| Ops | A **Coupons** tab in [`loyalty-workspace.tsx`](../../frontend/apps/admin/features/loyalty/view/loyalty-workspace.tsx): the list, the 6-step create from section 2.4, the detail page with uses, and pause, resume and end. Handle step-up the way the customer ledger panel does. |
| Partner website and app | No change. Check that the offer, job and earnings screens still show the full price (test G9). |

## 5. Repo rules

Read [`AGENTS.md`](../../AGENTS.md) first.

- Work on the branch `feature/coupons-vcoins`, cut from `main`. **Never push to `main` and never
  deploy.** The owner reviews and merges.
- Money is integer paise. Every money invariant needs a database constraint, not just code.
- **Never re-price an old booking or payment.** A coupon use keeps the rule snapshot it was given.
- No made-up fallbacks: no default discounts, no fake offers, no success states the server didn't
  return.
- Reuse what exists: the coin hold, burn and release functions, `split_refund_amounts`, the pay
  boxes and the Loyalty workspace. **No new parallel component folders.**
- **Write the tests, but don't run them.** The owner runs the test suites. You may run
  `backend\scripts\quality-static.cmd`, `pnpm lint` and `pnpm typecheck`.

## 6. Going live (the owner does this)

1. Deploy the backend with its migrations. Nothing changes for customers until the websites and
   apps are updated, and there are no coupons until Ops creates one.
2. In Ops → Loyalty → Settings, check the coin rule reads 20% and ₹0.10 per coin.
3. Deploy the websites (customer and Ops) and publish the customer app update (OTA; no store
   build is needed).
4. Ops creates a secret test coupon: 1 use, ₹1 off, ₹10 budget. Pay one real fixed-price booking
   with it, then check the receipt, the partner's earning and the Ops uses list. End the coupon.
5. For the first week, check every day that card + wallet + coupon + coins = partners + GST +
   VSolveHub (+ the Razorpay fee).

## 7. Not in this build

- **Stays:** no online payment yet. The type stays greyed out until paid stays launch; that work
  adds stays to the payment list in task 1.
- **Rides and parcel:** fares are paid to the captain directly. Ride coupons would need us to pay
  captains back, which waits for the captain pricing decision.
- **Partner-funded or shared-cost coupons.** VSolveHub pays every discount.
- **Choosing single services or sub-groups.** Coupons go down to categories only.
- City or area limits, codes that apply themselves, referral codes as coupons, and showing offers
  on service pages before booking.
- **GST on the price after the discount:** only if the CA advises it later.
