# 0032 — Stays enquiry-only launch (partner setup + publish)

Status: **Proposed** (Claude, 2026-12-08). Codex implements and publishes.

Owner decision 2026-12-08: Stays launch is **enquiry + visits only**. No guest payment, no host
plans or boosts. Ops checks a host's **first** listing only. Website first, apps later.

Consumer: partner website `/stays` (setup wizard at `/stays/properties/{id}/setup`, Stays home,
rooms board) and Operations `/operations/stays`. Role: approved partner with the A9 stay capability
(partner routes) / Operations staff (ops routes). Everything below extends endpoints that already
exist on branch `stays/enquiry-launch`. No new resource except `rooms/bulk`.

The wizard only uses: `POST properties`, `PATCH properties/{id}`, property media, `PUT floors`,
`POST properties/{id}/units`, `PATCH units/{id}`, unit media, `POST units/{id}/rooms/bulk`,
`PATCH`/`DELETE rooms/{id}`, `PUT visiting-hours`, `POST properties/{id}/publish`. It does **not**
call `/inventory`, `/booking-policy` or `/spaces/{id}`.

## 1. Room type prices (Unit)

Add to `CreateUnitRequest`, `PatchedUpdateUnitRequest`, `PartnerUnit` and the public unit shape:

```json
{
  "prices": [
    { "period": "MONTH", "amount_paise": 650000 },
    { "period": "NIGHT", "amount_paise": 40000 }
  ],
  "price_basis": "PER_BED",
  "deposit_paise": 1000000,
  "custom_features": ["Study table", "Rooftop access"]
}
```

- `prices`: 1–5 items, unique `period` in `HOUR | DAY | NIGHT | WEEK | MONTH`, `amount_paise`
  1..100 000 000. Order kept as sent; the first item is the headline price.
- `price_basis`: `PER_BED` (shared room, each bed priced) or `PER_ROOM`. Default `PER_ROOM`.
- `deposit_paise`: optional, ≥ 0, shown to guests as information only. Default 0.
- `custom_features`: optional, ≤ 10 strings, each trimmed 2–30 chars, case-insensitive dedupe.
- When `prices` is sent, `nightly_rate_paise` becomes optional and is stored as `prices[0]` for
  legacy readers. When only `nightly_rate_paise` is sent (old clients), `prices` =
  `[{period: property price_period, amount}]`.
- Read: existing units with no stored prices return
  `[{period: <property price_period>, amount_paise: nightly_rate_paise}]`.
- Changing prices or basis re-derives every bookable space of that type (per bed for `PER_BED`).

Errors (400, field-keyed): `prices` empty / duplicate period / bad amount;
`custom_features` too many / too long.

## 2. Rooms always belong to a priced room type, and are always bookable

- `POST /api/v1/partner/stays/properties/{id}/units` with `room_numbers` + `room_floors` creates
  the rooms **and** their spaces (beds = `sharing_count` when `PER_BED`, one ROOM space
  otherwise).
- New: `POST /api/v1/partner/stays/units/{unit_id}/rooms/bulk`

  ```json
  { "floor": "1st floor", "numbers": ["101", "102", "103"] }
  ```

  → `201` with `Room[]`. 1–50 numbers, each 1–40 chars. Atomic: all or none. `floor` must be one
  of the property's `managed_floors` (or empty). Duplicate in the property →
  `400 {"code": "room_number_taken", "numbers": ["102"]}`. Creates spaces like above.
- Existing `POST units/{unit_id}/rooms` (single) also creates spaces. No room is ever created
  without a room type, and no room is left with `space_count = 0`.
- Space label: ROOM/UNIT spaces carry no copy of the room number (today "G-101 · G-101");
  beds are "Bed 1", "Bed 2"….

## 3. Floors

`PUT properties/{id}/floors {"floors": [...]}` removing a floor that still has rooms →
`400 {"code": "floor_has_rooms", "floor": "1st floor", "room_count": 4}`. Rename = remove + add is
not supported; the UI deletes empty floors only.

## 4. Custom amenities (Property)

`PatchedUpdatePropertyRequest`, `CreatePropertyRequest`, `PartnerProperty` and the public property
gain `custom_amenities: string[]` (≤ 15, trimmed 2–30 chars, case-insensitive dedupe).
The fixed amenity booleans in `structured_fields` stay as they are.

## 5. Publish and the first-listing check

- `publish` no longer requires `structured_fields.stay_platform.enabled`. It requires: ≥ 1 active
  room type with prices, ≥ 1 room, plus the existing publish rules (photos etc.). Missing →
  `400 {"code": "listing_incomplete", "missing": ["room_types" | "rooms" | "photos" | ...]}`.
- A host with **no approved stay property yet** → `moderation_status = PENDING`.
  Ops `approve` → `APPROVED` and the host is trusted (reuse or rename
  `PartnerProfile.paid_stays_trusted_at`). A trusted host's later properties → `APPROVED` at once.
  Edits to a live property never send it back to review.
- Reject → `REJECTED` + `moderation_reason`; host edits and publishes again → `PENDING`.
- Data migration: hosts who already own an `APPROVED` property are trusted.
- `PartnerProperty` gains read-only `review_on_publish: boolean` = publishing this property now
  would go to `PENDING`. The wizard's last step says "We check your first listing" when true.

## 6. Online booking stays off

`PUT properties/{id}/booking-policy` with `enabled: true` →
`400 {"code": "stay_paid_reservations_closed"}` while `stay_payments_enabled()` is false. The public
property then reports booking disabled, so guests always see enquiry + visit.

## 7. Host plan badge

`GET /api/v1/partner/stays/subscription` returns `200` with no active plan (not `404`) when the
host has none. The partner UI shows "Free plan" from that response. No purchase UI ships.

## Not in this proposal (Codex part 2, customer website)

Public `starting_price {period, amount_paise} | null` (first period present in order MONTH, WEEK,
NIGHT, DAY, HOUR; lowest amount in it), enquiry `price_period` validated against the room type's
prices, estimate = amount × length (× guests when `PER_BED`). Codex owns both sides of that.

## Recovery the UI shows

| Code | Partner UI |
|---|---|
| `room_number_taken` | Marks the listed numbers in the rooms input |
| `floor_has_rooms` | "Move or delete its N rooms first" on that floor chip |
| `listing_incomplete` | Jumps to the first missing wizard step |
| `stay_paid_reservations_closed` | Not reachable from the UI (no booking settings step) |
