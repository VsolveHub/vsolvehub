# Audit of the work after Claude’s Stays handoff

The working branch is `feat/stays-monetisation-main` in `D:\web\VSolveHub app\vsolvehub`. The starting point was Claude’s pasted handoff for the 17 December 2026 Stays brief and an already dirty worktree with both staged and unstaged changes. The OpenAPI contract was already at 1.146.0. This record identifies the subsequent Codex edits from the work session. A diff against `HEAD` also includes earlier work.

## Baseline I verified

- Claude’s `%TEMP%\final_be.log` ended with 470 passes and four failures. The failing assertions and fixtures are listed below.
- The first Partner Expo run passed the 24 Stays suites. The catalog suite failed four checks because three room labels lacked Telugu and Hindi entries. The missing entries also caused the placeholder comparison to throw in both languages.
- Claude’s `%TEMP%\vt2.log` recorded 3,880 Vitest passes across 453 files. The earlier web lint and workspace typecheck results came from Claude’s handoff. I confirmed the workspace typecheck log and did not rerun the web gate. Customer Expo results were limited to the focused suites Claude reported.

## Changes after the handoff

| File | What I changed |
| --- | --- |
| `backend/apps/stay/services.py` | Changed `public_properties` to evaluate sharing, attached bathroom, current and dated availability, AC, food, layout, and furnishing through the same active room type. Property-wide AC, food, layout, and furnishing values can satisfy the corresponding criterion. When room filters are present, price bounds and period apply to that same room type. Price-only searches still use the listing starting price. Claude had already implemented `with_unit_starting_price` in `room_management.py`. I reused it and removed the additional property-wide price check for combined queries. |
| `backend/tests/stay/test_partner_flow_audit_fixes.py` | Extended the existing regression. A cheaper single room cannot qualify an expensive double or AC room for a maximum price. A double whose nightly rate meets a minimum can qualify even when a different room makes the listing’s starting price lower. |
| `backend/tests/foundation/test_slugs.py` | Updated the stay test to expect `pg-in-madhapur`, a unique suffixed slug, and a stable slug after changing the private title. The rental test now uses the existing `LISTABLE_ASSET` fixture data for the photo and pickup address that publishing requires. |
| `backend/tests/locations/test_nearby_browse.py` | Replaced the assertion on a guest-visible private title with listing IDs. Gave the two nearby listings distinct prices and made the outside-radius listing cheaper than both. The assertions now prove that price ordering applies within the radius and that the cheaper distant listing is excluded. |
| `backend/tests/partners/test_stay_host_track.py` | Updated the first-listing test to assert `PENDING`, approve the listing via `moderate_property`, then check public listing visibility. The test still starts with an approved Stays host and does not create a capability request. |
| `frontend/mobile/apps/partner/src/i18n/catalogs/stays-rooms.ts` | Added Telugu and Hindi translations for `stays.rooms.photoUnavailable`, `stays.rooms.managedFloor`, and `stays.rooms.floorsAndRooms`. |
| `frontend/mobile/apps/partner/src/features/stays/view/listing-setup.test.tsx`, `partner-stays-screen.test.tsx`, `property-card-parity.test.tsx`, and `stay-bookings-list.test.tsx` | Configured test-local TanStack Query clients with `gcTime: Infinity` for the applicable query and mutation caches. Earlier Jest runs stayed alive after reporting results. The final run exited cleanly. |
| `docs/stays-brief-implementation.md` and Claude’s project memory `stays-brief-completion.md` | Replaced stale verification status with the observed results, commands, and outstanding checks. |

The production-code edits from this session were the backend browse query and the Partner Expo translation catalog. The existing invoice, refund, alerts, unlock, V Coins, generated contract, website, and Expo dependency changes came from the earlier worktree.

## Verification I ran

| Check | Result |
| --- | --- |
| Fresh combined PostgreSQL backend run | 474 passed in 301.78 seconds |
| `backend\scripts\quality-static.cmd` | Ruff format and lint, strict mypy, migration drift and OpenAPI drift all passed. OpenAPI reported 30 enum naming warnings, one assignment serializer type hint warning, and zero errors. |
| Partner Expo Stays and catalog Jest run | 113 passed across 25 suites. The process exited cleanly with `--detectOpenHandles`. |
| Partner Expo TypeScript | Passed. I ran typecheck once before pytest and again near the end. The second run briefly overlapped pytest despite the handoff’s instruction to keep them sequential. Both commands completed successfully. |
| Partner Expo UI guard | Failed in Application’s `review-step.tsx` and existing Rides files. No Stays finding was reported. |
| `git diff --check` for the touched paths | Passed. Git reported line-ending normalization warnings for two existing LF files. |

### Reproduction commands

Run the backend commands from `backend`.

```powershell
.\scripts\quality-static.cmd
.\.venv\Scripts\python.exe -m pytest tests/stay tests/foundation/test_slugs.py tests/locations/test_nearby_browse.py tests/partners/test_stay_host_track.py tests/test_list_pagination.py tests/commerce/test_ops_money.py tests/commerce/test_financial_alerts.py tests/commerce/test_refund_after_partner_paid_alert.py tests/pricing/test_refund_gst.py tests/loyalty/test_checkout_funding.py tests/mobile/test_partner_stays.py --create-db -q --tb=short -p no:cacheprovider --no-cov
```

Once pytest finishes, run the frontend commands from `frontend`.

```powershell
pnpm --filter partner-mobile typecheck
pnpm --filter partner-mobile test --runInBand --silent --detectOpenHandles src/features/stays src/i18n/catalogs/catalogs.test.ts
node mobile/scripts/ui-guard.mjs partner
```

## What I’d ask Claude to review

1. **Starting price displayed after filtering.** The filter can accept a ₹2,000 double while the listing card still displays its cheaper single room as the starting price. Price sorting also still uses the property’s starting amount. Confirm whether the card and sort should use the matching room’s price and period.
2. **Price-period semantics.** The filter compares the selected unit’s starting period. A unit offering both monthly and nightly prices can be excluded from a nightly search when monthly wins the existing period priority. Confirm whether the intended contract is “starting period” or “offers this period.”
3. **Cross-room combinations.** The regression explicitly covers sharing, AC, and price bounds. Exercise combinations with food, layout, furnishing, bathrooms, and dated availability, including a property with relevant features split across different room types and a property with a relevant property-wide answer.
4. **Review assumptions in the test changes.** Confirm the anonymous slug is intentional, the existing rental fixture matches the publish requirements, and first-listing moderation is expected for a host with an approved Stays application. Recheck Telugu and Hindi labels in context.

Browser and Expo Go smoke tests remain pending. The SAC code is pending the CA’s decision. The working tree remains uncommitted.
