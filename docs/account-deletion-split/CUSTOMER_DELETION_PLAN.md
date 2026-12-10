# Customer account deletion: history and implementation plan

**Date:** 10 December 2026
**Status:** approved and built on 10 December 2026. See [IMPLEMENTATION_AUDIT_2026-12-10.md](IMPLEMENTATION_AUDIT_2026-12-10.md).
**Related:** [AUDIT_2026-12-10.md](AUDIT_2026-12-10.md) (current findings, referred to here as H1–M5), [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) (Customer/Partner separation, already built).

---

## Part 1. How it was implemented before

### 1.1 Timeline

| Date | Commit | What a customer saw | What actually happened |
|---|---|---|---|
| 5 Aug | `8db89b18` | Web: Privacy in the account nav. Button **"Delete my data"** → **"Request deletion"**. Dialog: "You cannot cancel this from here." | A request row and an audit event were saved. Nothing processed it. Nothing was deleted. |
| 6 Oct | `6cdadf0b` | App: a **Privacy** pill, and a red **"Delete my account"** row ("Ask us to erase your personal data") under "Support & Legal". Both opened the Privacy screen. | Same as above. |
| 21 Oct | `9b4595c3` | Profile redesign. **App:** the pill and the red row were both removed. **Web:** the nav was hidden on phones at `/account`, and the new menu had no Privacy row. | The screen still existed but had no direct way in on a phone. |
| 18 Nov | `213fcdcf` | **"Delete my account"**, a 30-day notice, "Your account is closed", then sign-out. | Real deletion: sessions closed, grace period, holds, hourly erasure, Operations queue. It deleted Customer **and** Partner data together. |
| Now | uncommitted | Wording says only the Customer account is deleted. App screen rebuilt to match the website. | Each account is deleted separately. |

Deletion has therefore **never been both easy to find and working** on phones: when the app had a clear entry, nothing was deleted; once deletion worked, the entry was gone.

### 1.2 Screen, old against current

| Part | First version (Aug web, Oct app) | Current working copy |
|---|---|---|
| Button | Delete my data | Delete my account |
| Confirm | Request deletion / Send delete request | Delete my account |
| What it promised | Remove what the law does not require us to keep | Closes now, deleted in 30 days, sign in to keep it, Partner account unaffected |
| Open bookings | "Not cancelled by this" | Refused until finished or cancelled |
| After confirming | Dialog closed, still signed in | Date shown, then signed out |
| Cancelling | Not possible | Sign in again |
| Statuses | Four; the app showed raw values and raw timestamps | Five, in plain words |

### 1.3 Verdict on reuse

| Old piece | Reuse? | Why |
|---|---|---|
| Old screen code | No | Predates real deletion; its wording would be false now |
| Old backend | No | It deleted nothing |
| November version | No | Deletes the Partner account too |
| Current working copy | **Yes** | Newest, and the only version that separates the two accounts |
| The app's visible delete entry | **Yes, the idea** | It is the one thing the old design did better |

### 1.4 What the current screen still gets wrong

| # | Problem |
|---|---|
| U1 | No way in from the phone profile menu (H1) |
| U2 | With a deletion pending it says "Already asked for on <date>. We will come back to you." It should show the deletion date |
| U3 | "We will delete it on <date>" ignores delays from wallet money or an Operations hold (M4) |
| U4 | "Finish or cancel your bookings first" gives no link to the bookings |
| U5 | A cancelled request always says "You signed in again", even if Operations cancelled it |

---

## Part 2. Implementation plan

### 2.1 Target flow

1. Profile menu → **Privacy** ("Your data, or delete your account").
2. **Your data** card → **Delete my account**.
3. Confirmation: what closes, the 30 days, how to keep it, the Partner account stays.
4. If work is open: refused, with **View my bookings**.
5. Otherwise: "Your account is closed. We will delete it on or after <date>." → **Sign out**.
6. Signing in again before then cancels it.

Same on the website and the app. The endpoint, API client and queries do not change.

### Phase 1: the entry (frontend, small)

| File (under `frontend/`) | Change |
|---|---|
| `apps/customer/features/account/view/profile-overview.tsx` | Add a `MenuItemLink` to `/account/privacy` with the Shield icon, between "Your documents" and "Devices" |
| `mobile/apps/customer/src/features/account/view/account-home.tsx` | Add the same row to **both** lists: phone (`router.push("/account/privacy")`) and wide screen (`setActiveSection("privacy")`) |
| `apps/customer/features/account/view/profile-overview.test.tsx` | New test: a Privacy link with `href="/account/privacy"` |
| `mobile/apps/customer/src/features/account/view/account-home.test.tsx` | New test: pressing Privacy opens `/account/privacy` |

**Done when:** at 360px, 768px and 1280px, web and app, the delete button is two taps from the profile page.

### Phase 2: screen wording (frontend, small)

Files: `apps/customer/features/account/view/privacy-requests.tsx` and `mobile/apps/customer/src/features/account/view/privacy-screen.tsx`. Put the shared sentences in `@vsolve/query` so the two cannot drift.

| Fixes | Change |
|---|---|
| U2 | Pending deletion: "Your account will be deleted on or after <`scheduled_for`>." |
| U3 | Closed dialog: "on or after", plus "Unsettled money can delay this." |
| U4 | Under the open-work error, a **View my bookings** link |
| U5 | CANCELLED: "This request was cancelled. Your account was kept." |

Update `privacy-requests.test.tsx` to match.

### Phase 3: backend safety (before release)

Paths under `backend/apps/`.

| Fixes | Change | Test |
|---|---|---|
| H2 open projects | In `identity/account_deletion.py` `_open_booking_count`, also count (a) `CustomerRequirement` that is neither `DRAFT` nor closed (Customer side), and (b) `Engagement` in `PENDING_START`, `ACTIVE`, `COMPLETING`, `DISPUTED` (Customer and Partner sides). Do **not** count `RateCardBooking.CONFIRMED`: it never moves on, so it would block for ever | Each blocks; closed ones do not |
| H3 job applications | In `_erase_job_seeker_data`: set `applicant_snapshot` to `{"name": "Deleted user"}`, blank `cover_note` and `resume_url` | Employer sees no personal data |
| H4 parcels and stays | New step in Customer and last-account erasure, before records move: `ParcelDetails` (rider) names → "Deleted", phones → "0000000000", building, unit, instructions → blank; `StayReservation` (customer) `guest_name`, `guest_phone` → blank | Fields cleared, bookings kept |
| M1 starved queue | Add `PrivacyRequest.hold_checked_at`; the worker takes never-checked requests first, then the least recently checked | With more held requests than the limit, a ready one is still erased |
| M2 stuck holds | `_record_system_hold` sets `handled_by = None` | A released request that hits a wallet hold is retried |
| Lint | Reformat migration `identity/0009` | Ruff passes on it |

Check while doing H2: a customer must be able to cancel every state that now blocks them (the cancel endpoints are under `requirements/<id>/…`). Where they cannot, Operations needs to close it.

### Phase 4: public page

- Commit `frontend/apps/customer/app/delete-account/`, the privacy-policy link and the sitemap entry.
- Add the job profile and resumes to "What we delete".
- Use `https://www.vsolvehub.com/delete-account` as the Customer app's deletion URL in Google Play.

### Phase 5: release

1. Commit on a branch. Stage files by name: the tree also holds unrelated Partner and Stays work. The app screen needs the new `account-kit.tsx`.
2. Back up the database.
3. Deploy backend and migrations.
4. Deploy both websites. **Never before step 3**: they send a header the old backend blocks, and every API call would fail.
5. Release both apps.
6. Confirm the hourly deletion task runs.

Erasure cannot be undone, so run section 2.3 on staging first.

### 2.2 Size

| Phase | Size | Needs |
|---|---|---|
| 1 Entry | Small | – |
| 2 Wording | Small | Phase 1 |
| 3 Backend | Medium; one migration | Decisions 2 and 3 |
| 4 Public page | Small | Phase 3 |
| 5 Release | Owner | All |

### 2.3 Acceptance checks

| Case | Expected |
|---|---|
| Phone web and app, from profile | Delete button reachable in two taps |
| Delete with no open work | Date shown, signed out |
| Open home visit, ride, stay, rental or project | Refused, with a link to bookings |
| Same number has a Partner account | Partner stays signed in, data intact |
| Sign in again within 30 days | Deletion cancelled, notice received |
| Wallet balance at the due date | Held; erased after it is cleared |
| After erasure | No name or phone on job applications, parcels or stays |
| `/delete-account` signed out | Loads |

### 2.4 Test commands (owner runs)

```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest tests/identity tests/rental/test_account_closure.py tests/stay/test_account_closure.py

cd ..\frontend
pnpm vitest run apps/customer/features/account
pnpm --filter customer-mobile exec jest src/features/account
```

### 2.5 Decisions needed

| # | Question | Recommendation |
|---|---|---|
| 1 | Menu entry: a "Privacy" row, or a red "Delete my account" row like the old app? | "Privacy" row with the subtitle "Your data, or delete your account": it matches the desktop nav and the public page's steps |
| 2 | Should an open project or request block deletion? Does warranty count? | Block on open ones; warranty does not block |
| 3 | Assistant chats and ride pickup/drop positions after deletion? | Delete the chat text; round positions to about 1 km, as saved addresses already are |
| 4 | `AGENTS.md` gives `backend/` to Codex and `frontend/mobile/` to the Mobile developer. May Claude change both for this? | Yes, for this work only |
