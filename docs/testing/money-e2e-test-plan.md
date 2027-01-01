# Money E2E test plan: payments, wallet, coins, referrals, refunds, payouts

Status: **waiting for approval**. Nothing has been run yet.
Drafted 15 Dec 2026 from the code on `main` at `972407cb` plus the uncommitted payment changes.

Legend: **P0** = money can be lost, doubled or stuck. **P1** = wrong state or wrong display. **P2** = edge or polish.
⚠️ = a gap I spotted while reading the code. I think it is a bug, but it is not proven yet. It gets tested first.

For every case I check all four places: **customer** (web, plus mobile where it exists) · **admin / Operations** · **partner app** · **database ledger** (attempt, wallet txn, coin txn, partner ledger, exceptions).

---

## How I will test

1. **Baseline.** Run the existing backend suites (`tests/commerce`, `tests/wallet`, `tests/loyalty`, `tests/payouts`) and the frontend payment and receipt tests. Then I know what is already green.
2. **Manual E2E on the local stack.** Customer :3000, admin :3002, partner :3001 and backend :8000, with Razorpay in **test mode** (your `rzp_test_` keys) and the fake payout provider. I pay with Razorpay's published test cards and UPI ids: success, failure and retry. Razorpay webhooks cannot reach localhost, so capture comes from the reconcile sweep, the same way it works when a webhook is dropped in production. That is itself one of the cases.
3. **Forced edge cases.** Races, late webhooks, provider timeouts and expiry can't be clicked into existence. I trigger them with Django shell scripts and fake-provider calls against the same local DB, then check the UI again.
4. **A regression test for each bug found** goes in `backend/tests/...`, only with your OK.
5. **A results table** goes in this file: pass, fail, or bug found with a repro.

---

## A. Online payment (Razorpay): booking checkout

| ID | Case | Expect | P |
|---|---|---|---|
| A1 | Card success, first try | One Order and Booking. Attempt CAPTURED and IN_SYNC. Invoice issued. Partner notified. Admin Finance shows CAPTURED | P0 |
| A2 | UPI / netbanking success | Same as A1 | P0 |
| A3 | **Card fails, then retry succeeds on the same order** (your earlier bug) | Booked once. Failure reason cleared. Wallet and coin reservation kept through the failure, then captured | P0 |
| A4 | Fail twice, third try succeeds | Same as A3. Version bumps only on new failures | P0 |
| A5 | Fail and give up | Attempt stays open until the window ends, then EXPIRED. Wallet and coins released. Slots released. Customer sees "payment expired" | P0 |
| A6 | Close the Razorpay modal without paying, then press Pay again | Same attempt reused (idempotency key). No "already active" dead end | P0 |
| A7 | Double-click Pay / pay from two tabs | One attempt, one order, one charge | P0 |
| A8 | Refresh, Back, or close the tab mid-payment, then reopen | Status page recovers to the true state | P1 |
| A9 | Webhook never arrives | Reconcile sweep finds the capture and books it | P0 |
| A10 | Same capture seen 3× (client callback, webhook, sweep) | Booked exactly once | P0 |
| A11 | Late "failed" event for an earlier try after success | Nothing changes | P0 |
| A12 | Payment AUTHORIZED but not auto-captured | Capture outbox captures it. Booking confirmed | P0 |
| A13 | Authorized after the group was cancelled or expired | Not captured. Attempt EXPIRED. Funding released. Exception "authorized_not_captured" in admin | P0 |
| A14 | Customer cancels while the Razorpay modal is open, then pays | Full auto-refund. Exception "capture_after_terminal". No booking | P0 |
| A15 | Pays after the group's window expired | Same as A14 | P0 |
| A16 | ⚠️ **Late capture on an EXPIRED attempt that used wallet and/or coins.** At expiry the wallet reservation and coins are released. The late capture then finds nothing RESERVED to capture. Then **(a)** if the group is terminal, the auto-refund still credits the wallet share back, so the wallet is credited twice; **(b)** if the group is still payable, the booking is confirmed but the wallet and coins were never debited (underpaid) | Wallet and coins net to zero. No free money | **P0** |
| A17 | Slot taken by someone else before capture | Auto-refund. Exception "capture_without_capacity" | P0 |
| A18 | Gateway amount ≠ attempt amount (tampered or changed quote) | NEEDS_ATTENTION. AMOUNT_MISMATCH exception. No booking | P0 |
| A19 | Razorpay order creation times out, or 2 orders exist for one receipt | Recovered by receipt lookup. Ambiguity exception when 2 exist | P1 |
| A20 | Cart or quote changed in another tab (stale checkout version) | Pay refused with a clear message | P1 |
| A21 | Fully paid by wallet + coins (₹0 online) | Booked instantly with no Razorpay. Receipt shows the split | P0 |
| A22 | Other purposes: rental booking + deposit, stay reservation, stay subscription / contact plan / featured slot, ride captain daily fee, vendor subscription / premium listing, M2 (visit plan, stage, material advance, scope amendment) | Each one: success, fail→retry, and expire, with the right domain record activated or released | P0 |
| A23 | Invoice / receipt PDF | GST split correct. Numbering sequential with no gaps or duplicates. Wallet / coin / online lines add up | P1 |
| A24 | Admin Finance: failure reasons (your latest commit) | Shown for failed tries, cleared after success | P1 |

## B. Wallet

| ID | Case | Expect | P |
|---|---|---|---|
| B1 | Top-up success | TOP_UP CAPTURED. Balance up. Shown in customer history and the admin wallet panel | P0 |
| B2 | Top-up of ₹99, ₹10,001, ₹0, negative, or paise fractions | Refused with the policy message | P1 |
| B3 | Top-up fails, then retry succeeds | Credited once | P0 |
| B4 | Top-up abandoned | Pending row released after 30 min. Never counted in the balance | P0 |
| B5 | Top-up paid after its window closed | Still credited (the money arrived) | P0 |
| B6 | Same top-up request sent twice | One attempt, one credit | P0 |
| B7 | Booking paid partly from the wallet | Reserved at Pay. Captured on success. Available balance drops at reserve time | P0 |
| B8 | Wallet reserved, then payment fails or expires | Full balance back | P0 |
| B9 | Spend the same balance from two tabs at once | Second one refused | P0 |
| B10 | Client sends a wallet amount > balance, or > total after coins | Refused server-side | P0 |
| B11 | Refund of a wallet + card booking | Wallet share back to the wallet. Card share back to the card. Coins not returned | P0 |
| B12 | Several partial refunds | Never over-refunds. Rounding never pays an extra paisa | P0 |
| B13 | Ops credit / debit adjustment | Reason required. Debit cannot go below zero. Idempotent. Actor shown in admin | P1 |
| B14 | Admin "platform wallet liability" | Equals the sum of all customer balances | P1 |
| B15 | Same balance and pending amount on customer web, mobile and admin | Match | P1 |
| B16 | Wallet Excel export | Matches the ledger | P2 |

## C. Coins

| ID | Case | Expect | P |
|---|---|---|---|
| C1 | Earned on a completed booking | PENDING → (waiting period) → spendable. "Coins ready" notice | P0 |
| C2 | Burn at checkout above the policy cap, or above the balance | Refused | P0 |
| C3 | Coins reserved, then payment fails | Released. If the grant expired meanwhile, written off as EXPIRE | P0 |
| C4 | Booking refunded during the waiting period | Pending coins CANCELLED. Refund after release: coins untouched | P0 |
| C5 | ⚠️ **Partial refund** on an order | The code cancels *all* pending coins and referral qualification for the whole order. Confirm that's intended | P1 |
| C6 | ⚠️ Refund of a **rental / stay / engagement** | Refund side-effects only look at `BOOKING` sources, so pending coins and referral qualification from these may *not* be cancelled | P0 |
| C7 | Expiry sweep | Oldest expiry spent first. EXPIRE rows written | P1 |
| C8 | Ops coin adjustment | Reason required. Deduction stops at the spendable balance | P1 |
| C9 | Earn rules: flat, order-value tiers, booking-sequence tiers, new / existing / reactivated customer | Correct coins per rule | P1 |

## D. Referrals

| ID | Case | Expect | P |
|---|---|---|---|
| D1 | Sign up with a valid code | Attribution PENDING. Referrer and referee both see it | P0 |
| D2 | Invalid code, lower case, spaces | Signup still succeeds. Code normalised or ignored | P1 |
| D3 | Self-referral, second code, existing customer, signup outside the window | Refused | P0 |
| D4 | Referee completes their first booking | QUALIFIED. Wait N working days (Mon–Fri). Then REWARDED with wallet + coins on the right sides | P0 |
| D5 | Hold = 0 days | Pays immediately | P1 |
| D6 | Tiers (1st, 2nd, 5th referral) | Pays the tier amount. "On the way" figure equals the actual payout | P0 |
| D7 | Monthly cap reached | Stays QUALIFIED and pays next month | P1 |
| D8 | ⚠️ Two referrals of one referrer paid at the same moment | Lock is per referral only, so the monthly cap or tier number *n* may be miscounted | P1 |
| D9 | Referee's booking refunded inside the waiting period | Back to PENDING. Next booking re-qualifies | P0 |
| D10 | Refunded after the reward was paid; Ops reverses it | Coins reversed. Wallet recovered only up to the available balance. Check whether the shortfall is visible in admin | P0 |
| D11 | Ops rejects a pending or qualified referral | INELIGIBLE. Reason and actor recorded | P1 |
| D12 | New program version published mid-flight | Old referrals pay old terms. New signups get the new terms | P1 |
| D13 | Referral wallet credit spent at checkout | Works like any wallet balance | P1 |
| D14 | Admin Loyalty panel | Every state, reward and reversal shown correctly | P1 |

## E. Refunds

| ID | Case | Expect | P |
|---|---|---|---|
| E1 | Full refund by Ops | Credit note. Booking cancelled. Partner earning reversed. Order REFUNDED | P0 |
| E2 | Partial refund | Order stays CONFIRMED. Credit note for the part. Attempt PARTIALLY_REFUNDED | P0 |
| E3 | Refund more than what's left | Refused | P0 |
| E4 | Razorpay rejects or fails the refund | FAILED. REFUND_FAILED exception. Ops can retry | P0 |
| E5 | Refund call times out | UNDER_REVIEW. Reconcile settles it without refunding twice | P0 |
| E6 | Same "processed" refund seen twice | Applied once | P0 |
| E7 | Customer cancels by policy (in window / late / no-show) | Amount matches the published cancellation policy | P0 |
| E8 | Refund of a ₹0-online (wallet-only) booking | Wallet credited, no Razorpay call | P0 |

## F. Partner earnings and payouts

| ID | Case | Expect | P |
|---|---|---|---|
| F1 | Completed visit | One EARNING. GST excluded. Commission floor / cap applied. Partial completion pays the delivered value | P0 |
| F2 | Disputed / held visit | PENDING until the hold is released | P0 |
| F3 | Clearing period | AVAILABLE only after `clears_at` | P0 |
| F4 | Payout account: submit → bank check → verify / reject; cooling period; bank account already used by another partner | Each step blocks or allows correctly | P0 |
| F5 | Withdrawal happy path | Policy-approved. Sent. PAID with UTR. Balance → 0. Partner app and admin agree | P0 |
| F6 | First payout to a new account | Goes to the review queue. Approve → sent. Decline → money back in balance | P0 |
| F7 | Balance over the maximum | Review queue | P1 |
| F8 | Below minimum, daily limit, one in flight, extra withdrawal fee after the free ones | Refused or charged correctly. Fee refunded if the payout fails | P0 |
| F9 | Double-tap Withdraw | One withdrawal | P0 |
| F10 | Provider rejects | FAILED. Entries back in the pool. Fee refunded | P0 |
| F11 | Provider times out | UNDER_REVIEW. **Never re-sent.** Reconcile settles it. "Not found" after N hours → released | P0 |
| F12 | Paid, then reversed by the bank | Entries back in the pool. Fee refunded | P0 |
| F13 | Out-of-order webhooks ("processed" after "reversed", "processing" after "processed") | No double pay. State only moves forward | P0 |
| F14 | Kill switch, suspension, or account replaced between approval and send | Released unsent | P0 |
| F15 | Ops payout run: propose → preview → approve → pay → cancel; version conflict; self-approval | Rules enforced. Audit trail | P0 |
| F16 | Customer refund after the earning was settled: full refund before payout / after payout | Before: reversal. After: ⚠️ negative balance offsets the next payout; check how partner and admin show it | P0 |
| F17 | Partial refund | Earning unchanged (confirm that's the intended policy) | P1 |
| F18 | Rental earning and deposit dispute hold | Held, then released correctly | P1 |
| F19 | Admin payouts page and exports | Match the ledger | P1 |

## G. Admin panel and reconciliation cross-checks

| ID | Case | Expect | P |
|---|---|---|---|
| G1 | Finance page | Every attempt from A–E with the right status, amounts and failure reason | P1 |
| G2 | Financial exceptions queue | Every exception kind raised above appears and can be resolved | P0 |
| G3 | Money cases page | Linked correctly | P1 |
| G4 | Books balance after the whole run | Captured − refunded = order value. Wallet liability = sum of balances. Partner payable = sum of available entries | P0 |
| G5 | Customer history wording (wallet, coins, receipts) | Clear and correct for every row type | P2 |

---

## What I need from you before starting

1. **Approval** of this list, plus anything to add or drop.
2. **Test logins** for a customer, a partner and an Operations / admin user on the local stack, or OK to create test users from the seed scripts.
3. **OK to write new regression tests** in `backend/tests/` for every bug I confirm. Fixes come only after you've seen the bug.
4. **Scope:** web only, or the mobile apps too (customer / partner, through the iOS Simulator)?
5. Your working tree has **uncommitted payment changes** (commerce views, receipts, checkout). I'll test them as they are; I won't commit or stash anything.

## Results — 15 December 2026

Run on the local stack: Django, Celery worker and beat, the customer app (:3000) and the Operations
console (:3002). Razorpay test mode was used for order creation. The browser pane blocks the
Razorpay checkout popup, so the payment outcomes (captured, failed, late, repeated) were driven
with the fake provider and the same `apply_provider_payment` path a webhook uses. Test customer
+919900000088, Ops user +919530030002, partner "Switch & socket Pro".

### Bugs found and fixed

| # | Severity | What was wrong | Fix | Regression test |
|---|---|---|---|---|
| A16 | **P0** | A payment captured *after* its attempt had expired (late UPI or bank confirmation). Expiry had already returned the wallet share and coins. Then: (a) if the booking was already cancelled, the refund credited the wallet share **again**, so the customer was paid twice; (b) if the booking was still payable, it was booked **without debiting** the wallet and coins. | `capture.py`: a payable group takes the wallet and coins again (`retake_released_funding`). If they are no longer there, the card money is refunded automatically and one exception `capture_after_funding_released` opens for Ops. `loyalty_funding.py`: refunds return only the wallet money actually taken. | `tests/commerce/test_late_capture_after_expiry.py` (3 tests) |
| E-split | P1 | Across several partial refunds, rounding returned less wallet money than was taken and over-refunded the card. | `split_refund_amounts` caps each part by what is left and settles the remainder on the last refund. | `test_split_refund_caps_gateway_across_partial_refunds` |
| F12 | P1 | A withdrawal the bank returned (`reversed`) gave the money back to the balance correctly, but the withdrawal still showed **"Paid"** in the Ops console (Paid filter) and to the partner, next to "Failure: beneficiary-account-closed". | `_settle_batch_if_complete`: a withdrawal batch with no paid transfer left moves from PAID to FAILED. Payout runs keep their rule (one reversed transfer among many leaves the run as it was). | `test_a_withdrawal_the_bank_reversed_no_longer_reads_as_paid` |
| Webhook | P2 | The Razorpay webhook view built the full provider just to check the signature, so it returned 500 when API keys were absent even with a valid webhook secret. | `verify_razorpay_webhook()` checks the signature with the webhook secret alone. | existing webhook tests now pass |

Also repaired stale tests in `tests/loyalty/test_checkout_funding.py`: the outbox stub was moved
after the fixture, and the coin-ledger setup was updated to the current API.

### End-to-end checks (dev database)

| Scenario | Cases | Result |
|---|---|---|
| B1 top-up | B1, B4 (abandoned ₹500 Razorpay top-up shows Processing, not counted) | PASS, customer and Ops pages match |
| S1 pay with wallet + coins + card, retry | A3 A4 A6 A7 A10 A11 A24 B7 B10 C2 | 19/19 PASS |
| S2 full refund from the Ops Finance page | E1 B11 | PASS: ₹30 to wallet, ₹66 to card, coins not returned, order REFUNDED, booking CANCELLED, credit note ₹98 |
| S3 expiry and late payment | A5 A16 A21 E3 E6 E8 | 8/8 PASS after the fix |
| S4 referrals | D1 D2 D3 D4 D6 D9 D10 D11 | 16/16 PASS; the Ops Referrals tab shows waiting, rejected (with reason and reviewer) and reversed (with reason) correctly |
| S5 payouts | F4 F5 F6 F8 F9 F12 F13 | 13/13 after the fix (the F9 refusal is correct; my check expected a different word) |

### Findings not changed (decisions for you)

- **C5** — a *partial* refund cancels all pending coins and the referral for the whole order.
- **C6** — refunds of rentals, stays and engagements do not cancel pending coins or referrals; only home-service bookings do.
- **D8** — the referral monthly cap and tier counting are not locked per referrer, so two referrals qualifying at the same moment can both count as "friend n".
- **D10** — reversing a referral takes back only the coins still unspent. The shortfall is written in the reverse row's note ("50 coins were already used") but is not owed or tracked anywhere.
- **F16** — a refund after the partner was paid leaves a negative partner balance, recovered from future earnings. There is no alert.
- **F17** — a partial refund does not reduce the partner's earning; only a full refund reverses it.
- **UX** — a top-up above the limit or too many coins returns the generic "Payment state changed. Refresh before trying again." The specific reason is only in `details.message`.
- **UI (P2)** — on the Ops "You do not have access" page, Sign out goes to `/login`, which is a 404.

### Not covered

- The real Razorpay checkout popup, which the browser pane blocks. Test it once by hand in a normal browser.
- B4 sweep of the abandoned Razorpay top-up after 30 minutes (beat was running; not re-checked).
- Mobile apps.
- Pre-existing stale tests left as they were: `test_ops_money` (duplicate phone), `test_refund_origin`, rental/stay `test_refund_cancel_ledger`, `test_ledger_origin.py` and `test_rental_payout.py` (import `raise_deposit_dispute` that no longer exists), and a few more listed in the session report.
