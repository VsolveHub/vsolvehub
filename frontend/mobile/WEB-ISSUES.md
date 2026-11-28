
## Found during the mobile bug-fix pass (26 Nov 2026)

- Customer `features/bookings/view/mock-professional-card.tsx`: shows an invented "★ 4.9 · 5+ yrs · 500+ jobs" for every held booking. Mobile now shows only "Professional reserved" and that details unlock after payment.
- Customer job cards: pay unit hard-coded to "/mo" and a made-up "₹10,000 – ₹15,000/mo" when no pay is published. Mobile now formats from `salary_period` (`src/features/listings/pay.ts`).
- Customer account documents screen (if present on web): hard-coded "verified" documents and a fake upload. Mobile replaced it with an honest empty state.

## Found while porting the request flow (28 Nov 2026)

- Customer `features/requirement/view/requirement-flow.tsx` `handleSubmit`: `catch {}` swallows the plain `Error` that `persistCustomerVisitSlotsForSubmit` throws when a chosen visit time has gone ("One or more selected visit times are no longer available."), so Send does nothing and says nothing. Mobile shows that sentence as a notice.
- Customer `features/project-request/view/parts/visit-plan-chooser.tsx`: with no priced tier it says "Your request still sends, and it costs nothing", but the flow then blocks Send (`VISIT_PLAN_NOT_CHOSEN`) and the server requires a plan for A5 (`m2_visit_plan_required`). Mobile ports the copy as it is.
- Customer `features/project-request/view/where-when-screen.tsx`: the start-date `DateSheet` takes its defaults, so a visit-first request (custom furniture, consultations) opens a sheet titled "Start from" with "The first day you need the crew." — crew wording on a project visit. Mobile ports it as it is.
