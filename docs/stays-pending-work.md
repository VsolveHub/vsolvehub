# Stays: work not done (for the next developer)

Written 18 December 2026, after the room and configuration audit fixes. Everything else from that
audit is built; availability by date was left on purpose.

## 1. Availability by date (audit issue #8)

**Problem.** Guests see a room as available only if its status is `AVAILABLE` right now
(`unit_looks` in `backend/apps/stay/serializers.py`). A room marked booked has no end date, so it
is hidden for every future date, even one that is free from next week. The date-aware check
`_verify_unit_availability` in `backend/apps/stay/services.py` runs only in the online-booking mode,
which is off at launch (`STAY_ENQUIRY_ONLY_LAUNCH = True`). It also counts switched-off rooms in its
capacity.

**What is missing.**
- A date on the room for when a booking ends (for example `Room.booked_until`), filled from the
  enquiry's `check_out` when the host confirms, and optional for a walk-in.
- A product decision on what guests see: hide, or show "Available from {date}".
- Customer web and Expo changes. `visibleLooks` in `frontend/apps/customer/features/stays/looks.ts`
  and `frontend/mobile/apps/customer/src/features/stays/looks.ts` drop any look with no room free
  today.
- Release must clear the date; the capacity check must ignore switched-off rooms.
- A migration, an OpenAPI change (regenerate the contract), and tests.

## Photo rule inside `submit_property` (optional follow-up)

The partner publish and submit endpoints now refuse with `room_photo_required` while any photo set
that has rooms has no photo (`assert_rooms_have_photos` in `backend/apps/stay/services.py`, called
from `PartnerPropertyActionView`). The service function `submit_property` itself still accepts a
property with only a building photo, because about 51 tests call it directly with that setup. Moving
the rule into `_assert_publishable` needs those fixtures to get a room photo first.

## Behaviour changes from the audit fixes

- Editing an older private-room type that was priced per bed saves it as per room, and the editor says so.
- Per-bed pricing is checked only when the basis or the capacity changes, so older rooms can still have their price or facilities edited as they are.
- Booking an enquiry into another room type checks that the party fits; a room of the type the guest asked about is not re-checked.
- Lowering a room type's capacity is refused while any of its rooms is booked, or while open
  enquiries ask for more guests than the new limit.
- A room can move to another configuration of its own room type, but not while booked or while it
  has a live online booking.

## Tests

Run on 19 December 2026 at the owner's request. All Stays tests pass:

- Backend, from `backend`: `.\.venv\Scripts\python.exe -m pytest tests/stay -q --no-cov`
- Web, from `frontend`: `pnpm exec vitest run apps/partner/features/stays`
- Expo, from `frontend`: `pnpm --filter partner-mobile test -- stays`

The test settings now run with `STAY_ENQUIRY_ONLY_LAUNCH = False` (production keeps it on), so the
reservation mechanics stay under test. Tests that need the closed launch set it themselves.
