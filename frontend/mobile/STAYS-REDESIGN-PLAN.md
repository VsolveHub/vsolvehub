# Partner Stays parity implementation

Source of truth: `frontend/apps/partner/features/stays/view/rooms-workspace.tsx`,
`rooms-inventory.tsx`, `configuration-editor.tsx` and `room-management-model.ts`.

1. Add generated-contract API wrappers and copy the pure inventory model with Jest regressions.
2. Add Expo routes `/stays/properties/[propertyId]/rooms` and `/rooms/new`; navigate from the existing property card.
3. Port the dashboard, grouped configuration/floor inventory, search, availability filters, previews and status confirmations.
4. Port floor management and physical room editing, including returning from creation of a new configuration.
5. Port the five-section room editor, facilities, prices, selectable/custom names, uploads and floor inventory groups.
6. Use existing theme components and responsive columns on Expo web, safe keyboard-aware forms and actions above native navigation.
7. Run focused Jest tests, Partner mobile typecheck/lint and web/Android/iOS bundle checks. Record remaining device-only verification.

The existing Add property form is unchanged. No native dependency or backend change is needed.

## Implementation status

All seven steps are built. The new routes use shared React Native components for native and Expo web.
The original dashboard now navigates to the property rooms route instead of opening UnitSheet.
New API wrappers use generated schemas and invalidate both room management and the original property/summary caches.
Photo uploads use actual File/Blob values on web and URI/MIME descriptors on native.
Inspectors dock on the right at desktop width and remain bottom sheets on phones.

Validation completed:

- `pnpm --filter partner-mobile typecheck` and `pnpm --filter @vsolve/mobile-ui typecheck`.
- `pnpm --filter partner-mobile lint`: no errors; existing warnings in unrelated/legacy code remain.
- Focused Stays Jest tests: 8 suites, 25 tests passed (inventory model, API payloads/uploads,
  workspace states/navigation, editor creation/validation, floor guards, preview, selectors, busy actions,
  property actions, route chrome and responsive inspector actions). Including the existing shell
  regression suite: 9 suites, 32 tests passed.
- `pnpm --filter partner-mobile exec expo export --platform all --output-dir .stays-export`:
  web, Android and iOS bundled successfully. Temporary export removed after validation.
- Original `property-sheet.tsx` unchanged; no Next.js or backend files changed by this port.

Live authenticated browser and physical Expo Go verification remain pending. Check desktop and phone
widths, create a room type, create a differently priced configuration, upload photos, assign rooms across
floors, filter/group inventory, edit a room, book/release it, and return from configuration creation to
the Add room sheet. Check keyboard and Android back behavior on a phone.

## Visual parity correction

The dashboard and property cards now follow the website's layout, photo proportions, metric cards,
typography and wrapping action row. Room routes retain the full Stays header and navigation instead
of using the generic focused-screen chrome. Room pages use matching breadcrumbs, icons, filters,
count badges and inventory rows. Setup uses the website's header placement, option/checkmark layout,
photo upload tile and floating action card. Add property remains unchanged.

Expo web uses browser selects matching the website; native uses the same control chrome with the
platform-compatible sheet picker. Bundled font faces provide the brand font on Expo web when the
external font stylesheet cannot load. The optional logo weight prop applies only to the Stays shell.

Manually inspected rendered Expo dashboard, rooms and setup at a 375px viewport (including scrolled
inventory and facilities) and the rooms page at 1440px, with an isolated website reference at the same
phone width. These were temporary sample-data fixtures, removed before handoff; they do not verify
the live authenticated workflow or a physical Expo Go device. No horizontal overflow was observed.

## Stays Home parity

The separate Home dashboard now ports the website's earnings banner and content sheet: 28px grid,
responsive earnings typography, compact monthly metrics, 28px sheet corners, matching tally cards,
section headings, empty states, truncated record titles and dark text on the orange Manage rooms action.
Callback/visit groups show five previews and the website's All link; calling and navigation remain available.
The Home queries use generated contracts, the same actionable statuses and all cursor pages. Live-property
counts come from the server rather than counting every unarchived property as live.
Stays-only Home also uses the matching Stays header and navigation. Other Home workspaces are unchanged.

Validation: Partner typecheck and focused lint passed; 11 regression suites / 39 tests passed, and
Expo web, Android and iOS exports completed. The new tests are `stay-home.test.tsx` and
`stay-home-queries.test.ts`, included by the command below. Physical Expo Go visual verification
of this Home screen remains pending; no development server was started for these checks.

Run the focused regression files from `frontend`:

```powershell
pnpm --filter partner-mobile test -- --runInBand src/features/stays src/features/session/stays-chrome.test.ts src/features/session/shell.test.tsx
```

## Guest enquiries parity

- The Expo enquiries route now renders `view/stay-enquiries-workspace.tsx`, matching the website's
  heading, introduction, mobile section navigation, orange status pills, card spacing, inline New
  badge, dates, stay lengths and direct Call / Booked / Not available actions. Desktop navigation
  follows the website breakpoint. All colours and fonts use the existing website theme.
- `stay-enquiries-queries.ts` uses the generated paged enquiry contract and the website's server
  status filters, with an independent open count and cursor pagination.
- `view/portal-enquiry-details.tsx` ports the guest facts, call action, room selection, outcome forms
  and history. Quick booking and decline actions require confirmation; booking prefers an available
  room of the requested type. Saved outcomes refresh enquiries, room inventory and dashboard counts.
- Add property and the Next.js website remain unchanged by this enquiries update.

Validation: Partner typecheck and focused ESLint passed; the regression command above passed
12 suites / 48 tests. The nine enquiries tests cover loading/errors, list content, calling,
filter navigation, pagination, room selection, confirmed outcomes, Details and mutation failures.
Expo web, Android and iOS exports succeeded. Physical Expo Go visual verification remains pending;
no development server was started for these checks.

## Visit requests parity

- The Expo Visits route now uses `view/stay-visits-workspace.tsx`, matching the website's Visit
  requests heading and introduction, mobile section navigation, orange filter pills, white card
  and compact solid-border empty state. The generic dashboard heading and Add property action
  are absent from this route. Shared property creation is unchanged.
- Visit cards match the website's slot grouping, inline guest/status headings, phone and room
  details, guest messages, decline reason and Call / Decline / Accept actions. Accepted visits
  expose Cancel visit and Mark as Booked. All colours and typography use the existing theme.
- `stay-visits-queries.ts` ports the generated paged API, server status filters, independent tab
  counts and mutations. Room booking submits `visit_id`, prefers the requested room type and
  disables confirmation when there are no unbooked rooms. Decline supports the website's optional
  reason choices and Other note. Mutation errors remain visible inside open confirmations.
- Validation: typecheck and focused ESLint passed. The Stays regression command above passed
  14 suites / 61 tests, including ten Visits screen tests and three Visits API tests. Expo web,
  Android and iOS exports completed. The tests cover loading/errors, the empty state, tab counts,
  calling, accept/decline, room selection, no-room handling and pagination. Physical Expo Go visual
  verification remains pending. No development server was started.

## Money, Notifications and Me parity

- Stays partners now retain the website-style shared header on Money and Me. Money uses the
  website's four balance tiles (Ready, Clearing, On hold, On the way), the separate paid-so-far
  total, daily/monthly performance tiles, trend-before-account order, matching payout card and
  themed controls. Clearing and held balances use their separate generated server fields.
  Ledger entries retain booking links and source details rather than showing amounts alone.
- Notifications use the website's title, compact cards, orange unread dots, dates, individual
  clear controls and conditional Open/Mark read action. The optional `Sheet.portal` presentation
  removes the native handle and adds matching header/body spacing without changing other sheets.
  The list retains a measured maximum height to avoid the previous zero-height native list bug.
- Me matches the website's identity card and Account/Profile, Notifications, Work/Financials and
  Support sections. Availability is omitted for specialty-only partners, and Money is omitted for
  listing-only employers. Notification preferences are inline with mutable checkboxes and locked
  Account Security. Native permission recovery is preserved, including the honest Expo Go notice.
  The settings heading opens the full notification settings screen, where native job alert tools,
  diagnostics, account deletion, terms and privacy remain reachable. WhatsApp's inline control
  follows the deployment feature flag. New document/section labels have en/te/hi catalogue entries.
- Validation: Partner and mobile-ui typechecks passed; focused Partner ESLint and Partner/UI guard
  checks passed. The command below passed 18 suites / 76 tests. The suite includes balance category
  amounts, section order, payout navigation, Me navigation/permissions, notice dismissal and inline
  checkbox saving/security locks. A pre-existing Visits test emits React act warnings; assertions
  pass. Expo web, Android and iOS exports succeeded. Temporary export output was removed. No
  development server was started. Physical Expo Go visual comparison remains pending.

```powershell
pnpm --filter partner-mobile test -- --runInBand src/features/stays src/features/earnings/view/earnings-panel.test.tsx src/features/session/view/me-home.test.tsx src/features/session/stays-chrome.test.ts src/features/session/shell.test.tsx src/features/notifications/view/notification-panel.test.tsx src/features/notifications/view/partner-push-preferences-screen.test.tsx
pnpm --filter partner-mobile typecheck
pnpm --filter @vsolve/mobile-ui typecheck
pnpm --filter partner-mobile exec expo export --platform all --output-dir .partner-parity-export
```
