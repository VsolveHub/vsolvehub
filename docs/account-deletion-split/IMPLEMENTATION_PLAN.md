# Separate Customer and Partner account deletion

**Status:** built in December 2026, owner verification pending. Not committed or deployed.

## As built

Sections 1 to 7 are the original plan. Where they differ from this section, this section is right.

| Plan | Built |
|---|---|
| New `AppAccount` table | Not added. A Partner account is a `PartnerProfile`; a Customer account is any `CustomerProfile` or existing customer activity. Partners from before this change may hold an empty one, which stays until they delete it too |
| `app` field at sign-in, plus a header | The `X-Vsolve-App` header only |
| `403 account_closed` | A closed account is treated as signed out, so clients need no new error handling |
| Data backfill | None needed; accounts are derived from existing rows |
| Phase 0 shipped first | Not shipped separately; the full change covers it |

Owner decisions applied: old history is hidden after signing up again, a suspended, declined or
offboarded partner cannot rejoin by deleting, and the grace period is unchanged.

Deleting the Customer account also deletes the job seeker profile and uploaded resumes, files
included.

Main files: `identity/accounts.py`, `identity/account_archive.py`, `identity/account_deletion.py`,
migration `identity/0009`. Tests: `backend/tests/identity/test_account_separation.py`.

## 1. Goal

One phone number can hold a Customer account and a Partner account. Deleting one deletes only that
one. The other keeps working.

| Action | Result |
|---|---|
| Delete Customer | Customer data erased. Partner account untouched and signed in. |
| Delete Partner | Partner data erased. Customer account untouched and signed in. |
| Delete the only (or last) account | That data erased, plus phone number, name and email. |
| Sign up again after deleting | A new, empty account. Old records do not reappear. |
| Sign in to one app while the other is pending deletion | The pending deletion is not cancelled. |

## 2. Why it fails today

| Problem | Where |
|---|---|
| The request carries no account type | `identity/serializers.py:342` |
| Erasure always wipes partner data and the shared identity | `identity/account_deletion.py:655-657` |
| Filing a request signs out everything and takes the partner offline | `identity/account_deletion.py:348-349` |
| Any sign-in cancels the request | `identity/services.py:403` |
| Bookings and money checks cover both sides | `identity/account_deletion.py:132-228` |
| Every sign-in creates a customer profile and role | `identity/services.py:317-343` |
| The server is never told which app is calling | both OTP verify serializers |
| A surviving partner profile stays `OFFBOARDED` and cannot reapply | `partners/services/application.py:183-191` |

## 3. Design

### 3.1 One login, two accounts

`User` stays as the login (one per phone number). A new model records each account:

```
AppAccount
  user        FK User
  app         CUSTOMER | PARTNER
  status      ACTIVE | PENDING_DELETION | DELETED
  opened_at   datetime
  closed_at   datetime, null
  unique (user, app)
```

- A Customer account opens on the first Customer app sign-in.
- A Partner account opens when the partner profile is created.

### 3.2 The apps identify themselves

- OTP verify (web and mobile) accepts `app: customer | partner`.
- Every API call sends the header `X-Vsolve-App`.
- A call for an account that is pending or deleted returns `403 account_closed`. Sign-in, sign-out
  and privacy endpoints are exempt.
- A call for an account that never existed opens it (Customer only).

### 3.3 Sessions

`.env.example` for both websites points at `api.vsolvehub.com`, and session cookies are scoped to
the issuing host. One browser therefore appears to use one session for both websites. Confirm this
on production before building.

So a session records which apps use it (`uses_customer`, `uses_partner`). Deleting an account
removes that app from its sessions, and a session is revoked only when no app is left on it.

### 3.4 Keeping old records after deletion

Tax records must be kept, but a new account must start empty. When one account is erased and the
other survives:

1. Create an inactive, anonymous "archive" user.
2. Move the deleted side's records to it.
3. Scrub the personal details on them, as erasure does today.

For Partner, this is mainly repointing `PartnerProfile.user`, which also solves the rejoin problem.
For Customer, it covers every table with a `customer` or `rider` reference.

This is preferred over filtering old records by date, which would need a filter on every history
query and would leak data wherever one was missed.

When the erased account is the last one, no archive user is needed: the user itself is anonymised,
as today.

### 3.5 What each deletion touches

| | Customer | Partner | Last account only |
|---|---|---|---|
| Profile | `CustomerProfile` | `PartnerProfile`, business and employer details | `User` phone, name, email, `is_active`, password |
| Role | `customer` | `partner` | all remaining roles |
| Data | saved addresses, carts | KYC documents, photo, location, payout account, listings, rentals, stays | sign-in codes, devices, communication preferences |
| Push | `CustomerPushSubscription`, `PushDevice(app=customer)` | `PartnerPushSubscription`, `PushDevice(app=partner)` | `PushNotificationPreference` |
| Blocks on open work | bookings as customer, rides as rider | bookings as partner, host or captain | |
| Blocks on money | wallet balance | partner balance, owed either way | |
| Goes offline | no | yes | |

## 4. Phases

Each phase can be released on its own, in this order. Paths are under `backend/apps/` unless shown.

### Phase 0: stop the data loss (small, do first)

- In `erase_account` and `deletion_holds`, add a hold when the user has both a partner profile and
  customer activity. Such requests wait for Operations.
- List the deletion requests already pending. Operations asks each person which account they meant.
- Test: a user with both accounts is held, not erased.

**Done when:** no request can erase two accounts.

### Phase 1: data model

- Add `AppAccount`.
- Add `PrivacyRequest.scope` (`CUSTOMER`, `PARTNER`; null for ACCESS requests).
- Replace the constraint `identity_one_open_erasure_per_user` with one per `(user, scope)`.
- Add `UserSession.uses_customer` and `uses_partner`.
- Backfill:
  - Partner account for every user with a partner profile.
  - Customer account for every user with customer activity (booking, address, wallet, cart or
    Customer push device), and for every user with no partner profile.
  - A partner who only ever got the automatic customer profile gets no Customer account.

**Done when:** migrations apply on a copy of production data and the backfill counts are reviewed.

### Phase 2: sign-in and access

- `identity/serializers.py`, `mobile/serializers.py`: accept `app`.
- `identity/services.py`:
  - `provision_login_user` creates the customer profile and role only for `app=customer`.
  - The signup referral reward fires when the Customer account first opens.
  - `create_authenticated_session` records the app, sets the matching active role, and cancels only
    that app's pending deletion.
  - Signing in to a deleted account reopens it with a new `opened_at`.
- Add the `account_closed` check and allow `X-Vsolve-App` in CORS.
- Without `app` (old mobile builds): behave as today and cancel any pending deletion. Keeping data
  by mistake can be fixed; erasing it cannot.

**Done when:** a Partner app sign-in creates no Customer account.

### Phase 3: deletion engine (`identity/account_deletion.py`)

- First, check that database constraints and triggers allow records to move to the archive user,
  especially wallet, loyalty and payout ledgers. If any ledger forbids it, stop and revise 3.4.
- Split `_open_booking_count` and `deletion_holds` by scope.
- `request_account_deletion(scope=...)`: close only that app's sessions; go offline only for
  Partner.
- `cancel_deletion_on_sign_in(user, app)`: match the scope; send the notice to that audience.
- Split `_erase_identity` into `_erase_customer`, `_erase_partner` and `_erase_shared`.
- `erase_account`: run the scoped cleanup, then either archive (another account survives) or run
  `_erase_shared` (last account).
- Lock the user row so two deletions finishing together cannot both skip the shared cleanup.
- Remove the Phase 0 hold.

**Done when:** the test matrix in section 5 is written.

### Phase 4: API, contract and Operations

- `POST /auth/privacy/requests/` accepts `scope`; responses include it.
- Without `scope`: use the only account if there is one. With two, return
  `409 account_scope_required` with a message to update the app or use the website. Never delete
  both.
- Operations: show the scope in the queue, require it when filing for someone, and show only that
  scope's holds (`identity/operations_views.py`,
  `frontend/apps/admin/features/privacy-requests/`, the customer record screen).
- Regenerate `contracts/openapi/v1.yaml` and the client; add the changelog entry.

### Phase 5: web (`frontend/`)

- Send `app` at sign-in (`packages/query/src/session.ts`) and the header from each app's API client.
- Customer: `apps/customer/features/account/` (`queries.ts`, `view/privacy-requests.tsx`).
- Partner: `apps/partner/features/profile/` (`queries.ts`, `view/delete-account-panel.tsx`),
  `features/application/view/account-menu.tsx`.
- Show pending state only for this app's request.
- Handle `account_closed`: show the closed screen with a way to sign in again and restore. Do not
  call sign-out if the other website shares the session.
- Wording, for example: "This deletes your Partner account only. Your Customer account stays."
- Update the public Partner deletion and privacy pages. I found no Customer deletion page; Google
  Play expects one for each app, so add it.

### Phase 6: mobile (`frontend/mobile/`)

- `packages/core/src/auth/use-mobile-otp-flow.ts`: send `app`. Send the header from both apps.
- Customer: `features/account/queries.ts`, `view/privacy-screen.tsx`.
- Partner: `features/account/delete-account-screen.tsx`, `privacy-queries.ts`,
  `features/application/view/delete-account-dialog.tsx`, `app/(app)/apply/_layout.tsx`.
- Same wording and states as web.

### Phase 7: release

1. Back up the database.
2. Deploy the backend (it still accepts old clients).
3. Deploy both websites.
4. Release both mobile apps.
5. Once adoption is high, raise the minimum app version, then make `app` and `scope` required.

## 5. Tests

Backend, in `tests/identity/test_account_deletion.py` and `tests/mobile/`. Run every row in both
directions (delete Customer, delete Partner):

| Case | Expected |
|---|---|
| File a request | Other account's sessions stay valid; partner stays online when Customer is deleted |
| Erase | Other account's profile, data, push devices and phone number unchanged |
| Other side has open bookings or money | Does not block |
| This side has open bookings or money | Blocks |
| Sign in to the other app during the grace period | Request stays pending |
| Sign in to the same app | Request cancelled |
| Shared web session | Survives for the other app |
| Sign up again after erasure | Empty account, no old history |
| Delete the second account | Phone, name and email erased |
| Both pending at once | Whichever runs last erases the shared details |
| Old client, one account, no `scope` | Deletes that account |
| Old client, two accounts, no `scope` | `409`, nothing changed |
| Partner offboarded by Operations | Cannot rejoin by deleting and signing up again |

The last row needs a new rule: keep a keyed hash of the phone number of any partner suspended or
offboarded by Operations, and refuse a new Partner account for that number.

Frontend: update the existing delete-screen tests to assert `scope`, the new wording and the closed
state.

Per `AGENTS.md`, the owner runs the tests. Agents run `backend\scripts\quality-static.cmd`,
`pnpm lint` and `pnpm typecheck`.

## 6. Risks

| Risk | Handling |
|---|---|
| Moving records fails on a protected ledger | Checked at the start of Phase 3, before other work depends on it |
| Backfill misjudges who has a Customer account | Review counts on a data copy; the rule only skips profiles with no data |
| Old apps cannot say which account to delete | Refuse when ambiguous; raise the minimum version later |
| Erasure cannot be undone | Phase 0 first, backup before release, try on staging with a two-account user |

## 7. Decisions for the owner

| Question | Proposed answer |
|---|---|
| Should old history be hidden after signing up again? | Yes |
| Can someone suspended as a Partner delete and rejoin? | No |
| Is the grace period the same for both account types? | Yes, unchanged |
| Who builds the backend and mobile parts? `AGENTS.md` assigns them to Codex and the Mobile developer | Needs your direction |
