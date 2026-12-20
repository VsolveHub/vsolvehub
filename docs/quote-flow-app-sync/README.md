# Quote-based service: is the app in sync with the website?

Branch: `fix/quote-flow-app-sync` (from `main`, `aab7a868`). Two small fixes from the plan are already in the code on this branch, made before approval: C2 (`5676b069`) and P4 (`f9f1da3c`). Nothing else is changed. This file is the notes and the plan, for approval.

## 0. How this was checked

**Code comparison, then a live run on 20 December.** I ran the whole flow (Interior fit-out, PIN 500032) twice on the local server, from sending the request to "project completed": once on the website (customer and partner) and once in the two Expo apps. Both projects finished.

What to know about the live run:

- The apps were run **in a browser at phone size (390 px wide), not on a real phone**. Camera, push notifications, the phone's back button and the phone version of Razorpay were not tested.
- It was driven by a script on the local test database, with Razorpay in test mode and **Success** chosen each time.
- One professional was chosen in each run. The website estimate had 2 stages, the app estimate 1.
- Test data I had to add: two test customers with an address, and a tax start date for demo partner 1 (7030000001). Without that date the server refuses every estimate from the seeded demo partners with "The Partner tax profile has not been verified."
- Rows marked "code only" were not seen in the live run.

## 1. Two questions I need answered before the plan can be final

**Q1. Which website is the reference: the phone-width page or the desktop page?**
The website draws a different layout at phone width than on desktop (`useIsWideScreen`). The app is built to port the **phone-width** layout (rule in `frontend/mobile/AGENTS.md`). On desktop the "Describe a job" flow is one long page with a side rail, and at phone width it is a 3-step wizard. If you compare the app with the desktop website, almost everything will look different, and that is by design. I compared against the **phone-width** website. Please confirm.

**Q2. How strict is "look like the website"?**
`AGENTS.md` records an owner decision of 30 Nov 2026: the apps *may look different* from the website, as long as flow, steps, wording, data, API calls and states match. This task says the app "should look and work like the website". I treated **text, steps, states, money and behaviour** as must-match, and **pure look** (spacing, colours, fonts) as "Looks different", which I would only change if you say so.

## 2. Known bug: written down, not fixed

If a Razorpay payment fails, pressing **Pay** again does not work, because the request stays stuck on the failed payment. Not touched. In the test popup always choose **Success**.

## 3. Differences found

Severity: **Blocker** = the step cannot be done or is wrong in a way that costs money or loses work. **Wrong** = text, data or behaviour differs from the website. **Looks different** = same content, other look.

| ID | Step | Who | Website shows | App shows | Screenshots (both) | Severity |
|---|---|---|---|---|---|---|
| P1 | 6 Send estimate | Partner | The estimate is built in a guided flow (`RateCardEstimateComposer`, 2,600 lines), opened through `CommercialEstimateFlow`. Send is enabled only after the server's own **preview** has priced exactly that body. It also handles: visit not completed, proposal window closed, rate outside the allowed band, custom title screened, and an "estimate closed" dialog. | The app still uses the **older** `CommercialEstimateComposer` (696 lines). There is no rate-card composer, no preview-gated Send and no `EstimateClosedDialog` in the app (searched `mobile/apps/partner`). | `screens/p1-step6-estimate-website-1.png`, `screens/p1-step6-estimate-website-4.png`, `screens/p1-step6-estimate-app.png` | **Wrong**, large. Seen live. An estimate can still be sent from the app, so this is not a blocker as first written. |
| P2 | 6 Send estimate | Partner | One way to build an estimate. | A two-button switch, "Item and labour" / "Stage total", and the "Stage total" mode is a small inline form (days, rupees, tax included/extra) that **does not exist on the website**. It sends a one-stage estimate. | `screens/p2-step6-stage-total-app.png` | **Wrong** (invented screen) |
| P3 | 8 Do the stage | Partner | "Stage workspace": stage name, status in words, amount, what to do next, agreement and payment, **Change the agreed work**, job history, booking support. The project is closed with "End project" and the customer's code. There is **no** photo or "Submit for review" step for a project. | Title, the raw status code (`IN_PROGRESS`, `AWAITING_REVIEW`, `RELEASED`), "Add a photo", a note box, "Submit for review", "End project". No amount, agreement, history, support or change request. The photo and submit buttons stay even after the project is completed. | `screens/p3-step8-stage-website.png`, `screens/p3-step8-stage-app.png` | **Blocker** for a partner who needs to change the agreed work. The rest is Wrong. Seen live. |
| P4 | 5 Arrival | Partner | "Ask {name} for their arrival code" built as one sentence. Under the code boxes: the code description, or the wrong-code message. | The heading is two glued fragments (`screens.ask` + name + `screens.forTheirArrivalCode`) and falls back to "the customer". Helper line is `work.jobCode.hint` instead of the website's description. "There is no booked visit on this enquiry." and "It has either already started, or it is not one Vsolve can start yet." are hard-coded English; the website uses `visit.arrival.notWaiting.*` keys. | not taken | **Wrong** (text, and not translatable) |
| P5 | 2 Offer | Partner | Second button "Pass on this one". The sheet is titled "Why pass?" and has a "Keep it open" button. Tapping the area opens "Location details" with a note on when the exact address is shown. | Second button "Pass". The sheet is titled "Pass on this visit", with an extra line "Tell us why so the next offer fits better.", and has no "Keep it open". The area opens one line: "Near {area}. The street is shared after payment." | `screens/p5-step4-offer-website.png`, `screens/p5-step4-offer-app.png` | **Wrong** (text). The countdown ring is missing too: Looks different. |
| P6 | 5 Visit page | Partner | `/work/enquiries/[id]/visit` shows the address, the visit card and the action bar. Finishing a visit and reporting a no-show both ask for confirmation first. | A bare page with a title and buttons. **"Finish the visit" and "Customer was not there" act at once, with no confirmation.** No address. Wrong-account and no-visit messages differ. | code only | **Wrong**, with a risk of a mistaken tap. I found no link to this page in either version, so it may only open from a direct link. |
| P7 | 5 Visit card | Partner | The Visit / On site / Estimate steps are hidden when the visit was cancelled or somebody did not show up. | The steps still show, with "Visit" highlighted, as if the visit were going ahead. | code only | **Wrong** |
| P8 | 5 Before the visit | Partner | "Add to my calendar" button for a scheduled visit. | No button, only the date as text. | code only | **Wrong** (missing action) |
| P9 | 2, 5, 6, 9 | Partner | All text comes from the translation files, so Telugu and Hindi partners see their own language. | Many texts are fixed English, for example "Take this visit", "Too far", "On site since", "Write the estimate", "Withdraw this estimate", and the raw stage status. Matching translation keys mostly exist already. | code only | **Wrong** for Telugu and Hindi partners |
| C1 | 7+ Open the request | Customer | Phone-width request page has a **"Request details · Place, date and changes"** group: *Where the work is* (opens saved addresses), *When you need it — By {date}*, and, while the request can still be edited, **"Change or cancel this — Sending is free, nothing charged yet"** (goes back to the request form). | Only the *Where / Needed by / Budget you gave* fact list. No "Change or cancel this" row, no link to addresses. `grep` for "Change or cancel this" in the app: 0 hits. | seen live | **Not a difference for a sent request.** In the live run the phone-width website did not show this group either, before or after the estimate arrived. Both show the same "Request details: Address, timing and budget" block. |
| C2 | 10 Finish | Customer | Final confirmation ("Confirm this job is finished?") says, when the job holds back a final payout: "Final milestone is approved, and {amount} of the milestone payout is held pending final release." | The same dialog omits that sentence. A customer confirming completion is not told that money is being held. | code only | **Wrong** (money text). Already fixed. This dialog did not appear in the live run, where the project was closed with the code. |
| C3 | 4 Start code | Customer | Project visit: `ArrivalCodePanel`. | Identical text and behaviour (Show code, expiry caption, Get a new code). | not taken | matches |
| C4 | Visit (single bookings) | Customer | `VisitStartCode`: heading "Start code", line "Read this out to start the work — and only once they are with you.", the code is issued only when the customer presses **Show code**. | Heading "Your start code", other line, and the code is **requested automatically** as soon as the screen opens. | not taken | Wrong, but **not in the quote flow** (single bookings only). Listed so it is not lost; I will not change it unless you say so. |
| C5 | 3 Choose visits and send | Customer | Phone width: "Most people compare two", "Widest spread of prices", "2 professionals selected". | The same text. | `screens/c5-step3-visits-website-desktop.png`, `screens/c5-step3-visits-app.png` | **Not a difference.** The first note compared the app with the **desktop** website, which uses another component (SITE VISITS tag, "No payment now", refund lines). The phone-width website uses the same text as the app. It becomes a real difference only if Q1 is answered "desktop". |
| C6 | 2 and 3 | Customer | With an uncovered PIN (500033), step 2 says "We do not cover this address yet" but Continue still works. Step 3 then says "We could not load visit times... Check your connection". | Exactly the same. | `screens/w3-step2-uncovered-website.png`, `screens/w3-step2-uncovered-app.png` | **Not an app difference.** Seen live on both. It is a website problem, see section 6, item 3. |
| C7 | 3 After sending | Customer | Goes straight to the request page ("Finding the best professionals for this job"). | Stops on "Your request is with us": "nothing is charged until professionals have sent you quotes" and "quotes for you in about 144 hours". The customer must tap "Follow this request". The money sentence is wrong, because the visit fee is paid before any quote. | `screens/c7-step3-sent-website.png`, `screens/c7-step3-sent-app.png` | **Wrong** (extra page, wrong money text) |

## 4. Checked, and the app matches the phone-width website

- Create a request (all 3 steps): headings, "Continue →", **"Send a request"**, "Free to send. {price} only when a pro confirms a time.", the error notices ("already sending", "date has passed", "we do not cover this"), plan chooser, visit-slot chooser. The app screens are ports of `project-request/view/*`.
- Quotes list, compare, estimate detail, questions, confirm choice: strings match apart from apostrophe encoding and the app's extra retry and error wording.
- Project job page: stage map, "What happens next", "How stage payments protect you", Fund / Pay actions, "Everything that has happened".
- Partner Offers list and Accept/Decline, Partner arrival code boxes, customer visit tracker: strings match; the app adds error and retry wording the website does not have (listed under "to ask" if you want those removed).
- Receipt: the app has Download PDF and Share.

## 4b. Second code pass (20 Dec): more screens compared, almost all match

Method: for each website file I pulled every user-facing sentence and checked that it appears in the app file (wrapping and punctuation ignored). Both directions. Then I opened each hit to see if it is real or only a phone-width, desktop-only or screen-reader-only string. Still code only, nothing was run for this pass.

**Matches (no difference found):**

- Cancel a request (`cancel-section`), request status copy (`request-state`), "Request sent" (`requirement-sent`).
- Quotes list, comparison, reject-a-quote dialog, price-ask sheet, estimate detail, confirm choice, question thread and question inbox. The app only adds retry and not-found wording, and "Send message" / "No questions asked yet" in the thread.
- Customer stage review (`stage-review`): the same approve, problem and "files cannot be opened here yet" text on both sides. The "files cannot be opened" limit is on the website too, so it is not an app gap.
- Project handover, delay-claim and vendor-transfer panels: same text (differences were only line-wrapping).
- Request timeline: the app has "Show N earlier updates", same as the website.

**Seen in the scan and ruled out (not a difference at phone width):**

- "Nobody sees your phone number or your door number...": desktop side rail only (`hidden lg:`).
- "Pay one stage at a time", "Tax, changes and refunds": hidden below `sm` on the website.
- "Where this has got to", the price-ask radio group label: screen-reader only.
- Shopping list PDF viewer ("Close and try again"): the website shows an in-page viewer; the app shares the PDF through the phone's share sheet instead. A platform choice, same file.
- "Your visit plan": the desktop rail label.

**Confirmed:** C1 is real at phone width. The "Place, date and changes" group sits in a block marked `lg:hidden`, so it is shown on a phone-width website, and the app has none of its text (searched the whole app: "Change or cancel this", "Place, date and changes" and "Back to requests" have 0 hits).

**Outside the quote flow (crew bookings, lead-only), listed so they are not lost:**

- Lead-only job page: the website's "You pay the professional directly / Not a Vsolve booking" banner (`ModePanel`) is not in the app's job page. The app shows a shorter version only on the stage review.
- Crew booking receipt and crew day cards use different labels on the website ("Original booking total", "Base crew charges", "Approved changes") and in the app ("Total booking price", "V Solve Hub booking fee").

**Partner side, compared through the translation keys (20 Dec).** I turned the website's keys into their English text and compared that with the app, then read both files for the main screens.

- New differences: P5 to P9 in section 3.
- Confirmed: P1 and P3 are large gaps. 82 of the 148 texts in the website's estimate composer, and most of the texts in its stage, evidence, agreement, change-request and payout panels, are nowhere in the app.
- Matches: the order of blocks on the enquiry page, the held-visit card, the customer card, the project job page (total, stage list, cancellation card, rating), and the estimate status card (same facts, totals, revision and discount actions; its fixed English is in P9).
- Not a gap: the website's older estimate screens (item-wise, labour-wise, charges, installments, tap estimate) are not what its estimate page opens, so the app does not need them.
- Crew job pages also differ, but they are outside the quote flow.

## 5. Still not checked

On a real phone: Razorpay, camera, push notifications and the back button. In the flow itself: cancelling a request, a partner passing on an offer, an offer running out of time, cancelled and no-show visits, questions between customer and partner, asking for a change to an estimate, changes to agreed work, more than one professional, and Telugu and Hindi.

## 6. Website problems: for you to decide, not changed

1. `frontend/apps/customer/features/engagement/view/completion-panel.tsx` line 167: the text reads "do not confirm **?** raise a problem". It is a plain `?` where a dash was meant. The app has the dash. I would leave the app as it is.
2. Already in `frontend/mobile/WEB-ISSUES.md`: the visit-plan chooser says "Your request still sends, and it costs nothing" while Send is blocked until a plan is chosen.
3. **Uncovered address is not stopped (website and app).** Step 2 shows "We do not cover this address yet", but Continue still works. Step 3 then blames the connection, and retrying never helps. Suggestion: block Continue on step 2, in both.
4. **Most serious: paying for a stage is blocked on the website.** After "Pay ₹5,118" in "Fund this stage?", that box stays on top of the Razorpay window, and its Cancel button is disabled. The customer cannot reach the payment. In the run only the Esc key got past it, which a phone does not have. The app hides its box while Razorpay is open and works. Cause: `frontend/apps/customer/features/engagement/view/engagement-screen.tsx`, `FundStageDialog` is always `open`; the app uses `open={!isHandingOff}`. Screenshot: `screens/w4-step7-fund-blocked-website.png`.
5. The partner's job history shows "511800 paise" instead of ₹5,118. The text comes from the server.
6. The partner's stage page says "Attach what you did, then send it for review", but a project has no such control.
7. The partner's enquiry page says "This page updates automatically" while it waits for the customer's payment, but neither the website nor the app refreshes it there.

## 7. Plan (nothing is built until you say OK)

Grouped by screen. Size: S = under a day, M = 1–3 days, L = a week or more.

**Partner app: Estimate (`work/enquiries/[id]/estimate`)**

| Item | Change | Files | Size |
|---|---|---|---|
| P1 | Port `RateCardEstimateComposer` and `CommercialEstimateFlow` (preview-gated Send, the five refusal cases, `EstimateClosedDialog`) and mount it instead of the old composer. Reuse `proposal-ratecard` text keys that already exist in the app catalogue. | new `frontend/mobile/apps/partner/src/features/proposal/view/rate-card-estimate-composer.tsx`, `commercial-estimate-flow.tsx`; edit `estimate-screen.tsx`; check `model/` and `queries.ts` already have the preview and error helpers | **L** |
| P2 | Remove the "Stage total" switch and its form so the app has one way to estimate, like the website. | `estimate-screen.tsx` | S |

**Partner app: Job stage (`work/jobs/[id]/stages/[stageId]`)**

| Item | Change | Files | Size |
|---|---|---|---|
| P3 | Replace `StageScreen` with a port of the website's project stage page: status in words, amount, next action, agreement, change request, payout, history, support. Remove the photo, note and "Submit for review" controls, which the website has only for crew jobs. | `frontend/mobile/apps/partner/src/features/engagement/view/stage-work-screen.tsx` and new `stage-panel.tsx`, `engagement-detail.tsx` | **L** |

**Partner app: Offer and visit (`work/enquiries/[id]`, `.../visit`)**

| Item | Change | Files | Size |
|---|---|---|---|
| P5 | Use the website's text for the Pass button, its sheet and "Location details"; add "Keep it open". | `frontend/mobile/apps/partner/src/features/enquiry/view/fixed-time-offer.tsx` | S |
| P6 | Build the page from the visit card and action bar the app already has, which brings the confirmations. | `frontend/mobile/apps/partner/src/features/visit/view/visit-screen.tsx` | S |
| P7 | Hide the steps for cancelled and no-show visits. | `frontend/mobile/apps/partner/src/features/enquiry/view/visit-now-card.tsx` | S |
| P8 | Add "Add to my calendar". First check whether it needs a new phone package. | `frontend/mobile/apps/partner/src/features/enquiry/view/visit-action-bar.tsx` | S to M |
| P9 | Replace fixed English with the existing translation keys. The estimate and stage screens get this from P1 and P3. | `features/enquiry/view/*`, `features/visit/*`, `features/proposal/view/proposal-status.tsx` | M |

**Partner app: Arrival (`work/enquiries/[id]/arrival`)**

| Item | Change | Files | Size |
|---|---|---|---|
| P4 | Use the website's text keys for the heading, helper line and the "not waiting" message; remove the hard-coded English. | `features/visit/view/arrival-screen.tsx`, `i18n/catalogs/visit.ts` (only if a key is missing) | S |

**Customer app: Request page (`requests/[requirementId]`)**

| Item | Change | Files | Size |
|---|---|---|---|
| C1 | None. The live run showed no difference. | none | none |

**Customer app: Job page (`jobs/[engagementId]`)**

| Item | Change | Files | Size |
|---|---|---|---|
| C2 | Add the "held pending final release" sentence to the completion confirmation. | `frontend/mobile/apps/customer/src/features/engagement/view/completion-panel.tsx` | S |

**Customer app: Choose visits and send (`requests/new/...`)**

| Item | Change | Files | Size |
|---|---|---|---|
| C5 | None. The app already matches the phone-width website. | none | none |
| C6 | None for this task. If you approve section 6, item 3: block Continue on step 2 for an uncovered address, on the website and in the app. | app: `features/requirement/view/new-request-screen.tsx`; website: `features/requirement/view/requirement-flow.tsx` | S |
| C7 | After sending, open the request page directly, like the website. | `frontend/mobile/apps/customer/src/features/requirement/view/new-request-screen.tsx` | S |

**Website fix, only if you approve it:** section 6, item 4. One line in `engagement-screen.tsx`, size S.

## 8. Decisions I need from you

1. Section 6, item 4: may I fix the blocked stage payment on the website? It stops customers from paying, so I would do it first.
2. Section 6, item 3: should we stop uncovered addresses on step 2, on the website and in the app?
3. Q1 and Q2 in section 1.
4. OK to go ahead with the plan in section 7, in this order: C2 and P4 (already done), C7, P7, P6, P5, P2, P8, P9, then P1, then P3 (small and safe first, the two large ports last, one PR each)?
5. P1 and P3 are large. Is it right to make the app match the website fully, including the preview-gated Send, or should I split them into smaller releases?
6. C4: change the single-booking start code too, or leave it, since it is outside the quote flow?
7. No backend changes are needed for anything above.
