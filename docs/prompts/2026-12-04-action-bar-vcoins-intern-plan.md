# Intern plan: next-step bar, booking page redesign, "Paid" and "Coins" moments, V Coins

- **Date:** 4 December 2026
- **Base:** `main` at `03ad7fa6` (contract **1.124.0**)
- **Your branch:** `feature/action-bar-vcoins`. All the work goes on this one branch.
- **Contract version you take:** **1.125.0**
- **Platforms:** customer website (`frontend/apps/customer`) and customer app (`frontend/mobile/apps/customer`), plus small backend pieces

This document is your full brief. Section 9 lists the facts we checked in the code, so you don't
have to rediscover them.

---

## 0. How you work on this task

**One branch.** Create `feature/action-bar-vcoins` from `main` and do everything there. Open one
pull request into `main` when you are done. You can open it as a draft early so the owner can look
along the way. If `main` moves, merge `main` into your branch. Never push to `main`.

**You may run tests.** The owner allows you, and any AI agent you use, to run tests on this branch:
focused test files while you work, and the full customer suites before the pull request. For this
branch, this overrides the "owner runs the tests" rule in `AGENTS.md`. Report real results only.

**You own this work end to end:** website, app, the backend pieces, the contract bump and the
tests. You may also add features or screens that make this experience better. Section 7 has ideas
and the few rules for extras.

**Read before your first edit** (and point your AI agent at them too):

- root `AGENTS.md`: architecture, quality rules, git rules
- `frontend/mobile/AGENTS.md` and `frontend/mobile/README.md`: app rules

**Rules that matter most here:**

1. **The server decides.** Statuses, money, deadlines, names and coin amounts come from the API.
   Never type a price, a time limit or a status the server didn't send. No fake or placeholder
   data, ever. If a value is missing, leave the line out.
2. **Same words on the website and the app.** The website is the spec. The app shows the same
   text in the same order.
3. **App rules:**
   - theme colours only (no `#hex`)
   - text is never cut off: it wraps (no `numberOfLines` on these screens)
   - tap targets at least 44dp, main buttons 56dp (`Button size="xl"`)
   - no function `style` on `Pressable`
   - API data typed only with the generated `Schemas[...]`
   - `scripts/ui-guard.mjs` runs with lint and must pass
4. **No new packages** without asking the owner. This includes anything not in the stack table
   in `frontend/mobile/AGENTS.md` §2.
5. **Stage files by name** (`git add <path>`). Never `git add -A` or `git add .`.

**Don't touch:**

- The code that spends or refunds coins: `backend/apps/commerce/services/loyalty_funding.py`, and
  `reserve_coins` / `capture_coins` / `release_coins` in `backend/apps/loyalty/services/coins.py`.
- The generated files, by hand: `contracts/openapi/v1.yaml` and
  `frontend/packages/api-client/src/generated/schema.d.ts`. Regenerate them with the commands
  in M6.
- `backend/apps/notifications/channel_plan.py` and its test (someone else has work in progress
  there).
- The partner app and partner website.

---

## 1. Why we are doing this

When a professional marks a job done, the customer gets the "Check the work and confirm"
notification. It opens the **booking page**. In the app, that page:

- still says **"You're booked for Fri, 4 Dec … will arrive between 2:05 and 3:05"**;
- has **no button** to confirm. The confirm card is only on the visit page, behind "Track this
  visit", at the bottom after the schedule and service.

So customers don't know they have to do anything.

What we found in the code:

| # | Problem | Where | Web | App |
|---|---|---|:-:|:-:|
| 1 | The booking page has no confirm button (the website got one in 1.96.0; the app never did) | app `features/bookings/view/group-detail.tsx` | ok | broken |
| 2 | After the work is reported done, the top card still says "You're booked". `bookingPhase` treats `COMPLETION_SUBMITTED` as booked, and the server keeps the unit at `BOOKED` | `features/bookings/model/booking-phase.ts`, `backend/apps/fulfilment/services.py:90` | broken | broken |
| 3 | A 4-step tracker (Requested → Professional found → Paid → Done) takes a whole card and never moves during the visit | `booking-hero.tsx` `ProgressTracker` | broken | broken |
| 4 | A one-visit booking shows no status on the service card | `group-detail.tsx` / `paid-visit-cards.tsx` | broken | broken |
| 5 | The confirm card sits at the bottom of the visit page | `features/visit/view/visit-panel.tsx` | broken | broken |
| 6 | The website hard-codes "24 hours"; the app says nothing about auto-confirm. The server sends the real deadline: `completion.responds_by` | `completion-decision.tsx`, app `visit-panel.tsx` | broken | broken |
| 7 | It doesn't show what was done, though the server sends it: `completion.outcomes` | same | broken | broken |
| 8 | "Report a problem" is an empty text box with no choices | same | broken | broken |
| 9 | Wording: "Real Partner Details Unlocked"; "Access Point Installation +76 more" (the first of 77 skills, unrelated to the booking) | `paid-visit-cards.tsx`, `visit-panel.tsx`, `ProfessionalCard` | broken | broken |
| 10 | The bookings list only flags "pay" and "replan" | web `group-list.tsx`, app `features/activity/view/activity-screen.tsx` | broken | broken |
| 11 | The app's booking page has no rating form (the website has one) | app `group-detail.tsx` | ok | broken |
| 12 | After paying, nothing celebrates: the page just changes | booking page | missing | missing |
| 13 | Customers never see the V Coins they earn on a booking | booking page / visit page | missing | missing |

---

## 2. What you are building

1. **Next-step bar.** One highlighted line at the top of the booking page whenever the customer
   has to do something. Tapping it goes to the exact place.
2. **Status chip on the service card.** Service name on the left, status on the right. **No
   trackers, steppers or timelines anywhere** on the customer booking page or visit page. The
   chip and the top card say where things are.
3. **Fixed top card.** It says "Work finished" when the work is done, and "We're looking into
   it" when the customer reported a problem.
4. **"Confirm the work" screen.** The decision first, what was done, the real deadline, two equal
   buttons, and a "Something is not right" sheet with tap-to-pick reasons.
5. **Bookings list line** for "check the work" and "share your start code".
6. **"Paid" popup.** A tick animation and "Booking confirmed" the moment the server confirms the
   payment.
7. **"Coins earned" celebration.** A coin animation and a count-up after the visit is completed.
8. **V Coins plumbing.** How many coins a booking earned, customer-friendly coin history, and a
   "your coins are ready" notification.

---

## 3. Screens

The website uses the same content. On wide screens it uses the two-column layout in S6, and
popups become a centred dialog (about 420px wide). The names, prices and dates below are examples
only; real values come from the server.

### S1 · App: booking page after the professional marks the work done

```text
┌──────────────────────────────────────────┐
│ <  Cupboard / Hinge Repair               │
│    Requested Fri, 4 Dec, 1:38 pm         │
│                                          │
│ ┏━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┓ │
│ ┃ (!) Check Rohith's work & confirm  > ┃ │  <- NEW next-step bar · 1 line · tap -> S3
│ ┗━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┛ │
│ ┌──────────────────────────────────────┐ │
│ │ (✓) Work finished at 2:52 pm         │ │  <- top card fixed (it said "You're booked")
│ │     Rohith marked the job done.      │ │
│ │     Auto-confirms Sat 5 Dec, 2:52 pm │ │
│ └──────────────────────────────────────┘ │
│ ┌──────────────────────────────────────┐ │
│ │ Cupboard / Hinge Repair [Check work] │ │  <- service name + status chip
│ │ Fri, 4 Dec · 2:05 – 3:05 pm          │ │
│ │ About 1 hr of work                   │ │
│ │ ──────────────────────────────────── │ │
│ │ (R) Rohith                           │ │
│ │     1 year of experience             │ │  <- "+76 more" skills line removed
│ │ ──────────────────────────────────── │ │
│ │ Visit details                      > │ │
│ └──────────────────────────────────────┘ │
│ ┌──────────────────────────────────────┐ │
│ │ Payment                       [Paid] │ │
│ │ Cupboard / Hinge Repair         ₹299 │ │
│ │ Platform fee                     ₹29 │ │
│ │ ──────────────────────────────────── │ │
│ │ Total                           ₹328 │ │
│ │ View receipt                       > │ │
│ └──────────────────────────────────────┘ │
│ ┌──────────────────────────────────────┐ │
│ │ Need help with this booking?       > │ │
│ └──────────────────────────────────────┘ │
│      Booking ref #3F9A12CD · Copy        │  <- no tracker, no timeline anywhere
└──────────────────────────────────────────┘
```

### S2 · App: booking page with nothing for the customer to do

```text
┌──────────────────────────────────────────┐
│ <  Cupboard / Hinge Repair               │
│    Requested Fri, 4 Dec, 1:38 pm         │
│                                          │  <- no bar at all: nothing to do
│ ┌──────────────────────────────────────┐ │
│ │ (cal) You're booked for Fri, 4 Dec   │ │
│ │       Rohith arrives 2:05 – 3:05 pm. │ │
│ └──────────────────────────────────────┘ │
│ ┌──────────────────────────────────────┐ │
│ │ Cupboard / Hinge Repair     [Booked] │ │
│ │ Fri, 4 Dec · 2:05 – 3:05 pm          │ │
│ │ About 1 hr of work                   │ │
│ │ ──────────────────────────────────── │ │
│ │ (R) Rohith                           │ │
│ │     1 year of experience             │ │
│ │ ──────────────────────────────────── │ │
│ │ Visit details                      > │ │
│ └──────────────────────────────────────┘ │
│           ( Payment · Help )             │
│                                          │
│              Cancel booking              │
└──────────────────────────────────────────┘
```

### S3 · App: "Confirm the work" screen (the visit page in this state)

```text
┌──────────────────────────────────────────┐
│ <  Confirm the work                      │
│                                          │
│ ┌──────────────────────────────────────┐ │
│ │ (✓) Rohith says the work is done     │ │
│ │     Finished 2:52 pm, Fri 4 Dec      │ │
│ │                                      │ │
│ │ WHAT WAS DONE                        │ │  <- from completion.outcomes
│ │ [✓] Cupboard / Hinge Repair     Done │ │
│ │                                      │ │
│ │ NOTE FROM ROHITH                     │ │  <- completion.notes (hidden if empty)
│ │ "Replaced 2 hinges, door aligned."   │ │
│ │                                      │ │
│ │ ┌──────────────────────────────────┐ │ │
│ │ │      Yes, the work is done       │ │ │  <- main button, full width, 56dp
│ │ └──────────────────────────────────┘ │ │
│ │ ┌──────────────────────────────────┐ │ │
│ │ │      Something is not right      │ │ │  <- same size, outline -> S4
│ │ └──────────────────────────────────┘ │ │
│ │                                      │ │
│ │ No answer by 2:52 pm, Sat 5 Dec?     │ │  <- from completion.responds_by
│ │ We confirm it for you.               │ │
│ └──────────────────────────────────────┘ │
│                                          │
│ ┌──────────────────────────────────────┐ │
│ │ Visit details                      v │ │  <- professional, schedule, service: folded
│ └──────────────────────────────────────┘ │
│ ┌──────────────────────────────────────┐ │
│ │ Payment summary                    v │ │
│ └──────────────────────────────────────┘ │
│ ┌──────────────────────────────────────┐ │
│ │ Need help?                         > │ │
│ └──────────────────────────────────────┘ │
└──────────────────────────────────────────┘
```

### S4 · App: "Something is not right" sheet

```text
┌──────────────────────────────────────────┐
│ ░░░░░░░░░ S3, dimmed behind ░░░░░░░░░░░  │
│ ┌──────────────────────────────────────┐ │
│ │ What is not right?               (x) │ │
│ │ Tap all that apply                   │ │
│ │                                      │ │
│ │ ( Not finished )  ( Not working )    │ │  <- chips, no typing needed
│ │ ( Damage at home ) ( Poor quality )  │ │
│ │ ( Asked for extra cash )             │ │
│ │ ( Something else )                   │ │
│ │                                      │ │
│ │ WHICH JOB?                           │ │  <- only when the visit has 2+ jobs
│ │ [ ] Cupboard / Hinge Repair          │ │     (sends disputed_outcome_ids)
│ │                                      │ │
│ │ Anything else? (optional)            │ │
│ │ ┌──────────────────────────────────┐ │ │
│ │ │                                  │ │ │
│ │ │                                  │ │ │
│ │ └──────────────────────────────────┘ │ │
│ │                                      │ │
│ │ We hold Rohith's payment until we    │ │
│ │ sort this out with you.              │ │
│ │ ┌──────────────────────────────────┐ │ │
│ │ │            Send report           │ │ │  <- off until one chip is picked
│ │ └──────────────────────────────────┘ │ │
│ └──────────────────────────────────────┘ │
└──────────────────────────────────────────┘
```

### S5 · App: booking page after the visit is complete (popups closed)

```text
┌──────────────────────────────────────────┐
│ <  Cupboard / Hinge Repair               │
│    Requested Fri, 4 Dec, 1:38 pm         │
│                                          │
│ ┏━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┓ │
│ ┃ (*) Rate your visit with Rohith    > ┃ │  <- quiet bar · tap -> rating form
│ ┗━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┛ │
│ ┌──────────────────────────────────────┐ │
│ │ (✓) All done                         │ │
│ │     Thanks for confirming.           │ │
│ └──────────────────────────────────────┘ │
│ ┌──────────────────────────────────────┐ │
│ │ Cupboard / Hinge Repair  [Completed] │ │
│ │ Fri, 4 Dec · finished 2:52 pm        │ │
│ │ (R) Rohith · 1 year of experience    │ │
│ │ ──────────────────────────────────── │ │
│ │ +50 V Coins earned                   │ │  <- from visit.coins_reward (M6/M7)
│ │ Usable from Fri, 11 Dec   My coins > │ │
│ └──────────────────────────────────────┘ │
│ ┌──────────────────────────────────────┐ │
│ │ Payment                       [Paid] │ │
│ │ Total                           ₹328 │ │
│ │ View receipt                       > │ │
│ └──────────────────────────────────────┘ │
│ ┌──────────────────────────────────────┐ │
│ │ How was Rohith?                      │ │  <- existing 2-question form
│ │ (1)  (2)  (3)  (4)  (5)              │ │
│ └──────────────────────────────────────┘ │
└──────────────────────────────────────────┘
```

### S6 · Website: desktop, same booking as S1

```text
┌──────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ (<) Cupboard / Hinge Repair                                                                              │
│     Requested Fri, 4 Dec, 1:38 pm                                                                        │
│                                                                                                          │
│ ┏━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┓ │
│ ┃ (!) Rohith finished the work. Check it and confirm.                                     Check now  > ┃ │
│ ┗━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┛ │
│ ┌────────────────────────────────────────────────────────────────────┐  ┌──────────────────────────────┐ │
│ │ (✓) Work finished at 2:52 pm                                       │  │ Payment               [Paid] │ │
│ │     Rohith marked the job done. Auto-confirms 2:52 pm, Sat 5 Dec.  │  │ Cupboard / Hinge Repair ₹299 │ │
│ └────────────────────────────────────────────────────────────────────┘  │ Platform fee             ₹29 │ │
│ ┌────────────────────────────────────────────────────────────────────┐  │ ──────────────────────────── │ │
│ │ Cupboard / Hinge Repair                               [Check work] │  │ Total                   ₹328 │ │
│ │ Fri, 4 Dec · 2:05 – 3:05 pm · About 1 hr of work                   │  │                              │ │
│ │ ────────────────────────────────────────────────────────────────── │  │ [ View receipt ]             │ │
│ │ (R) Rohith · 1 year of experience                                  │  └──────────────────────────────┘ │
│ │ ────────────────────────────────────────────────────────────────── │  ┌──────────────────────────────┐ │
│ │ Visit details                                                    > │  │ Need help?                 > │ │
│ └────────────────────────────────────────────────────────────────────┘  └──────────────────────────────┘ │
│ Booking ref #3F9A12CD · Copy                                                                             │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### S7 · App and website: Bookings list

```text
┌──────────────────────────────────────────┐
│ Bookings                                 │
│                                          │
│ ┌──────────────────────────────────────┐ │
│ │ Cupboard / Hinge Repair [Check work] │ │
│ │ Fri, 4 Dec · 2:05 pm                 │ │
│ │ ┏━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┓ │ │
│ │ ┃ (!) Check Rohith's work          ┃ │ │  <- styled text; the whole row is the link
│ │ ┗━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┛ │ │
│ └──────────────────────────────────────┘ │
│ ┌──────────────────────────────────────┐ │
│ │ Fan Installation    [Pay to confirm] │ │
│ │ Sat, 5 Dec · 10:00 am                │ │
│ │ ┏━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┓ │ │
│ │ ┃ (!) Payment is needed to confirm ┃ │ │  <- existing words, no live timer
│ │ ┗━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┛ │ │
│ └──────────────────────────────────────┘ │
│ ┌──────────────────────────────────────┐ │
│ │ AC Service               [Completed] │ │
│ │ Mon, 30 Nov                          │ │
│ └──────────────────────────────────────┘ │
└──────────────────────────────────────────┘
```

### S8 · App: "Paid" popup (bottom sheet) once the server confirms the payment

```text
┌──────────────────────────────────────────┐
│ ░░░░░░ booking page, dimmed behind ░░░░░ │
│ ┌──────────────────────────────────────┐ │
│ │                                  (x) │ │
│ │                ( ✓ )                 │ │  <- tick draws itself (Lottie, about 1 s)
│ │                                      │ │
│ │           Booking confirmed          │ │
│ │              Total ₹328              │ │  <- sum of the visit totals (server)
│ │ ──────────────────────────────────── │ │
│ │ Cupboard / Hinge Repair              │ │
│ │ Fri, 4 Dec · 2:05 – 3:05 pm          │ │
│ │ (R) Rohith · 1 year of experience    │ │  <- name is unlocked once paid
│ │ ──────────────────────────────────── │ │
│ │ Your start code shows here when      │ │
│ │ Rohith arrives.                      │ │
│ │ ──────────────────────────────────── │ │
│ │ Get updates on WhatsApp       ( on ) │ │  <- only if not opted in yet
│ │ ┌──────────────────────────────────┐ │ │
│ │ │          View my booking         │ │ │  <- closes the sheet
│ │ └──────────────────────────────────┘ │ │
│ └──────────────────────────────────────┘ │
└──────────────────────────────────────────┘
```

### S9a · App: right after "Yes, the work is done"

```text
┌──────────────────────────────────────────┐
│ ░░░░ confirm screen, dimmed behind ░░░░░ │
│ ┌──────────────────────────────────────┐ │
│ │                                  (x) │ │
│ │                ( ✓ )                 │ │
│ │                                      │ │
│ │         Thanks for confirming        │ │
│ │      Your visit with Rohith is done. │ │
│ │ ──────────────────────────────────── │ │
│ │ How was Rohith?                      │ │  <- idea 1: stars send the existing rating
│ │    (1)   (2)   (3)   (4)   (5)       │ │
│ │                                      │ │
│ │ ┌──────────────────────────────────┐ │ │
│ │ │               Done               │ │ │
│ │ └──────────────────────────────────┘ │ │
│ └──────────────────────────────────────┘ │
│                                          │  <- if coins arrive within 45 s, S9b replaces this content
└──────────────────────────────────────────┘
```

### S9b · App: V Coins earned (same sheet, or once on the next open)

```text
┌──────────────────────────────────────────┐
│ ░░░░░░░░░░░ dimmed behind ░░░░░░░░░░░░░░ │
│ ┌──────────────────────────────────────┐ │
│ │                                  (x) │ │
│ │         .  o  .  O  .  o  .          │ │  <- coin burst (Lottie, plays once)
│ │        o    \  |  /    o             │ │
│ │             ( V )                    │ │
│ │                                      │ │
│ │                +50                   │ │  <- counts up 0 -> 50 in about 1 s
│ │           V Coins earned             │ │
│ │     Worth up to ₹5 on a booking      │ │  <- coins x coin_value_paise (server)
│ │      Usable from Fri, 11 Dec         │ │  <- coins_reward.usable_from
│ │                                      │ │
│ │ ┌──────────────────────────────────┐ │ │
│ │ │            See my coins          │ │ │  <- /account/coins
│ │ └──────────────────────────────────┘ │ │
│ │                 Done                 │ │
│ └──────────────────────────────────────┘ │
└──────────────────────────────────────────┘
```

---

## 4. Work steps

| Step | What | Estimate |
|---|---|---|
| M1 | Next-step rule and bar | 1 day |
| M2 | Booking page layout: chip, top card fix, remove trackers | 2 days |
| M3 | "Confirm the work" screen and report sheet | 1.5–2 days |
| M4 | Bookings list line | 0.5 day |
| M5 | "Paid" popup | 1 day |
| M6 | V Coins backend + contract 1.125.0 | 2 days |
| M7 | Coins on screens + "Coins earned" celebration | 1.5–2 days |
| | **Total** | **about 10–11 working days**, plus any extras you choose |

You can work in this order. Every step has "Done when" checks; tick them off in the pull request.

### M1. Next-step rule and bar

**New files**

- Website: `frontend/apps/customer/features/bookings/model/next-step.ts` (+ `next-step.test.ts`)
  and `frontend/apps/customer/features/bookings/view/next-step-bar.tsx`.
- App: the same two files under `frontend/mobile/apps/customer/src/features/bookings/`. The model
  is a port of the website's file. Start it with `// Ported from …` and port its test to jest.

Name the component **`NextStepBar`**. The app kit already has an `ActionBar` (the sticky bottom
bar), so don't reuse that name.

**The rule.** A pure function, no React. It takes the booking group, the visit read for each paid
visit and whether each completed visit is already rated. It returns the steps, most urgent first:

| Order | Code | Show when | Words | Opens |
|---|---|---|---|---|
| 1 | `START_CODE` | visit status `ARRIVED` | "{name} is at your door. Share code" | visit page |
| 2 | `WAIT_ANSWER` | `visit.more_time.pending` is set | "{name} can come by {pending.arrive_by}. Wait?" | visit page |
| 3 | `CONFIRM_WORK` | visit status `COMPLETION_SUBMITTED` (or the unit's `booking_status` while the visit read loads) | "Check {name}'s work & confirm" | visit page |
| 4 | `HAND_BACK_CHOICE` | `isChoosingAfterHandBack(visit)` | "Choose a new time by {customer_choice_until}" | visit page |
| 5 | `PAY` | `canPay(group)` and the hold has not ended | "Pay {total} within {countdown}" | `/bookings/{id}/pay` |
| 6 | `REPLAN` | `bookingPhase(group).kind === "replan"` | "Pick a new time for your visits" | `/cart` |
| 7 | `RATE` | `canShowVisitFeedback(…)` is true and not rated yet. Decide "rated" exactly as `VisitFeedbackForm` does | "Rate your visit with {name}" | visit page |

- **Name:** `visit.partner_display_name`, else `unit.professional.display_name`. With no name,
  use the words without one: "Check the work & confirm", "Rate your visit", "Your professional is
  at your door. Share code".
- **Step 4 has no name:** the server sends none while it looks for a replacement.
- **Visit page:** `bookingVisitHref(group.id, unit.booking_id)`.
- **Several visits:** the text starts with "Visit {n} · ".
- **Keep the words in a separate function** `nextStepText(step, countdownText)` so they can be
  tested. The countdown comes from `useServerCountdown(holdDeadline(group))` in the view.
- **Reuse, don't copy:** `canRequestStartOtp`, `canRespondToCompletion`, `isChoosingAfterHandBack`
  (visit `queries.ts`); `canPay`, `holdDeadline`, `bookingPhase` (`booking-phase.ts`).
- **Left out on purpose:** "approve extra work" (`active_amendment`). No partner screen sends
  extra-work requests for home visits today (see section 9).

**The bar**

- It shows the first step only, plus "+N" when there are more. With no steps it renders nothing:
  no empty box, no placeholder.
- The whole bar is one link. Its accessible name is the full text.
- Look:
  - Steps 1–6: warning surface + warning border + `AlertCircle` icon.
  - Step 7: quiet sunken surface + `Star` icon.
  - A chevron on the right.
  - App: at least 48dp tall.
- Data: `useBookingGroup`, `useVisit` for each paid unit (the same cached query the page already
  reads, so no new requests or polling), and `useRatings("booking", id, …)`.

**Done when**

- [ ] Unit tests cover each code, the priority order (e.g. `ARRIVED` beats `RATE`), the empty
      case, the no-name words and the "Visit 2 ·" prefix (website and app).
- [ ] A component test on each platform checks the text, the link and "+1".

### M2. Booking page layout (S1, S2, S5, S6)

**Files**

- Website: `features/bookings/model/booking-phase.ts`, `view/booking-hero.tsx`,
  `view/group-detail.tsx`, `view/paid-visit-cards.tsx`, `view/group-status.tsx`,
  `view/visit-progress.tsx`.
- App: the same names under `frontend/mobile/apps/customer/src/features/bookings/`. The app's
  visit card lives inside `group-detail.tsx`.

1. **Bar position.** Header → `NextStepBar` → top card. On the website the bar sits above the two
   columns, full width. On the website, move `CustomerPushPromptCard` and
   `WhatsAppUpdatesPrompt` below the service card (the app's booking page doesn't show them).
2. **Fix the top card.** In `bookingPhase`, for paid groups, check in this order:
   - any unit with `booking_status === "COMPLETION_SUBMITTED"` → new phase `check`
   - any unit with `"DISPUTED"` → new phase `review`
   - then the existing `live` and `booked` checks.

   Top card words:
   - `check`: title "Work finished at {completion.submitted_at}" (just "Work finished" until the
     visit read arrives). Body: "{name} marked the job done. Auto-confirms {completion.responds_by}."
   - `review`: title "We're looking into it". Body: the existing
     `VISIT_STATUS_DESCRIPTIONS.DISPUTED` text.
3. **No trackers anywhere.**
   - Remove `ProgressTracker` and its use. Remove `TRACKER_STEPS` / `trackerStep` from
     `booking-phase.ts` and their tests.
   - Remove `VisitProgress` (On the way → Arrived → In progress) from the booking page **and**
     the visit page. Delete `visit-progress.tsx` once nothing uses it.
   - Don't add a timeline.
4. **Status chip.** Service name on the left, chip on the right, also for one-visit bookings. Add
   `visitChip(unit, visit)` to `group-status.tsx`. Use the fresher of the group and visit reads
   (`newestBookingStatus`, already used in `paid-visit-cards.tsx`).

   | Status | Chip | Tone |
   |---|---|---|
   | CONFIRMED | Booked | success |
   | CONFIRMED / EN_ROUTE with `late_declared_at` | Running late | danger |
   | EN_ROUTE | On the way | info |
   | ARRIVED | At your door | info |
   | IN_PROGRESS | Work started | info |
   | COMPLETION_SUBMITTED | Check work | warning |
   | COMPLETED | Completed | success |
   | PARTIALLY_COMPLETED | Partly done | warning |
   | DISPUTED | Under review | warning |
   | RECOVERY_REQUIRED | Finding new pro ("Choose new time" when `customer_choice_until` is set) | warning |
   | CANCELLED | Cancelled | neutral |
   | before payment | the existing `UNIT_STATUS_LABELS` | the existing tones |

5. **Slim the service card to match S1.**
   - Keep: name + chip; date · arrival window; "About N of work"; the professional (name +
     experience); the start code while it shows; "Visit details ›" (visit page); `VisitActions`
     (reschedule/cancel).
   - Remove from the website card: the "Your visit / Confirmed for…" heading, the "Booked Services
     (n)" price list (the payment card has it), the separate schedule grid, and the inline
     `CompletionDecision`. The answer now lives only on the visit page, and the bar leads there.
   - App: "Track this visit" becomes "Visit details".
6. **Wording.**
   - Delete the "Real Partner Details Unlocked" badge (website `paid-visit-cards.tsx`, website and
     app `visit-panel.tsx`).
   - In `ProfessionalCard` with `embedded`, drop the skills line.
7. **App only:** add the rating form to the booking page, as the website does. Port website
   `group-detail.tsx` lines 550–562 and 643–644 (`VisitFeedbackForm` / `CompletedVisitsFeedback`).

**Done when**

- [ ] S1, S2, S5 (coins row comes in M7) and S6 match.
- [ ] `booking-phase` tests cover `check` and `review` (website and app).
- [ ] `group-detail.test.tsx` is updated on both platforms. New cases:
  - [ ] work done shows "Work finished", never "You're booked"
  - [ ] the chip is in the card header
  - [ ] no tracker or stepper renders.

### M3. "Confirm the work" screen and report sheet (S3, S4)

**Files**

- Website: `features/visit/view/completion-decision.tsx`, `visit-panel.tsx`,
  `features/bookings/view/booking-visit-screen.tsx` (header).
- App: `features/visit/view/visit-panel.tsx` (its own `CompletionDecision`), `visit-hero.tsx`,
  `features/bookings/view/booking-visit.tsx` (header).

Only while the visit is `COMPLETION_SUBMITTED`:

1. **Header and order.** The page header reads "Confirm the work" (today: "Your visit"). The
   decision card comes first, above everything else.
2. **Card content:**
   - "{name} says the work is done" / "Finished {completion.submitted_at}".
   - **What was done:** match `completion.outcomes` to `visit.work_tasks` by `work_task_id`. Show
     label × quantity + a word for each outcome: `COMPLETED` "Done", `PARTIAL` "Part done",
     `NOT_STARTED` "Not done", `BLOCKED` "Couldn't do" + its `reason`, `NOT_APPLICABLE` "Not
     needed". With no outcomes, hide the section. Never invent "Done".
   - **Note from {name}:** `completion.notes`, hidden if empty.
3. **Buttons.** Two stacked, full-width, same-size buttons:
   - **"Yes, the work is done"**: primary; app `size="xl"`; same confirm call as today.
   - **"Something is not right"**: outline; opens the sheet.
4. **Deadline line:** "No answer by {completion.responds_by}? We confirm it for you." Delete the
   website's hard-coded "24 hours".
5. **Fold the rest.** Professional, schedule and service go into a `Disclosure` "Visit details";
   the payment into "Payment summary". Other visit states keep their current layout (minus
   `VisitProgress`, see M2).
6. **The sheet:** app `Sheet`; website `Dialog`, built like `CancelDialog` in `group-detail.tsx`.
   - `MultiChoiceChips` with: Not finished / Not working / Damage at home / Poor quality / Asked
     for extra cash / Something else.
   - "Which job?" checkboxes only when there are two or more outcomes. Send them as
     `disputedOutcomeIds` (already supported by `useDisputeCompletion`).
   - An optional note.
   - The line "We hold {name}'s payment until we sort this out with you." This is true: a dispute
     holds the partner's payout.
   - "Send report" stays disabled until a chip is picked.
   - `disputeReason` = the chip labels joined with ", ", then " — " + the note. The server caps it
     at **240 characters** (`fulfilment/serializers.py:1250`), so limit the note so the total fits.
7. After a successful confirm, open the "Thanks for confirming" sheet (S9a, built in M7).

**Done when**

- [ ] S3 and S4 match on both platforms.
- [ ] Tests check:
  - [ ] the outcome words
  - [ ] the deadline comes from `responds_by`
  - [ ] Send is disabled until a chip is picked
  - [ ] the payload carries the ids and stays at 240 characters or fewer
  - [ ] Confirm still sends `expected_version`.

### M4. Bookings list line (S7)

**Files:** website `features/bookings/view/group-list.tsx` (`groupListLine`); app
`features/activity/view/activity-screen.tsx`.

- Add two lines, using only the group read:
  - `booking_status === "COMPLETION_SUBMITTED"` → "Check {name}'s work"
  - `"ARRIVED"` → "{name} is at your door. Share code"
- Keep the pay and replan lines with their current words. No live countdown on every row.
- The row is already a link, so the line is styled text, not a second link.

**Done when**

- [ ] The list tests on both platforms cover the two new lines.

### M5. "Paid" popup (S8)

**New files**

- Website: `features/bookings/model/celebrations.ts` (+ test),
  `features/bookings/view/paid-celebration.tsx`, and a Lottie file
  `features/bookings/view/paid-check-lottie.json`.
- App: the same under `frontend/mobile/apps/customer/src/features/bookings/`.
- Existing pattern to copy: `search-lottie.json` and the `LottiePlayer` in `booking-hero.tsx`
  (website) / `LottieView` (app).

**When it shows.** Once, on the booking page, when all three are true:

1. **This device started a payment for this group in this session.** Set a session flag
   `vsolve.pay-started.{groupId}` when the customer presses Pay:
   - website: `sessionStorage`, set inside `handlePay` in `features/payment/use-booking-payment.ts`
     and the pay button in `features/payment/view/payment-workspace.tsx`
   - app: `sessionSet` from `@vsolve/mobile-core/storage`, set in `use-booking-payment.ts` and
     `features/payment/view/pay-screen.tsx`.
2. **The group read now says paid:** `isPaidGroup(group)` and the phase is `booked` or `live`.
3. **This device hasn't shown it for this group yet.** Check `vsolve.celebrated.paid.{groupId}`
   (website `localStorage` inside try/catch; app `kvGet`/`kvSet`). Set it when the popup opens,
   and clear the session flag.

Why the session flag: old paid bookings never celebrate after the update, and neither does a
payment made on another device days ago.

Both pay pages already send the customer back to the booking page once paid (website
`payment-workspace.tsx:166`, app `pay-screen.tsx:120`), so the booking page is the only place
this popup lives.

**Content (S8):**

- A tick that draws itself (Lottie, about 1 s, plays once).
- "Booking confirmed".
- "Total {sum of visit totals}". Don't write "paid ₹X": coins or wallet may have covered part of
  it.
- The service, date and arrival window, and the professional's name (unlocked once paid).
- "Your start code shows here when {name} arrives."
- The WhatsApp updates switch, only if the customer hasn't opted in. Reuse the logic behind
  `WhatsAppUpdatesPrompt`.
- A "View my booking" button. It closes, as do (x), tapping outside and the back button.
- **Several visits:** "{n} visits booked", the first visit's date, and no single name.

**Accessibility**

- Focus moves to the title, and screen readers announce "Booking confirmed".
- With reduce motion on, show a static tick: website `prefers-reduced-motion`; app
  `AccessibilityInfo.isReduceMotionEnabled()` (example in `catalog/view/hero-banner-carousel.tsx`).

**Animation file.** Use a free-licensed Lottie (e.g. LottieFiles under the Lottie Simple License)
or make your own. Keep it under about 100 KB and use theme colours. Put its source and licence in
the pull request.

**Done when**

- [ ] Model tests:
  - [ ] shows only with the session flag + paid + not shown before
  - [ ] never for a booking that was already paid when the page opened without the flag
  - [ ] never twice.
- [ ] A component test renders the content, the multi-visit text and the reduce-motion fallback.

### M6. V Coins backend + contract 1.125.0 (deploy before M7 shows anything)

**Owner first (V1, no code).** In Operations → Loyalty:

- an active earn rule "When a booking is completed", with the coin amount
- the spend rule (cap % and value per coin)
- the waiting days (default 7).

Without the earn rule nobody earns, and `coins_reward` stays empty. Tell the owner when you are
ready to test locally.

**V2: `coins_reward` on the visit**

- New read-only function in `backend/apps/loyalty/services/rewards.py`:
  `coins_reward_for_booking(*, customer_id, booking_id)`.
  - It reads `CoinGrant` with `source_type=CoinGrant.SourceType.BOOKING` and
    `source_id=booking_id`, for that customer only.
  - It returns `None`, or:
    - `coins`: sum of non-cancelled grants; or the total of all grants if every grant was
      cancelled
    - `status`:
      - `WAITING`: PENDING / PROMISED
      - `READY`: UNLOCKED / EXHAUSTED / EXPIRED (they were earned)
      - `CANCELLED`: all grants CANCELLED / REVERSED
    - `usable_from`: earliest `available_at` while WAITING, else null.
- Add `coins_reward` (a nullable nested serializer) to `CustomerBookingSerializer`
  (`backend/apps/fulfilment/serializers.py:318`). Call the service; keep the serializer thin.
- Tests `backend/tests/loyalty/test_coins_reward_on_booking.py`:
  - no grant → null
  - waiting, with a date
  - ready
  - cancelled after a refund
  - **another customer's booking never shows coins.**

**V3: customer-friendly coin history**

- Add a `description` field to the customer `CoinTransactionSerializer`
  (`backend/apps/loyalty/serializers.py:53`). Keep `notes` for Ops: today it shows customers
  "Granted via rule: <internal rule name>".
- Words by grant source:
  - BOOKING → "{service}, {date}"
  - REFERRAL → "Referral reward"
  - SIGNUP → "Welcome coins"
  - MANUAL_OPS → "From V Solve Hub"
  - BURN → "Used on a booking"
  - EXPIRE → "Expired"
  - CANCEL → "Cancelled (booking refunded)"
- In `CustomerCoinTransactionsView` (`loyalty/views.py:79`), use `select_related("grant")` and look
  up bookings in one batch (no query per row).
- Test: rule names never appear in `description`.

**V4: "Your V Coins are ready" notification**

- In `release_due_coin_grants` (`coins.py:464`), when a grant becomes usable, send a customer
  notice. Copy how `backend/apps/fulfilment/visit_notices.py` sends customer notices:
  - `audience=CUSTOMER`
  - template `customer_coins_ready` in `backend/apps/notifications/templates_registry.py`: title
    "Your V Coins are ready", body "{coins} V Coins are ready to use on your next booking."
  - context `{"coins": n, "target_kind": "COINS", "target_id": str(grant.id)}` (the target id must
    be a UUID)
  - `idempotency_key=f"coins-ready:{grant.id}"`
- Push and in-app only. **No SMS**: that needs a new DLT template.
- Test: one notice per grant; running the task again makes no duplicate.

**Contract**

- `backend/config/settings/base.py`: `SPECTACULAR_SETTINGS["VERSION"]` 1.124.0 → **1.125.0**.
- Add a `contracts/openapi/CHANGELOG.md` entry "1.125.0 - Coins on the visit, coin history
  descriptions, coins-ready notice".
- Regenerate:
  - from `backend\`: `.\.venv\Scripts\python.exe manage.py spectacular --file ..\contracts\openapi\v1.yaml --validate`
  - from `frontend\`: `pnpm --filter @vsolve/api-client generate`
- If `main` passes 1.125.0 before you merge, take the next free number and tell the owner.

**Done when**

- [ ] The tests above pass.
- [ ] `.\scripts\quality-static.cmd` is clean.
- [ ] `pnpm --filter @vsolve/api-client generate:check` shows no drift.

### M7. Coins on screens + "Coins earned" celebration (S5, S9a, S9b)

**Coins row (S5).** On the completed service card (booking page) and on the visit page once
`COMPLETED`, read `visit.coins_reward ?? null`. The `?? null` keeps it safe if the website ships
before the backend.

- WAITING: "+{coins} V Coins earned · Usable from {date}"
- READY: "+{coins} V Coins earned · Ready to use"
- CANCELLED: "{coins} V Coins cancelled (booking refunded)"
- null: nothing.

Each row has a "My coins ›" link to `/account/coins`.

**"Thanks for confirming" sheet (S9a).**

- Opens after "Yes, the work is done" succeeds (M3).
- While it's open, re-read the visit every 3 s for up to 45 s. Coins are written by a background
  task right after the confirm, and a safety sweep reruns every 30 s. Stop as soon as
  `coins_reward` is not null.
- If coins arrive (WAITING or READY), switch the sheet to S9b. If not, the sheet never mentions
  coins. No "adding your coins…" promise: the owner may not have an earn rule switched on.

**"Coins earned" (S9b).**

- **When:** right after S9a, or once on the next open of the booking page or visit page, if all of
  these hold:
  - the visit is `COMPLETED`
  - `coins_reward.status` is WAITING or READY
  - `completion.response.responded_at` is within the last 14 days (no pile of popups for old
    bookings)
  - this device hasn't shown it for this visit (`vsolve.celebrated.coins.{bookingId}`, stored
    like M5).

  This covers auto-confirmed visits too.
- **Content:**
  - A coin burst (Lottie, plays once, about 2 s).
  - "+{coins}", counting up from 0 in about 1 s (app: `react-native-reanimated`; website:
    `requestAnimationFrame`).
  - "V Coins earned".
  - "Worth up to {coins × coin_value_paise} on a booking". The coin value comes from
    `active_burn_policy` via `useCustomerCoins` (website `features/coins/queries`, app
    `features/account/queries`). Hide the line if it isn't loaded.
  - WAITING: "Usable from {usable_from}". READY: "Ready to use on your next booking".
  - Buttons: "See my coins" (`/account/coins`) and "Done".
- **Several visits:** one celebration per visit (each visit earns on its own).
- **Reduce motion:** no burst; the number shows at once.

**Also in M7**

- Coin history shows `description` instead of `notes` (website
  `features/coins/view/coins-transaction-list.tsx`, app `features/account/view/coins-screen.tsx`).
- Notification links: add `COINS: () => "/account/coins"` to `HREF_BY_KIND` in website
  `features/notifications/model/feed.ts` and app `src/features/notifications/model/feed.ts` (app
  push taps use the same table). Update the feed tests ("every kind resolves").
- App types: replace the hand-written `CustomerCoinsSummary` / `CoinTransaction` in
  `frontend/mobile/apps/customer/src/features/account/queries.ts` (around line 320) with
  `Schemas["CustomerCoinsSummary"]` / `Schemas["CoinTransaction"]`.

**Done when**

- [ ] S5, S9a and S9b match.
- [ ] Tests:
  - [ ] the polling stops when coins arrive and after 45 s
  - [ ] no coins wording when `coins_reward` is null
  - [ ] the celebration shows once, never for CANCELLED, never past 14 days
  - [ ] count-up final value equals `coins`
  - [ ] the reduce-motion path.

---

## 5. Checks before the pull request

| What | Where | Command |
|---|---|---|
| Lint + typecheck (website and packages) | `frontend\` | `pnpm lint` and `pnpm typecheck` |
| App lint (includes ui-guard) + typecheck | `frontend\` | `pnpm --filter customer-mobile lint` and `pnpm --filter customer-mobile typecheck` |
| Backend static checks | `backend\` | `.\scripts\quality-static.cmd` |
| Website tests | `frontend\` | `pnpm exec vitest run apps/customer/features/bookings apps/customer/features/visit apps/customer/features/payment apps/customer/features/coins apps/customer/features/notifications` |
| App tests | `frontend\` | `pnpm --filter customer-mobile test` |
| Backend tests | `backend\` | `.\.venv\Scripts\python.exe -m pytest tests/loyalty tests/fulfilment tests/notifications -q`, then `.\scripts\quality.cmd` |

Tip: on Windows, run vitest from a path that starts with an uppercase `C:\`. A lowercase `c:\`
has made vitest runs fail here before.

**Click through locally** (local stack per the READMEs), on the website and on a phone:

1. Pay for a booking → the "Paid" popup shows once. Refresh: it doesn't show again. Open an old
   paid booking: no popup.
2. Partner marks the job done →
   - the bar shows "Check … & confirm"
   - the chip says "Check work"
   - the top card says "Work finished"
   - the bookings list shows the line.
3. Tap the bar → the "Confirm the work" screen with the decision first and the real deadline.
4. Confirm → the "Thanks" sheet → coins arrive → coin animation → coins row on the card.
5. Report a problem → chips, which job, note → the chip says "Under review" and the top card
   says "We're looking into it".
6. Turn the earn rule off in Ops → no coins wording anywhere.
7. Reduce motion on → static tick and number.
8. Phone at 360dp width with the largest text size → nothing cut off, the bar wraps.

## 6. The pull request

- Title: "Next-step bar, booking page redesign, Paid and Coins moments, V Coins (1.125.0)".
- Description:
  - M1–M7 ticked off with screenshots next to S1–S9 (website and app)
  - the files changed
  - the tests added, with the real results of the commands above
  - the Lottie sources and licences
  - **"Extras I added"** (section 7).
- Release is done by the owner: backend first (it carries 1.125.0), then the website on Vercel,
  then the app by OTA. Everything in the app is JavaScript only, so no store build is needed. Don't
  run `eas update` yourself.

---

## 7. Ideas you may build (extras)

These are optional. Pick what you believe in, build it well and list it in the pull request.

| # | Idea | Why | Notes |
|---|---|---|---|
| 1 | **Rate inside the "Thanks" sheet** (S9a): five stars that send the existing partner rating; the second question stays on the page | People rate most when they're happy, right after confirming | Reuse the ratings mutation in `features/ratings/queries.ts` |
| 2 | **Ask for push permission in the "Paid" popup** (app) | The best moment to ask: the customer just committed | Reuse the existing push prompt logic via `@vsolve/mobile-core` |
| 3 | **"Add to calendar"** in the "Paid" popup | Fewer missed visits | Website: generate an `.ics` file from the server's start time and window. App: needs `expo-calendar`, which is not on the allowed list, so ask the owner |
| 4 | **Coin balance pill** on the Account page header, counting up when it changes | Makes coins visible between bookings | Server value only (`useCustomerCoins`) |
| 5 | **Coins page moment:** when opened from the "coins ready" notice, animate pending → spendable | Closes the loop on V4 | Same reduce-motion rule |
| 6 | **"Refer a friend" line** under the coins celebration when coins are READY | A happy moment to share | Reuse the existing referral share; keep it one line |
| 7 | **Haptic tap** on the tick and coins (app) | Feels physical | Needs `expo-haptics`, not on the allowed list: ask the owner |
| 8 | **Generic celebration component** (title, lines, animation, buttons) | Reuse later for visit plans, crew fees and rentals | Build M5 and M7 on it; don't wire the other flows in this task |
| 9 | **"Earn X coins" before paying** (V5) | Motivates paying in the app | Needs a read-only backend preview that shares the earn-rule logic with `grant_coins`. Agree the design with the owner first |

**Rules for extras**

- Stay inside the customer booking, payment-moment and coins experience, unless the owner agrees
  to more.
- Server truth only. No invented numbers, names or promises (e.g. never "Rohith will arrive
  early").
- Same words on the website and the app. Tests for every extra.
- New packages, new database tables or migrations: ask the owner first and say so in the pull
  request.

---

## 8. Decisions already made by the owner

1. No trackers, steppers or timelines on the customer booking page or visit page. The status chip
   and the top card carry the status.
2. Customers answer "work done" in one place only: the "Confirm the work" screen. The next-step
   bar leads there.
3. Partly completed visits earn no coins (unchanged).
4. Coin amounts, the spend cap and the waiting days are set by the owner in Ops.
5. You may run tests and add extras on this branch (section 0).

---

## 9. Facts checked in the code (4 December 2026)

| Fact | Where |
|---|---|
| The work-done notice (`customer_visit_work_submitted`) targets the booking group, so it opens the booking page | `backend/apps/fulfilment/visit_notices.py:58`, `:124-141` |
| Coins are already granted when a booking completes (customer confirm **or** auto-confirm): outbox `customer.fulfilment.completed` → `record_completion_for_customer` → `grant_coins(BOOKING_COMPLETED)`, held `reward_hold_days` (default 7) | `fulfilment/completion.py:268-293`, `loyalty/handlers.py:14`, `loyalty/services/completion.py:79-91` |
| The outbox event is dispatched right after the commit; a recovery sweep runs every 30 s | `foundation/services.py:171-177`, `config/settings/base.py:1143` |
| A refund during the waiting period cancels the pending coins | `loyalty/services/coins.py:512` |
| If no spend rule exists, the server creates 20% cap / 10 paise per coin by itself | `loyalty/services/coins.py:34-43` |
| Auto-confirm window: `M1_COMPLETION_RESPONSE_HOURS`; the visit carries `completion.responds_by` | `fulfilment/tasks.py:130`, contract `CompletionSubmission` |
| The visit read already has `completion.outcomes` (per job, with `work_task_id`), `notes`, `submitted_at`, `response.responded_at` | contract `CompletionSubmission`, `WorkOutcome`, `CompletionResponse` |
| `dispute_reason` max 240 characters; `disputed_outcome_ids` supported | `fulfilment/serializers.py:1250`, website `visit/queries.ts` `useDisputeCompletion` |
| No partner screen calls `useProposeAmendment` for home visits, so `active_amendment` stays empty in practice | partner `features/work/queries.ts:452` (defined, unused) |
| The app kit already has `ActionBar` (sticky bottom bar), hence the name `NextStepBar` | `frontend/mobile/packages/ui/src/action-bar.tsx` |
| Both UI kits have `Disclosure`, `MultiChoiceChips`, `Badge`, `Dialog`; the app has `Sheet` | `frontend/packages/ui/src`, `frontend/mobile/packages/ui/src` |
| Lottie is available on both: `lottie-react` (website, dynamic import in `booking-hero.tsx`), `lottie-react-native` (app) | `features/bookings/view/booking-hero.tsx` |
| Both pay pages redirect to the booking page once paid | website `payment-workspace.tsx:166`, app `pay-screen.tsx:120` |
| App storage: `kvGet`/`kvSet` (kept), `sessionGet`/`sessionSet` (this session) | `frontend/mobile/packages/core/src/storage` |
| Notification target ids must be UUIDs; push taps route through `HREF_BY_KIND` | contract `NotificationTarget`, app `notifications/push-routing.ts` |
| `CoinGrant.SourceType`: SIGNUP, BOOKING, ENGAGEMENT, RENTAL_COMPLETED, STAY_CHECKED_OUT, REFERRAL, MANUAL_OPS | `loyalty/models.py:192` |
| Customer coin history serializer exposes `notes` (internal rule names) | `loyalty/serializers.py:53`, `services/coins.py:244` |
| Contract is 1.124.0 on `main` | `config/settings/base.py:475` |
