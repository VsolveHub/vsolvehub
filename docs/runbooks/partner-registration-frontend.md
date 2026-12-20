# Partner registration and job preferences

The partner website and Expo app use API 1.143.0. The website defines the six screens.
The app uses the same choices and server rules. Customer and Operations experience displays
need to ship alongside the new partner forms. The checklist below is for owner verification.

## Keep the overview and six existing screens

Use `frontend/apps/partner/features/application/model/steps.ts` and its existing editor, save
and progress logic. Keep each screen focused, with clear field labels, touch targets, a primary
action and inline errors. Preserve drafts and the current edit, review and resubmission paths.
Use the latest application version for each save. Handle conflicts by reloading, keeping the
partner's unsaved choices visible for review.

1. **About you** keeps name and uses single-select experience chips. Map under one year,
   1-2, 3-5, 6-10 and 11+ to `NEW`, `ONE_TWO`, `THREE_FIVE`, `SIX_TEN` and `ELEVEN_PLUS`.
   Send only `experience_band` when the partner chooses one. Preserve legacy exact years on
   unrelated saves. Put optional biography in the approved profile.
2. **Your work** keeps the current trade, service, crew and project selections. Keep
   `service_variant_ids` and `work_requests` distinct. Support mixed partners.
3. **Where you work** asks for one starting point using Find my area or place/PIN search.
   Confirm the location via reverse geocoding and choose 5, 10, 15 or 20 km. Send this
   `work_base` to POST /api/v1/partner/coverage-preview/ for an approximate list of nearby
   open areas. Allow a change of starting point or radius. Omit service_area_ids on these
   drafts. An uncovered PIN can be requested explicitly, up to five requests. Existing
   partners keep their saved areas until they confirm the change. The server checks the
   actual customer address against the saved base or the live instant location, including
   newly opened areas. A disabled area link still excludes the partner.
4. **Your hours** stays separate during registration. For fixed-price technicians offer
   scheduled jobs in confirmed hours or an explicit instant-only choice. Use day chips
   Monday through Sunday and one editable time range. Suggest Monday to Saturday, 9 AM to
   6 PM only on a fresh form. Support Sunday and retain advanced shifts, overnight work,
   dated exceptions and existing legacy schedules. Radius coverage uses one shared calendar. Explain that scheduled jobs are automatically
   assigned during saved hours even when offline. When scheduled is chosen and
   `scheduled_consent_at` is null, show an unticked agreement checkbox and keep Continue
   disabled until the partner ticks it. Send `scheduled_consent: true` with the save, after the
   hours. The server records the receipt and refuses submission, approval, resume and a switch
   back to scheduled without it. Instant-only needs no agreement. Do not show a per-job
   acceptance switch or a generic Skip button. Save weekly rules for each selected area. Set `instant_only` on the
   application. Use `working_hours_required` to validate progress. Always let an instant-only
   partner switch back. For crew/project-only or PIN-request-only drafts explain why no weekly
   schedule is required and allow Continue. Never create fake rules.
5. **Documents** remains a dedicated page. Follow `required_document_kinds` from the server.
   Put optional documents behind an expansion and preserve previously supplied files.
6. **Review and send** shows editable summaries, travel scope, timings and the assignment
   commitment. Show each required agreement and its version. Keep the required declaration
   and write one consent receipt per required document. Preserve the current submission API.

## Reuse existing endpoints

- Draft changes use `PATCH /api/v1/partner/application/`. Approved partners use
  `PATCH /api/v1/partner/me/` for `biography`, `work_base`, `instant_only`, `scheduled_paused`
  and `scheduled_consent`. `scheduled_consent` accepts only `true`. Both responses carry the
  read-only `scheduled_consent_at`. Resume stays disabled until it is set.
  Send base_postal_code and the three location fields together inside `work_base`. The two coordinates are decimal strings
  with up to six decimal places, and `travel_radius_km` is an integer. Read the base fields
  flat on both responses. Keep exact coordinates private and out of analytics.
- `GET /api/v1/partner/availability/` reads the schedule and PUT replaces it. Preserve
  exceptions and custom schedules when editing. Monday is 0 and Sunday is 6. Save hours
  before re-enabling scheduled jobs on an approved profile. For Take time off, PATCH the
  same URL with all of `starts_on`, `ends_on` and `on_leave`. Use local calendar dates,
  inclusive, up to 366 days. The phone picker lists the next 366 days including today. One day uses the same date twice. False clears days off for
  that range across active areas. Explain that existing commitments remain. Surface any
  special-hours conflict. Refresh schedule, profile and application state after writes.
- Keep Go online and heartbeat. Send real GPS accuracy with the full location and consent
  bundle on refresh. Remove any placeholder accuracy. The presence panel and the app-wide
  keep-alive both refresh GPS. They never prompt: the website asks only when the browser
  reports location as granted, and the app asks only in the foreground.
  Show actionable messages for `instant_block_reason` values `location_stale`, `on_leave`,
  `instant_paused` and `OFFLINE_FOR_SAME_DAY`. Use `instant_paused_until`, `server_now`
  and `background_reachable`. A reachable phone can still need a GPS refresh. Never
  require agencies to go online to receive leads.
- Keep current offer screens, payment and arrival flows. Use server deadlines for countdowns.
  Keep existing scheduled booking notifications and release actions. Keep visits, crew offers
  and quote invitations on their existing actions. The server chooses recipients and winners.
- Update every affected experience reader in the partner, customer and Operations surfaces.
  Render the translated band when present, otherwise the recorded exact years. Hide missing
  experience and never invent a number. Ship these readers before enabling band writes.

## Owner checks

From the frontend directory run the following.

- `pnpm.cmd exec vitest run apps/partner apps/customer packages/query`
- `pnpm.cmd --filter partner-mobile test --runInBand`
- `pnpm.cmd --filter customer-mobile test --runInBand`
- `pnpm.cmd --filter @vsolve/mobile-ui test --runInBand`

On staging, use the same partner on both clients. Save a Sunday-only week and reopen it.
Check that the scheduled agreement starts unticked and that Continue waits for it. Check that
Review shows it as agreed afterwards.
Confirm a second area never receives duplicate shifts. Switch to instant-only, then switch back.
Check that a day off and special hours survive a weekly edit. Deny GPS, request an uncovered PIN,
and check that existing travel settings stay unchanged. Confirm an agency receives enquiries while
offline. Check that a partner’s experience band appears without a made-up year count.
