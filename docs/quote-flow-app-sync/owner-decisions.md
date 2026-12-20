# Quote flow app sync: owner decisions (21 December 2026)

Answers to your audit in `README.md`, plus new work. Build in the order in section 6.

**The main rule.** The app does **not** have to look exactly like the website. Build it the way the best phone apps do it (Urban Company, Uber, Rapido). These must be the same as the website: the steps, the rules, the money, the data, and what each message means. Use plain words every partner understands, in English, Telugu and Hindi.

## What you must finish

All of this is approved. Finish every item, in the order in section 6:

- [ ] **Your plan items:** P1, P2, P3, P5, P6, P7, P8, P9 (P4 is already done), and C7.
- [ ] **Website fixes:** the blocked stage payment, and stopping uncovered addresses at step 2 (do it together with C6).
- [ ] **Enquiries and site visits as job offers** (section 1).
- [ ] **The offer screen** (section 2).
- [ ] **Home:** no offer cards, button labels that name the real next step, old items leaving "Needs you" (section 3).
- [ ] **Customer cancels after paying** (section 4).
- [ ] **Your audit fixes** (section 7).

## 1. Enquiries and site visits come as job offers

Today a site visit or enquiry reaches the partner app as a card. It does not ring, and it does not open full screen. Technician and Rides offers do. Your audit did not list this.

**What I want:** enquiries and site visits come to the partner **as job offers, exactly the way Technician and Rides job offers come today.**

- The phone rings, and the offer opens full screen, also when the phone is locked.
- The partner takes it or passes in one tap, from the offer itself.
- Same sound and same ring time as the Technician job offer. It stops when the offer is taken, passed or expires.
- Both kinds: a visit at the time the customer picked (`m2.fixed_visit_offer.received`) and a quote invitation (`m2.invitation.received`).
- Do not change how Technician and Rides offers work. Enquiries follow them.

**Where full screen works:**

| Where | What the partner gets |
|---|---|
| Android app | Rings like a call and opens full screen, also on a locked phone. This already works for Technician offers (partner app 1.3.0 and later). On Android 14 and newer the partner must allow full-screen alerts once. The app's "Set up job alerts" already checks this and opens the right setting. |
| iPhone | Apple does not allow full screen. A loud notification only. |
| Website | Browsers cannot open full screen. Show the same job-offer pop-up the website uses for Technician offers, with looping sound while the tab is open, and a browser notification when the tab is in the background. The browser plays sound only after the partner has clicked on the page once. |
| Expo Go | Cannot show the full-screen alert. Test on a real Android phone with a test build. |

**You have my OK for:**

| Part | What to change |
|---|---|
| Backend | Send enquiry offers on the same loud "Job offers" channel as Technician offers (`_OFFER_PURPOSES` in `backend/apps/mobile/onesignal_delivery.py`). The push carries what the full-screen offer shows: service, area, time, amount, deadline. |
| Native | `JobAlert.kt` in `frontend/mobile/apps/partner/modules/vsolve-job-alerts` only accepts `partner.offer_created`. Add enquiry offers. Accept and Not for me must call the enquiry take and pass commands. |
| App | The in-app ringing offer for enquiries, over any screen, including Home. Reuse `VisitOfferSheet`, `OfferAlertSheet` and `useOfferRingtone`. |
| Website | Enquiry offers use the Technician job-offer pop-up (`frontend/apps/partner/features/notifications/view/live-booking-alert.tsx`). |
| Build | You may make a partner app test build. |

Merge the latest `main` into this branch before you start. The branch is about 20 commits behind.

## 2. The offer screen

Today the offer is a long page you have to scroll. "Shell and core completion" runs off the right edge of the screen, and the title hides under the header when you scroll.

- Everything needed to decide fits on **one screen without scrolling**, in this order: countdown ring, "You earn ₹X", service, area, date and time, what the customer needs, a big **Take this visit**, then **Pass**.
- Text always wraps onto the next line. It never runs off the screen and is never cut short.
- Test on a small phone (360 px wide) and with the phone's font size set to large.
- **Take** opens the enquiry. **Pass** asks for a short reason (optional), then the offer is gone. **Expired**: the offer is gone. **Someone else took it**: "Another professional took this visit", then close.
- Use the same layout and pattern as the Technician offer screen, so partners learn it once.

## 3. Home

Today, "Needs you" on Home shows enquiry offers as cards ("Waiting for your answer", "Review & book visit"). The buttons do not match the state, and old items never leave.

- **No offer cards.** An enquiry or site-visit offer never shows as a card on Home. It comes only as the ringing offer in section 1, also when the partner is already on Home. Missed or expired offers go to a read-only "Missed offers" list under Work.
- **Home shows only the partner's own work**, each item with one clear next step.
- **The button names the real next step.** Today "Visit booked" shows **Book visit**, and "Needs a price" also shows **Book visit**. Make one mapping from state to button label, used on Home, Work and the website. Examples: Visit booked → **Open visit**. Visit done or Needs a price → **Write the estimate**. Estimate sent → **View estimate**.
- **Old items leave "Needs you".** Items from 3 Sept and 23 Sept still show today. When an enquiry passes its close date, or its visit time passes with nothing done, it moves to history. If the server still says such an item is open, close it on the server. Do not only hide it in the app.

## 4. Customer cancels after paying

Today: once a visit is confirmed, a customer's cancellation waits for the partner to confirm or dispute it (`backend/apps/requirements/cancellations.py`). The Confirm / Dispute card exists only on the job page (`cancellation-request-card.tsx`), not on the enquiry page, in the app and on the website. So the partner never sees it and keeps seeing "Write the estimate" with the timer running. The customer sees "your request stays open until it is confirmed". If nobody answers, it goes to Operations.

**What I want:** a customer's cancel takes effect **at once, by fixed rules**, like Urban Company and Uber. Use the existing refund rules for the money. Do not make new ones.

| Stage | When the customer cancels |
|---|---|
| Before the visit | Cancel at once. Refund by the existing visit-fee rules. The partner gets a push, and the visit is removed. |
| Visit done, no estimate accepted | Cancel at once. The used visit is not refunded. The partner keeps the earned visit fee. Push to the partner: "Customer cancelled. Your ₹X visit fee is safe." The estimate timer and "Write the estimate" go away. |
| Project started (stages funded, materials bought) | Keep today's Confirm / Dispute, because money is held. It already works on the job page. |

- The customer sees the result in plain words, for example: "Cancelled. ₹49 visit fee not refunded because the visit was done." No "contact support".
- The same on the partner website.
- Write the backend tests for each row.

## 5. Answers to your section 8

| # | Your question | Answer |
|---|---|---|
| 1 | Fix the blocked stage payment on the website (section 6, item 4)? | **Yes, first.** Customers cannot pay. |
| 2 | Stop uncovered addresses at step 2 (section 6, item 3)? | **Yes**, on the website and in the app. |
| 3 | Q1: phone-width or desktop website as the reference? | **Phone width**, for steps, rules, money, data and meaning. |
| 4 | Q2: how strict is "look like the website"? | **Not exact.** Same steps, rules, money, data and meaning. The look follows phone-app best practice (see the main rule at the top). Your "Looks different" rows only need work where they make the app harder to use. |
| 5 | Build order? | See section 6. |
| 6 | P1 and P3: full match or smaller releases? | Bring **all of the website's functions** (for P1 the price check before Send and the refusal cases; for P3 the amount, agreement, change request, payout and history). The screen design can follow phone-app best practice. One PR each. |
| 7 | C4 (single-booking start code)? | **Leave it** for now. |

## 6. Build order

1. Website: blocked stage payment.
2. Enquiries and site visits as job offers, the offer screen, and no offer cards on Home (sections 1, 2 and the first two points of 3).
3. Customer cancels after paying (section 4).
4. Home button labels and old items (the last two points of section 3).
5. C7, P7, P6, P5, P2, P8, P9.
6. P1.
7. P3.

Do the uncovered-address fix (section 5, row 2) together with C6.

## 7. Fix in your audit

Add to your findings:

- The missing chat icon in the enquiry page header (it is in your own website screenshot).
- The offer screen text running off the screen.
- The Home button labels and old items.
- The customer's cancellation not shown to the partner.
- C1 says "not a difference" in section 3 and "real" in section 4b. Check it again and keep one answer.

## 8. Rules

- One PR per item. Do not push to `main`.
- No OTA update and no Play Store release. Tell me when a build is ready, and I decide.
- Write the tests and give me the exact commands. I run them.
