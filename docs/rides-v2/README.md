# VSolve Rides v2: make Rides feel like a real ride app. Your build brief

- Owner decides everything in this brief. You build it.
- Branch: **`rides/v2`**, cut from `main` (the commit that adds this file). One PR, `rides/v2` → `main`.
- Rides stays closed to the public: `RIDES_ACCESS=testers` in production until the owner launches.
- No timelines in this brief. Work in the order of §4.

---

## Contents

0. Read this first
1. Why this work
2. Decisions (all made, do not change them)
3. Rules for this branch
4. Order of work
   1. Study Uber (optional)
   2. Every Rides notification is actually sent
   3. Ride offers ring like home-service job offers (45 s)
   4. Match captains by distance, not by PIN
   5. Search like a ride app
   6. Activity: past and upcoming rides (customer)
   7. Live ride: captain card and animations (customer)
   8. Trips (captain)
   9. Operations: copy rate cards to other areas
   10. Clean-up the gates already found
5. Where you may write
6. Testing
7. Definition of done
8. After the merge (owner)

---

## 0. Read this first

1. **Every product decision is in §2.** Do not choose a different label, flow, number or rule. If
   something you need is not here, write it in the PR description under **Needs owner** and tell
   the owner. Do not decide it yourself.
2. **The earlier briefs still apply** (`docs/rapido/README.md`, `docs/parcel/README.md`,
   `docs/taxi/README.md`): Django decides everything, money is integer paise on the server, no fake
   data, never hand-edit the contract or the generated client, every state change is authorized,
   audited and idempotent, side effects go through the outbox and Celery, never log codes, phone
   numbers or exact locations, every feature ships with tests.
3. **You never run `eas build` or `eas update`.** The owner builds and publishes.
4. **Contract number:** take the next free minor at the moment you open the PR (`main` is at
   `1.137.0` when this brief is written, so expect `1.138.0`), with a `contracts/openapi/CHANGELOG.md`
   entry. If `main` moves before the merge, renumber.

---

## 1. Why this work

The first production ride was completed on 10 December 2026 (Bike, area `hyderabad-500032`). The
test found:

| # | What the owner saw | Cause in the code |
|---|---|---|
| 1 | A captain only gets offers while the Partner app is open | Every Rides PUSH notification is silently dropped in production. `apps/mobile/services._deliver_by_onesignal` returns without sending when a template code is not in `apps/mobile/push_templates.py`, and the Rides copy exists only in `apps/notifications/templates_registry.py`. The app polls offers every 2 s only while it is open (`features/rides/queries.ts`). The duty location service keeps running in the background, so the server keeps offering rides the captain never sees. |
| 2 | The rider gets no "captain is coming" / "arrived" alert | Same cause as 1. |
| 3 | Searching "Kapil" in Hyderabad shows Maharashtra | `apps/locations/geocoding.search_places` uses the Geocoding API (`region=in`, no location bias), not an autocomplete biased to where the rider is. |
| 4 | A captain just across a PIN border gets no offers | A captain is listed only in the GEO set of the service area their own GPS PIN maps to (`rides:geo:{area_id}:{vehicle}`, `services._captain_area_id`). |
| 5 | Completed rides do not show the captain | `RideHistorySerializer` has no captain, vehicle, rating or route. |
| 6 | Screens feel plain next to Uber | Boxed map, no moving vehicle icon, no animations, no proper trip history. |

---

## 2. Decisions (all made, do not change them)

| # | Decision |
|---|---|
| D1 | A captain has **45 seconds** to answer a ride or parcel offer (`RIDES_OFFER_SECONDS=45`). |
| D2 | Ride and parcel offers reach the captain **the same way home-service job offers do**: the loud "Job offers" channel, **Accept** and **Not for me** buttons on the notification, and the full-screen alert over the lock screen. |
| D3 | Every Rides and Pick up & Drop notification in `apps/rides/notify.py` reaches the phone with the app closed. Each event sends once. |
| D4 | Captains are matched by **distance from the pickup**, whatever PIN they stand in. The **pickup's** service area still decides the fare card and whether the pickup is served. |
| D5 | Destination and pickup search use **Google Places Autocomplete (New)** through our server, biased to **50 km around the pickup** on Ride, Pick up & Drop and Rental, and to **all of India** on Outstation. Each result shows its distance. Before typing: saved addresses and recent drops. |
| D6 | Customer **Activity**: Upcoming and Past, each past trip showing the captain's name and photo, vehicle, route map, fare and status; a trip detail page with fare breakdown, rating, **Book again** and **Get help**. |
| D7 | Phone numbers stay hidden after a ride ends (as today). The plate is shown in full only while the ride is live; in Activity it shows the last 4 characters. |
| D8 | Customer app ships **JavaScript only** (no new native module): it reaches the store app 1.1.0 by update. Partner app: JavaScript for 1.4.0 by update; the **only** native change is the full-screen ride-offer alert (§4.3), which ships as **1.4.1**. |
| D9 | Operations gets **Copy rate cards to other areas** (§4.9). Fares stay per service area. |
| D10 | Learn from Uber's **patterns** only. Never copy its name, logo, icons, colours, sounds, illustrations or text. Our colours, fonts and components. |
| D11 | No tips. No live socket connection (the apps keep checking every few seconds). No captain app on iPhone. |

---

## 3. Rules for this branch

- Commit small, with clear messages. Push `rides/v2` when a step is done (each push builds Vercel
  previews, so not after every commit).
- Merge `main` into `rides/v2` before you open the PR and again if the owner asks.
- Libraries you may use without asking: whatever is already in the app's `package.json`. Customer:
  `react-native-reanimated` 4.7.1, `react-native-gesture-handler`, `react-native-svg`,
  `lottie-react-native`, `react-native-maps`. Partner: `react-native-reanimated`,
  `react-native-gesture-handler`, `react-native-svg`, `react-native-maps`. A package written only
  in JavaScript on top of these (for example `@gorhom/bottom-sheet`) is allowed; write it in the PR.
  Anything with native code: **Needs owner**.
- Every bug fix gets a regression test. Every new endpoint or field: contract regenerated with the
  published commands.

---

## 4. Order of work

### 4.1 Study Uber (optional)

If you want the context first: use Uber (rider) and Uber Driver for a few trips and write
`docs/rides-v2/UBER_NOTES.md`, text only, no screenshots of Uber in the repo. Useful to look at:

- **Activity tab**: Upcoming and Past, what one row shows, the trip detail page (map, driver,
  vehicle, fare breakdown, receipt, help, rebook).
- **Search**: what shows before you type, nearby results first with their distance.
- **Choose ride**: full-screen map, the route drawing in, the sheet you drag, the selected vehicle.
- **Searching and live trip**: the pulse while searching, the car moving and turning, the driver
  card, the ETA, the arrival moment.
- **Trip end**: the finish screen and the rating.
- **Driver app**: the offer screen (fare, pickup distance, trip length), the countdown, the sound.

For each one: the pattern we take, and what we leave out (D10, D11).

### 4.2 Every Rides notification is actually sent (D3)

Backend:

1. Give every PUSH code in `apps/rides/notify.py` its phone copy so `apps/mobile/services.
   _deliver_by_onesignal` sends it (register it in `apps/mobile/push_templates.py`, reusing the
   wording in `templates_registry.py`, or route `rides.*` purposes there). Read the comment in
   `_deliver_by_onesignal` first: nothing may be sent twice.
2. Each push opens the right screen: the ride for the rider, the offer or the trip for the captain.
3. The Expo path (`_deliver_by_expo`) keeps working for local development.

Done when, with the app closed: the rider gets *captain assigned*, *arrived*, *no captain found*,
*cancelled*, and every Pick up & Drop step; the captain gets *ride cancelled by rider*; each once.

### 4.3 Ride offers ring like home-service job offers (D1, D2)

Backend:

1. `RIDES_OFFER_SECONDS` default **45** in `config/settings/base.py` and in
   `infra/env.production.example`.
2. Remove every fixed "15 seconds" from the copy (`templates_registry.py`: `rides_offer_new`,
   `parcel_offer_new`) and any screen; say the real window or no number.
3. `apps/rides/notify.new_offer`: add `expires_at` (ISO), the fare, the pickup distance and the trip
   length to the context.
4. `apps/mobile/onesignal_delivery.py`: add the ride and parcel offer purposes to `_OFFER_PURPOSES`
   so they get the "Job offers" channel, a TTL that ends with the offer, one notification per offer
   (collapse key), the **Accept** / **Not for me** buttons, and the full-screen alert data
   (`_OFFER_DATA_KEYS`).
5. With 45 s per round and 3 rounds (2, 4, 6 km), a search can take about 2 minutes 15 seconds.
   The rider's searching screen says it is still looking (no fixed time), keeps **Cancel**, and the
   "No captain nearby" result comes only at the real end.

Partner app, JavaScript (reaches 1.4.0 by update):

1. `features/notifications/push-routing.ts` and `packages/core/src/push/onesignal.ts`: tapping a
   ride offer opens `features/rides/view/ride-offer-screen.tsx`; **Accept** and **Not for me** on
   the notification send the same accept/decline the screen sends (one idempotency key per offer).
2. The offer screen's countdown reads `expires_at` from the server, never a fixed number.
3. An offer that has gone (taken, expired, cancelled) says so in plain words.

Partner app, native (ships as **1.4.1**):

1. `modules/vsolve-job-alerts/android/.../JobAlert.kt` rings only for `partner.offer_created` today.
   Add a ride-offer kind for the ride and parcel offer purposes: the same full-screen activity, the
   same sound and channel, ringing until `expires_at`.
2. `JobAlertNotifier.alertLink`: ride offers open `vsolvepartner://rides/offer?offer=<id>` (with
   `&action=accept|decline` for the buttons); the app handles that link.
3. Unit tests for the new kind in the module's tests, like the existing ones.

Done when a captain gets, hears and accepts a ride: screen locked; app swiped away while on duty;
phone on silent; Do Not Disturb on; Google Maps navigation open on top.

### 4.4 Match captains by distance, not by PIN (D4)

1. One GEO set per vehicle type (for example `rides:geo:{vehicle_type}`), not per area. Every
   on-duty, eligible captain is listed in it.
2. Remove the captain-area lookup from `services.record_location` (`_captain_area_id`, the cached
   area keys). This also stops a Google reverse-geocoding call per captain every 10 minutes.
3. `engine._offer_round` searches the vehicle's set around the pickup; `_eligible_captains` stays.
4. The pickup's area still decides the fare card and `AreaNotServedError` (`services._pickup_area`).
5. `location.sweep_stale_members` handles the new key; old keys simply expire (30 s).

Done when a captain 1 km from the pickup, standing in a PIN with no rate cards, gets the offer.

### 4.5 Search like a ride app (D5)

Backend (`apps/locations`):

1. Replace the Geocoding lookup in `search_places` with Places Autocomplete (New) on
   `GOOGLE_MAPS_SERVER_KEY` (Places API (New) is already allowed on that key).
2. The search endpoint takes optional `latitude`, `longitude`, `radius_m` and a `session` token;
   results carry `place_id`, main text, secondary text and `distance_m`.
3. A place-details endpoint returns the label and coordinates for a chosen `place_id`, with the same
   session token (Google bills the session once).
4. Cache per normalised query and bias cell; keep the existing throttle. An outage answers the
   honest existing error, never invented places.

App (`packages/core/src/places/queries.ts`, `WhereToScreen.tsx`, the Pick up & Drop search):

1. Before typing: saved addresses (Home, Work, others) and recent drops from ride history.
2. Each result: name, area, distance ("3.4 km").
3. Ride, Pick up & Drop, Rental: bias around the pickup. Outstation: all of India.

Done when "Kapil" typed in Gachibowli shows Kapil Towers, Financial District first.

### 4.6 Activity: past and upcoming rides, customer (D6, D7)

Backend:

1. The rider's ride list (`RideHistorySerializer` and its view) adds: captain `name` and photo URL;
   vehicle type, model, colour and the plate's last 4 characters; `my_rating`; distance; duration;
   the route polyline. Paginate if it does not already.
2. The ride detail keeps the full plate only while the ride is live (D7).

App (`RideHistoryScreen.tsx` and a trip detail screen):

1. **Upcoming** (booked trips) and **Past**.
2. A past row: a small route map (`react-native-maps` with `liteMode`), date and time, vehicle,
   captain name, fare, a status chip (Completed, Cancelled, No captain).
3. Trip detail: the map with the route; pickup and drop with their times; captain card (name,
   photo, vehicle); your rating or **Rate now**; the fare breakdown (`fare_lines`) and Cash / UPI;
   **Book again** (same pickup, drop and vehicle) and **Get help** (the existing WhatsApp support).
4. Pick up & Drop trips show their own words, as today.

### 4.7 Live ride: captain card and animations, customer

1. **Captain card** from assignment to the end: name, photo, rating, vehicle, the plate large.
2. **Choose ride**: a full-screen map with a sheet you drag up for the vehicle list; the route
   draws in; placeholder rows while fares load; a small animation on the selected vehicle.
3. **Searching**: pulse rings at the pickup, a clear **Cancel**, the still-looking text of §4.3.
4. **Live trip**: the captain is a bike, auto or car icon, not a pin. It **glides** between position
   updates and **turns** with the captain's heading (Reanimated); the camera follows smoothly
   without fighting the rider's own pan.
5. **Trip complete**: a short tick animation (Lottie), then the fare and the stars.
6. A clean, light map style (`customMapStyle`), the same on every Rides map.
7. Animations stay smooth on a 2 GB Android phone; respect the phone's "remove animations" setting.

### 4.8 Trips, captain

A **Trips** list in the captain's Rides workspace from `/api/v1/partner/rides/history/`: each trip
with its earnings, route thumbnail, the rider's first name and the rating received; totals for
today and this week matching the Earnings screen.

### 4.9 Operations: copy rate cards to other areas (D9)

On **Rides → Rate cards**: **Copy to areas**. Choose a source area and one or more target areas,
see the preview (which cards will be created, which already exist), confirm. Active cards that
already exist in a target are never overwritten. Every copy is audited (who, when, from, to). One
backend command, idempotent, Operations-only, with tests.

### 4.10 Clean-up the gates already found

- `pnpm lint` for the customer app fails on `features/rides/vehicle-icons.tsx`: three `#hex`
  colours (ui-guard `hex-colour`). Use the theme tokens instead.

---

## 5. Where you may write

- Backend: `apps/rides/**`, `apps/locations/geocoding.py` and the search/details views,
  serializers and URLs; in `apps/mobile/`: `push_templates.py`, `onesignal_delivery.py` (offer
  purposes and data keys) and their tests; the Rides settings block in `config/settings/base.py`;
  `infra/env.production.example` (Rides lines); `tests/rides/**`, `tests/mobile/**`,
  `tests/locations/**`.
- Contract and client: regenerated only, with the published commands.
- Customer app: `src/features/rides/**`, `packages/core/src/places/**`.
- Partner app: `src/features/rides/**`, `src/features/notifications/push-routing.ts`,
  `modules/vsolve-job-alerts/**` (§4.3 only).
- Operations: `frontend/apps/admin/features/rides/**` and its route.
- Docs: `docs/rides-v2/**`, `docs/taxi/TEST_REPORT.md`.

Anything else: **Needs owner**.

---

## 6. Testing

Automated (you are authorized, as in the Rides brief): `pytest tests/rides tests/mobile
tests/locations tests/notifications`, the partner and customer Jest suites, admin Vitest for Rides,
`backend/scripts/quality-static.cmd`, `pnpm lint`, `pnpm typecheck`, `pnpm contract:check`. Report
exact commands and results.

On the phones, add these rows to `docs/taxi/TEST_REPORT.md` and fill them in:

| # | Check |
|---|---|
| V1 | Offer rings and is accepted: screen locked, app swiped away, silent, Do Not Disturb, Maps navigation on top |
| V2 | **Accept** and **Not for me** on the notification work without opening the app first |
| V3 | An unanswered offer moves to the next captain after 45 s; "No captain nearby" only at the real end |
| V4 | Rider gets every alert with the app closed, each once |
| V5 | A captain across a PIN border gets the offer |
| V6 | Search: nearby first with distance; saved and recent places before typing; Outstation searches all of India |
| V7 | Activity: captain name and photo, route map, fare breakdown, **Book again**, **Get help** |
| V8 | Live trip: the vehicle icon glides and turns, no jumps; camera follows |
| V9 | Smooth on a 2 GB Android phone |
| V10 | Captain Trips totals match the Earnings screen and Operations |
| V11 | Operations copies cards to two areas; an existing card in a target is left alone |

---

## 7. Definition of done

- Every step of §4 (except the optional 4.1) built, with tests.
- Every automated gate green, or every red one explained in the PR as already failing on `main`.
- `TEST_REPORT.md` rows V1–V11 filled in on real phones (V1–V2 need the owner's 1.4.1 build:
  write "waiting for 1.4.1" until then).
- PR description: what changed, screen recordings before and after, **Needs owner** list, and the
  release notes for §8.

---

## 8. After the merge (owner)

1. Database snapshot, then deploy the backend; set `RIDES_OFFER_SECONDS=45` in
   `infra/.env.production` and recreate api, worker and beat.
2. Publish the customer update (runtime 1.1.0) and the partner update (runtime 1.4.0).
3. Build partner **1.4.1** (full-screen ride alert; also moves the Partner app to the new Android
   Maps key in its EAS secret `GOOGLE_MAPS_ANDROID_API_KEY`), upload to Play internal testing.
