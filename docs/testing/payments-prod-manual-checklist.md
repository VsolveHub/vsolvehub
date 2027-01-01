# Payments — manual test checklist before production

For the owner to run by hand, on **web** (Customer, Partner, Operations) and the **mobile apps**
(Customer, Partner). Written 17 Dec 2026 from the code on `feat/stays-monetisation`.

**How to use it**

- Run sections 1–12 on **staging with Razorpay test mode**. Then run section 13 on **production with
  live keys and ₹1–₹10 amounts** before you announce the launch.
- For every case, check **all four places** and tick only when they agree:
  1. **Customer** sees the right state, amount and receipt.
  2. **Operations** → Finance shows the same attempt, status and amount.
  3. **Partner app** shows the job or earning, when the case involves a partner.
  4. **Razorpay dashboard** shows the same payment, status and amount.
- **P0** = money can be lost, doubled or stuck. Do not go live with a failing P0.
- **W** = test on web, **M** = test in the mobile app. Where a flow does not exist on mobile it says
  "web only".

**Test payment details (Razorpay test mode)**

- UPI that succeeds: `success@razorpay`. UPI that fails: `failure@razorpay`.
- Cards: use the success and failure test cards listed on Razorpay's "Test card details" page in
  their docs, and its netbanking test bank (pick Success or Failure on the bank page).
- Never use a real card on staging.

**Timings to know** (from the server settings)

| What | When |
|---|---|
| A booking payment window | 5 minutes, then the attempt expires |
| A wallet top-up window | 30 minutes |
| Missed payments picked up from Razorpay (reconcile sweep) | every 30 seconds |
| Refund status re-checked | every 60 seconds |
| Abandoned attempts expired | every 60 seconds |
| Coins and referral rewards released | every 15 minutes |
| Payout status re-checked | every hour |

---

## 0. Before you test: setup (P0)

- [ ] `PAYMENT_PROVIDER=razorpay`, with `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` set on the
      server only. Not in any frontend `.env` and not in the mobile app config.
- [ ] `PAYMENT_WEBHOOK_SECRET` is set and **matches** the secret in Razorpay dashboard → Webhooks.
- [ ] The Razorpay webhook points at `https://<your-api-domain>/api/v1/payment-webhooks/razorpay/`
      (with the ending slash), with the events: payment
      authorized, captured and failed; refund processed and failed; order paid.
- [ ] **Celery worker and Celery beat are both running** on the server. Without beat, missed
      payments are never picked up, attempts never expire, and coins and referrals never release.
- [ ] Razorpay "auto-capture" setting is noted (on or off). Case 1.12 depends on it.
- [ ] Payouts provider (`PAYOUT_PROVIDER`: RazorpayX or Cashfree) uses its **own** keys, and its
      webhook is set up too.
- [ ] Mobile apps are built against the staging API (then, for section 13, the production API).
- [ ] Rotate any key that was ever pasted into chat, a file or a screenshot.

---

## 1. Booking checkout: online payment

| ID | W/M | Steps | Expected | P |
|---|---|---|---|---|
| 1.1 | W M | Book a home service. Pay by UPI `success@razorpay` | Booked once. Confirmation shown. Ops Finance: CAPTURED. Partner gets the job. Receipt downloads | P0 |
| 1.2 | W M | Same with a success test card | Same as 1.1 | P0 |
| 1.3 | W | Same with netbanking (Success) | Same as 1.1 | P0 |
| 1.4 | W M | **Pay with `failure@razorpay`, then press Pay again and use `success@razorpay`** | Booked **once**. The failure reason shows on the first try, then clears. Ops Finance shows one captured payment plus the failed try | P0 |
| 1.5 | W M | Fail twice, succeed the third time | Same as 1.4. One booking, one charge | P0 |
| 1.6 | W M | Fail and walk away for 6+ minutes | Attempt EXPIRED. Customer sees "payment expired". The slot is free again. Any wallet money or coins used come back | P0 |
| 1.7 | W M | Open Razorpay, close it without paying, press Pay again, pay | One payment. No "already in progress" dead end | P0 |
| 1.8 | W | **Double-click Pay**, or press Pay in two tabs at once | One attempt, one charge, one booking | P0 |
| 1.9 | W M | Refresh / go Back / close the page while Razorpay is open. Reopen the booking | The page shows the true status (paid or not), and never "paid" when the payment wasn't captured | P0 |
| 1.10 | W M | Pay, and in Razorpay dashboard **temporarily disable the webhook** first | Booking still confirms within about a minute (reconcile sweep). Re-enable the webhook afterwards | P0 |
| 1.11 | W | Pay successfully, then in Razorpay dashboard resend the same webhook 2–3 times | Still booked once. No second receipt, coins or earning | P0 |
| 1.12 | W | If auto-capture is **off**: pay | Payment goes authorized → captured by the server. Booking confirms | P0 |
| 1.13 | W | Open the payment, **cancel the booking in another tab**, then pay | Money refunded automatically. No booking. Ops sees an alert ("capture after terminal") | P0 |
| 1.14 | W | Open the payment, wait past 5 minutes, then pay (late payment) | Either booked correctly with wallet/coins taken again, **or** fully refunded automatically with an Ops alert. **Never** booked for free, and never paid back twice | P0 |
| 1.15 | W | Two customers try to book the **last slot** at the same time, both pay | One booked. The other is refunded automatically. Ops alert "capture without capacity" | P0 |
| 1.16 | W M | Change the cart or quote in another tab, then pay in the first | Pay is refused with a clear message, before any money moves | P1 |
| 1.17 | W M | Turn the internet off right after paying, then back on | Status recovers to "paid". Not charged twice | P0 |
| 1.18 | W M | Pay for a booking with an add-on or a coupon | The charged amount matches the order summary to the paisa | P0 |

## 2. Mobile only: payment inside the app (Customer app, and Partner app plan purchases)

The app opens Razorpay in an in-app window, and UPI apps open outside the app. These are the cases
web cannot show.

| ID | Steps | Expected | P |
|---|---|---|---|
| 2.1 | Pay by UPI app (GPay / PhonePe / Paytm intent). Approve in the UPI app, come back | The app returns to the pay screen and shows "paid" within seconds | P0 |
| 2.2 | Same, but **cancel in the UPI app** | Back in the app, "not paid", can retry. No booking | P0 |
| 2.3 | Approve in the UPI app, but **swipe the VSolve app closed** before coming back. Reopen | The booking shows as paid (from the server), not stuck on "processing" | P0 |
| 2.4 | Press the phone's Back button while Razorpay is open | Payment window closes. You can pay again. Nothing charged | P1 |
| 2.5 | Lock the phone during payment, unlock after 1 minute | Status is correct | P1 |
| 2.6 | Pay on Android and on iOS | Both work (iOS UPI intent behaves differently from Android) | P0 |
| 2.7 | Switch from Wi-Fi to mobile data during payment | Status recovers, one charge | P1 |
| 2.8 | Start a payment on the phone, check the same booking on web | Both show the same status | P1 |
| 2.9 | Old app version (if the version gate is on) | Asked to update before paying, not mid-payment | P2 |

## 3. Wallet

| ID | W/M | Steps | Expected | P |
|---|---|---|---|---|
| 3.1 | W M | Top up ₹500 | Balance goes up once. Customer history and Ops → Wallets show it | P0 |
| 3.2 | W M | Top up below the minimum, above the maximum, ₹0 and a decimal like ₹10.555 | Refused with a clear message | P1 |
| 3.3 | W M | Top-up fails, then retry succeeds | Credited once | P0 |
| 3.4 | W M | Start a top-up and abandon it | Shows "processing", **not** added to the balance. Gone after 30 minutes | P0 |
| 3.5 | W | Pay a top-up just after its 30-minute window | Still credited (the money arrived) | P0 |
| 3.6 | W M | Book using part wallet + part online | Wallet amount held at Pay. Taken when the payment succeeds. Receipt shows wallet + online | P0 |
| 3.7 | W M | Use wallet + online, then fail the online part and let it expire | The full wallet balance comes back | P0 |
| 3.8 | W M | Pay the **whole** booking from the wallet (₹0 online) | Booked instantly with no Razorpay window. Receipt correct | P0 |
| 3.9 | W | Spend the same balance in two tabs at once | The second one is refused. The balance never goes negative | P0 |
| 3.10 | W M | Compare the balance on web, mobile and Ops | Same number everywhere | P1 |
| 3.11 | W | Ops: credit and debit a customer wallet | Reason required. A debit cannot go below zero. Shows who did it | P1 |
| 3.12 | W | Ops: platform wallet total | Equals the sum of all customer balances | P1 |

## 4. V Coins

| ID | W/M | Steps | Expected | P |
|---|---|---|---|---|
| 4.1 | W M | Complete a booking that earns coins | Coins show as pending, then become spendable after the waiting period, with a "coins ready" notice | P0 |
| 4.2 | W M | Try to use more coins than allowed, or more than you have | Refused | P0 |
| 4.3 | W M | Use coins, then the payment fails or expires | Coins come back | P0 |
| 4.4 | W M | Refund a booking **while its coins are still pending** | Pending coins are cancelled | P0 |
| 4.5 | W M | Refund a **rental, stay or project** booking while coins are pending | Pending coins are cancelled (fixed in this release) | P0 |
| 4.6 | W | Partial refund on an order | All pending coins for that order are cancelled (your decision: keep) | P1 |
| 4.7 | W | Ops: add or deduct coins | Reason required. Cannot deduct more than spendable | P1 |
| 4.8 | W M | Coins near expiry | The oldest coins are used first. Expired coins disappear and show in history | P1 |

## 5. Referrals

| ID | W/M | Steps | Expected | P |
|---|---|---|---|---|
| 5.1 | W M | New user signs up with a valid code | Both people see the referral as pending | P0 |
| 5.2 | W M | Wrong code, lower case, spaces | Signup still works. The code is fixed up or ignored | P1 |
| 5.3 | W M | Use your own code; use a code as an existing customer | Refused | P0 |
| 5.4 | W M | The new user completes a first booking | Qualified. After the waiting days, both get the reward (wallet and/or coins) | P0 |
| 5.5 | W M | The new user's first booking is **refunded** during the wait | Back to pending. Their next booking qualifies again | P0 |
| 5.6 | W M | Refund of a first **rental / stay / project** booking during the wait | Same as 5.5 (fixed in this release) | P0 |
| 5.7 | W | Ops: reject a referral, and reverse a paid one | Reason and who did it are shown. A reversal takes back only what is unspent | P1 |
| 5.8 | W M | Spend referral wallet money at checkout | Works like normal wallet money | P1 |

## 6. Cancellations and refunds

| ID | W/M | Steps | Expected | P |
|---|---|---|---|---|
| 6.1 | W M | Customer cancels inside the free window | Amount refunded per the policy. Card part to the card, wallet part to the wallet. Coins not returned | P0 |
| 6.2 | W M | Customer cancels late / no-show | The charge or refund matches the published policy exactly | P0 |
| 6.3 | W | Ops: full refund from Finance | Credit note issued. Booking cancelled. Partner earning reversed. Razorpay shows the refund | P0 |
| 6.4 | W | Ops: partial refund, then another partial refund | Never more than paid in total. Each gets a credit note. Wallet and card split adds up to the paisa | P0 |
| 6.5 | W | Ops: refund more than what is left | Refused | P0 |
| 6.6 | W | Refund that Razorpay rejects (refund an already-refunded payment from the Razorpay dashboard first) | Shows as failed. Ops can see it and retry | P0 |
| 6.7 | W | Refund a wallet-only booking | Back to the wallet, no Razorpay call | P0 |
| 6.8 | W | **Refund after the partner was already paid out** | Partner balance goes negative and is taken from their next earnings. An alert is recorded for Ops. **Known gap: no Ops screen lists these alerts yet**, so check it in the database | P0 |
| 6.9 | W M | After a refund, check the customer's history, receipt and Razorpay | All three show the same refund amount and date | P1 |

## 7. Every other thing customers or partners pay for

For **each** row: (a) pay successfully, (b) fail then retry, (c) abandon and let it expire. Check the
item is activated only once on success, and released on expiry.

| ID | What | W/M | Extra check | P |
|---|---|---|---|---|
| 7.1 | Rental booking + deposit | W M | Deposit shown apart. Deposit refund after return. Deposit kept on a dispute | P0 |
| 7.2 | Stay reservation (if paid reservations are switched on; it is **off** at launch) | W | Skip while `STAY_ENQUIRY_ONLY_LAUNCH` is on | P0 |
| 7.3 | **Stays owner plan**: Starter / Growth / Premium, monthly, 3 months, yearly | W (Partner) | Charged price **+ 18% GST**. Limits lift at once. Premium gets 1 featured listing | P0 |
| 7.4 | Stays free trial | W (Partner) | Works once per owner, no payment. A second try is refused | P1 |
| 7.5 | **Stays contact package** (₹99 / ₹199 / ₹399) | W (Customer) | Charged **+ GST**. The owner's number shows at once. One unlock covers all of that owner's listings | P0 |
| 7.6 | Stays featured listing (7 or 30 days) | W (Partner) | Charged **+ GST**. Ends after exactly 7 or 30 days | P0 |
| 7.7 | Rides captain daily fee | M (Partner) | Only if Rides is open for testers | P1 |
| 7.8 | Listings / jobs vendor plan or premium listing | W M (Partner) | Plan active once | P1 |
| 7.9 | Project (M2): visit plan, stage payment, material advance, scope change | W M | Each stage is paid once. Partner sees the stage as funded | P0 |
| 7.10 | Any plan purchase: pay twice for the same plan quickly | W M | One charge, one plan | P0 |

## 8. Receipts, invoices and GST

| ID | W/M | Check | P |
|---|---|---|---|
| 8.1 | W M | Every successful payment has a receipt or invoice to download | P1 |
| 8.2 | W M | Wallet + coins + online lines add up to the total | P0 |
| 8.3 | W | GST on stays plans, packages and featured listings is shown before paying and on the receipt | P0 |
| 8.4 | W | Invoice numbers run in order with no gaps or repeats across 10+ payments | P1 |
| 8.5 | W | A credit note exists for every refund, with the right amount | P1 |

## 9. Partner earnings and payouts (Partner app on web and mobile)

| ID | W/M | Steps | Expected | P |
|---|---|---|---|---|
| 9.1 | W M | Complete a job | One earning, GST excluded, commission right. Shows "clearing", then available after the clearing hours | P0 |
| 9.2 | W M | Add a bank account | Verification, cooling period (24 h by default), then usable. The same account on two partners is refused | P0 |
| 9.3 | W M | Withdraw | Paid with a UTR. Balance goes to 0. Partner app and Ops agree | P0 |
| 9.4 | W M | First withdrawal to a new account | Goes to Ops review. Approve → paid. Decline → money back in the balance | P0 |
| 9.5 | W M | Below the minimum, over the daily limit, while one is in flight | Refused with a clear message | P0 |
| 9.6 | W M | **Double-tap Withdraw** | One withdrawal | P0 |
| 9.7 | W | The bank rejects the payout (RazorpayX / Cashfree test mode lets you force it) | Failed. Money back in the balance. Fee refunded | P0 |
| 9.8 | W | **Paid, then reversed by the bank** | Money back in the balance. Shows **Failed**, not "Paid" (fixed in this release) | P0 |
| 9.9 | W | Payout provider times out | Shows under review. **Never sent twice**. Settles within hours | P0 |
| 9.10 | W | Ops payout run: create → preview → approve → pay | Cannot approve your own run. Every step is logged | P0 |
| 9.11 | W M | Refund a job after it was paid out | Partner balance goes negative and is recovered from the next earnings | P0 |

## 10. Operations console

| ID | Check | P |
|---|---|---|
| 10.1 | Finance lists every payment above with the right status, amount and failure reason | P1 |
| 10.2 | Wallets, coins, referrals and payouts pages match what customers and partners see | P1 |
| 10.3 | Stays → Money shows plan, unlock and featured revenue, GST and refunds apart | P1 |
| 10.4 | Stays pricing: change a price, check the customer/partner screen updates, and the change history shows who changed what | P1 |
| 10.5 | Only Operations users can open money screens. A partner or customer login gets refused | P0 |

## 11. Security checks

| ID | Check | P |
|---|---|---|
| 11.1 | Customer A opens customer B's payment or receipt link | Refused | P0 |
| 11.2 | Change the amount in the browser's network request before paying | Server ignores it and charges the server's price | P0 |
| 11.3 | Send a fake webhook (wrong signature) with curl | Rejected, nothing changes | P0 |
| 11.4 | Server logs during a payment | No card data, no key secret, no OTP | P0 |

## 12. End-of-day books check (staging)

- [ ] Razorpay captured − refunded = what Ops Finance shows, for the day.
- [ ] Sum of customer wallet balances = Ops platform wallet total.
- [ ] Partner payable in Ops = sum of partners' available balances.
- [ ] No payment is stuck in "processing" for more than 30 minutes.

---

## 13. Production smoke test (live keys, tiny amounts)

Do this right after deploying, before announcing. Use your own phone and your own card or UPI.

- [ ] Webhook test from Razorpay live dashboard → server answers 200.
- [ ] Customer web: book with **UPI ₹1–₹10** → booked, receipt, Ops Finance CAPTURED, Razorpay
      captured.
- [ ] Customer mobile (Android **and** iOS): same, via a UPI app.
- [ ] Fail once (cancel in the UPI app), then pay → booked once.
- [ ] Wallet top-up ₹10 → balance up once.
- [ ] Book with wallet + UPI → split right on the receipt.
- [ ] Ops full refund of one test payment → Razorpay live shows the refund. The money reaches the
      account in a few days.
- [ ] Stays: buy the cheapest contact package and cancel/refund it from Ops.
- [ ] Partner: one small real withdrawal to your own bank → UTR shown, money arrives.
- [ ] Next morning: check Razorpay settlement report = Ops Finance for the day.
- [ ] Turn off or delete every test booking, plan and partner you created in production.

## Known gaps to decide on before launch

1. **No Ops screen for payment alerts** (refund after payout, late capture, capture without a slot,
   etc.). They are recorded but nobody sees them without database access.
2. **Stays plans, contact packages and featured listings can only be bought on web.** The mobile
   apps have no screens for them yet. The Mobile developer owns those screens.
3. **Referral monthly cap** can be miscounted if two referrals of one person qualify at the same
   second (rare).
