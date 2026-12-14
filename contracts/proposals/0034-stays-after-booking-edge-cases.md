# 0034 — Stays booking and availability v1

Status: **Built — owner verification pending** (14 Dec 2026, contract 1.140.0). Final plan
agreed with the client on 14 Dec 2026 (single source of truth for inventory added the same day).
Where the build differs from the plan below, "As built" (next) wins. Fixes the
existing booking lifecycle instead of building a new booking system. Builds on 0033 (contact
unlock and host plans). The paid hotel reservation flow (`StayReservation`) keeps its screens,
statuses and payments; only the way it takes a room changes (section 1).

## As built (differences from the plan)

- **Paid reservations keep their own dated records.** `StayReservation` (and unallocated
  `UnitReservation`) still hold their space by their own dates; they are not copied into
  `StayInventoryHold`. Instead every writer (enquiry, visit, manual, paid reserve) takes the
  `Unit` row lock (`inventory.lock_unit`; `platform.reserve` locks property then unit), and every
  check reads offline holds *and* paid records through `apps/stay/inventory.py`
  (`room_conflict`, `free_rooms`, `free_count`, `space_conflict`, `spaces_free_of_offline`).
  One lock and one read path give the same guarantee without migrating the payment flow.
- **Search without dates does no booking filter**: a room booked today may be free next month.
  `GET /stays?check_in=&check_out=` leaves out room types with nothing free for those dates.
  Enquiring for dates when every room of the type is taken is `400 dates_unavailable`.
- **Auto-complete runs on the move-out day** (check-out is the leaving day, so the stay has
  ended), not the day after.
- **Booking actions use the booking id** (the hold): `POST /partner/stays/bookings/{id}/{action}`
  and `POST /ops/stays/bookings/{id}/{action}`, not `{source}/{id}`.
- **Booking an enquiry without naming a room** (older apps) takes the first room of the
  enquiry's type free for the dates; `room_required` only if none is.
- `Room.status` is never written as `BOOKED` any more; the room payload derives it (whole room,
  or every bed, taken today). `Unit.is_active` means "a room is switched on";
  `available_count` is rooms free today, refreshed on every change and hourly.
- Existing `BOOKED` rooms were turned into holds by migration `0035_rooms_to_holds`: an enquiry's
  own dates; a visit or walk-in without dates becomes open-ended (monthly) or one night flagged
  `needs_dates` (nightly) so the host sets the real move-out.
- Web: partner Booked / Past stays tabs with booking cards and "+ Add booking", room lists show
  each room's booked dates, the plan strip on stays Home; customer status labels, "You can
  review after you move in on …" and more reviews; Ops Bookings and Reviews tabs. The customer
  search page has no date picker yet (the API accepts dates); mobile is the Mobile developer's.

## 0. What is wrong today (audit, 14 Dec 2026)

- A booked room has no dates. `Room.status = BOOKED` from the moment the host taps Booked until
  someone frees it, so it counts as taken for every date, and a room type with every room booked
  drops out of search entirely (`sync_unit_rooms` sets `is_active = available > 0`).
- A booked enquiry never ends: it stays `CONFIRMED` after `check_out`; there is no completed or
  no-show state. Freeing the room (`release_room`) does not touch the enquiry.
- Ops can only list enquiries; nobody can complete, cancel or mark a no-show from the console.
- `expire_stale_stay_enquiries` and `expire_stale_stay_visits` are not on the beat schedule.
- Reviews open the moment a host taps Booked (before move-in); a paid reservation that is only
  `CONFIRMED` can review; `create_enquiry` has no own-property check, so a host can book and
  review their own listing; reviews outlive cancelled bookings; reviewer's full name is public;
  Ops cannot hide a review; the detail page returns every review unpaginated.
- Hosts cannot record a walk-in or phone booking without a guest account.

## 1. One source of truth for inventory

This is the main architectural decision. Every booking source writes one kind of row, and every
reader asks one function:

```
Online reservation ─┐
Enquiry booking ────┤                                  ┌─ Customer search / detail
Visit booking ──────┼─▶  StayInventoryHold + hold_inventory()  ─┼─ Partner dashboard
Manual / walk-in ───┘     (dates · overlap · status)   └─ Ops console
```

### The hold

```
StayInventoryHold   room, space (null = whole room), bed (null = whole room), property, unit,
                    check_in, check_out (exclusive; null = open-ended monthly stay),
                    status (ACTIVE | RELEASED),
                    source (RESERVATION | ENQUIRY | VISIT | MANUAL),
                    reservation (null) · enquiry (null) · visit (null) · manual (null)
```

- Exactly one of the four links is set (check constraint). The hold only says "this room / bed
  is taken on these dates"; the booking record (reservation, enquiry, visit, manual booking)
  keeps its own lifecycle and releases its hold when it ends.
- Paid reservations keep their flow and statuses; `create_reservation` takes its room / bed
  through the same function instead of its own overlap query, and releases the hold on cancel,
  payment expiry, no-show and check-out. Unallocated paid reservations (unit-level
  `UnitReservation`, no room chosen) keep counting against the unit as today.

### One function writes, one function reads

- `hold_inventory(room, space, check_in, check_out, source, link)` is the only way to take a
  room. In one transaction it locks the `Room` row (`select_for_update`), checks the dates are
  valid, the room is switched on, and nothing active overlaps (a whole-room hold clashes with
  any hold in the room; a bed hold clashes with the same bed or a whole-room hold), then inserts.
  Concurrent requests for the same room queue on the lock: one wins, the other gets
  `room_dates_taken`. `extend_hold` and `release_hold` go through the same lock.
- **Database backstop:** two `ExclusionConstraint`s with `daterange(check_in, check_out, '[)')`
  where `status = ACTIVE` — on (`space`, range), on (`room`, `bed`, range) for bed holds and on
  (`room`, range) for whole-room holds (the pattern `assignments` already uses). It catches the same bed or the
  same whole room booked twice even if a code path skips the function; "bed against whole room"
  cannot be written as a constraint, so for that the room lock is the guarantee.
- "Today" and every date rule use India time (`timezone.localdate()`).
- `free_inventory(unit | property, check_in, check_out)` is the only read: rooms switched on,
  minus active holds overlapping the dates, minus unallocated unit holds. Search, the property
  page, the partner room manager, "+ Add booking", extend, and the Ops console all call it.
  Without dates it means "from today".
- Half-open ranges: leaving 20 Dec and moving in 20 Dec do not clash.
- A room type leaves search only when `free_inventory` is 0 for the dates asked.

### Shared rooms: book a bed or the whole room

A room type's `sharing_count` says how many separate tenants share one room. "Double sharing" in
a PG or hostel is a room with 2 beds let to 2 tenants who usually don't know each other, each
paying for their own bed (Lakeview "Double sharing AC"). A hotel room, a private PG room and a
flat have `sharing_count = 1` and are always let whole.

| Room type | A booking takes | Example |
|---|---|---|
| `sharing_count = 1` (hotel, private room, flat) | The whole room | Hotel room 204 for a couple |
| `sharing_count > 1` (PG / hostel sharing) | **One bed by default** | Ravi takes bed A in room 101; bed B stays bookable |
| `sharing_count > 1`, host chooses "Whole room" | Every bed in the room | Two friends take room 101 together |

- Beds are numbered per room (A, B, C … up to `sharing_count`); a hold carries `bed`.
- A bed hold clashes with the same bed or a whole-room hold; a whole-room hold clashes with any
  hold in the room. Strangers are never put into a hotel or private room, because those types
  never offer beds.
- Guests booking online keep choosing a room type; the host picks the room and bed when marking
  Booked (or the paid flow's `StaySpace`, which already has `BED` / `ROOM` / `UNIT` kinds).

### Room switch

`Room.status` keeps only `AVAILABLE` / `UNAVAILABLE` (maintenance, temporary closure), set by
hand and separate from bookings. `BOOKED` stops being a stored room status; the room manager
shows "Booked 21 Dec – 20 Jan · Ravi" from holds. Switching a room off stops new bookings and
keeps the ones it already has (the host is shown them: "2 bookings stay on this room"). Deleting a
room with active holds is refused (`room_has_bookings`).

### Validation

`check_out > check_in` when given; move-in at most 12 months ahead; where a property has numbered
rooms a booking needs a room (`room_required`), and a bed in a sharing room unless the host
chooses whole room.

### Open-ended monthly stays

- Monthly stays (PG, hostel, flat) may have **no move-out date**. The hold runs from move-in with
  no end, so the bed or room stays taken until the host completes the stay with a move-out date.
- Nightly stays (hotels) always need a move-out date (`check_out_required`).
- An open-ended stay is never auto-completed and gets no "extend" reminder; **Extend stay**
  becomes **Set move-out** for it. A later booking on that bed or room is refused until a
  move-out is set.
- The booking card shows "From 21 Dec · no move-out date".

## 2. Lifecycle

```
Enquiry / visit / manual  →  BOOKED  →  COMPLETED
                                     ↘  CANCELLED  (before move-in)
                                     ↘  NO_SHOW    (guest never arrived)
```

- Upcoming / ongoing are read from dates, not stored.
- `StayEnquiry.Status` gains `COMPLETED` and `NO_SHOW`; `StayVisit.Status` gains `COMPLETED`
  and `NO_SHOW` for booked visits. Both are exposed **everywhere these statuses appear**: the
  OpenAPI enums, partner enquiry and visit lists and filters (Booked / Closed tabs), the
  customer's "My enquiries" and "My visits", the Ops enquiries and visits lists, notifications,
  and ops reports. Paid reservations already have `CHECKED_OUT` and `NO_SHOW`.
- Every move out of `BOOKED` releases the hold in the same transaction.

## 3. Host actions (booking card, shown only when they apply)

| Action | Rule |
|---|---|
| **Extend stay** / **Set move-out** | New (or first) move-out date; refused with `room_dates_taken` if it overlaps another booking |
| **Complete stay** | Normal or early checkout: `check_out` becomes today (if earlier), room is free from then |
| **Cancel booking** | Before move-in only; releases the dates |
| **Didn't move in** | On or after move-in day; releases the room from today |

The existing "Booked" button on an enquiry and on a visit now asks for move-in, move-out and
room, and creates the booking.

## 4. Manual bookings ("+ Add booking")

On the partner Bookings dashboard (`/stays/enquiries`, Booked tab), for walk-in, phone and
direct offline guests:
- Required: **guest name, mobile number, room (and bed in a sharing room, or "whole room"),
  check-in, and check-out for nightly stays**; check-out optional for monthly stays; note
  optional.
- Stored as `StayManualBooking` (property, room, guest_name, guest_phone, dates, status,
  created_by, note) and its hold, through `hold_inventory` like every other source, so a manual
  booking and an online reservation can never take the same room, even at the same moment.
- No guest account; no notification to the guest; no review.
- Same actions afterwards: extend, complete, cancel, didn't move in.
- Payment the host collects stays outside VSolve: no payment attempt, no ledger entry.

**Own property:** a host cannot create a *customer* enquiry, visit, reservation or review on
their own property (`own_property`) — the existing visit check is added to `create_enquiry`,
`create_reservation` and reviews. Manual bookings are the host's tool for genuine offline guests
and are allowed; one whose mobile number is the host's own is refused (`own_property`).

## 5. Automation (existing Celery beat, hourly unless noted)

| Job | When |
|---|---|
| Expire unanswered enquiries | Hourly (existing task, now scheduled) |
| Expire outdated visit requests | Hourly (existing task, now scheduled) |
| Remind host to extend | 3 days before move-out, once per booking (not for open-ended stays) |
| Auto-complete | On the move-out day (check-out is the leaving day); never for open-ended stays |
| PG review request | 7 days after move-in, once, if eligible |
| Hotel review request | After completion / check-out, once |

Availability never waits on these jobs: a booking past its move-out frees the room by date even
if auto-complete has not run.

## 6. Ops controls

On the Stays tab in the console, a Bookings list (all sources) with **Extend, Complete,
Cancel, No-show**. Every Ops action requires a reason, is written to the existing audit log, and
notifies the host and (when there is one) the guest. No dispute system in v1.

## 7. Reviews

| Guest | Can review? |
|---|---|
| Unlocked contact, sent enquiry, visited only | No |
| Booked, move-in in the future | No |
| Monthly stay (PG, hostel, flat) started (today ≥ move-in) or completed | Yes |
| Nightly stay completed (enquiry or visit `COMPLETED`, paid `CHECKED_OUT`) | Yes |
| Cancelled or no-show | No |
| Own property | No (`create_enquiry` and review both refuse `own_property`) |

- One review per guest per property (unchanged).
- Shown as first name and last initial.
- `StayReview.status` `PUBLISHED` / `HIDDEN` with reason: hidden automatically when its booking
  is cancelled or no-show; Ops can hide and restore. Counts, averages and rating sort use
  published reviews only.
- Reviews on the property page are paginated (`/stays/{id}/reviews`, cursor, 10 per page).
- The property page explains when the button is off: "You can review after you move in on 21 Dec".

This trusts the host's booking and the move-in date; it does not prove the guest physically
stayed (no check-in verification in v1).

## 8. Partner Home shows the plan

The stays Home dashboard (`stay-home.tsx`) gets the same plan strip as `/stays`: plan name
(Free Host / Growth Host), "n of limit active properties", end date or grace notice, and
Upgrade / Renew. Featured slots stay on `/stays`. Reuses `PlanPanel` data
(`/partner/stays/subscription`), compact variant.

## 9. Edge cases

| Case | Behaviour |
|---|---|
| Two people book the same room at once (any mix of online, enquiry, visit, manual) | Room row lock: one succeeds, the other gets `room_dates_taken`; exclusion constraint as backstop |
| Extension overlaps another booking | Refused |
| Guest leaves early | Complete stay; remaining dates free |
| Guest never arrives | Didn't move in |
| Host forgets to complete | Auto-complete the day after move-out |
| Host forgets to extend a long stay | Reminder 3 days before; or book it open-ended |
| Open-ended stay blocks a later booking | Refused until the host sets a move-out |
| Hotel booking without a move-out | Refused (`check_out_required`) |
| Invalid dates | Refused (`invalid_dates`) |
| Room under maintenance | Not offered for any date |
| Scheduler down | Availability still correct from dates |
| Booking without a room where rooms are numbered | Refused (`room_required`) |
| Paid reservation already holds the room or bed | Offline booking refused for those dates, and the reverse |
| Bed booked in a shared room | Other beds stay free; a whole-room booking is refused |
| Room deleted with active bookings | Refused (`room_has_bookings`) |
| Room switched off with future bookings | Allowed; existing bookings stay, no new ones |
| Host enquires, visits, reserves or reviews own property | Refused (`own_property`) |
| Host adds a manual booking | Allowed, unless the guest mobile is the host's own |

## 10. Migration of existing data

- Each live paid reservation with a room or bed gets an active hold for its dates. If two
  overlap (possible today, there is no database rule), the older keeps its hold and the newer is
  listed for Ops to move or cancel; it cannot get a hold, or the new constraint would fail.
- Each `Room` with `status = BOOKED` becomes a whole-room hold (today's behaviour): linked to an
  enquiry with dates → those dates; a monthly stay with no dates → open-ended from `booked_at`;
  a nightly stay with no dates → flagged `needs_dates` ("Set the dates for this booking"); a
  clash with an existing hold → flagged instead of created. The host can change it to one bed.
- Those rooms go back to `AVAILABLE` (availability now comes from holds).
- Nothing is live yet, so this only affects dev and demo data.

## 11. API changes (contract bump)

- `GET /partner/stays/bookings` (every source, by tab), `POST /partner/stays/bookings` (manual),
  `POST /partner/stays/bookings/{id}/{extend|set-move-out|complete|cancel|no-show}`.
- Enquiry and visit "book" endpoints take `room_id`, `check_in`, `check_out`.
- `GET /ops/stays/bookings`, `POST /ops/stays/bookings/{id}/{action}` (reason required).
- `GET /stays/{id}/reviews` (paginated); `POST /ops/stays/reviews/{id}/{hide|restore}`.
- `GET /stays` and detail: availability for `check_in` / `check_out` when given.
- `StayEnquiry.status` and `StayVisit.status` gain `COMPLETED` and `NO_SHOW` in every schema
  that exposes them; room payload gains `bookings` (current and next); error codes
  `room_dates_taken`, `room_required`, `bed_required`, `check_out_required`, `invalid_dates`,
  `room_has_bookings`, `own_property`. Bookings carry `bed` and `whole_room`; `check_out` is
  nullable for monthly stays.

## 12. Order

1. Booking foundation: `StayInventoryHold`, `hold_inventory` / `free_inventory`, both
   constraints, paid reservations moved onto it, migration.
2. Booking management: statuses, host actions, manual booking, Ops controls.
3. Automation: schedule expiry jobs, completion, reminders, review requests.
4. Reviews: eligibility, hide/restore, privacy, pagination.
5. Frontend: partner booking cards and Add booking, Home plan strip, customer search dates and
   review rules, Ops bookings and reviews. Mobile by the Mobile developer.
6. Tests: lifecycle, concurrent online + manual booking of one room, bed vs whole-room,
   open-ended stays,
   permissions (own property), edge cases above.

## 13. Not in v1

Guest OTP check-in/checkout, occupancy verification, automatic monthly renewals, dispute
management, review replies and reporting, dynamic pricing, occupancy analytics, a separate
booking service.
