# Expo Stays merge parity audit — 18 December 2026

Scope: the mobile gaps introduced by integrating commit `6362776d`, compared with the current website. This is not a certification of every screen in both portals.

## Implemented

| Item | Files | Result |
| --- | --- | --- |
| Owner contact consent | `frontend/mobile/apps/partner/src/features/stays/view/property-card.tsx` | Matches website: prompt only on approved, unarchived properties without consent. No withdrawal action after agreement. Existing first-publish flow asks once and starts unchecked. |
| Price presentation | `frontend/mobile/apps/partner/src/features/stays/view/plan-panel.tsx` | Plan cards show base price with + GST; featured options and Home summary use the same website format. Zero GST omits the suffix. Checkout continues using server payment attempts and totals. |
| Plan emphasis | Same plan panel | Only plans with the highest positive included featured-slot count are highlighted, matching the website. |
| Localized wording | `frontend/mobile/apps/partner/src/i18n/catalogs/stays-plans.ts` | English, Telugu and Hindi price/consent text updated to match web; obsolete withdrawal and Growth pitch text removed. |
| Model integration | `frontend/mobile/apps/partner/src/features/stays/model.ts` | Restored local fields and the generated reservation schema alias lost during the earlier merge conflict resolution; retained the updated action type without stop-sharing-contact. Restored awaiting-approval status mapping. |
| Migration graph | `backend/apps/stay/migrations/0041_merge_documents_and_featured_slots.py` | Empty merge migration joins local document and incoming featured-slot branches without rewriting either history. |

## Already supported through the API

- Monthly, quarterly and annual plan periods, server prices and room/property limits.
- Growth/Premium included featured-slot counts and 7-day/30-day featured options.
- Trial visibility follows server eligibility. Ending the Starter trial offer requires backend migrations; existing trial subscriptions retain their status.
- Retired owner/customer contact plans and featured-slot downgrade/purchase corrections are backend behavior, consumed by the apps.
- First-publish consent is already ported. New properties inherit owner consent on the server.
- Operations rule editing remains in the Operations website. The commit's browser logout routing changes do not apply to native navigation; Expo uses its own auth-store logout flow.

## Verification performed

Commands below ran in `frontend/mobile/apps/partner` unless otherwise stated. Local installed executables were used after pnpm's automatic dependency verification attempted an installation and failed. No dependency reinstall was needed.

| Command/check | Actual result |
| --- | --- |
| `node_modules/.bin/jest.cmd --runInBand --forceExit --silent src/features/stays` | 24 suites passed; 109 tests passed. |
| Customer app: `node_modules/.bin/jest.cmd --runInBand --forceExit --silent --runTestsByPath src/features/stays/view/contact-owner-card.test.tsx src/features/stays/view/contact-packages.test.tsx` | 2 suites passed; 9 tests passed. |
| `node_modules/.bin/tsc.cmd --noEmit` | Passed after restoring the model changes. |
| ESLint on changed mobile model, components, tests and catalog | Passed with no errors or warnings after removing the unused icon import. |
| Backend MigrationLoader with `config.settings.test`, no database connection | `detect_conflicts()` returned `{}`; single Stay leaf `0041_merge_documents_and_featured_slots`; project state constructed successfully. |
| `git diff --check` | Passed. |
| Search mobile Stay code/catalogs for removed action and withdrawal help keys | No remaining matches. |
| `node ../../scripts/ui-guard.mjs partner` | Failed on existing application review/Rides rule violations outside the changed Stay files. No Stay files reported. |

Regression coverage includes first-publish consent, sharing eligibility, absence of withdrawal, archived/unapproved cards, monthly/quarterly/annual price changes and checkout period, zero GST, featured-option and Home price wording, disabled trial visibility, and highest-slot plan emphasis. The broader suite also covers bookings, reservations, rooms, enquiries, visits and Home.

Jest initially passed but retained asynchronous handles; the final runs used `--forceExit`. Those runs establish passing assertions, not that all test handles are cleaned up.

## Remaining verification limits

- No Expo Go phone/emulator session or visual screenshot comparison was performed. Pixel-level equivalence, native payment completion and live API behavior remain unverified.
- The migration graph was checked in memory. Database migrations were not applied and no production settings/data were changed.
- Portal-wide UI guard is not green because of the unrelated violations listed above.
- No commit, push or deployment was made by this task. Existing local work remains in the working tree.
