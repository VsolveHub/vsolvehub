# Test report: Rides, Pick up & Drop and Taxi (`taxi/v1`)

For PR #9, per `docs/taxi/README.md` §11.4. Fill in the empty cells on the phones, then paste the
whole file into the PR.

Result codes: ✅ pass · ❌ fail (say what happened in Notes) · ➖ not tested (say why).

## 1. Automated (§11.1), run on 29 November 2026 at `1be44f60`

### Backend (from `backend/`)

| Command | Result |
|---|---|
| `pytest tests/rides tests/mobile tests/notifications -q` | 1643 passed, 7 failed. 5 were already failing on 26 November: `mobile/test_auth` CSRF (1), `notifications/test_whatsapp_webhook` (4). See Needs owner 8, 10. 2 come from A3: `notifications/test_onesignal_transport_and_reconciliation` (`..._created_on_success`, `test_dispatch_task_uses_transport_...`). That file passes 21/21 at `ad75bed5^`. See Needs owner 19. |
| `pytest tests/rides --cov=apps/rides --cov-branch --cov-report=term-missing` | 996 passed. The command exits 1 only because the project-wide `fail-under=85` counts every app (total 39%). See Needs owner 16. Rides per file is below. |
| `quality-static.cmd` | Stops at `ruff check`: 37 errors, none in Rides (assignments, catalog, foundation, notifications, wallet, `config/settings/local.py`, `tests/assignments`). The script's other steps, run one by one: `ruff format --check` ✅; `mypy` 6 errors, none in Rides (`foundation/views.py`, `mobile/middleware.py`); `makemigrations --check` ✅; `spectacular --validate` 44 warnings, none in Rides; contract identical to `v1.yaml` ✅. See Needs owner 4, 18. |

Rides coverage, per file:

| File | Cover | File | Cover |
|---|---|---|---|
| `engine.py` | 97% | `selectors.py` | 97% |
| `services.py` | 97% | `serializers.py` | 99% |
| `models.py` | 96% | `routing.py` | 99% |
| `fares.py` | 94% | `location.py` | 97% |
| `notify.py` | 94% | `admin.py` | 89% |
| `tasks.py` | 81% | `handlers.py` | 75% |

### Frontend (from `frontend/`)

| App | lint | typecheck | tests |
|---|---|---|---|
| partner-mobile | ❌ 25 errors, none in Rides | ✅ | ✅ 902 passed (86 suites) |
| customer-mobile | ❌ 36 errors, none in Rides | ✅ | 292 passed, 2 failed, both outside Rides: `checkout/view/checkout-screen.test.tsx`, `requirement/view/new-request-screen.test.tsx` |
| admin | ✅ | ✅ | 524 passed, 5 failed (`pnpm exec vitest run apps/admin`; admin has no `test` script). Rides alone: 72 passed. 4 failures are outside Rides (money, assisted-checkout, finance, partners). 1 comes from Rides V1: `partner-review/view/review-queue-type.test.tsx`. See Needs owner 15. |
| `pnpm contract:check` | | | ✅ 1.124.0 |

The lint errors are in files this branch did not change (application, help, notifications,
catalog, checkout, browse, crew, equipment `rentals`, stories, test mocks).

## 2. Before the phones

1. The owner builds both apps from `taxi/v1` (EAS profile `development`) and installs them:
   - Phone A: partner app.
   - Phone B: partner app.
   - Phone C: customer app.
2. On the server the phones use, run `seed_rides_demo`. It creates:
   - the cards in `hyderabad-500032`;
   - the pass plans;
   - eight approved captains with an active launch pass.
3. Captain logins:

   | Vehicle | Phone |
   |---|---|
   | Bike | +91 90000 77701 |
   | Auto | +91 90000 77702 |
   | Cab | +91 90000 77703 |
   | EV Cab | +91 90000 77704 |
   | Premium | +91 90000 77705 |
   | SUV | +91 90000 77706 |
   | Innova | +91 90000 77707 |
   | Tempo Traveller | +91 90000 77708 |

   An older database keeps its old passes. If so, switch `day-pass` off and edit `launch-pass`
   in Operations (see the seed's notes).
4. Operations console: Rides → Rate cards, Rides, Captains, Pass plans.

## 3. A6: Rides and Pick up & Drop on the phones

### Rides (`docs/rapido/README.md` §7.3). A, B: captains (Bike, Auto). C: rider.

| # | Scenario | Result | Notes |
|---|---|---|---|
| 1 | Bike ride end to end, cash | | |
| 2 | Auto ride end to end | | |
| 3 | Cab ride end to end | | |
| 4 | No captain on duty → "No captain nearby" after about 45 s | | |
| 5 | A declines → B gets it | | |
| 6 | A times out → next gets it after 15 s | | |
| 7 | A and B accept together → one wins | | |
| 8 | No active pass → blocked | | |
| 9 | Not approved → can't go on duty | | |
| 10 | Captain more than 6 km away → no offer | | |
| 11 | Rider cancels while searching | | |
| 12 | Rider cancels after assignment | | |
| 13 | Captain cancels after accepting | | |
| 14 | Wrong OTP 5 times → locked | | |
| 15 | Arrived tapped 1 km away → refused | | |
| 16 | **A2:** screen off 10 min, and with Maps navigation open: pings, notification, offer push with sound | | |
| 17 | App swiped away on duty (record which behaviour) | | |
| 18 | Airplane mode 60 s in trip | | |
| 19 | Rider app killed in trip | | |
| 20 | Location denied | | |
| 21 | Pass bought (Razorpay test) | | |
| 22 | Pass payment fails, then retry | | |
| 23 | Pass expires | | |
| 24 | Waiting past the free minutes | | |
| 25 | SOS in Operations within 10 s | | |
| 26 | Share | | |
| 27 | Numbers hidden after the ride | | |
| 28 | Rate card change | | |
| 29 | Operations force-cancel | | |
| 30 | Both rate, once | | |
| 31 | History matches Operations | | |
| 32 | Low-end Android (2 GB) | | |
| 33 | Electrician on phone B: no Rides | | |
| 34 | iPhone, signed out: no "I give rides" | | |
| 35 | Clock 2 min slow | | |
| 36 | Pass bought while one is active → queued | | |
| 37 | Approximate location → asks for Precise | | |
| 38 | Data off 60 s parked | | |
| 39 | Restart on duty | | |

Rides road test (§7.4), 5 rides in 500032:

| # | Vehicle | Quoted | Distance | Time | Pickup ETA shown / real | GPS gap > 15 s | Battery %/h | Problems |
|---|---|---|---|---|---|---|---|---|
| 1 | | | | | | | | |
| 2 | | | | | | | | |
| 3 | | | | | | | | |
| 4 | | | | | | | | |
| 5 | | | | | | | | |

### Pick up & Drop (`docs/parcel/README.md` §11.2). A: Bike, B: Auto, C: customer.

| # | Check | Result | Notes |
|---|---|---|---|
| 1 | Tile shows only with an active parcel card | | |
| 2 | Tile opens drop search, pickup = here | | |
| 3 | Guidelines show Operations' limits; Confirm waits for names and phones | | |
| 4 | Sending, Bike, sender pays, PIN off: to Delivered | | |
| 5 | Receiving, receiver pays, PIN on: WhatsApp share, pay then PIN | | |
| 6 | Auto parcel only to B; "Take parcel orders" off | | |
| 7 | 5 wrong PINs lock; "Receiver not available" | | |
| 8 | Return: countdown, return fare, Unpaid in Operations | | |
| 9 | "Can't take this item" | | |
| 10 | Every §4.3 notice; details gone from history | | |

Pick up & Drop road test (§11.3):

| Delivery | Time | Distance | Fare | Anything odd |
|---|---|---|---|---|
| Bike, receiving, receiver pays, PIN on, delivered | | | | |
| Auto, returned to sender | | | | |

## 4. Taxi device checklist (`docs/taxi/README.md` §11.2)

Phones:
- A: partner app, Cab captain (+91 90000 77703).
- B: partner app, SUV captain (+91 90000 77706).
- C: customer app.

| # | Check | How | Result | Notes |
|---|---|---|---|---|
| 1 | Rental and Outstation tabs show only where their cards are active; switching a card off hides the tab | Operations → Rate cards → Type: Rental → switch off each Rental card in 500032, then reopen Rides on C. Add the cards back after. | | |
| 2 | Ride tab lists seven vehicles with prices; a Cab trip goes only to A, an SUV trip only to B | Both captains on duty near C. Book Cab, then SUV. | | |
| 3 | Later: under 60 min or over 7 days can't be picked; a fourth booked trip is refused | Open the Later picker: the first time is at least 60 min away, the last day is 7 days ahead. Book 3, then try a 4th. | | |
| 4 | A booked trip is under Booked in Your rides; C can still ride now | After #3, open Your rides, then book a Ride now. | | |
| 5 | At pickup − 60 min it's offered; with both off duty it retries, then "No captain found" 15 min before | Book about 61–70 min ahead. Keep A and B off duty. Watch Operations → Rides → Booked. The scheduler runs every 60 s. | | |
| 6 | An early captain doesn't charge waiting before the booked time | A accepts a booked trip, arrives early, waits past the booked time, then starts. Waiting counts only from the booked time. | | |
| 7 | Rental 2 h: the time and km line moves on both phones; ending past the package adds extra km and minutes on both bills | The road trip in §5 covers this. | | |
| 8 | Outstation: under 40 km refused; one way and round trip prices match §2; the fare doesn't change at the end | Try a drop under 40 km, then one over 40 km. Compare the quotes with the seeded cards in Operations. | | |
| 9 | Cancel is free while booked; after assignment, the V1 rules | Cancel one booked trip before it is offered, and one after A accepts. | | |
| 10 | A captain sees only their vehicle's day passes; the launch offer ends after its 100th trip | Wallet on A and B. Operations → Pass plans → `launch-pass` → Max trips 2. Do 2 trips on A, then A can't go on duty without a new pass. Set it back to 100 after. | | |

## 5. Taxi road trips (`docs/taxi/README.md` §11.3), in 500032

| Trip | Quoted fare | Final fare | Time | km | Anything odd |
|---|---|---|---|---|---|
| 2 h Cab rental that goes past the package | | | | | |
| Ride booked for later, at least 2 hours ahead | | | | | |
| Outstation one way, at least 40 km | | | | | |

## 6. Known issues left open

See **Needs owner** in the PR description. Add anything new found on the phones here:

-

---

## 7. Rides v2 (`rides/v2`)

For the PR from `rides/v2`, per `docs/rides-v2/README.md` §6. Same result codes as above.

### 7.1 Automated

Run from the folders shown. "Last run" says where each result came from: the full run on the final
commit is still to do (see the last row), so nothing below claims more than it ran.

| Command | Result | Last run |
|---|---|---|
| `pytest tests/rides tests/mobile tests/notifications -q --no-cov` (`backend/`) | 1900 passed, 8 failed after step 4.3. The 8: `mobile/test_auth` CSRF (1), `notifications/test_whatsapp_webhook` (4), `notifications/test_onesignal_transport_and_reconciliation` (2), `mobile/test_offer_event_stream` (1). The first 7 are the ones listed in §1 above; `test_offer_event_stream` is not, and none were re-checked on `main`. | after 4.3 |
| `pytest tests/rides -q` | 1027 passed | after 4.6 |
| `pytest tests/rides/test_rate_card_copy.py -q --reuse-db` | 17 passed | 4.9 |
| `pytest tests/locations -q` | 66 passed | review fixes after 4.7 |
| `pytest tests/rides/test_after_ride.py` (the 4 new captain Trips tests) | **not run**: the test Redis on port 56379 was unreachable | blocked |
| `ruff check`, `ruff format --check`, `mypy` on `apps/rides`, `apps/locations` | clean | 4.9 |
| `manage.py makemigrations --check` | no changes | 4.9 |
| `pnpm contract:check` (`frontend/`) | up to date, contract 1.138.0 | 4.9 |
| customer `pnpm exec jest src/features/rides` | 194 passed (19 suites) | 4.10 |
| customer `pnpm exec tsc --noEmit`, `eslint src/features/rides` | clean (1 old `require()` warning) | 4.10 |
| `packages/core` `jest places` | 6 passed | review fixes |
| partner `pnpm exec jest src/features/rides` | 170 passed (16 suites) | 4.8 |
| partner `tsc --noEmit`, `eslint src/features/rides` | clean | 4.8 |
| admin `pnpm exec vitest run apps/admin/features/rides` (`frontend/`) | 78 passed | 4.9 |
| customer `pnpm lint` | **fails**: `ui-guard` on old Rides files (`RideScreen`, `ChooseRideScreen`, `ParcelReviewScreen`, `ride-parts`, `WhereToScreen`, `draft`, `RideHistoryScreen`). Their counts equal `main`; `vehicle-icons.tsx` (4.10) no longer fails. | 4.10 |
| partner full Jest | 1 failure, `stays/view/configuration-editor.test.tsx`, a file this work does not touch; not re-checked on `main` | after 4.3 |
| `quality-static.cmd` | **not run** on this branch | to do |
| Full §6 run on the final commit | **to do** (needs Redis on 56379, then every command above once more) | to do |

### 7.2 On the phones

Fill in the empty cells on the phones. V1 and V2 need the owner's 1.4.1 build.

| # | Check | Result | Notes |
|---|---|---|---|
| V1 | Offer rings and is accepted: screen locked, app swiped away, silent, Do Not Disturb, Maps navigation on top | waiting for 1.4.1 | |
| V2 | **Accept** and **Not for me** on the notification work without opening the app first | waiting for 1.4.1 | |
| V3 | An unanswered offer moves to the next captain after 45 s; "No captain nearby" only at the real end | | |
| V4 | Rider gets every alert with the app closed, each once | | |
| V5 | A captain across a PIN border gets the offer | | |
| V6 | Search: nearby first with distance; saved and recent places before typing; Outstation searches all of India | | |
| V7 | Activity: captain name and photo, route map, fare breakdown, **Book again**, **Get help** | | |
| V8 | Live trip: the vehicle icon glides and turns, no jumps; camera follows | | |
| V9 | Smooth on a 2 GB Android phone (also: the searching pulse, the Choose ride sheet drag, the route drawing in) | | |
| V10 | Captain Trips totals match the Earnings screen and Operations | | |
| V11 | Operations copies cards to two areas; an existing card in a target is left alone | | |
