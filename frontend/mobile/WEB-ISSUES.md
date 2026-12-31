## Customer estimate revisions (30 Dec 2026)

- `/requests/[requirementId]/quotes/[proposalId]` in `frontend/apps/customer/features/quotes/view/estimate-detail-screen.tsx` looks up only the proposal ID. A partner revision replaces that ID in the active list. An open web detail page can show a missing estimate after refresh. Mobile now follows a unique replacement from the same visit and requires confirmation of the current proposal.

## Found during the mobile bug-fix pass (26 Nov 2026)

- Customer `features/bookings/view/mock-professional-card.tsx`: shows an invented "★ 4.9 · 5+ yrs · 500+ jobs" for every held booking. Mobile now shows only "Professional reserved" and that details unlock after payment.
- Customer job cards: pay unit hard-coded to "/mo" and a made-up "₹10,000 – ₹15,000/mo" when no pay is published. Mobile now formats from `salary_period` (`src/features/listings/pay.ts`).
- Customer account documents screen (if present on web): hard-coded "verified" documents and a fake upload. Mobile replaced it with an honest empty state.

## Found while porting the request flow (28 Nov 2026)

- Customer `features/requirement/view/requirement-flow.tsx` `handleSubmit`: `catch {}` swallows the plain `Error` that `persistCustomerVisitSlotsForSubmit` throws when a chosen visit time has gone ("One or more selected visit times are no longer available."), so Send does nothing and says nothing. Mobile shows that sentence as a notice.
- Customer `features/project-request/view/parts/visit-plan-chooser.tsx`: with no priced tier it says "Your request still sends, and it costs nothing", but the flow then blocks Send (`VISIT_PLAN_NOT_CHOSEN`) and the server requires a plan for A5 (`m2_visit_plan_required`). Mobile ports the copy as it is.
- Customer `features/project-request/view/where-when-screen.tsx`: the start-date `DateSheet` takes its defaults, so a visit-first request (custom furniture, consultations) opens a sheet titled "Start from" with "The first day you need the crew." — crew wording on a project visit. Mobile ports it as it is.

## Found while porting the address dialog (29 Nov 2026)

- Customer `features/crew/view/crew-address-picker.tsx` and `features/requirement/view/requirement-address-picker.tsx`: neither passes `updateError` to `AddressStage`, so a failed "Save address" in the dialog's edit mode says nothing — the button stops spinning and the old address stays. Mobile ports it as it is.
- Customer `features/booking/view/address-stage.tsx`: the `locationAction` copy says "Your browser will ask for permission", which is wrong inside the app; mobile says "Your phone will ask for permission". (Only shown on the no-`addNew` path, which no M2 screen uses.)

## Found while matching the service page (8 Dec 2026)

- Customer `features/session/view/site-header.tsx`: the header is marked `sticky top-0`, but at 360px on a service page it scrolls away with the page. The app keeps its header pinned.

## Partner Stays (17 Dec 2026)

- Partner `/stays/visits` in `features/stays/view/stay-visits-workspace.tsx` still offers booking and cancellation for every accepted visit. The booking endpoint leaves the visit accepted and sets `booked_at`. The Partner app shows Booked and links to Bookings once this happens.

## Found while matching the Stays page (10 Dec 2026)

- Customer `app/(flow)/stays/[slug]/page.tsx`: the fixed Enquire / Visit bar is `z-30`, but the mobile bottom nav is `z-50`, so on a phone the nav covers it. Only each room type's own Enquire button reaches the sheet, and Visit is not reachable from the page. The app lays its tab bar out below the screen, so its Enquire / Visit bar sits above the tabs and works.

## Found while matching the account pages (9 Dec 2026)

- Partner `features/profile/view/partner-documents-view.tsx`: the "Back to Profile" link goes to `/me` (Account), not `/me/profile`. Ported as it is.
- Partner `features/session/partner-shell.tsx`: the header logo links to `/me/documents` for an approved phone partner, not `/home`. The app keeps the logo going Home.
