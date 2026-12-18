# Stays: room configuration work, what changed

Written 19 December 2026. Covers the duplicate-configuration feature, the 11-issue audit fixes, the
follow-up gap fixes, and the test repairs. Everything is built on web (`frontend/apps/partner`) and
Expo (`frontend/mobile/apps/partner`). What was left out on purpose is in
[stays-pending-work.md](stays-pending-work.md).

## 1. Duplicating a configuration

A host can copy a configuration, change a few things and save it as a new one.

- Bathroom: the editor and the server now agree on "Attached bathroom" / "Shared bathroom". Older
  saved values ("Attached", "Shared") are still accepted and mapped.
- Photos: a copy reuses the photos already attached to a unit of the same property (they had no
  upload record, so the copy was refused).
- Names: copies are numbered once ("AC Garden 2", never "AC Garden 2 2"). The name follows the
  facilities until the host types their own. A duplicate name is caught in the form.
- Errors: the web showed a generic message for a server refusal. It now shows the server's own
  words (Expo already did).
- Retry: after a partial failure the form no longer creates the configuration twice, and fills in
  only the missing rooms.

## 2. Audit fixes (issues #1 to #11, except #8)

| # | Fix |
|---|---|
| 1 | A room can move to another configuration of its own room type. Refused while booked or while it has a live online booking (`room_booked`, `room_has_bookings`, `room_type_invalid`). |
| 2 | "Add rooms" on a configuration opens the form with that configuration already chosen (Rooms page and setup screen). |
| 3, 7 | Moving an enquiry to another room type checks the party fits (`too_many_guests`) and re-quotes it (`price_period_not_offered` if the period is missing). The enquiry's photo set follows the room. |
| 4 | Per-bed pricing needs a bed per guest and is refused on private-room stays (`price_basis_invalid`). Checked only when the basis or capacity changes, so older rooms stay editable. |
| 5 | The web editor can retry a partly created configuration (see section 1). |
| 9 | Publishing needs a photo for every photo set that has rooms. The apps list the missing ones and disable Publish. The partner API refuses with `room_photo_required`. |
| 10 | Lowering a room type's capacity is refused while any of its rooms is booked (`capacity_has_bookings`) or open enquiries ask for more guests (`capacity_has_enquiries`). |
| 11 | The room-number range count matches on web and Expo. |
| 8 | Not built. See `stays-pending-work.md`. |

Existing data is handled gently: confirming an enquiry into the room type the guest asked about is
not re-checked, and an older private-room type priced per bed is saved as per room, with a note in
the editor.

## 3. A bug fixed on the way

Removing a room that had bed or room spaces crashed with a protected-key error (`delete_room`).
It now clears the room's spaces first, and refuses with `room_has_bookings` if the room has booking
history. Regression test: `test_removing_a_room_removes_its_priced_spaces_too`.

## 4. Where the code is

Backend (`backend/apps/stay/`): `room_management.py` (`move_room_to_configuration`, legacy
bathroom), `services.py` (`_assert_price_basis_fits`, `_assert_capacity_change_allowed`,
`_requote_enquiry`, `confirm_enquiry`, `assert_rooms_have_photos`, `delete_room`), `serializers.py`
(`UpdateRoomSerializer.unit_id`), `views.py` (photo gate on submit/publish).

Contract: version 1.141.0 (`config/settings/base.py`, `contracts/openapi/CHANGELOG.md`,
`v1.yaml`, generated `schema.d.ts`).

Frontend, both apps, same file names: `view/room-management-model.ts`, `view/configuration-editor.tsx`,
`view/configuration-actions.tsx` (new), `view/rooms-inventory.tsx`, `view/rooms-workspace.tsx`,
`view/listing-setup.tsx`, `i18n/catalogs/stays-setup.ts` (en, te, hi), and `view/configuration-copy.test.ts`
(new). Web also changed `queries.ts` and `stays-rooms.ts`; Expo also changed `room-management-sheets.tsx`.

## 5. Tests

Run on 19 December 2026. All Stays tests pass:

- Backend, from `backend`: `.\.venv\Scripts\python.exe -m pytest tests/stay -q --no-cov`
- Web, from `frontend`: `pnpm exec vitest run apps/partner/features/stays`
- Expo, from `frontend`: `pnpm --filter partner-mobile test -- stays`

About 85 older backend tests were already failing before this work, because the code had moved on in
the 8 December enquiry launch. They were repaired, not weakened. Expectations changed only where the
code changed on purpose:

- A host's first listing now goes to review, and approval trusts the host for later listings.
- Every property takes enquiries, whatever its booking mode.
- Units must have a price list; the enquire and add-room APIs take the newer request shapes.
- Online inventory calls (`add_inventory`, `update_space`) are closed; subscription plans are not
  offered and do not gate publishing.

Two settings and helpers support this:

- `backend/config/settings/test.py` sets `STAY_ENQUIRY_ONLY_LAUNCH = False` so the reservation code
  stays under test. Production keeps it on. Tests for the closed launch set it themselves.
- `backend/tests/stay/live.py` has `publish_live`, which publishes a property and approves it, for
  tests that need a live listing.

Still failing outside Stays (not touched by this work): about nine tests in `tests/ops_reports`,
`tests/commerce/test_ops_money.py`, `tests/foundation/test_slugs.py` and
`tests/commerce/test_refund_cancel_ledger.py`. Causes seen: duplicate phone numbers in fixtures, an
empty plan dropdown, and the rental publish rules wanting a photo and an address.
