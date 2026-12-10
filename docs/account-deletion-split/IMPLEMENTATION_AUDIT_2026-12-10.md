# Customer account deletion: implementation audit

**Date:** 10 December 2026
**Status:** built — owner verification pending. Not committed, not deployed.
**Plan:** [CUSTOMER_DELETION_PLAN.md](CUSTOMER_DELETION_PLAN.md), all four decisions as recommended.

## 1. Findings from the earlier audit

| # | Finding | Now |
|---|---|---|
| H1 | No way to deletion from the phone profile menu | Fixed: "Privacy" row on web and app |
| H2 | Open crew or project work did not block deletion | Fixed |
| H3 | Job applications kept name, phone, resume link | Fixed |
| H4 | Parcels and stays kept names and phones | Fixed |
| H5 | Backend must deploy before the websites | Release step, section 6 |
| H6 | The committed backend deletes both accounts | Fixed in the working copy; live once deployed |
| M1 | Held requests could starve the hourly run | Fixed |
| M2 | Holds on Operations-filed requests never retried | Fixed, including already stuck rows (migration) |
| M3 | Assistant chats and ride positions kept | Fixed |
| M4 | Screen promised an exact date | Fixed: "on or after" |
| M5 | Public deletion page not committed | Updated; still needs committing |

## 2. What changed

### Screens (website and app)

- Profile menu: **Privacy** — "Your data, or delete your account".
- Pending deletion shows its date, or that it is on hold.
- Closed dialog: "We will delete it on or after <date>. Unsettled money can delay this."
- Refused because of open work: explains, and offers **View my bookings**.
- Cancelled request: "This request was cancelled. Your account was kept."
- Shared wording: `frontend/packages/query/src/account-deletion.ts`.

### What now blocks deletion (added)

| Account | Blocks | Does not block |
|---|---|---|
| Customer | Any sent request that is not closed | Drafts, closed requests, warranty |
| Partner | Engagement pending start, active, completing or disputed | Completed, warranty, closed, cancelled, or one whose request is already closed |

### What erasure now removes (added)

| Record | Removed | Kept |
|---|---|---|
| Job applications | Name, phone, email, cover note, resume link, attachments | The application, as "Deleted user" |
| Rides | Addresses, route line, GPS trail; positions rounded to about 1 km | Fare, area, times |
| Parcels | Both names and phones, building, unit, instructions | The delivery |
| Stays | Guest name and phone, messages to hosts | Dates, amounts |
| Assistant | All chat messages and saved context | An empty session row |

Deleting only the Partner account touches none of these.

### Operations queue

- Requests never tried go first, then the one tried longest ago.
- A system hold no longer keeps an operator's name, so it is retried.
- Found while building: the hourly run could overwrite an operator's hold, or revive a cancelled request, if the operator acted mid-run. Fixed.

## 3. Checks run

| Check | Result |
|---|---|
| TypeScript: customer, partner, admin, api-client, both mobile apps | Pass |
| TypeScript: `@vsolve/query` | 1 error in `m2-quotes.test.ts`, not touched by this work |
| ESLint on changed web and app files | Pass |
| Customer website production build (maps key check skipped) | Pass |
| App UI guard (`customer-mobile` lint) | **Fails** on Rides screens and the earlier uncommitted account rebuild; none of the files edited here |
| Ruff on changed backend files | Pass |
| Ruff, whole backend | 36 errors, same count as before this work |
| mypy `apps common config` | 6 errors in `foundation/views.py` and `mobile/middleware.py`, not touched |
| Missing migrations | None |
| API contract | Identical, no regeneration needed |
| New database queries against local Postgres (made-up user, rolled back) | Run without error |
| `/delete-account`, `/account`, `/account/privacy`, `/privacy` on the dev server | HTTP 200 |

**Not done:** no test was run (owner rule), and the signed-in screens were not clicked through in a browser or on a phone.

Migration `identity/0010` was applied to the local development database.

## 4. Open gaps

1. **Quote requests and projects cannot be cancelled from any screen.** The endpoint `POST /api/v1/requirements/{id}/cancellation/` exists, but no customer, partner or Operations screen calls it. Crew bookings do have cancel buttons. A customer with an open quote request or project is now refused and told to contact support, who also have no button. Some close by themselves when the needed-by date passes. **Recommended next task:** add "Cancel request" to the customer's request page.
2. **Text inside project requests is not erased** (description, answers, photos). A separate Operations retention command handles it and erasure does not call it.
3. Review text, review photos and SOS records are kept.
4. The Partner apps still say only "bookings" when open projects are what block deletion.

## 5. Tests to run

```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest tests/identity tests/requirements/test_account_closure.py tests/rental/test_account_closure.py tests/stay/test_account_closure.py

cd ..\frontend
pnpm vitest run apps/customer/features/account packages/query/src/account-deletion.test.ts
pnpm --filter customer-mobile exec jest src/features/account
```

New or extended: `test_account_scrub.py`, `requirements/test_account_closure.py`, `test_account_deletion.py`, `stay/test_account_closure.py`, `account-deletion.test.ts`, `privacy-requests.test.tsx`, `profile-overview.test.tsx`, `account-home.test.tsx`, `privacy-screen.test.tsx`.

### Click-through (about 10 minutes)

1. Phone width: Profile → Privacy → Delete my account → confirm → date shown → signed out.
2. Sign in again: the request shows as cancelled.
3. With an open booking: refused, and **View my bookings** works.
4. A number with both accounts: delete Customer, Partner stays signed in.

## 6. Release order

1. Run the tests and click-through.
2. Commit on a branch, files by name. The tree also holds unrelated Partner and Stays work.
3. Back up the database.
4. Deploy the backend and run migrations (`0009`, `0010`).
5. Then the websites. Never before step 4: they send a header the old backend blocks.
6. Then the apps.
7. Confirm the hourly deletion task runs, and set the Play Store deletion URL to `https://www.vsolvehub.com/delete-account`.
