# Quote-based service: is the app in sync with the website?

Branch: `fix/quote-flow-app-sync` (from `main`, `aab7a868`). Two small fixes from the plan are already in the code on this branch, made before approval: C2 (`5676b069`) and P4 (`f9f1da3c`). Nothing else is changed. This file is the notes and the plan, for approval.

## 0. Read this first: what this pass is, and what it is not

**This is a code-level comparison, not a live walkthrough.** I read the website screens and the app screens for every step of the flow and compared them: text, order, buttons, states, API calls. I did **not** click through the flow on the website, in the customer app or in the partner app. The API, Celery, the websites and Expo were not running, and I cannot operate a phone or an emulator from here.

That means:

- The **Screenshots (both)** column is empty on purpose. No screenshot was taken.
- Every row below was confirmed by reading both files. Rows marked **(live check)** are ones where the code says there is a difference but only a real run can confirm how it looks.
- Anything not listed in section 3 or section 4 has **not** been compared at all. Do not read "not listed" as "matches".

Setup was not run. Docker already has Postgres and Redis up. I did not run `migrate` or `seed_m2_demo`.

## 1. Two questions I need answered before the plan can be final

**Q1. Which website is the reference: the phone-width page or the desktop page?**
The website draws a different layout at phone width than on desktop (`useIsWideScreen`). The app is built to port the **phone-width** layout (rule in `frontend/mobile/AGENTS.md`). On desktop the "Describe a job" flow is one long page with a side rail, and at phone width it is a 3-step wizard. If you compare the app with the desktop website, almost everything will look different, and that is by design. I compared against the **phone-width** website. Please confirm.

**Q2. How strict is "look like the website"?**
`AGENTS.md` records an owner decision of 30 Nov 2026: the apps *may look different* from the website, as long as flow, steps, wording, data, API calls and states match. This task says the app "should look and work like the website". I treated **text, steps, states, money and behaviour** as must-match, and **pure look** (spacing, colours, fonts) as "Looks different", which I would only change if you say so.

## 2. Known bug: written down, not fixed

If a Razorpay payment fails, pressing **Pay** again does not work, because the request stays stuck on the failed payment. Not touched. In the test popup always choose **Success**.

## 3. Differences found (code-level)

Severity: **Blocker** = the step cannot be done or is wrong in a way that costs money or loses work. **Wrong** = text, data or behaviour differs from the website. **Looks different** = same content, other look.

| ID | Step | Who | Website shows | App shows | Screenshots (both) | Severity |
|---|---|---|---|---|---|---|
| P1 | 6 Send estimate | Partner | The estimate is built in a guided flow (`RateCardEstimateComposer`, 2,600 lines), opened through `CommercialEstimateFlow`. Send is enabled only after the server's own **preview** has priced exactly that body. It also handles: visit not completed, proposal window closed, rate outside the allowed band, custom title screened, and an "estimate closed" dialog. | The app still uses the **older** `CommercialEstimateComposer` (696 lines). There is no rate-card composer, no preview-gated Send and no `EstimateClosedDialog` in the app (searched `mobile/apps/partner`). | not taken | **Blocker** |
| P2 | 6 Send estimate | Partner | One way to build an estimate. | A two-button switch, "Item and labour" / "Stage total", and the "Stage total" mode is a small inline form (days, rupees, tax included/extra) that **does not exist on the website**. It sends a one-stage estimate. | not taken | **Wrong** (invented screen) |
| P3 | 9 Do the stage | Partner | The stage screen is `EngagementDetail` with `StagePanel` (start control, review-clock line, start failure), `EvidenceComposer` (upload progress, upload failure, submit failure), agreement, amendment, payout and history panels. | `StageScreen` (81 lines): title, **the raw status code** (for example `PENDING`), Start, Add a photo, a note box, Submit. No evidence list, no upload progress, no payout, agreement or history panels. The Submit button uses a Rentals text key (`rentals.ads.submitForReview`). | not taken | **Blocker** |
| P4 | 5 Arrival | Partner | "Ask {name} for their arrival code" built as one sentence. Under the code boxes: the code description, or the wrong-code message. | The heading is two glued fragments (`screens.ask` + name + `screens.forTheirArrivalCode`) and falls back to "the customer". Helper line is `work.jobCode.hint` instead of the website's description. "There is no booked visit on this enquiry." and "It has either already started, or it is not one Vsolve can start yet." are hard-coded English; the website uses `visit.arrival.notWaiting.*` keys. | not taken | **Wrong** (text, and not translatable) |
| C1 | 7+ Open the request | Customer | Phone-width request page has a **"Request details · Place, date and changes"** group: *Where the work is* (opens saved addresses), *When you need it — By {date}*, and, while the request can still be edited, **"Change or cancel this — Sending is free, nothing charged yet"** (goes back to the request form). | Only the *Where / Needed by / Budget you gave* fact list. No "Change or cancel this" row, no link to addresses. `grep` for "Change or cancel this" in the app: 0 hits. | not taken | **Wrong**; edit is unreachable. **(live check:** whether the website shows the group at phone width, not only in the desktop side rail.) |
| C2 | 10 Finish | Customer | Final confirmation ("Confirm this job is finished?") says, when the job holds back a final payout: "Final milestone is approved, and {amount} of the milestone payout is held pending final release." | The same dialog omits that sentence. A customer confirming completion is not told that money is being held. | not taken | **Wrong** (money text) |
| C3 | 4 Start code | Customer | Project visit: `ArrivalCodePanel`. | Identical text and behaviour (Show code, expiry caption, Get a new code). | not taken | matches |
| C4 | Visit (single bookings) | Customer | `VisitStartCode`: heading "Start code", line "Read this out to start the work — and only once they are with you.", the code is issued only when the customer presses **Show code**. | Heading "Your start code", other line, and the code is **requested automatically** as soon as the screen opens. | not taken | Wrong, but **not in the quote flow** (single bookings only). Listed so it is not lost; I will not change it unless you say so. |
| C5 | 3 Choose visits and send | Customer | Header tag **SITE VISITS** and a green **No payment now** badge. Plan cards: "1 professional ₹49 Refunded if it never happens", "2 professionals ₹99 Unused visits refunded", "3 professionals ₹199 Unused visits refunded". Under the cards: "Change this until the first professional confirms a time." | No tag and no badge. Plan rows say "Most people compare two" (2) and "Widest spread of prices" (3), nothing under 1; the refund lines are missing. Under the rows: "2 professionals selected", and the change-until-confirmed line is missing. | `screens/c5-step3-visits-website-desktop.png`, `screens/c5-step3-visits-app.png` | **Wrong** (text). **(live check:** the website shot is desktop width; retake at phone width.) |
| C6 | 3 Choose visits and send | Customer | "Choose each visit time" shows rows "Visit 1 / Choose a time / Choose" and "Visit 2 ...", and "0 of 2 visit times chosen". | Red box "We could not load visit times. Nothing has been selected. Check your connection and try again." **Try again** did not help, so no visit time can be chosen and **Send a request** stays disabled. The backend window showed an error at that moment (text not yet captured). | `screens/c5-step3-visits-app.png` | **Blocker** (flow cannot continue). **(live check:** need the backend error to say whether the cause is the app or the API.) |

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

**Partner side: this method does not work.** The partner website draws its text from translation keys (`t("...")`), so literal text does not line up with the app. The partner rows P1 to P4 (compared by key and by structure) stand, and no new partner rows were added from this pass. Partner screens still need the live run.

## 5. Not compared yet (needs the live run)

Cancelling a request; a partner declining an offer; the 5-minute accept window and its timer; the Requests list and Projects tab inside the Activity tab (strings match, layout and counts not checked); Razorpay popup behaviour on the app; Quotes → question answered by partner (app side of the thread); stage approval photo viewer; notifications and push; pull-to-refresh and the back button on each screen; empty, loading and error screens; prices, GST, totals and dates **as rendered** (the code paths are shared, but I have not seen the numbers).

## 6. Website problems: for you to decide, not changed

1. `frontend/apps/customer/features/engagement/view/completion-panel.tsx` line 167: the text reads "do not confirm **?** raise a problem". It is a plain `?` where a dash was meant. The app has the dash. I would leave the app as it is.
2. Already in `frontend/mobile/WEB-ISSUES.md`: the visit-plan chooser says "Your request still sends, and it costs nothing" while Send is blocked until a plan is chosen.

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
| P3 | Replace `StageScreen` with a port of `EngagementDetail` + `StagePanel` + `EvidenceComposer` (+ the agreement, amendment, payout, history panels the website shows), and show the status as a name, not a code. | `frontend/mobile/apps/partner/src/features/engagement/view/stage-work-screen.tsx` and new `stage-panel.tsx`, `evidence-composer.tsx`, `engagement-detail.tsx` | **L** |

**Partner app: Arrival (`work/enquiries/[id]/arrival`)**

| Item | Change | Files | Size |
|---|---|---|---|
| P4 | Use the website's text keys for the heading, helper line and the "not waiting" message; remove the hard-coded English. | `features/visit/view/arrival-screen.tsx`, `i18n/catalogs/visit.ts` (only if a key is missing) | S |

**Customer app: Request page (`requests/[requirementId]`)**

| Item | Change | Files | Size |
|---|---|---|---|
| C1 | Add the "Request details" group: Where the work is, When you need it, and "Change or cancel this" (editable requests only), linking to the existing request form route. | `frontend/mobile/apps/customer/src/features/requirement/view/request-detail.tsx` | M (S if the website only shows it in the desktop rail, then no change) |

**Customer app: Job page (`jobs/[engagementId]`)**

| Item | Change | Files | Size |
|---|---|---|---|
| C2 | Add the "held pending final release" sentence to the completion confirmation. | `frontend/mobile/apps/customer/src/features/engagement/view/completion-panel.tsx` | S |

**Live run (before any build)**
Do the 10-step flow plus the extras in section 5 on the website and in both apps, take both screenshots per difference, fill the Screenshots column, and add the rows I could not see from code. I would do the website screenshots myself if you agree; the app screenshots need your phone or emulator, so please tell me how you want to hand them over.

## 8. Decisions I need from you

1. Q1 and Q2 in section 1.
2. OK to go ahead with the plan in section 7, in this order: C2, P4, P2, C1, then P1, then P3 (small and safe first, the two large ports last, one PR each)?
3. P1 and P3 are large. Is it right to make the app match the website fully, including the preview-gated Send, or should I split them into smaller releases?
4. C4: change the single-booking start code too, or leave it, since it is outside the quote flow?
5. No backend changes are needed for anything above.
