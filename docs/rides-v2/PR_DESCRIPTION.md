# Rides v2

Branch `rides/v2` (from `main`). Built in the order of `docs/rides-v2/README.md` §4. The §2
decisions (D1–D11) are unchanged. Not merged: for review.

## What changed

**4.2 Notifications.** Every Rides and Pick up & Drop push now has its phone copy and is sent
(D3). A rider's notification tap opens the right ride; a captain's opens the right screen. The
offer copy says the real distances ("Pickup 1.2 km away, trip 4.5 km") and no longer says
"15 seconds".

**4.3 Offers ring like job offers (D1, D2).** A ride offer rings as a full-screen alert with
**Accept** and **Not for me** on the notification. An offer lasts 45 s (`RIDES_OFFER_SECONDS`,
default 45). The partner app handles a stale, answered or failed offer without a wrong "ended"
screen, and never opens two offer screens.

**4.4 Match by distance (D4).** Captains are listed by distance from the pickup whatever their PIN
(`rides:geo:{vehicle_type}`). The pickup's area still decides the fare card and "not served here".
A captain standing in a PIN with no rate cards now gets the offer (regression test).

**4.5 Search (D5).** New server endpoints `GET /geocoding/autocomplete/` and
`GET /geocoding/places/{place_id}/` (Google Places Autocomplete (New), signed-in only). Nearby
first within 50 km of the pickup, distance on each result, all of India for an Outstation drop.
Saved addresses and the rider's last drops (`GET /rides/recent-places/`) show before typing. One
search session per typing, started again after every pick.

**4.6 Activity (D6, D7).** Upcoming and Past, with a route thumbnail, captain name and photo,
vehicle and fare. A trip detail page with the map, route and times, the captain, the rating, the
fare breakdown, **Book again** and **Get help**. The Activity rows and the trip detail carry no phone
number (it was already hidden once a ride ends), and the plate shows its last 4 characters only
after the ride.

**4.7 Live ride.** One light map style on every Rides map; a captain card with photo and large
plate; the vehicle icon glides and turns, and the camera follows until the rider moves the map
(with a button to follow again); pulse rings and "We're still looking. You can cancel at any time."
while searching; a tick animation on Trip complete; Choose ride has a full-screen map, a vehicle
sheet you drag up, the route drawing in, placeholder rows while fares load and a small pop on the
chosen vehicle. All of it respects the phone's "remove animations" setting.

**4.8 Captain Trips.** The captain's history now shows each trip's earnings, route thumbnail,
the rider's first name and the rating received, with today's and this week's totals taken from the
same Earnings numbers.

**4.9 Operations: copy rate cards (D9).** **Copy to areas** on Rides → Rate cards: choose a source
and target areas, preview what would be created and what already exists, then confirm. Active
cards in a target are never overwritten; a repeat creates nothing; every confirmed copy is
recorded (who, when, from, to). One backend function (`copy_rate_cards`), Operations only.

**4.10** The three hex colours in `vehicle-icons.tsx` are theme tokens now (same colours).

## Contract

Version **1.138.0**. Changes are in `contracts/openapi/CHANGELOG.md`: new autocomplete, details
and recent-places endpoints; richer rider Activity rows; captain history rows are now `CaptainTrip`
(`earned_paise`, `rider_first_name`, `rating_received`, `route_polyline`); new rate-card copy
endpoint. The old `GET /geocoding/search/` is unchanged, so installed apps keep working.

## Tests

See `docs/taxi/TEST_REPORT.md` §7 for exact commands and results. In short:
- Backend, customer, partner, admin and core suites for the touched areas pass (numbers in the report).
- **Not done yet:** the full §6 run on the final commit (the test Redis on port 56379 was not
  reachable, so the four new captain Trips tests in `tests/rides/test_after_ride.py` have not run);
  `quality-static.cmd`; every phone check V1–V11.

### Failing, and not from this work (please confirm on `main`)
- Backend: 8 tests in `mobile/test_auth` (CSRF, 1), `notifications/test_whatsapp_webhook` (4),
  `notifications/test_onesignal_transport_and_reconciliation` (2), `mobile/test_offer_event_stream`
  (1). Seven are in the earlier Taxi report; `test_offer_event_stream` is not. None were run on `main` by me.
- Partner Jest: `stays/view/configuration-editor.test.tsx` (1).
- `pnpm lint` (`ui-guard`) on both apps fails on old Rides files; their counts equal `main`. The
  brief named only `vehicle-icons.tsx`, which is fixed.

## Screen recordings

Before and after, from a phone or emulator (not attached yet):
1. Captain: offer ringing with the screen locked, then **Accept** from the notification (needs 1.4.1).
2. Rider: Where to, with distance on results and saved and recent places before typing.
3. Rider: Activity (Upcoming and Past) and a trip detail page.
4. Rider: Choose ride (dragging the sheet, the route drawing in).
5. Rider: searching (pulse rings), the captain gliding on the map, and Trip complete.
6. Captain: the Trips list and its totals next to the Earnings screen.
7. Operations: Copy to areas, preview then confirm.

## Needs owner

Outside the paths in §5, or needing a decision:
1. `backend/config/settings/base.py`: throttle scopes `places` (90/min) and `place_details`
   (20/min), `PLACES_AUTOCOMPLETE_CACHE_SECONDS` (default 600) and the contract version bump.
2. `backend/apps/notifications/templates_registry.py` (offer copy) and
   `backend/tests/notifications/test_in_app_feed.py` (the documented context gained `pickup_km` and `trip_km`).
3. Customer: `notifications/model/feed.ts` (the RIDE kind) and its `push-routing.test.ts`;
   new route `app/(tabs)/rides/trip/[rideId].tsx` and its entry in `app/(tabs)/rides/_layout.tsx`;
   `packages/core/src/index.ts` (exports the places hooks).
4. Partner: `app/_layout.tsx` (uses `router.navigate` for `/rides/` links) and the offer routes
   under `app/(app)/rides/offer/`.
5. Partner tab label: the screen is now "Trips" but `workspace/registry.ts` still labels the tab "Rides".
6. Operations imports `useServiceAreas` from `features/areas` (read-only use).
7. `ui-guard` baseline (`frontend/mobile/scripts/ui-guard-baseline.json`) and the old Rides files that fail it.
8. Docs still mentioning the old geo key: `adr/0014-rides-v1.md` and `rapido/README.md`.
9. The app version is not bumped to 1.4.1; that is for the build.

Questions:
- **Search endpoints:** I added new autocomplete and details endpoints and left `/geocoding/search/`
  alone, so installed apps do not break. OK to remove the old one later?
- **Outstation:** only the drop searches all of India; the pickup stays near. Is that right?
- **Searching text:** "We're still looking. You can cancel at any time." Confirm the wording.
- **Marker animation:** the brief says Reanimated for the gliding captain; I used the map library's
  own animated marker, which animates natively on the map. Say if you want Reanimated anyway.

## Known gaps

- Nothing was tried on a real phone.
- The Kotlin changes for the full-screen alert (`modules/vsolve-job-alerts`) have never been
  compiled and there are no Android tests for them.
- The rider's Activity list and the captain's Trips list load only the first page.
- Right after a deploy, a captain who is already on duty is matchable again within 30 s (their next ping).

## Release notes (§8)

1. Database snapshot, then deploy the backend. Run migration `rides/0010_rate_card_copy`. Set
   `RIDES_OFFER_SECONDS=45` in `infra/.env.production`; recreate api, worker and beat. The Google
   key on the server must allow **Places API (New)**.
2. Publish the customer update (runtime 1.1.0) and the partner update (runtime 1.4.0).
3. Build partner **1.4.1** (full-screen ride alert; also the new Android Maps key in the EAS secret
   `GOOGLE_MAPS_ANDROID_API_KEY`) and upload to Play internal testing. Then V1 and V2 can be run.
