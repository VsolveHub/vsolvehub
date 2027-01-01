# API Contract Changelog

## 1.183.0 - Rides: a daily fee replaces the Daily Pass (1 January 2027)

- **Added** `GET /partner/rides/fees/`: the captain's finished days, what each earned and its fee.
- **Added** `POST /partner/rides/fees/pay/`: one payment for every fee due. 409 `no_fee_due` when
  nothing is.
- **Added** `GET /operations/rides/fee-slabs/` and `PUT /operations/rides/fee-slabs/{vehicle_type}/`:
  the fee for a day's earnings, per vehicle.
- **Added** `fee_due` to `GET /partner/rides/me/`. `active_pass` and `queued_pass` stay for passes
  captains still hold.
- **Changed** `blocked_reasons` and the go-on-duty refusal: `fee_due` in place of `pass_required`.
  `last_duty_end.reason` can be `FEE_DUE`.
- **Changed** Operations' captains list: `fee_due_paise` in place of `pass_ends_at`.
- **Removed** `/partner/rides/pass-plans/`, `/partner/rides/passes/` and
  `/operations/rides/pass-plans/` with its detail. The Partner app must update with this release.

## 1.182.0 - Self-drive: no approval of driving licences (30 December 2026)

- **Changed** `POST /rentals/vehicles/licence`: a licence that passes the age, expiry and class
  checks can be used at once. Its `state` is now `MISSING`, `ADDED` or `NOT_VALID`, and `problem`
  can be `licence_mismatch`.
- **Changed** the partner's `GET .../handover/licence`: open from the payment, not only from the
  start time. It gives `date_of_birth`, and `licence_class` in place of `classes`.
- **Renamed** `licence_approved` to `licence_added` on a partner's and Operations' booking.
- **Added** `GET /ops/rentals/vehicles/bookings/{booking_id}/licence`: the licence a partner
  reported, while the mismatch is waiting.
- **Changed** the vehicle handover opens an hour before the booked start time. The code is still
  taken only from the start time; before it the call is refused with `handover_too_early`.
- **Removed** `/ops/rentals/vehicles/licences`, its detail and its `decision`. No released app used
  them.
- **Added** `vehicle_kind` and `shared_ride_id` to `origin` on a partner's ledger lines.
- **Changed** `earned_paise` on a driver's shared ride: a ride cancelled part-way now also reports
  what its carried passengers earned the driver.
- **Changed** `POST /partner/shared-trips/rides/{ride_id}/position/`: 409 when the trip is not under
  way, so the phone stops sending.
- **Changed** `POST /ops/rentals/bookings/{booking_id}/cancel`: `reason` is now required and is kept
  in the access log. The admin site always sent it; the server used to ignore it.

## 1.181.0 - Outstation: shared and private trips (29 December 2026)

- **Added** shared trips for customers under `/shared-trips/`: search, ride and driver details,
  saved routes, alerts, the one-time ID check, and bookings (`pay`, `withdraw`, `cancel`,
  `accept-change`, `messages`, `rating`, `sos`, `report`, `dispute`).
- **Added** shared trips for car owners under `/partner/shared-trips/`: `home`, `car`, `plan`,
  `rides` with their stops and trip steps, `requests`, `bookings` and `earnings`.
- **Added** for Operations under `/operations/shared-trips/`: rides, SOS, disputes, missed
  pickups, refunds, reports, blocked people, rules, routes, ID checks and the woman driver check.
  Saving rules or routes, refunding and cancelling need a recent code.
- **Added** to private outstation trips: `stops` on a quote, `toll_estimate_paise`, and
  `round_trip_stage` with `POST /partner/rides/{ride_id}/round-trip/`.
- **Added** `billed_km` to a captain's ride request, `free_waiting_ends_at` and
  `waiting_per_minute_paise` to the captain's ride while at the pickup, and `car_photo_url` to a
  customer's list of shared bookings.
- **Added** the partner track `SHARED_DRIVER`, the document kinds `COMMERCIAL_PERMIT` and
  `CAR_PHOTO`, and renewing a driving paper after approval.
- **Added** the payment purpose and ledger source for shared trips.
- **Changed** outstation requests: they go only to captains whose commercial permit is approved
  and lasts until the trip ends.

## 1.180.0 - Self-drive: partner card and highest rated (29 December 2026)

- **Added** `rentals_count` and `owner_name` (first name only) to the `host` of
  `GET /rentals/vehicles/{vehicle_id}`.
- **Added** the search sort `rating` on `GET /rentals/vehicles`.
- **Added** `extra_km_paise` and `extra_minute_paise` to a ride's `rental` usage.

## 1.177.0 - Self-drive rentals, step 7: returns, charges and deposits (29 December 2026)

- **Added** `GET .../vehicles/bookings/{booking_id}/return` (partner) and
  `GET /me/rentals/vehicles/{booking_id}/return` (customer): the `step` (`RETURN`, `INSPECTION`,
  `REPLY`, `REVIEW`, `BALANCE`, `SETTLED`), deadlines, both condition records, the charges and
  what was refunded.
- **Added** for the partner: `POST .../return/photos`, `.../return/inspection` (ends the rental,
  holds the deposit), `.../return/evidence`, `.../return/charges` (none: full refund) and
  `.../return/not-returned`.
- **Added** for the customer: `POST .../return` ("I have brought it back"), `.../return/photos`,
  `.../return/charges/{charge_id}/reply` and `.../return/pay` (the balance above the deposit).
- **Added** for Operations: `GET /ops/rentals/vehicles/charges` and
  `POST .../charges/{charge_id}/decision`.
- **Added** payment purpose `A7_RENTAL_CHARGE`. New refusal `vehicle_balance_due` on booking.
- **Changed** the deposit release and dispute actions for tools now refuse a vehicle booking
  (`rental_is_vehicle`).

## 1.176.0 - Self-drive rentals, step 6: collecting and driving (29 December 2026)

- **Added** `GET /partner/rentals/vehicles/bookings/{booking_id}/handover`: the next `step`
  (`LICENCE`, `CONDITION`, `WAITING`, `DIFFERENT`, `CODE`, `DONE`), why it is `blocked`, the photo
  `angles` and `items` this vehicle needs, and the newest condition record. `POST` to the same
  address takes the customer's `code` and starts the rental. 400 `handover_not_ready`,
  `handover_pin_invalid`, `handover_code_locked` (15 minutes after 5 wrong codes).
- **Added** `GET .../handover/licence`: the front photo, classes, last day and part of the number.
  Only for this booking, only from the start time until the handover; every call is recorded.
  `POST` with `matches`: `false` puts the handover on hold and tells Operations.
- **Added** `POST .../handover/photos` (declare a photo, get a private address to PUT it to) and
  `POST .../handover/condition` (odometer, fuel or battery, marks, items and one photo of each
  angle). 400 `licence_check_first`, `condition_waiting`, `condition_confirmed`,
  `condition_photos_missing`, `condition_items_invalid`, `condition_photo_*`.
- **Added** `GET /me/rentals/vehicles/{booking_id}/handover`: the record to check, the `code` once
  it is confirmed, and the vehicle number while the vehicle is with the customer. `POST` confirms
  the record (`record_id`, `matches`) or reports a `difference`. 400 `condition_updated`,
  `condition_missing`, `condition_not_waiting`. `POST .../handover/photos` adds a photo.
- **Added** `GET /me/rentals/vehicles/{booking_id}/papers`: the registration and insurance, only
  during the rental. 400 `vehicle_papers_closed`.
- **Added** `POST /ops/rentals/vehicles/bookings/{booking_id}/licence-mismatch/clear`, and
  `licence_mismatch` to `vehicle_details` of an Operations booking.
- Every handover call is refused with the reason in `blocked`: `handover_too_early`,
  `handover_too_late`, `handover_not_out`, `vehicle_papers_expired`, `licence_mismatch`,
  `handover_not_open`.
- **Changed**, for vehicles only: marking one returned with the old call is refused with
  `rental_is_vehicle`. Nothing changes for tools.

## 1.175.0 - Self-drive rentals, step 5: booking and paying (29 December 2026)

- **Added** `POST /rentals/vehicles/{vehicle_id}/book`: `starts_at`, `days`, `mode`. Collection
  needs `terms_accepted` and an approved licence, and starts the payment. Delivery needs a
  `delivery_address` and asks the partner for a price first, with nothing to pay. The same
  request again returns the same booking. 400 `vehicle_unavailable`, `vehicle_already_yours`,
  `vehicle_not_listed`, `delivery_not_offered`, `delivery_too_soon`, `terms_required`,
  `payment_still_closing`, `vehicle_papers_expired`, `licence_required`; 403
  `self_drive_not_open`.
- **Added** `GET /me/rentals/vehicles?tab=` (`upcoming`, `active`, `past`, `cancelled`) and
  `GET /me/rentals/vehicles/{booking_id}`. `collection` (the exact place) and `partner_phone` are
  empty until the rental is paid for. `ended` says who cancelled it, or that the payment time
  ended; `refund` how much is going back.
- **Added** `POST /me/rentals/vehicles/{booking_id}/delivery`: `accept`, `reject` or `collect`;
  and `POST .../cancel` with an optional `reason`.
- **Added** `GET /partner/rentals/vehicles/bookings?tab=` (`requests`, `upcoming`, `active`,
  `returned`, `cancelled`) and `GET /partner/rentals/vehicles/bookings/{booking_id}`. Sending a
  price, declining, sending the vehicle out and cancelling use the existing
  `/partner/rentals/bookings/{booking_id}/...` calls.
- **Added** the payment preview kind `RENTAL_BOOKING_COLLECT`: a rental's price without the
  delivery price that is waiting, for a customer who will collect it instead.
- **Added** `vehicle` to every rental booking and `vehicle_details` to the Operations one; both
  are null for tools. `GET /ops/rentals/bookings?q=` also finds a vehicle booking's number.
- **Changed**, for vehicles only: `handover_pin` is always null, the address in `asset` is blank
  for the customer until payment, and handing over with the old call is refused with
  `rental_is_vehicle`. Nothing changes for tools.

## 1.174.0 - Self-drive rentals, step 4: the driving licence (29 December 2026)

- **Added** `GET /rentals/vehicles/licence` (signed in): where the customer's licence stands for
  one rental (`vehicle`, `starts_at`, `days`), or for the one they last sent a licence for.
  `state` is `MISSING`, `CHECKING`, `APPROVED`, `REJECTED` or `NOT_VALID` (approved, but expired,
  under age or the wrong class for this rental; see `problem` and `message`).
- **Added** `POST /rentals/vehicles/licence/photos` (declare the front or back photo, get a
  private address to PUT it to) and `POST /rentals/vehicles/licence` (send both photos and the
  details for a check). 400 `licence_expired`, `licence_expires_before_return`,
  `licence_under_age`, `licence_number_invalid`, `licence_birth_date_invalid`, `licence_photo_*`.
- **Added** `GET /ops/rentals/vehicles/licences` (waiting, longest first, without numbers or
  photos), `GET .../licences/{licence_id}` (opens one; every call is recorded with who made it)
  and `POST .../licences/{licence_id}/decision`: `approve`, with any other `classes` seen on it,
  or `reject`. 400 `licence_not_waiting`.
- The licence number is only ever returned by the Operations open call.

## 1.173.0 - Self-drive rentals, step 3: finding a vehicle (29 December 2026)

- **Added** `GET /rentals/vehicles` (public once self-drive is open, else 403
  `self_drive_not_open`): vehicles on sale and free from `starts_at` for `days` 24-hour days.
  `count` is every match, `results` one page. Filters: `kind`, `q`, `gearbox`, `fuel`,
  `body_type`, `seats`, engine size, price a day, `unlimited_km`, `delivery`, `helmet`; `sort`
  is `recommended`, `nearest` or `price`. 400 `rental_time_passed`, `rental_time_step`,
  `rental_too_far_ahead`, `rental_days_invalid`.
- **Added** `GET /rentals/vehicles/{vehicle_id}`: one vehicle, with `available` for the asked
  times, `busy`, `blocked_days`, the partner's `hours` and the rental `terms`. 404 once off sale.
- Neither returns the vehicle number, the partner's phone or the address: `area`, `city`, a pin
  rounded to about 1 km, and a distance measured from that rounded pin.
- **Added** `GET` and `POST /partner/rentals/vehicles/{vehicle_id}/calendar`: booked days, and
  blocking or freeing days. 400 `vehicle_day_booked`, `vehicle_day_invalid`.
- **Added** `body_type` to a partner's vehicle, required for a car (400
  `vehicle_body_type_required`). A vehicle now needs a map pin before it can be sent for a check.
- Tools and appliances are unchanged.

## 1.172.0 - Self-drive rentals, step 2: listing a vehicle (29 December 2026)

- **Added** `GET` and `POST /partner/rentals/vehicles`, `GET`, `PATCH` and `DELETE
  /partner/rentals/vehicles/{vehicle_id}`. A new vehicle is a draft. `state` is `DRAFT`,
  `IN_REVIEW`, `LIVE`, `PAUSED`, `CHANGES_NEEDED` or `PAPERS_EXPIRED`; `todo` lists what is still
  missing. Changing the photos or a checked detail of an approved vehicle sends it back to
  `IN_REVIEW`; changing the price does not. 400 `vehicle_already_listed`, `vehicle_has_booking`.
- **Added** `POST /partner/rentals/vehicles/{vehicle_id}/action` `{action}`: `submit`, `go-live`
  or `pause`. 403 `self_drive_not_open` while self-drive is closed to the caller (not for `pause`).
- **Added** `POST /partner/rentals/vehicles/{vehicle_id}/papers` (declare a file, get a private
  address to PUT it to) and `POST` / `PATCH .../papers/{paper_id}` (the file has arrived; correct
  its expiry date). Four papers: `REGISTRATION`, `INSURANCE`, `POLLUTION`, `PERMIT`.
- **Added** `GET /ops/rentals/vehicles` (waiting for a check, longest first, with 10-minute links
  to the papers) and `POST /ops/rentals/vehicles/{vehicle_id}/decision`: `approve`, `reject` or
  `ask-for-paper`. 400 `vehicle_changed` when the partner edited it after it was opened.
- **Unchanged for tools.** Vehicles are left out of `GET /rentals`, `/rentals/{key}`,
  `/rentals/taxonomy`, `/partner/rentals/assets` and `/ops/rentals`, and every tool command
  refuses one. 400 `rental_is_vehicle` from `POST /rentals/book` and the moderate action.

## 1.171.0 - Self-drive rentals, step 1: the launch switch and the rules (29 December 2026)

- **Added** `GET /rentals/vehicles/access` (public): `open`, whether self-drive rentals are open
  to the caller (`SELF_DRIVE_ACCESS`). The apps hide every self-drive entry while it is false.
- **Added** `GET` and `POST /ops/rentals/vehicles/rules`: the versioned self-drive rules
  (`current`, `upcoming`, `history`). Each version states every rule: `grace_minutes`,
  `late_fee_per_hour_paise`, `free_cancel_hours`, `late_cancel_refund_percent`,
  `minimum_age_car`, `minimum_age_two_wheeler`, `booking_gap_minutes`, `inspection_hours` and
  `charge_reply_hours`, with an `approval_reference` and a start.
- **Added** `DELETE /ops/rentals/vehicles/rules/{version_id}`: withdraws a version that has not
  started. 400 `self_drive_rules_version_in_force` for one that has.
- Tools and appliances are unchanged: no existing rental endpoint changed.

## 1.170.0 - The rental owner's phone is Operations-only (29 December 2026)

- **Removed** `RentalAsset.partner_phone`. `GET /rentals/` and `GET /rentals/{key}/` answer
  signed-out callers, so they published every owner's phone number. It is also gone from the
  `asset` inside a booking and from the Partner's own listing responses. No customer or partner
  screen read it.
- **Added** `OpsRentalAsset`: `RentalAsset` plus `partner_phone`. `GET /ops/rentals` (now
  `OpsRentalAssetPage`) and the Operations moderate action return it.

## 1.169.0 - One payment summary everywhere (29 December 2026)

Breaking. There are no compatibility fields: update the clients together with the API.

- **Added** `PaymentSummary`: the bill, the coupon, V Coins, wallet and online parts, what the
  Customer paid, what came back and what is still owed back, each payment and each refund. Django
  works out every number. It is `payment_summary` on a booking group, an order, a request, a quote
  unlock, a visit plan, a rate card booking, a project and its stages, a rental, a stay reservation
  and a stay contact pass. A Partner never receives it.
- **Added** `BookingGroup.pending_payment`: what a booking still waiting for its payment costs now,
  with the coupon that applies now.
- **Added** `lines` to the payment preview: the charges behind the bill, with their tax labels.
- **Added** `POST /finance/refunds/{refund_id}/retry/`: sends a refund the provider refused again.
- **Added** `GET /rentals/estimate` and `RentalBooking.price_lines`: the rent, platform fee,
  transport and deposit of a rental, line by line, before and after booking.
- **Added** `EngagementAmendment.total_after_paise`: the agreed total with that change in it.
- **Changed** `active_amendment` on a Customer's visit: extra work that is approved and waiting for
  its payment stays visible, so a failed payment can be tried again.
- **Added** to `Refund`: `cash_paise`, `online_paise`, `wallet_paise`, `coin_share_paise`,
  `coupon_share_paise` and `replaced_by_id`. `amount` is the bill value the refund reverses.
- **Changed** refund tracking to include Instant bookings.
- **Changed** the coupon rule of a payment start: leave `coupon_code` out to keep the coupon chosen
  at checkout, send a blank one to pay without it. A coupon that stopped applying is refused with
  the new amounts; the higher price is never charged unasked.
- **Removed** `checkout_coupon_code`, `checkout_coupon_discount_paise` and `checkout_total_paise`
  from a booking group; use `pending_payment` before paying and `payment_summary` after.
- **Removed** `Order.payment_split`; use `Order.payment_summary`.
- **Changed** the Operations money figures. "Collected" and "refunded" are replaced by
  `bill_value`, `coupon_funded`, `customer_paid`, `coins_used`, `wallet_used`, `online_collected`,
  `cash_refunded`, `coins_restored`, `outstanding_refund` and `net_customer_payment`. A payment row
  carries `bill_paise`, `coupon_discount_paise`, `customer_paid_paise`, `cash_refunded_paise`,
  `refund_pending_paise` and `online_paise`.
- **Added** `is_duplicate` to a refund detail: the refund of a bill that was paid twice.
- **Changed** the payments report: a new `counted` column says which rows its totals leave out.
- **Changed** a financial alert: `payment_online_paise` and `refund_cash_paise` replace
  `payment_amount_paise` and `refund_amount_paise`.

## 1.168.0 - Coupon on crew and visit plan receipts (29 December 2026)

- **Added** `Engagement.access_receipt.coupon_paise` and `coupon_code`: what a coupon took off
  `amount_paise`, which stays the price before it. Filled only when the Customer reads one
  engagement; zero and blank in lists, command responses and everything a Partner reads.

## 1.167.0 - Operations cancellation preview states money only (29 December 2026)

- **Changed** `operations_cancellation.refundable_paise` on an Operations booking: the money a full
  refund returns, without any coupon or V Coins share.
- **Added** `operations_cancellation.refund_after_fee_paise`: the money that comes back when the
  cancellation fee is kept. Do not subtract the fee from `refundable_paise`.

## 1.166.0 - Group booking coupon confirmation (29 December 2026)

- **Added** `PLAN_QUOTE` to payment preview and coupon offers references for an active, fresh
  fixed-price group quote. The existing preview and offers responses are reused without creating
  a hold.
- **Changed** `POST /checkouts/` to accept an optional `coupon_code` and
  `expected_to_pay_paise`. The confirmed checkout stores its coupon and discount; payment honors
  that choice and revalidates it after partner assignment.
- **Added** saved coupon and discounted checkout total fields to checkout and booking group
  responses.

## 1.165.0 - Service address on a booking, payment deadline on an accepted offer (29 December 2026)

- **Added** `BookingGroup.service_address` (read only): `label`, `line1`, `line2`, `landmark`,
  `locality`, `city`, `state`, `postal_code`. Served only to the Customer who booked. No coordinates.
- **Added** `Offer.payment_due_at` (read only, nullable): until when a job the Partner accepted is
  held for the Customer to pay. Null before accepting, once the job exists, and once it is released.

## 1.164.0 - Refund tracking for scheduled home bookings (29 December 2026)

- **Added** `GET /booking-groups/{group_id}/refund-summary/` (the Customer who booked; 404 for
  anyone else): `status`, one entry in `visits` per visit, and `unassigned` (a refund of a payment
  that never became a booking, usually null). Each entry has a `status`:
  - `NONE`: nothing to refund. Also every visit still going ahead.
  - `IN_PROGRESS`: started, not yet processed.
  - `PROCESSED`: processed by the payment provider. The bank may still need days to show it.
  - `DELAYED`: under review, refused, or not processed within 7 working days. A processed refund
    never becomes delayed.
  - `NO_REFUND`: cancelled, and the cancellation fee used up the whole amount.
  - `UNAVAILABLE`: cancelled, but the records do not say what happened to the money.
- Every amount is worked out on the server: `billed`, `refund` (money only), `processed`,
  `to_original_payment`, `to_wallet`, `coins_value`, `coins_returned`, `coupon_not_refunded` and
  `kept` with `kept_reason` (`CANCELLATION_FEE` or `WORK_DONE`). `kept` is null when something was
  kept and the records do not say why. `references` lists our reference for
  each refund, such as `VSH-RF-3F9A2C71`.
- An Instant booking answers `NONE` with no visits.
- **Added** `coupon` to `Order.payment_split`: the part of the total a coupon paid for.
- `GET /refunds/{refund_id}/` keeps its shape. For a Customer, `failure_code` is now always blank,
  and so is `provider_refund_id` when it was our own reference for a wallet-only refund.
- `Refund.status` can now be `SUBMITTED` for a moment, while the provider is being asked. The value
  was already in the contract.

## 1.163.0 - Stays configuration lands on main (22 December 2026)

- No new change of its own. The contract now also carries the Stays changes listed under
  1.154.0 to 1.159.0 below (built on `stays-configuration-changes`, which held those numbers while
  1.160.0 to 1.162.0 reached `main` first).

## 1.162.0 - Partner adds a PIN code (21 December 2026)

- **Added** `GET /partner/area-pins/` (approved service partner): `areas` (`service_area_id`,
  `name`) where they work now, `requests` (the PIN codes still waiting on Operations, in the
  `PartnerAreaRequest` shape: `WAITING`, `AREA_FULL` or `READY`) and `max_requests` (5). 409
  `partner_not_approved` for anyone else (drivers, captains, applications not approved).
- **Added** `POST /partner/area-pins/` `{postal_code, move_base?, weekly_hours?, latitude?,
  longitude?}`. `outcome` is one of:
  - `ADDED`: an open area covers the PIN; it is added at once with the partner's usual weekly
    hours. No "area added" notice is sent (they did it on screen).
  - `ALREADY_YOURS`: one of their areas covers it already.
  - `REQUESTED` / `AREA_FULL`: no open area covers it (or its area takes no new partners); the
    PIN is saved to the same request queue Operations see at registration. Sending it again does
    not add a second row.
  - `NOT_ALLOWED`: Operations switched that area off for this partner, declined the PIN, or the
    area offers none of their work. Nothing is saved; the app says "chat with us".
  - `MOVE_NEEDED`: the PIN is farther than the travel distance from the starting point
    (`distance_km`, `base_postal_code`, and `leaving_area_names` a move would retire). Nothing is
    saved. Sending again with `move_base: true` moves the starting point to the PIN (the partner's
    own position when `latitude`/`longitude` lie inside it), exactly as the profile screen does.
  - `HOURS_NEEDED`: the partner has no weekly hours to carry over. Nothing is saved. Send again
    with `weekly_hours` (`[{weekday 0-6, starts_at, ends_at}]`, one window a day).
  - Errors: 400 bad input; 409 `partner_area_requests_limit` when 5 PINs already wait; 422
    `postal_code_not_located` (the map cannot place the PIN), 503 the same code when the map
    service is down (retryable). Throttled per user (`partner_area_pins`, 30/min).
- **Added** `DELETE /partner/area-pins/requests/{postal_code}/`: takes back a waiting PIN (204);
  404 `area_request_not_found`. A PIN Operations declined stays on their record.
- **Changed** `PartnerApplication.area_details[]` adds `added_by_partner_at` (null when Operations
  added the area), so the Operations record shows "Added by partner".
- Operations' own "Add area" (`add_area_to_approved_partner`) is unchanged.

## 1.161.0 - Catalogue search endpoint (20 December 2026)

- New `GET /search/?q=&input=typed|voice`: one catalogue search for the website, the app and the
  assistant. Signed-out callers may use it; it is throttled per IP (`search`, 60/min). `q` is 1 to
  120 characters after trimming, otherwise 400; `input` is optional and defaults to `typed`.
- Response: `query` (as sent, trimmed), `searched_for` (after cleaning, synonyms and spelling),
  `match`, `services` (the same `ServiceCard` the category list returns, best first, at most 50)
  and `categories` (`slug`, `name`).
- `match` says how the services were found: `all_words` (they match what was asked), `spelling`
  (nothing matched as typed; they match `searched_for`, a spelling fix of it), `some_words` (no
  exact match: at most 10 closest services, to be labelled as closest and never shown as a match)
  or `none` (nothing matched; `services` is empty).
- Behaviour only: the search cleans the text before matching (punctuation, "A.C." to "ac"), drops
  filler words, trims word endings, and maps synonyms from a table Operations edit in Django
  admin. Each search is logged as `searched_for`, `match`, `result_count` and `input` only, with no
  user, phone number or IP, and never when the query has six or more digits in a row. Rows are
  deleted after 90 days.

## 1.160.0 - Rides v2 (21 December 2026) (was 1.138.0 on `rides/v2`; 1.154.0-1.159.0 are held by `stays-configuration-changes`)

Customer:

- **Added** `GET /rides/recent-places/`: the rider's last 5 distinct drop places from completed
  rides, newest first (§5.1 RECENT). Same shape as the place search: `{results: [{label,
  latitude, longitude}]}`.
- **Changed** `GET /geocoding/autocomplete/` and `GET /geocoding/places/{place_id}/` need a
  signed-in user (they are billed per request). Autocomplete is limited to 90 a minute and details
  to 20 a minute.
- **Added** `GET /geocoding/autocomplete/` (`q`, `session`; optional `latitude`, `longitude`,
  `radius_m` up to 50000): Google Places suggestions in India as `{results: [{place_id,
  main_text, secondary_text, distance_m}]}`. A point gives distances; a radius also prefers
  places around it.
- **Added** `GET /geocoding/places/{place_id}/` (`session`): `{label, latitude, longitude}` of
  the chosen suggestion. `GET /geocoding/search/` is unchanged.
- **Changed** `GET /rides/` and `GET /rides/booked/` (the rider's Activity): each row adds
  `captain` (`name`, `photo_url`, `vehicle` with `vehicle_type`, `make_model`, `colour` and
  `plate_last4`; null until a captain accepts), `my_rating`, `distance_m`, `duration_s` and
  `route_polyline`.
- **Changed** `GET /partner/rides/history/` (the captain's Trips): each row adds `earned_paise` (what
  the trip adds to the Earnings totals), `rider_first_name`, `rating_received` (the stars the rider
  gave, or null) and `route_polyline`. The row schema is now `CaptainTrip` (was `RideHistory`).
- **Changed** `GET /rides/{id}/`: `captain.vehicle.registration_number` is the full plate only
  while the ride is live, and its last 4 characters once it has ended.

Operations:

- **Added** `POST /operations/rides/rate-cards/copy/` (`source_area_id`, `target_area_ids`,
  `confirm`): copies the source area's active rate cards to the target areas. With `confirm`
  false it only says what would be created and writes nothing. Active cards a target already
  has are never overwritten; a repeat creates nothing. Each confirmed copy is recorded (who,
  when, from, to).

## 1.159.0 - Stays: floors are picked from a fixed list (20 December 2026)

- A room's floor and `PUT .../floors` accept only the listed floors: "Basement 2",
  "Basement", "Lower ground floor", "Ground floor", "Upper ground floor", "1st floor" to
  "50th floor", "Terrace". Older spellings of those ("Floor 1", "G") are still read as them;
  any other name fails with `floor_invalid`. Free-text floor names are gone.
- `managed_floors` is kept lowest first. Saved floors were mapped onto the list; names not
  on it were cleared from their rooms.

## 1.158.0 - Stays: no floors step; one spelling per floor (20 December 2026)

- Partner apps no longer have a "Which floors have guest rooms?" step; each room's floor is
  picked where the room is added. Adding or moving a room (`POST .../rooms`, unit create
  with `room_floors`, room `PATCH` with `floor`) onto a floor the property does not list yet
  adds it to `managed_floors` instead of failing with `floor_invalid`. `floor_invalid` now
  means a name over 60 characters or more than 100 floors.
- Floor names are stored in one spelling: "floor 1", "1 floor", "first floor", "1ST FLR" →
  "1st floor"; "G"/"0" → "Ground floor"; "B1" → "Basement"; "roof top" → "Terrace"; other
  names are trimmed and capitalised. `PUT .../floors` with two spellings of one floor fails
  with `floor_duplicate`. Floors already saved were rewritten the same way.
- A property created with `total_floors` lists "Ground floor", "1st floor", "2nd floor", ...

## 1.157.0 - Stays: furnishing is a room question (20 December 2026)

- Category `property_schema` no longer carries `furnishing` (nor requires it); it is asked by
  each room configuration (`attributes.furnishing`: `Furnished`, `Semi-furnished`,
  `Unfurnished`), so one building can list furnished and unfurnished flats.
- `GET /api/v1/stays?furnishing=` matches a room's own answer; a place-wide answer saved
  earlier covers only rooms that do not say. Those place answers were copied onto such rooms.
- Withdraws 1.156.0's "place answer wins" rule; room furnishing is kept on save again.

## 1.156.0 - Stays: hosts say which stays they accept (20 December 2026)

- Host property `structured_fields` may hold `accepted_stays`: a non-empty list of distinct
  `DAY`, `WEEK`, `MONTH`, `LONG`. Anything else is refused with `accepted_stays_invalid`. A
  save that leaves it out keeps the saved answer, like the house rules.
- `GET /api/v1/stays?stay_length=` keeps a listing that answered only if its `accepted_stays`
  holds that length (and its minimum stay still fits). Listings that have not answered are
  judged by minimum stay alone, as before.
- Guests see "Stays accepted" among a property's highlights.
- (Withdrawn in 1.157.0: furnishing is a room question.)

## 1.155.0 - Stays search: rules, safety, stay length, radius, "without" choices (20 December 2026)

- `GET /api/v1/stays`:
  - `ac=false` keeps non-AC rooms and `food=false` stays without food; both were ignored before.
  - `attached_bathroom=false` keeps rooms with a shared bathroom.
  - `rules`: comma-separated `no_curfew`, `visitors`, `smoking`, `pets`, `alcohol`,
    `security_guard`. Listings that have not answered are left out.
  - `stay_length`: `DAY`, `WEEK`, `MONTH` or `LONG` (3 months). Keeps listings whose
    `min_stay_nights`, counted in their own price period, fits.
  - `radius_km`: with `lat` and `lng`, 1 to 25 km.
- Property `structured_fields` take `curfew`, `visitors`, `smoking`, `pets`, `alcohol` and
  `security_guard`, each true or false (`house_rule_invalid` otherwise). Guests see the answers
  among the property's highlights.

## 1.154.0 - Stays search: floor, "4+" sharing and students (20 December 2026)

- `GET /api/v1/stays` takes `floor`: `ground`, `1`, `2`, `3` or `4plus`. It keeps listings with a
  room on that floor, read from the floor names hosts give rooms ("Ground floor", "1st floor").
  With `available_now`, the same room must be free.
- `sharing_count=4` now means four or more guests to a room.
- `tenant_preference` takes `STUDENT`. Every choice also reads the `gender` (Gents, Ladies,
  Unisex) and `occupant` (Students, Working professionals) a PG or hostel gives, so "Ladies" no
  longer shows a Gents PG. `FAMILY` leaves out PGs and hostels.

## 1.153.0 - Service detail: equipment per option; policy kinds CUSTOMER_PROVIDES and FAQ (20 December 2026)

- `GET /services/{slug}/` (and `/configuration/`): each `variants[]` row adds `equipment`, the
  tools the professional brings, read from the option's ACTIVE A1 configuration
  (`required_equipment`). Trimmed, blanks and case-insensitive repeats dropped, in the order
  Operations wrote them; `[]` when there is no ACTIVE configuration. Service cards do not carry
  it, and what a Partner sees in a job offer is unchanged.
- `ServicePolicy.kind` adds `CUSTOMER_PROVIDES` ("Please keep ready": `text` is a 1–3 word
  label, `title` blank) and `FAQ` (`title` is the question, `text` the answer). Both come back in
  `policies` like the other kinds; inactive rows do not. Operations enter them in Django admin.
- Behaviour only: the catalog seed and import commands now switch off only the kinds they write
  (`INCLUDED`, `EXCLUDED`, `GOOD_TO_KNOW`, `PROCESS`), so a re-run keeps the rows Operations
  entered.

## 1.152.0 - Stays documents and finance fixes (17 December 2026) (was 1.146.0 on `feat/stays-monetisation`)

- Behaviour only: a card payment that lands after its payment window closed takes the wallet
  share and V Coins again when the booking is still payable. If the Customer has since spent
  them, or the booking is closed, the card money is refunded and the wallet and coins are not
  returned a second time (`capture_after_funding_released` alerts Finance). An unpaid wallet
  top-up whose window closes now shows as released instead of pending; a late payment still
  credits it. A "failed" event that arrives after a payment went through changes nothing.
- Enquiries and visits require contact unlock.
- Receipts show V Coins as funding and refund reporting apportions GST.
- Operations can list and resolve financial alerts with an audited note.
- Stays purchases issue invoices and refunds issue credit notes with buyer downloads.
- `GET /me/stays/contact-packages` rows add `expires_at` and `is_usable`; `contacts_left` counts only credits that can still be used (0 once a package has expired).
- Operations financial alert `parties` also lists `customers` and `bookings`, and each order carries its status and total.
- `POST /partner/stays/properties/{id}/share-contact` now covers every property of the owner, now
  and later; a new property starts with the owner's earlier answer in `contact_consent_at`, or null
  if they have never agreed. A first listing is refused with `contact_consent_required` until then.
- Removed `/stop-sharing-contact`: owners cannot switch it off.
- On a guest's own `StayEnquiry` and `StayVisit`, `host_phone` is empty, `host_name` is
  "Verified owner" and `property_title` is the public title until the guest unlocks that owner.
  Partner and Operations responses are unchanged. No field was added or removed.
- Growth now includes one featured slot and Premium three. `featured_options` offers an extra
  slot for 7 days at 3900 paise or 30 days at 9900 paise, before GST. Moving to a plan with fewer slots ends the extra ones.

## 1.151.0 - Rooms / PG / Hostel pricing: owner plans, contact packages, GST, consent (15 December 2026) (was 1.145.0 on `feat/stays-monetisation`)

- Owner plans: `StaySubscriptionPlan` adds `quarterly_price_paise`, `annual_price_paise`,
  `max_rooms` (0 = no limit) and read-only `period_prices` (each period sold, with GST).
  `StaySubscription` adds `period` (`MONTHLY`, `QUARTERLY`, `ANNUAL`, `TRIAL`), `base_paise` and
  `gst_paise`. `POST /partner/stays/subscription` takes an optional `period` (default `MONTHLY`).
- Added `POST /partner/stays/subscription/trial`: the one free trial per owner. Refusals:
  `trial_used`, `trial_unavailable`, `plan_already_active`.
- `GET /partner/stays/subscription` adds `free_room_limit`, `featured_options`,
  `trial_available`, `trial_days` and `trial_plan_name`; `usage` adds `active_rooms` and
  `room_limit`. Going live or adding rooms past the room limit is refused with
  `plan_room_limit_reached`.
- One unlock now covers the owner: every property of the same owner shows the contact without
  another credit. Enquiries and visit requests no longer need an unlock.
- GST: `StayContactPlan` adds `price` (`base_paise`, `gst_rate_bps`, `gst_paise`, `total_paise`);
  `StayContactPass` and `StayFeaturedSlot` add `base_paise` and `gst_paise`. Every Stays charge is
  the price plus GST.
- Featured listings: `POST /partner/stays/featured-slots` takes an optional `days` (one of
  `featured_options`); `StayFeaturedSlot` adds `days`.
- Owner consent: `contact_consent_at` on the host's and Operations' property views.
  `POST /partner/stays/properties/{id}/share-contact` and `/stop-sharing-contact` set it; a listing
  cannot go live without it (`contact_consent_required`), and withdrawing it pauses a live one.
- Settings (`/ops/stays/monetization-settings`) add `free_room_limit`, `trial_plan`, `trial_days`,
  `gst_enabled`, `gst_rate_bps`, `featured_short_price_paise` and `featured_short_days`.
- Added `GET /ops/stays/pricing-history`: every Operations change to Stays prices, limits and tax,
  with who, when, old and new value.
- `GET /stays/properties` adds `layout`, `furnishing`, `attached_bathroom`, `amenities` and
  `available_now`. Owners whose plan includes priority listing rank after featured listings.

## 1.150.0 - Orders say how they were paid (15 December 2026) (was 1.144.0 on `feat/stays-monetisation`)

- `Order` adds `payment_split` (nullable): `coins_used`, `coin_discount`, `wallet`, `online` and
  `paid`. `paid` is wallet plus online; `coin_discount + paid` is the Order total. Null when no
  captured payment is recorded. The receipt PDF prints the same split.

## 1.149.0 - Operations wallets, V Coins and referrals: totals, lists and full wallet history (15 December 2026) (was 1.143.0 on `feat/stays-monetisation`)

- Added `GET /operations/wallets/` (`q`, `state`, `cursor`), `GET /operations/wallets/summary/` and
  `GET /operations/customers/{customer_id}/wallet/`. Operations only.
- Removed `wallet_transactions` from `OpsCustomerLedger`: it stopped at 100 rows. The customer
  wallet list above replaces it and is paged.
- Added `GET /operations/coins/` (`q`, `state`, `cursor`), `GET /operations/coins/summary/` and
  `GET /operations/referrals/summary/`. Operations only.
- `GET /ops/referral/attributions/`: `q` (name or mobile number) replaces `phone`; rows add
  `referrer_name` and `referee_name`.

## 1.148.0 - Stays booking and availability: dated room holds, booking lifecycle, manual bookings, review rules (14 December 2026) (was 1.142.0 on `feat/stays-monetisation`)

Every offline stay booking (from an enquiry, a visit, or added by the host) now holds a room, or
one bed of a shared room, for a date range. Paid online reservations are checked against the
same holds under one lock, so no two sources can take the same room for the same nights.
Bookings end as completed, cancelled or no-show. Reviews open only once a stay has started.
Plan proposal: `contracts/proposals/0034-stays-after-booking-edge-cases.md`.

**Partners**

- **Added** `GET /partner/stays/bookings` (`tab` = `current` | `past` | `all`, `property_id`,
  cursor) and `POST /partner/stays/bookings` (manual booking: `property_id`, `room_id`, `bed`,
  `check_in`, `check_out`, `guest_name`, `guest_phone`, `note`). Each booking has `status`
  (`BOOKED`, `COMPLETED`, `CANCELLED`, `NO_SHOW`), `phase` (`UPCOMING`, `ONGOING`, `ENDED`),
  room, `bed` / `bed_label`, dates, guest and `actions`.
- **Added** `POST /partner/stays/bookings/{id}/{extend|set-move-out|complete|cancel|no-show}`
  (`check_out` for extend).
- **Changed** `POST /partner/stays/enquiries/{id}/confirm`: adds `bed`, `check_in`, `check_out`,
  `open_ended`. Where the property has numbered rooms and no `room_id` is sent, the first room of
  the enquiry's type free for the dates is taken; `400 room_required` if none is.
- **Changed** `POST /partner/stays/rooms/{id}/book`: requires `check_in`; adds `check_out`,
  `bed`, `guest_phone`, `note`. Without `visit_id` it is a manual booking (name and mobile
  required).
- **Changed** room payload: adds `bookings` (current and upcoming stays) and `bed_count`;
  `status` reads `BOOKED` while the whole room, or every bed, is taken today. Switching a room off
  keeps its bookings; deleting one with bookings is `400 room_has_bookings`.
- **Added** `GET /partner/stays/payments`: what the host has paid the platform (host plans and
  bought featured slots), newest first, at most 100: `kind` (`PLAN`, `FEATURED_SLOT`), `item`,
  `detail`, `amount_paise`, `refunded_paise`, `paid_at`, `starts_at`, `ends_at`, `status`,
  `reference`. Only captured payments.
- New errors: `room_dates_taken`, `room_required`, `bed_required`, `check_out_required`,
  `invalid_dates`, `booking_action_not_allowed`, `guest_phone_required`, `own_property`.

**Guests**

- **Changed** enquiry and visit `status` gain `COMPLETED` and `NO_SHOW` everywhere they appear.
- **Changed** `GET /stays/{key}`: `reviews` holds the newest 10 published reviews,
  `customer_name` is first name and last initial; adds `review_opens_on`, `review_count` and
  `average_rating` (over every published review).
- **Changed** `GET /stays`: optional `check_in` / `check_out` leave out room types with no room
  or bed free for those dates. Without dates nothing is filtered by bookings. **Added**
  `GET /stays/{id}/reviews` (cursor, 10 a page). Hidden reviews are not shown or counted.
- **Changed** `POST /stays/reviews`: `400 stay_not_completed` before a monthly stay's move-in or
  before a nightly stay ends; `400 own_property` on your own listing.
- **Changed** `POST /stays/enquire`, `POST /stays/reserve`, `POST /stays/book`:
  `400 own_property` on the guest's own listing.

**Operations**

- **Added** `GET /ops/stays/bookings` (`tab`, `property_id`, `q`) and
  `POST /ops/stays/bookings/{id}/{action}` (same actions, `reason` required; audited; host and
  guest notified).
- **Added** `GET /ops/stays/reviews` (`status`, `property_id`) and
  `POST /ops/stays/reviews/{id}/{hide|restore}` (`reason` required to hide).

## 1.147.0 - Stays monetisation: owner-contact unlock, host plans, featured slots (13 December 2026) (was 1.141.0 on `feat/stays-monetisation`)

Guests see every property but not who owns it or exactly where it is until they unlock the
owner's contact: a few free unlocks, then a contact plan. Hosts list a few properties free;
Growth Host lifts the limit and includes featured slots; extra slots are sold one at a time.
Plan proposal: `contracts/proposals/0033-stays-contact-unlock-and-host-plans.md`.

**Guests**

- **Changed** `GET /stays`, `GET /stays/{key}`, `POST /stays/search`: `title` is now the public
  title ("Boys PG in Gachibowli"), `host_name` is always "Verified owner" and `host_phone` is
  always empty. Text search no longer matches the real title or the owner's name. Slugs are built
  from the public title. **Added** `is_featured`; the default sort lists featured properties
  first (rotating daily), price and rating sorts are unchanged.
- **Added** `GET /stays/{id}/contact` (`no-store`): `unlock_state` (`next_action`: `UNLOCKED`,
  `UNAVAILABLE`, `SIGN_IN`, `USE_FREE`, `USE_PLAN`, `BUY_PLAN`) and, once unlocked, `contact`
  (real name, owner, phone, WhatsApp, address, exact pin).
- **Added** `POST /stays/{id}/unlock`: spends a free contact or a plan credit; repeating it is
  free. `400 contact_plan_required`, `400 daily_unlock_limit`, `400 property_unavailable`.
- **Added** `GET /stays/contact-plans`, `POST /me/stay-contact-plans` (`plan_id`, `property_id`;
  pay with `payment_attempt_id`, the property unlocks on capture), `GET /me/stay-contact-balance`,
  `GET /me/stay-unlocks`, `POST /me/stay-unlocks/{id}/flag`.
- **Changed** `POST /stays/enquire`, `POST /stays/visits`, `POST /stays/reserve`, `POST /stays/book`:
  `400 contact_locked` until the guest has unlocked the property.

**Partners**

- **Changed** `GET /partner/stays/subscription`: lists active plans and adds `usage`
  (`active_properties`, `property_limit`, `featured_slots`, `featured_slots_assigned`),
  `free_property_limit`, `featured_slot_price_paise`, `featured_slot_days`. `StaySubscription`
  adds `payment_attempt_id`; plans add `included_featured_slots`.
- **Changed** `POST /partner/stays/subscription`: open again. Paying while a plan runs or is in
  grace carries the remaining days over.
- **Changed** property submit and resume: `400 plan_property_limit_reached` beyond the free
  limit (submitted and live properties count; paused, drafts and archived do not).
- **Changed** property create/update: optional private `address`;
  `400 contact_details_not_allowed` for phone numbers, emails or links in the description, house
  rules or cancellation text. Partner and Operations property responses add `address`,
  `public_title` and `unlocks_30d`.
- **Added** `GET/POST /partner/stays/featured-slots` and
  `POST /partner/stays/featured-slots/{id}/assign` (`property_id`, null to empty;
  `400 featured_slot_cooldown` within 24 hours).

**Operations**

- **Changed** Operations stays list and moderation return `OpsProperty` (real identity).
- **Added** `GET/POST /ops/stays/contact-plans`, `PATCH /ops/stays/contact-plans/{id}`,
  `GET/PATCH /ops/stays/monetization-settings`, `GET /ops/stays/unlocks` (`flagged=true`),
  `POST /ops/stays/unlocks/{id}/replace-credit`, `GET /ops/stays/subscriptions`.
- **Added** payment purposes `A9_STAY_CONTACT_PLAN` and `A9_STAY_FEATURED_SLOT`.

## 1.146.0 - Stays: move a room to another configuration (18 December 2026)

A Partner can now move a numbered room between the configurations of its room type, such as a
Non-AC room that gained air conditioning.

- **Added** an optional `unit_id` to `PATCH /api/v1/partner/stays/rooms/{room_id}`. It must be
  another configuration of the room's own room type. With `look_id` the room takes that look of
  the new configuration; otherwise its first. A booked room, or one with a live online booking, is
  refused (`room_booked`, `room_has_bookings`).
- New refusal codes on stay saves: `price_basis_invalid` (per-bed pricing on a private room, or
  fewer beds than guests), `capacity_has_bookings` and `capacity_has_enquiries` (lowering guest
  capacity while rooms are booked or enquiries ask for more guests), and `too_many_guests` when an
  enquiry is booked into a room that fits fewer guests. Booking an enquiry into a room of another
  configuration now re-prices its estimate (`total_quote_paise`) for that configuration.
- `POST /api/v1/partner/stays/properties/{property_id}/submit` and `.../publish` now refuse with
  `room_photo_required` while any photo set that has rooms has no photo.

## 1.145.0 - Coupons, and V Coins on every payment (17 December 2026)

Operations can create coupons, and a Customer can pay with a coupon and V Coins on every booking
payment. Everything here is optional for a client: a payment started without the new fields is
charged as it was in 1.140.0.

**The pay box**

- **Added** `POST /customer/payment-preview/`: what one payment comes to with a coupon, V Coins and
  the wallet. Name the payment with `kind` and `reference_id`; a self-pickup rental that has no
  booking yet is named by `asset_id`, `start_date`, `end_date` and `quantity`. A refused coupon is
  a `200` with `coupon_error` (`code`, `message`). Clients show these amounts and work out none of
  their own. When `payment_attempt_id` is set the payment has already started, and its coupon and
  V Coins can't be changed. Limited to 30 requests a minute per Customer.
- **Added** `GET /customer/coupons/offers/`: the listed coupons that can be used on that payment,
  biggest `saving_paise` first. Takes the same reference, as query parameters.

**Starting a payment**

- **Added** optional `coupon_code`, `coin_burn_amount` and `expected_to_pay_paise` to the requests
  that start a fixed-price booking, extra work, crew booking fee, quote unlock (V Coins only),
  visit plan, stage or material payment, project extra work and rental payment.
- Send `expected_to_pay_paise` with the "To pay" the Customer was shown. If the payment would come
  to anything else the answer is `409 payment_preview_changed`, with the fresh preview in
  `details.preview`.
- A payment the coupon and V Coins cover in full is paid at once, with no Razorpay order.
- **Added** `coupon_discount_paise` to payment attempts, beside the coin and online amounts.
- **Renamed** the schema `TransportNoteRequest` to `CustomerTransportActionRequest`, which adds the
  three fields above. `note` is unchanged.

**V Coins**

- **Added** the `RETURN` kind to coin transactions: coins given back by a refund, with their
  original expiry date.

**Operations**

- **Added** `GET` and `POST /ops/coupons/`, `GET` and `PATCH /ops/coupons/{id}/`,
  `POST /ops/coupons/{id}/activate|pause|resume|end/`, `GET /ops/coupons/{id}/uses/` and
  `GET /ops/coupons/booking-types/`. Create, edit, activate and resume need a recent step-up;
  pause and end do not.
- A refused change is a `409` with `coupon_wrong_status`, `coupon_rules_locked` or
  `coupon_limit_below_used`.

## 1.144.0 - Background location for online service partners (18 December 2026)

- `POST /api/v1/partner/presence/online/` and `POST /api/v1/partner/presence/heartbeat/` accept
  an optional `captured_at`: when the device took the fix, in server time (use `server_now` to
  keep the offset). Older clients that omit it keep working; their fix is stamped with the
  request time, as before. On the heartbeat it is only sent with the four location fields.
- A heartbeat keeps only the newest fix. A fix older than the one on record, a repeat of it, one
  older than 30 minutes or one more than a minute ahead of the server clock is accepted but not
  recorded, so a delayed or replayed update never makes a partner look fresh. A heartbeat without
  coordinates still only renews the session. Going online with such a fix is refused with
  `409 partner_location_stale`.
- A heartbeat for a session that is over now answers `409 partner_presence_ended` (previously
  `partner_presence_invalid`) with `details.end_reason`: `PARTNER_OFFLINE`, `REPLACED`,
  `PRESENCE_EXPIRED`, `SUSPENDED`, `OFFBOARDED`, `MISSED_OFFERS`, or null for an unknown
  session. A session whose presence lapsed is reported as ended even before the sweep closes it;
  a late heartbeat no longer revives it. The heartbeat documents its existing `403` (partner no
  longer eligible).
- Behaviour only: every heartbeat renews presence for the full background TTL, so a phone that
  keeps reporting stays online; two hours is the limit for a phone that stops reporting. Location
  freshness for instant work is unchanged at 30 minutes and accuracy at 500 m.
- New partner notice `partner_location_refresh` ("Refresh your location"): sent once when a phone
  online in the background has sent no location for 20 minutes (`PARTNER_LOCATION_REMINDER_SECONDS`).
  It is not sent while instant jobs are paused or on a day off in every area.

## 1.143.0 - Scheduled job consent and dispatch timing (18 December 2026)

- `PATCH /api/v1/partner/application/` and `PATCH /api/v1/partner/me/` accept write-only
  `scheduled_consent: true`: the partner's own agreement that scheduled jobs are assigned during
  their saved hours, even while offline. The server stores a consent receipt (purpose
  `scheduled-auto-assignment`, version `2026-12-18`, time, hashed IP and device). `false` is
  refused; choose `instant_only` to stop scheduled jobs. `PATCH /partner/me/` also accepts an
  optional write-only `device_identifier` for that receipt.
- The application and the partner profile return read-only `scheduled_consent_at`: when the
  partner agreed to the current version, or null. Show the agreement unticked while it is null.
- Submission, first Operations approval, resuming scheduled jobs and switching from instant-only
  back to scheduled all require weekly hours **and** the agreement. Reinstating a suspended
  partner does not; they get no scheduled jobs until they agree. Customer slot availability and
  scheduled auto-assignment exclude partners without it, exactly as they exclude instant-only and
  paused partners. Instant jobs, quotes, crew offers and project visits do not need it.
- Behaviour only: an instant offer moves to the next candidate when its 30 seconds lapse rather
  than at the next sweep, and going offline closes the partner's unanswered instant offers at once.
  An offer whose alert the platform failed to deliver no longer counts as a missed offer. An offer
  that lapses after Operations paused its area becomes `REVOKED`, not `EXPIRED`, and is not a miss.
- A nearby-area calculation that could not finish never removes a saved working area. A PIN the
  geocoder cannot place is left out of the preview without marking every preview incomplete.

## 1.142.0 - Distance-based service coverage (18 December 2026)

- POST /api/v1/partner/coverage-preview/ returns approximate nearby area names for a confirmed work base.
- Include base_postal_code in work_base to opt into automatic coverage. Omit manual area IDs.
  Existing area-only partners retain their coverage. The PIN is exposed only alongside base coordinates.
- Offer eligibility uses actual customer coordinates, including newly open areas.

## 1.141.0 - Service partner registration and dispatch (17 December 2026)

**Partner registration and profile**

- `PATCH /api/v1/partner/application/` accepts an optional `experience_band` instead of
  `experience_years`. Use exactly one when editing experience. The values are `NEW` (under
  one year), `ONE_TWO`, `THREE_FIVE`, `SIX_TEN` and `ELEVEN_PLUS`. Read both fields anywhere
  professional experience appears. A band has null years. An exact number has a blank band.
  Existing numeric records keep their value. Update all readers before enabling band writes.
- The same endpoint and `PATCH /api/v1/partner/me/` accept `instant_only` and a complete
  `work_base` object containing `base_latitude`, `base_longitude` (decimal strings, six places
  maximum), and `travel_radius_km` (5, 10, 15 or 20). Reads expose the three fields flat.
  A null base keeps legacy area coverage. Changing the base grants no new areas.
- `working_hours_required` on the application identifies when submission and approval require
  weekly rules for all active areas. The approved services profile also accepts `biography`
  and `scheduled_paused`. Restore weekly rules before switching scheduled work back on.
- `PATCH /api/v1/partner/availability/` requires `starts_on`, `ends_on` (inclusive local dates,
  up to 366 days) and `on_leave`. True adds leave across active areas. False removes days off
  within that range. A conflict with custom hours refuses the whole leave request. The existing
  GET and full replacement PUT keep their shapes.
- Presence online and heartbeat return `background_reachable` and nullable `instant_block_reason`.
  Known reasons are `OFFLINE_FOR_SAME_DAY`, `location_stale`, `instant_paused` and `on_leave`.
  These describe general readiness. A particular job still needs area, distance and capacity checks.

**Booking behaviour**

Instant service offers use fresh GPS, an online session, 2/4/6 km bands and a 30-second maximum
per initial offer within the existing search deadline. Weekly hours apply to scheduled jobs.
Leave and reservations still block instant jobs. Scheduled bookings retain direct assignment.
Operations sees travel band, reserved minutes and last attempt in the ranking snapshot.
Project visits use approved project capabilities. Quotes and crew invitations have no technician
session prerequisite. Crew checks include daily absences and existing assignments across agencies.

## 1.140.0 - Pricing and GST: tax on top of the price (15 December 2026)

Fixed-price home visits can now charge GST on top of the price, instead of inside it. A client
reads one flag to know which: `tax_included` is true while the GST is already inside `total`,
and false when it is added on top (`tax` is then part of `total`). Bookings made before the
switch stay `tax_included: true` and are never re-priced.

**Cart, plans and quotes**

- **Added** `tax_included` to the cart `estimate` and to each of its `visits`.
- **Added** `tax_included` to each fulfilment plan and plan unit, and to the group quote and each
  of its units.
- **Added** `tax_included` to the single-visit quote. Its `tax.included_in_total` is now real: it
  used to be always `true`, and follows `tax_included` now.
- **Added** the `TAX` kind to quote lines. A visit priced with GST on top has two `TAX` lines, one
  for the GST on the job and one for the GST on the platform's part.

**Partner earnings statement**

- **Added** two values to a statement line's `source.type`: `CANCELLATION_FEE_SHARE` (the Partner's
  share of a cancellation fee the Customer keeps) and `TDS` (income tax held back under section
  194-O once a Partner's year passes 5 lakh). TDS is switched off for now, so no `TDS` line is
  written until it is turned on. A client that does not know a value should show the line's amount
  with a plain label, as it does for `OTHER`.

**Partner bank details**

- **Added** an optional `pan` to `POST /api/v1/partner/payout-account/` (10 characters, for example
  `ABCPE1234F`; leave it out or send `""` when the Partner has none to give) and `pan_masked`
  (`ABCPE****F`, or `""`) to the Partner's own account response. The full `pan` is on the
  Operations account review list only. Clients that do not send it keep working.

## 1.139.0 - Terms & Conditions and policies, published once (14 December 2026)

V Solve Hub's legal documents are now served by the API, so the website and both apps show the
same text: the Terms & Conditions, the terms for each kind of service and the policies (privacy,
cancellation and refund, payment, partner, KYC, reviews, V Coins, safety, AI, prohibited
activities, intellectual property and grievance redressal). All take effect on 1 December 2026.

**Legal**

- **Added** `GET /legal/documents/` (public): the effective date, the version every document
  carries, the company's contact details (name, registered office area, support email and phone,
  Grievance Officer) and the list of documents anyone can read today, each with `group`
  (`platform`, `service`, `policy`) and `audience` (`all`, `customer`, `partner`). The Ride &
  Mobility and Courier & Delivery terms are listed only once Rides is open to everyone.
- **Added** `GET /legal/documents/{slug}/` (public): one document in full, as `blocks`
  (`heading` with `level` and `anchor`, `paragraph`, `list` with `items`, `table` with `rows`)
  plus its "In short" `summary`. `404` for a document that is not published.
- **Added** `GET /legal/booking-terms/?category=…&subcategory=…` (public): the documents to name
  beside a booking's pay or confirm button: the Terms & Conditions, the Privacy Policy, the
  Cancellation & Refund Policy and the terms of each service in the booking.
- **Added** `POST /legal/acceptances/` (signed in): `{documents: [slug…], shown_at}` with
  `shown_at` one of `sign_in`, `checkout`, `booking`, `enquiry`, `application` records a consent receipt per
  document at its current version. Repeating it is a no-op. `400` names a slug that is not a
  published document.

## 1.138.0 - One application, one review: "Work you do" (12 December 2026)

A Partner picks every kind of work on one screen: fixed-price jobs, team work paid per day (A3)
and visit-then-quote work (A5). Team and project work used to be a second request on a second
screen ("Specialist work") that no client ever sent for review, so Operations never saw it. Now it
is saved with the application, sent for review with it, and decided in the same review.

**Partner application**

- **Added** to `GET /partner/work-catalog/`: each service's `group` (the photo tile a customer
  taps: `id`, `slug`, `name`, `icon_key`, `image_url`, `display_order`), and on each variant
  `work_kind` (`FIXED_PRICE`, `TEAM_WORK`, `VISIT_AND_QUOTE`), `asks` (`max_crew_size`,
  `max_project_value_paise`), `registration_questions` and `requires_insurance`. Team and
  visit-then-quote services with an active configuration are now listed beside fixed-price ones.
  A registration question an ask already answers (`crew_capacity`) is not published twice.
- **Added** `work_requests` to `PATCH /partner/application/`: the whole list of team and project
  services the draft asks for. Details (`max_crew_size`, `max_project_value_paise`,
  `registration_answers`) are optional everywhere: no screen asks for them, and whatever is given
  is checked for its shape only. A service left out is withdrawn. A fixed-price variant here is
  `400 m2_lifecycle_not_supported`.
- **Added** `work_requests` to `PartnerApplication` (also read by Operations): one row per
  service with `status`, details, `review_notes`, names and `work_kind`.
- **Changed** `POST /partner/application/submit/`: sends every team and project request for
  review with the application (`UNDER_REVIEW`). An application with team or project work and no
  fixed-price service may now be sent (a crew lead); one with no work at all may not.
- **Added** `GET /partner/work-requests/` (My work) and `POST /partner/work-requests/` ("Add work"
  and "Fix"): after the application is sent, each request goes straight into review. Before it
  is sent: `409 partner_transition_not_allowed`. An answer of the wrong kind:
  `400 m2_business_type_invalid`. A service paused by Vsolve:
  `409 m2_capability_transition_not_allowed`. Sending the same list twice changes nothing.
- **Changed** `POST /partner/capabilities/`: once the application is sent, the request goes
  straight into review (`UNDER_REVIEW`) instead of stopping at `REQUESTED`.

**Operations**

- **Changed** `GET /operations/capability-requests/`: `archetype` takes several values
  (`?archetype=A3_TIME_BLOCK&archetype=A5_CUSTOM_PROJECT`); **added** `partner_id`. Rows **add**
  `service_name`, `group_name`, `category_name`, `max_project_value_paise` and
  `application_status`.

**Data**

- Migration `partners.0036` moves team and project requests stuck at `REQUESTED` on an application
  that was already sent or approved to `UNDER_REVIEW`, with an audit row
  (`sent_for_review_on_upgrade`).

## 1.137.0 - Customer and Partner accounts are deleted separately (10 December 2026)

One phone number can hold a Customer account and a Partner account. A deletion now removes only
one of them.

**Every Customer and Partner client sends `X-Vsolve-App: customer` or `partner`.** It decides which
account a sign-in opens, which pending deletion a sign-in cancels, and which account a deletion
means. An app whose account is being deleted is treated as signed out. Clients that send nothing
keep working: a sign-in cancels any pending deletion, as before.

**Privacy**

- **Added** `scope` (`CUSTOMER` or `PARTNER`) to `POST /auth/privacy/requests/` (optional, defaults
  to the calling app) and to every privacy request returned. With the header, the list leaves out
  the other account's deletion.
- **Added** `409` `account_scope_required` (the person has both accounts and the request does not
  say which) and `409` `account_not_found`.

**Operations**

- **Added** `scope` and `person.accounts` to privacy requests, and the hold kind
  `account_unspecified` for deletions filed before this version by someone with both accounts.
- **Changed** `POST /operations/users/{user_id}/deletion-request/`: accepts `scope`, required
  when the person has both accounts.

## 1.136.0 - Crew day-hire fixes from the owner's test (10 December 2026)

Crew day-hire (A3). Fixes what the owner found running a crew booking end to end.

**Extras are not days**

- **Changed** an approved overtime or add-on on a crew shift-day now grows **that day** and appends
  no stage. Before, it appended a stage that every crew screen drew as an extra day and that could
  never settle, so the booking could never complete. Extra *days* still append a stage. No schema
  change; `staged_total_paise` and `amendment_delta_paise` move by the same amount as before.

**A day starts on its date**

- **Added** `day_state` (`upcoming` | `today` | `past`, nullable for an undated day) to
  `ShiftDaySummary` (`shift_summary` on every stage) and to `ShiftDay`. It is computed against the
  server's calendar day in Asia/Kolkata; clients must not read the device clock to label "Today".
- **Added** `409` `m2_shift_day_not_started` ("This day starts on Thu, 10 Dec."), with
  `details.starts_on`, on `POST /engagement-stages/{id}/arrival/`, `.../attendance/`,
  `.../attendance/respond/`, `.../settle/`, and on day one's
  `POST /requirements/{id}/crew/arrival/` and `.../crew/no-show/`, when the day is still in the
  future. Naming crew in advance stays allowed.

**No crew document check**

- **Changed** a crew member counts toward a lead's roster, the offer's headcount and men/women
  mix, and a shift-day's crew as soon as they are `ACTIVE`. `m2_roster_insufficient`,
  `m2_crew_mix_unmet` and `m2_crew_conflict` no longer mention verification.
- **Added** `roster_size` on `CrewOffer`. **Deprecated** `verified_roster_size` (same value, kept for
  app builds that predate this release).
- **Added** `trade_name` on `CrewOffer` (the trade in the catalogue's words) so the ringing offer says
  what kind of crew is wanted. **Fixed** `crew_mix` on `GET /partner/crew-offers/`: it was in the
  schema but missing from the payload.
- **Deprecated** `POST/PUT /partner/crew/{id}/documents/` and the four Operations crew-document
  endpoints (`m2_operations_crew_verification_queue`, `_crew_verify`, `_crew_documents`,
  `_crew_document_review`). They stay readable and callable; no app uses them.

**Crew roster**

- **Changed** `POST /partner/crew/` `phone_e164` accepts only `+91` and ten digits starting 6 to 9.
  `skill_codes` stays optional and is no longer sent by the apps.
- **Added** `POST /partner/crew/{id}/restore/`: removed (`ARCHIVED`) to `ACTIVE`, no phone number
  needed.
- **Added** `DELETE /partner/crew/{id}/`: only for somebody never named on any shift-day; `409`
  `m2_crew_has_history` otherwise (they stay as a removed person).

**Lead's day rates**

- **Added** `GET /partner/day-rates/`: each approved A3 capability x active service area with a live
  rate card, from the lead's side only (`lead_day_receipt_paise` per head per day, overtime per
  hour, day length, inclusions, effective date). Never the customer price, booking fee or margin.

**Operations: crew lead approval**

- **Added** `GET /operations/capability-requests/` (filter `status`, `archetype`) and
  `POST /operations/capability-requests/{id}/decision/` with
  `action` = `approve` | `request_changes` | `reject` | `suspend` | `reinstate` and a `note`
  (required except for approve and reinstate), through `transition_capability`. `409`
  `m2_capability_transition_not_allowed` for a move the state machine forbids or a missing note.

**Push**

- **Changed** crew-offer pushes (`m2.crew_offer.invited`) use the loud "Job offers" Android channel
  with a TTL that ends at the offer deadline, like a job offer. No schema change.

## 1.135.0 - Rides open to testers only until the launch (9 December 2026)

Rides, Pick up & Drop, Rental and Outstation (1.132.0-1.134.0) are in `main` before their launch.
The server decides who may see and use them, with `RIDES_ACCESS`: `off` (nobody), `testers` (only
the phone numbers in `RIDES_TESTER_PHONES`) or `everyone` (the launch). Production starts at `off`.
Operations always sees the Rides console.

**Rides**

- **Added** `GET /rides/access/` (signed in or not): `{"open": bool}`, whether Rides is open to the
  caller. Signed out, it is open only with `everyone`. The customer app shows the Pick up & Drop
  tile, and the partner app offers the captain track, only while it is `true`.
- **Changed** `GET /rides/availability/`: empty lists (nothing bookable) for a caller Rides is not
  open to, without a geocoding call.
- **Added** `403` `rides_not_open` on `POST /rides/quotes/`, `POST /rides/`,
  `POST /partner/rides/passes/` and `POST /partner/rides/duty/start/` for a caller Rides is not open
  to. Reads of a caller's own rides, passes and status are unchanged.

**Partner application**

- **Added** `403` `rides_not_open` on `PATCH /partner/application/` and
  `POST /partner/application/submit/` when the application's track is `RIDE_CAPTAIN` and Rides is
  not open to the applicant. Nothing is saved.

## 1.134.0 - Taxi: Rental, Outstation, Book for later

Additive. Taxi on the Rides engine (`docs/taxi/README.md` §4.4, ADR-0016). In progress on
`taxi/v1`: the endpoint changes of §4.4 are added here as they land.

- **Added** to every ride `vehicle_type`: `EV_CAB`, `PREMIUM`, `SUV`, `INNOVA`, `TEMPO` (D2).
- **Added** to every ride `kind`: `RENTAL` and `OUTSTATION` (D1). The generated enum is renamed
  `Kind899Enum` to `KindB9cEnum`.
- **Added** to the ride `state`: `BOOKED` (D7).

Customer:

- **Changed** `GET /rides/availability/`: adds `rental`, a list of `{vehicle_type, packages:
  [{hours, km, price_paise}]}` with only the packages each active rental card offers; `outstation`,
  the vehicle types with an active outstation card; and `book_ahead`: `{min_minutes, max_days,
  step_minutes}`. Each list is empty where its kind does not run (D19).
- **Changed** `POST /rides/quotes/`: `kind` may be `RENTAL` (needs `rental_hours` 2, 4 or 8, and no
  `drop`) or `OUTSTATION` (needs a `drop`, optional `round_trip`, and `return_at` when it is a round
  trip). A wrong shape is `400`. Errors: `422 rental_package_unavailable` (no vehicle here offers
  the package), `422 outstation_too_short` (under 40 km by road), `422 invalid_return_time` (not
  after pickup, or more than 7 days after it). A quote adds `rental_hours`, `included_km`,
  `extra_km_paise` and `extra_minute_paise` (rentals), `round_trip`, `return_at`, `billed_km`, `days` and
  `min_km_per_day` (outstation; the daily minimum on round trips only); each is null where it
  does not apply.
- **Changed** `POST /rides/quotes/`: optional `pickup_at` for `RIDE`, `RENTAL` and `OUTSTATION`
  (book for later). Errors: `422 book_ahead_not_allowed` (Pick up & Drop), `422 invalid_pickup_time`
  (not 60 minutes to 7 days ahead in 15-minute steps).
- **Changed** `POST /rides/`: a quote with `pickup_at` creates a `BOOKED` ride; `409
  too_many_booked` over 3.
- **Changed** `POST /rides/{id}/cancel/` and the Operations cancel: allowed in `BOOKED`.
- **Added** to every ride: `pickup_at`, `rental_hours`, `round_trip`, `return_at`, `fare_lines` (the
  bill: `code` FARE, PACKAGE, WAITING, EXTRA_KM or EXTRA_TIME, `text`, `amount_paise`) and `rental`
  (time and km used so far, only while a rental is in trip, else null).
- **Added** to the rider's ride: `search_starts_at` (booked trips only). Also on each history row.
- **Changed** the ride `drop`: a rental has no destination, so `latitude` and `longitude` are null
  and `address` is empty.
- **Added** `GET /rides/booked/`: the rider's booked trips, soonest pickup first.
- **Changed** captain offers: adds `pickup_at`, `rental_hours`, `round_trip` and `return_at`.
- **Changed** captain earnings: rental and outstation trips count like rides.
- **Changed** Operations rate cards: kinds `RENTAL` and `OUTSTATION`, with `rental_2h_paise`,
  `rental_4h_paise`, `rental_8h_paise`, `round_trip_per_km_paise` and `round_trip_min_km_per_day`.
  Each kind sends only its own fields (`400` otherwise); the server sets the rest to 0, so the
  price fields on create are no longer all required. `409 vehicle_not_allowed_for_kind` for a
  vehicle type the kind does not offer (D3).
- **Changed** `GET /operations/rides/`: `kind` adds `RENTAL` and `OUTSTATION`; new `booked=true`
  (booked, or searching with a pickup time); each row adds `pickup_at`.
- **Added** `PATCH /operations/rides/captains/{partner_id}/vehicle/` (`{vehicle_type}`), while the
  application is not yet approved; `409 vehicle_locked` after.
- **Renamed** generated enum `VehicleTypesEnum` to `VehicleTypeEnum`.

## 1.133.0 - Pick up & Drop V1

Additive. Parcels on the Rides engine (`docs/parcel/README.md` §4.2, ADR-0015).

Customer:

- **Changed** `GET /rides/availability/`: adds `parcel`, a list of `{vehicle_type,
  max_weight_grams, size_label}` with an active parcel rate card at that place (empty when
  Pick up & Drop does not run there), and `parcel_rules`: `{value_cap_paise, prohibited_items}`.
- **Changed** `POST /rides/quotes/`: optional `kind` (`RIDE` default, or `PARCEL`). With `PARCEL`,
  one quote per vehicle with an active parcel card (Bike, Auto), each with `max_weight_grams` and
  `size_label`.
- **Changed** `POST /rides/`: when the quote is a parcel quote, `parcel` is required: `mode`
  (`SEND` or `RECEIVE`), `payer` (`SENDER` or `RECEIVER`), `pin_required`, `pickup` and `drop`
  (each `name`, `phone`, `building`, `unit`, `meet_at` `CURB` or `DOOR`, `instructions` up to 120
  characters). `422 parcel_details_required` when a name or phone is missing at either end; `400`
  for a phone that is not a 10-digit Indian mobile.
- **Changed** `GET /rides/{id}/` and ride history: add `kind` and, for parcels, `parcel` (the
  details above, `payment_point` `PICKUP` or `DROP`, `delivery_pin` only to the booker, only when
  `pin_required` and only from `CAPTAIN_ASSIGNED` until `COMPLETED` or `RETURNING`,
  `return_fare_paise`, `return_payment_status`).
- **Changed** `POST /rides/{id}/cancel/`: a parcel can be cancelled only in `SEARCHING`,
  `CAPTAIN_ASSIGNED` and `CAPTAIN_ARRIVED`; otherwise `409 invalid_transition`.
- **Added** to the ride `state`: `RETURNING` and `RETURNED`. **Added** to `payment_status`: `UNPAID`.

Captain:

- **Added** `PUT /partner/rides/parcel-preference/` (`{takes_parcels}`). Bike and Auto captains
  only: `409 vehicle_not_eligible` for a Cab. `CaptainStatus` adds `takes_parcels`.
- **Changed** offers: a parcel offer adds `kind`, the drop address, both ends' `meet_at` and
  `payment_point`. Only on-duty captains with the same vehicle type and `takes_parcels` get it.
- **Changed** `POST /partner/rides/{id}/start/`: for a parcel this is "picked up" (`IN_TRIP`). It
  sets `final_fare_paise`; when the Sender pays, `payment_status` becomes `DUE`.
- **Changed** `POST /partner/rides/{id}/cancel/`: adds the reason `ITEM_NOT_ALLOWED` (parcels only,
  only from `CAPTAIN_ARRIVED`). The parcel ends `CANCELLED` and is not offered again.
- **Added** `POST /partner/rides/{id}/arrived-at-drop/`: `IN_TRIP` only; the last ping must be
  under 30 s old and within 200 m of the drop (`409 not_at_drop`). Sets `arrived_at_drop_at`. When
  the Receiver pays, `payment_status` becomes `DUE`. Repeating it returns the ride.
- **Added** `POST /partner/rides/{id}/deliver/`, with a required `Idempotency-Key`. `409
  not_at_drop` before arriving; `409 payment_not_collected` when the Receiver pays and the payment
  is not collected. When `pin_required`, `{pin}` is required: `400 pin_invalid` with
  `attempts_left`, the fifth wrong try `423 pin_locked`. Success: `COMPLETED`, `delivered_at`.
- **Added** `POST /partner/rides/{id}/receiver-unavailable/`: allowed when the free waiting minutes
  after `arrived_at_drop_at` are over, or the PIN is locked (`409 wait_not_over` otherwise). Prices
  the return leg with the fare engine; `503 routing_unavailable` (retryable) changes nothing. Sets
  `RETURNING`, `return_fare_paise` and `return_payment_status = DUE`. `CaptainRide` adds
  `receiver_unavailable_allowed_at`.
- **Added** `POST /partner/rides/{id}/returned/` (`{otp}`, the pickup code), with a required
  `Idempotency-Key`; within 200 m of the pickup (`409 not_at_pickup`). Sets `RETURNED`,
  `returned_at`. Wrong codes count on `otp_attempts` (`400` with `attempts_left`, the fifth `423`).
- **Changed** `POST /partner/rides/{id}/payment-received/`: for a parcel, marks every amount that
  is `DUE` as `COLLECTED`.
- **Added** `POST /partner/rides/{id}/payment-not-received/`: `RETURNED` parcels only; marks every
  amount that is `DUE` as `UNPAID`.
- **Changed** `GET /partner/rides/current/`: also returns a `RETURNING` parcel, and a delivered or
  returned parcel with an amount still `DUE`.
- **Changed** captain history and earnings: include parcels with `kind`; earnings count collected
  amounts only.

Operations:

- **Changed** `GET /operations/rides/`: filters `kind` and `payment_status` (including `UNPAID`).
- **Changed** `GET /operations/rides/{id}/`: adds the full `parcel` block with both ends' details.
- **Changed** rate cards: `kind` on create and list; `max_parcel_weight_grams` and
  `parcel_size_label` on parcel cards (a parcel card is `BIKE` or `AUTO`); `409 rate_card_exists`
  is now per area, vehicle and kind.
- **Changed** the Operations ride cancel: also works on `IN_TRIP` and `RETURNING` parcels.

## 1.132.0 - Rides V1

Additive. The first part of VSolve Rides (`docs/rapido/README.md`); later Rides endpoints are
added to this entry.

- **Added** `RIDE_CAPTAIN` to the Partner application `track`. A captain gives a name and accepts
  the agreements; trades, service areas and working hours are not asked.
- **Added** `DRIVING_LICENCE`, `VEHICLE_RC` and `VEHICLE_INSURANCE` to the Partner document
  `kind`. `required_document_kinds` on a `RIDE_CAPTAIN` application lists them after the identity
  documents, and submission and approval require all of them. Every other track is unchanged.
- **Added** `GET /partner/rides/me/` (`CaptainStatus`): `approval` (the application status, or
  `NOT_STARTED`), `is_approved`, `vehicle` (or `null`) and `blocked_reasons` (`not_approved`,
  `vehicle_missing`). Pass, duty and ride state are added later.
- **Changed**, additive: `CaptainStatus` (`GET /partner/rides/me/`) adds `last_duty_end`
  (`reason`, `ended_at`; `null` while on duty or before the first duty), so the app can say why
  the server ended duty (`PASS_EXPIRED`, `LOCATION_STALE`, `OPERATIONS`, ...).
- **Changed** (Revision 2 build): submitting a `RIDE_CAPTAIN` application now also needs a saved
  vehicle, refused otherwise with `409 partner_application_incomplete` and the message "Add your
  vehicle details before submitting." The vehicle locks once sent, so an application without one
  could never get one.
- **Added** `PUT /partner/rides/vehicle/` (`CaptainVehicleWriteRequest` → `CaptainVehicle`):
  `vehicle_type` (`BIKE`, `AUTO`, `CAB`), `registration_number` (stored upper-case without
  spaces), `make_model`, `colour`. Creates or replaces the vehicle; repeating it changes nothing.
  Allowed only while the captain application is `DRAFT` or `CHANGES_REQUIRED`:
  `403 captain_not_approved` otherwise, or with no captain application.
  `409 registration_already_used` when another captain holds the plate.
- **Added** `POST /rides/quotes/` (`FareQuoteRequest` → `201 FareQuoteList`): `pickup` and `drop`,
  each `latitude`, `longitude` and `address`. Returns `quotes`, one per vehicle type with an
  active rate card in the pickup's service area, ordered bike, auto, cab: `id`, `vehicle_type`,
  `fare_paise` (upfront, rounded to the rupee), `distance_m`, `duration_s`, `route_polyline`
  (Google encoded polyline) and `expires_at` (five minutes; a quote books at most one ride).
  Only the pickup must be in a service area. Signed-in callers only.
  `422 area_not_served` when the pickup is outside every active area or the area has no active
  rate card. `503 routing_unavailable` (retryable) when the route or the pickup's area cannot be
  worked out; no quote is saved and no fare is guessed. `400` when pickup and drop are the same.
- **Added** `RIDE_CAPTAIN_PASS` to the payment-attempt `purpose`: a captain's Daily Pass, charged
  without a checkout. The captain who bought the pass may read and pay the attempt.
- **Added** `GET /partner/rides/pass-plans/` (`CaptainPassPlan[]`): active plans, cheapest first:
  `id`, `code`, `name`, `price_paise`, `duration_hours`.
- **Added** `POST /partner/rides/passes/` (`BuyPassRequest` → `201 CaptainPass`), with a required
  `Idempotency-Key`; a retry with the same key replays the first answer. A `price_paise` of `0`
  plan is `ACTIVE` at once with `payment_attempt_id: null`. A paid plan is `PENDING_ACTIVATION`
  with a `payment_attempt_id` to pay; it becomes `ACTIVE` for `duration_hours` when the payment is
  captured. Buying the same plan again while its payment can still succeed returns that pass.
  `409 pass_already_active` while the captain has an active pass. `404` for an inactive plan.
  `GET` lists the captain's passes. `status` is a string: `PENDING_ACTIVATION`, `ACTIVE`,
  `EXPIRED` or `CANCELLED`.
- **Added** `POST /partner/rides/duty/start/` and `POST /partner/rides/duty/stop/` (`DutyStatus`:
  `on_duty`, `started_at`). Start is refused with `403 captain_not_approved` (not approved,
  suspended, or no vehicle; the message says which) or `403 pass_required`. Starting while on
  duty, or stopping while off duty, changes nothing. Stopping during a ride is allowed: the ride
  continues and no new requests arrive.
- **Changed** `CaptainStatus` (`GET /partner/rides/me/`), additive: `active_pass` (or `null`),
  `on_duty`, `duty_started_at`, and `blocked_reasons` may now include `suspended` (instead of
  `not_approved`) and `pass_required`.
- A pass past its `ends_at` expires within a minute; a captain on duty without a pass goes off
  duty then, unless they are on a ride, in which case they go off duty after it.
- **Added** `POST /partner/rides/location/` (`LocationPingRequest` → `204`): `latitude`,
  `longitude`, `accuracy_m` (above 0), optional `heading` (0–360) and `captured_at`. Send every
  5 s while on duty, including during a ride. `409 not_on_duty` when the server has ended duty
  (the app stops pinging and says so); `422 location_stale` when `captured_at` is more than 30 s
  old or more than 5 s ahead (a wrong phone clock); `503 location_unavailable` (retryable). A
  captain on duty goes off duty (`LOCATION_STALE`) after 2 minutes without a ping.
- **Added** `GET/POST /operations/rides/rate-cards/` and `PATCH /operations/rides/rate-cards/{id}/`
  (`RideRateCard`), Operations only. `GET` filters by `service_area_id`, `vehicle_type` and
  `active`. `POST` creates a card; `409 rate_card_exists` while one is active for that area and
  vehicle. `PATCH` with prices makes a new version and retires the old one (quotes keep the old
  price); `PATCH {"is_active": false}` alone switches that vehicle off in that area;
  `409 rate_card_inactive` for a retired card. Every amount is a whole number, never negative.
- **Added** `GET/POST /operations/rides/pass-plans/` and `PATCH /operations/rides/pass-plans/{id}/`
  (`CaptainPassPlanOps`), Operations only. `code` is unique and cannot change; `duration_hours`
  is at least 1. Switching a plan off removes it from the captains' list.
- **Changed** (Revision 2), additive: `POST /rides/quotes/` is limited to 20 calls a minute per
  user and answers `429 throttled` beyond it. `GET /partner/rides/me/` adds `queued_pass` (or
  `null`) and `server_now`; the duty start and stop answers add `server_now`. The app keeps the
  offset between `server_now` and the phone clock and sends location `captured_at` in server
  time. A pass `status` may be `QUEUED`: a paid pass captured while another is active waits and
  starts the moment that one ends. `POST /partner/rides/passes/` answers
  `409 pass_purchase_pending` for any other plan while a paid purchase (under 30 minutes old)
  is still going through.
- **Added** `GET /rides/availability/?latitude=&longitude=` (`Availability`): `vehicle_types`,
  the types bookable at that place, cheapest first; empty when Rides does not run there. Open to
  signed-out callers, with the serviceability rate limit. `400` for a missing or out-of-range
  place; `503 routing_unavailable` (retryable) when the place cannot be looked up. It drives the
  Rides entry on the customer Home screen; there is no Rides catalogue category.
- **Added** the captain trip steps, each answering the ride (`CaptainRide`) and refusing from the
  wrong state with `409 invalid_transition`; repeating a step that is done returns the ride.
  `POST /partner/rides/{ride_id}/arrived/`: `409 not_at_pickup` unless the last ping is under 30 s
  old and within 200 m of the pickup, `503 location_unavailable` when Redis is down.
  `POST /partner/rides/{ride_id}/start/` (`StartTripRequest`: `otp`, 4 digits; required
  `Idempotency-Key`): a wrong code answers `400 otp_invalid` with `details.attempts_left`, the
  fifth `423 otp_locked`; a retry with the same key replays the answer without counting again.
  Starting fixes `waiting_paise`. `POST /partner/rides/{ride_id}/complete/`: `final_fare_paise` is
  the fare plus waiting, `payment_status` `DUE`. `POST /partner/rides/{ride_id}/payment-received/`:
  `COLLECTED`. `404` for another captain's ride.
- **Added** Operations rides APIs, Operations only. `GET /operations/rides/?state=A,B`
  (cursor-paged, newest first: `id`, `state`, `vehicle_type`, `service_area_id`, `rider_name`,
  `captain_name`, fares, `payment_status`, `created_at`, `cancelled_by`; `400` for an unknown
  state). `GET /operations/rides/{ride_id}/` (`OpsRideDetail`: the ride with `rider` and `captain`
  name and phone, `vehicle`, `otp_attempts`, `dispatch_round`, `ratings` by side, every
  `transition` and every `offer`). `GET /operations/rides/captains/` (cursor-paged: `approval`,
  `vehicle`, `pass_ends_at`, `on_duty`, `rides_completed`, `rating`, `cancels`).
  `GET /operations/rides/sos/?status=OPEN` (oldest first) and
  `POST /operations/rides/sos/{sos_id}/resolve/` (`resolution_note` required; resolving again
  changes nothing).
- Rides notifications are queued with each event, once, to the right audience: a new offer to the
  captain; captain assigned and arrived, no captain found, finding another captain and an
  Operations cancel to the rider; a rider or Operations cancel to the assigned captain; an SOS to
  every Operations user in the console feed.
- **Added** ratings: `POST /rides/{ride_id}/rating/` and `POST /partner/rides/{ride_id}/rating/`
  (`RatingRequest`: `stars`, 1-5) answer `201 { "stars" }`, once per side, only on a `COMPLETED`
  ride; a second rating or an unfinished ride is `409 invalid_transition`. `Ride` and
  `CaptainRide` add `my_rating` (`null` until that side rates).
- **Added** SOS: `POST /rides/{ride_id}/sos/` and `POST /partner/rides/{ride_id}/sos/`
  (`SosRequest`: optional `latitude` and `longitude`, together) answer
  `201 { "sos_id", "emergency_number" }` on an open ride, `409 invalid_transition` otherwise. Never
  refused for lack of a place (a captain's last ping is used when the phone sends none); a second
  press while it is open returns the same SOS.
- **Added** history: `GET /rides/` (the rider's) and `GET /partner/rides/history/` (the captain's),
  newest first, cursor-paged: `id`, `state`, `vehicle_type`, `pickup_address`, `drop_address`,
  `fare_paise`, `final_fare_paise`, `payment_status`, `created_at`, `completed_at`,
  `cancelled_by`.
- **Added** `GET /partner/rides/earnings/?period=today|week` (`Earnings`): `period`, `since`
  (local midnight, or Monday), `rides`, `earned_paise`, `cash_collected_paise`, computed from
  completed rides; `400` for any other period.
- **Added** cancellations. `POST /rides/{ride_id}/cancel/` (`RiderCancelRequest`: `reason`, one of
  `CHANGED_MIND`, `CAPTAIN_DELAYED`, `WRONG_PICKUP`, `OTHER`) answers the ride `CANCELLED`, from
  `SEARCHING`, `CAPTAIN_ASSIGNED` or `CAPTAIN_ARRIVED`; free. `POST
  /partner/rides/{ride_id}/cancel/` (`CaptainCancelRequest`: `reason`, one of
  `RIDER_NOT_REACHABLE`, `VEHICLE_ISSUE`, `PICKUP_TOO_FAR`, `OTHER`) answers `204`, from
  `CAPTAIN_ASSIGNED` or `CAPTAIN_ARRIVED`: the ride is `SEARCHING` again from round 1 and is never
  offered back to that captain. `POST /operations/rides/{ride_id}/cancel/`
  (`OperationsCancelRequest`: `reason`, free text up to 64 characters) answers `204` from any open
  state, including `IN_TRIP`. Each refuses a closed ride with `409 invalid_transition`; cancelling
  a cancelled ride changes nothing. Pending offers are withdrawn. `Ride` adds `searching_again`:
  `true` while a captain's cancel has the ride looking for another captain.
- **Added** `GET /partner/rides/current/` (`CaptainCurrentRide`): `ride`, the open ride or a
  completed one not yet marked paid, else `null`. Polled every 5 s on a ride.
- **Changed**, additive: `Ride` and `CaptainRide` add `captain_assigned_at`, `captain_arrived_at`,
  `started_at`, `completed_at`, `cancelled_by`, `cancel_reason` and `emergency_number`. `Ride` adds
  `otp` (only while `CAPTAIN_ASSIGNED` or `CAPTAIN_ARRIVED`) and the captain's `position` and
  `eta_s` (seconds to the pickup, while on the way), each `null` when the server does not know.
- **Changed**: `POST /partner/rides/passes/` answers `403 captain_not_approved` unless the partner
  is an approved captain.
- **Added** `POST /rides/` (`RideCreateRequest` → `201 Ride`), with a required `Idempotency-Key`:
  books a ride from one of the rider's own quotes (`quote_id`). The ride starts `SEARCHING` and
  the server offers it to nearby captains in rounds; it ends `NO_CAPTAIN_FOUND` if nobody
  accepts. `404` for an unknown quote or someone else's; `422 quote_expired`; `409 quote_used`;
  `422 vehicle_unavailable` when that vehicle was switched off in the area since the quote;
  `409 ride_already_open` while the rider has another open ride.
- **Added** `GET /rides/{ride_id}/` (`Ride`): the rider's own ride only (`404` otherwise): `id`,
  `state`, `vehicle_type`, `pickup` and `drop` (`latitude`, `longitude`, `address`),
  `route_polyline`, `fare_paise`, `waiting_paise`, `final_fare_paise` (`null` until complete),
  `payment_method`, `payment_status`, `created_at`. The app polls it every 3 s during a ride.
  `captain` is `null` until a captain accepts, then `name`, `photo_url` (or `null`),
  `phone_number` (only while `CAPTAIN_ASSIGNED`, `CAPTAIN_ARRIVED` or `IN_TRIP`, else `null`) and
  `vehicle`.
- **Added** `GET /partner/rides/offers/current/` (`CurrentOffer`): `offer` (or `null`) and
  `server_now`. An offer has `id`, `ride_id`, `vehicle_type`, `pickup`, `drop`,
  `pickup_distance_m`, `fare_paise`, `trip_distance_m`, `trip_duration_s`, `offered_at` and
  `expires_at` (15 s). The captain app polls it every 2 s while on duty.
- **Added** `POST /partner/rides/offers/{offer_id}/accept/` (→ `CaptainRide`), with a required
  `Idempotency-Key`. The first captain to accept gets the ride (`CAPTAIN_ASSIGNED`); the other
  offers are withdrawn. Accepting the same offer again returns the ride.
  `409 ride_no_longer_available` when another captain took it, the offer expired or the ride
  ended; `409 not_on_duty`; `404` for someone else's offer. `CaptainRide` is the ride plus
  `rider` (`name`, `phone_number`, with the same visibility rule as the captain's number).
- **Added** `POST /partner/rides/offers/{offer_id}/decline/` (→ `204`). When nobody else in the
  round is still deciding, the ride goes to the next captains at once. Declining twice or after
  the deadline changes nothing.
- **Changed**, additive: the `Ride` captain card (`RideCaptain`) adds `rating`, the captain's
  average stars from riders to one decimal, `null` before the first rating.
- **Changed**, additive: `RideRateCard` (Operations rate cards) adds `service_area_name`, so the
  console can name the area without another call.
- **Changed**: `StartTripRequest.otp` pattern is `^[0-9]{4}$` (ASCII digits only; other scripts'
  digits are `400`, not a server error). Wrong start codes stay counted across a captain cancel.
- **Changed**: `POST /partner/rides/offers/{offer_id}/accept/` also answers `403
  captain_not_approved` or `403 pass_required` when the captain was suspended or their pass ended
  while the offer was open. `POST /partner/rides/passes/` answers `409 pass_already_active` while
  a paid pass is queued. `POST /partner/rides/location/` accepts pings off duty while the captain
  has an open ride. A rider's SOS without a place uses the captain's last ping.
- **Changed** (Taxi brief A4, Daily Pass per vehicle), additive: `CaptainPassPlanOps` adds
  `vehicle_type` (`null` = every vehicle type) and `max_trips` (`null` = no trip limit, otherwise
  at least 1), set on create and edit. `GET /partner/rides/pass-plans/` lists only the plans for
  the captain's vehicle type and the plans for every vehicle, and adds `max_trips`.
  `POST /partner/rides/passes/` answers `409 plan_not_for_vehicle` for a plan made for another
  vehicle type. A pass with `max_trips` ends after the trip that reaches it (a completed ride, or
  a delivered or returned parcel); a trip in progress always finishes.
- Removed: none. Renamed: none.

## 1.131.0 - Going online needs no area choice (9 December 2026)

Offers reach a Partner from every area they hold, so the area a Partner picked when going online
filtered nothing. The partner apps pre-selected the first area on the whole platform, which was
usually not the Partner's own, so Going online failed with "Select one of your approved service
areas".

**Partner presence**

- **Changed** `POST /partner/presence/online/`: `service_area_id` is optional and may be null. The
  server records the session in one of the Partner's own areas: the one sent, when it is theirs,
  otherwise their first. An area the Partner does not hold is no longer refused.
- **Added** a Partner with no active area in an active service area gets `403`
  `partner_not_operationally_eligible` ("You do not have a working area yet…") instead of `409`.

**Partner profile**

- **Changed** `GET /partner/me/`: `service_areas` leaves out areas Operations switched off, so it
  lists exactly the areas going online counts.

## 1.130.0 - Two reward waiting periods, in working days (9 December 2026)

Owner decision: coins from a finished booking are usable at once; referral rewards wait 3 working
days instead of 7 calendar days. A working day is Monday to Friday in India time; public holidays
are not skipped.

**Operations**

- **Changed** `GET/PATCH /ops/loyalty/settings/`: `reward_hold_days` is replaced by
  `booking_coins_hold_working_days` (default 0) and `referral_hold_working_days` (default 3), each
  0-90. The migration sets the live row to 0 and 3. A refund inside a booking's window still
  cancels its coins; with 0 there is no window, so a refunded booking keeps the coins it earned.

**Referral**

- **Added** `referral_hold_working_days` on `GET /customer/referral/`.
- **Deprecated** `reward_hold_days` there: the same number, kept for older screens, now in working
  days.

**Coins**

- **Fixed** earn rules limited to new, existing or reactivated customers are judged on the
  customer's completions *before* the booking that earns: "new customer" rules now fire on the
  first booking, "existing customer" rules no longer do, and "reactivated" rules can fire.
- **Fixed** an earn rule past its end date (`expires_at`) stops earning. It used to keep granting
  coins that were already expired.

**Booking coins: random, by bill size** (owner decision, 9 December 2026)

- **Added** `max_coins_amount` on `CoinEarnTier` (Operations earn rules). With it, `coins_amount`
  is the fewest and each completed visit gets a random whole number from `coins_amount` to
  `max_coins_amount`, picked once when the visit completes and never re-rolled. Null keeps the
  band at exactly `coins_amount`.
- **Changed** a `BOOKING_COMPLETED` rule must be `TIERED_ORDER_VALUE` with `max_coins_amount` on
  every band; flat and booking-number booking rules are refused (400), including switching an old
  one back on. Switching one off is always allowed.
- **Changed** one booking rule at a time: saving a booking rule as on switches every other booking
  rule off, like a new coin value. If several are on anyway, only the newest pays.
- **Changed** the bill a band is matched on is that visit's own price before coins
  (`FulfilmentUnit.total_paise`), not the order's total. **Fixed**: each visit of a multi-visit
  order used to earn on the whole order's total.
- **Changed** only home-service visits earn booking coins. Rental returns, stay check-outs and
  quote projects still count as completions but earn no booking coins.

## 1.129.0 - Coins on the visit, coin history descriptions, coins-ready notice

Additive. The customer's next step and their V Coins, made visible (action bar + V Coins plan).

**Visit**

- **Added** `coins_reward` on `CustomerBooking` (`GET /bookings/{booking_id}/`): null when the visit
  earned no coins (or none yet), else `coins`, `status`, `usable_from` and `worth_paise`.
  `status` is `READY` (some can be spent now), `WAITING` (none yet: in the waiting period or
  locked; `usable_from` is the earliest day they can be used, or null when no day is known),
  `EARNED` (earned, since spent or expired) or `CANCELLED` (every grant cancelled because the
  booking was refunded; `coins` is then what was cancelled). `worth_paise` is what `coins` are
  worth at checkout under the active coin value (null when cancelled or none is set): show it,
  never multiply on the device. Coins Operations reversed are left out. Only the Customer's own
  coins are ever counted.

**Coin history**

- **Added** `description` on `CoinTransaction` (`GET /customer/coins/transactions/`): what the
  coins were for, in the Customer's words, such as "Fan installation, 4 Aug", "Ready to use · Fan
  installation, 4 Aug" (the same reward unlocking), "Referral reward", "Held, then returned to your
  balance" or "Cancelled (booking refunded)". Show this one.
- **Changed** `notes` stays for older apps but is written for Operations and can name internal
  rules. New screens should not show it.

**Notifications**

- **Added** the in-app notice `customer_coins_ready` ("Your V Coins are ready"), also sent as a
  push, once per grant an earn rule made when its coins become spendable: at once, after the
  waiting period, or after enough completions. Its `target` is `{kind: "COINS", id: <grant id>}`:
  open the Customer's coins (a browser push click opens `/account/coins`). No SMS or WhatsApp.

## 1.128.0 - Stays enquiry and visits launch (8 December 2026)

Consolidates unpublished branch versions 1.125-1.127 into one release after main's 1.124.0.

- Room types expose ordered `prices` (1-5 unique HOUR/DAY/NIGHT/WEEK/MONTH periods),
  `price_basis` (PER_BED/PER_ROOM), informational `deposit_paise` and `custom_features`.
  Legacy `nightly_rate_paise` follows the headline; spaces derive rates from the room type.
- `POST /partner/stays/units/{unit_id}/rooms` (also `/rooms/bulk`) accepts `{floor, numbers}`
  for 1-50 rooms and returns `Room[]`, each with `space_count`. Other HTTP creation paths refuse.
  Duplicate numbers return `room_number_taken` with `duplicates`/`numbers`.
- Floors, room configurations and room photos remain supported. Removing a floor with rooms
  returns `floor_has_rooms` with `floor` and `room_count`. ROOM/UNIT space labels are blank.
- Property `custom_amenities`: up to 15 trimmed names, 2-30 chars, case-insensitive dedupe.
  Public list/detail expose nullable `starting_price` and `booking_enabled`; detail has visit slots.
  Starting prices prefer MONTH, WEEK, NIGHT, DAY, HOUR; filters/sorts use that price.
  Browse `price_period` restricts comparisons to that displayed period.
- Publishing requires photos, a priced room type and a room, without booking settings or plans.
  First listings await Operations review; approval trusts the host for later listings.
  Rejection includes a reason; resubmission awaits review. Live edits retain approval.
  Partner properties expose `review_on_publish` for the setup wizard.
- Enquiries accept offered `price_period`, `stay_length`, adults/children, and return
  `estimate_paise`: rate times length (times guests for PER_BED). Deposits are information only.
- Visit `booked_at` preserves the owner's booking decision for review eligibility, including
  after the room is released. Sold-out property details stay accessible for guest reviews.
- Guest payments and host plan purchases are closed for launch. Subscription GET is 200 with
  `subscription: null` for a host without a plan, and no purchasable plans.
- Existing timestamp allocation, approval, sandbox policy, checkout and deposit-deduction shapes
  remain for legacy readers behind the payment gate. No launch payment is enabled.

## 1.124.0 - One-tap accept, 4-digit job codes, job alerts that ring

Additive. Built from the owner's 2 December 2026 report: "Take this job" needed a second tap, the
customer was shown 6 digits while the partner's app drew 4 boxes, and offers rang only with the
phone on ring mode.

**Job codes (start, visit arrival, project completion)**

- **Changed** new codes are `JOB_CODE_LENGTH` = **4** digits (was `OTP_CODE_LENGTH` = 6, which
  stays 6 for sign-in). A code issued before the change still verifies: entry accepts 4–12 digits.
- **Added** `start_code_length` on `PartnerBooking`, `arrival_code_length` on `SiteVisit`,
  `completion_code_length` on `Engagement`, `code_length` on `VisitArrivalCode`: draw exactly
  that many boxes. `StartOtp.code_length` and `ProjectCompletionCode.code_length` now say 4.
- **Added** `error.details.attempts_remaining` on `otp_invalid`, `m2_arrival_code_invalid` and
  `m2_project_completion_code_invalid`. 0 means "ask for a new code".
- **Fixed** a wrong code over HTTP is now counted. It used to be rolled back with the refusal, so
  the five-try limit never applied through the API. A refused attempt is not stored as the
  idempotent answer: the same `Idempotency-Key` may be sent again with the corrected code.

**Offers**

- **Added** `booking_id` on `Offer`: set once the offer is `COMMITTED` and its job exists for this
  Partner, so "Take this job" can open the job. Null while the customer has not paid yet.
- **Changed** `GET /partner/offers/` drops `COMMITTED` offers 10 minutes after they were accepted.
- **Added** the offer push (`partner.offer_created`) carries `buttons` (`accept`, `decline`, read
  as the click's `actionId`), shows on the lock screen, reads "New job · ₹X to you" over the
  service and area, and its `data` adds `service_label`, `area` and `net_paise`.

**Job alerts (Partner app)**

- **Added** `GET /mobile/partner/job-alerts/` (`JobAlertHealth`): `confirmed_at`, `native_alerts`,
  `missed_in_a_row`, `needs_setup`.
- **Added** `POST /mobile/partner/job-alerts/test/` (`JobAlertTest`): rings the phone once through
  the job offer channel (`data.purpose` = `partner.job_alert_test`). 429 inside 20 seconds.
- **Added** `POST /mobile/partner/job-alerts/setup/`, body `{heard, checks?, app_version?}`: "I heard
  it" confirms the setup.
- **Added** `POST /mobile/partner/job-alerts/receipts/`, body `{receipts: [{offer_id, alerted_at}]}`:
  the offers this phone rang for. Two offers in a row with no ring asks for the setup again.

## 1.123.0 - Running late: the partner says when, the customer decides

Additive. Built after the 1 December 2026 smoke test, where a partner late for a 9:00 visit found
the job locked at 10:30 ("On my way" closed) with only support phone numbers left.
`apps.fulfilment.more_time` holds the rules.

**Partner**

- **Added** `POST /partner/bookings/{booking_id}/more-time/` (`partner_booking_more_time`), body
  `{expected_version, minutes}`: "Running late". `minutes` is one of `more_time.options[].minutes`.
  Inside what the visit allows the customer is told; past it they are asked whether to wait.
- **Added** `more_time` on `PartnerBooking` (`PartnerMoreTime`, null without a unit): `can_ask`,
  `blocked_reason` (`MoreTimeBlockEnum`: `NOT_LIVE` | `NOT_YET` | `WAITING_FOR_CUSTOMER` |
  `NO_ASKS_LEFT` | `TOO_LATE_TODAY`, null when `can_ask`), `options` (`minutes`, `arrive_by`,
  `needs_customer_ok`), `asks_left`, `pending`, `latest` (`MoreTimeRequest`) and
  `extended_until`.
- **Added** `REQUEST_MORE_TIME` to `allowed_actions`.
- **Changed** `gates.en_route_closes_at` / `arrival_closes_at` move later when the customer agreed
  to a later arrival (`extended_until` plus 15 minutes).

**Customer**

- **Added** `POST /bookings/{booking_id}/more-time/allow/` (`booking_more_time_allow`), body
  `{request_id}`: "Yes, I will wait". 404 for a question that is not this customer's open one.
- **Added** `more_time` on `CustomerBooking` (`CustomerMoreTime`): `pending` (the open question)
  and `arriving_by` (the latest time the professional said or the customer agreed to).
- **Added** `customer_choice_until` on `CustomerBooking`: set while the customer picks a new time or
  a refund after their professional handed the visit back too late for a search. `reschedule_preview`
  is available then, and the reschedule picks a different professional.
- **Changed** a reschedule clears `late_declared_at`: a new time is a new promise.

**Status link**

- **Added** `POST /track/{code}/more-time/{request_id}/allow/`
  (`booking_status_link_allow_more_time`): the same "Yes, I will wait" without signing in — the one
  answer the status link takes. Throttled at 10/min.
- **Added** `arriving_by` and `question` (`TrackedQuestion`: `request_id`, `arrive_by`,
  `answer_by`) on each `TrackedVisit`, and the stage `NEEDS_YOUR_CHOICE`.

**Operations**

- **Added** `POST /operations/bookings/{booking_id}/more-time/` (`operations_booking_more_time`),
  body `{expected_version, minutes, reason}`: a later arrival agreed with the customer by phone.
- **Added** `arrival_extended_until`, `customer_choice_until`, `more_time_requests` and
  `more_time_options` on `OperationsBooking`.

## 1.122.0 - Every professional visit priced on its own; booking updates on WhatsApp and SMS; the visit clock

Additive for clients, with one pricing change. Built after the 30 November 2026 production smoke
test: no customer had WhatsApp updates (the opt-in existed only on the website), bookings from
weeks earlier still read "Booked", and a cart with two professionals carried one platform fee.

**Pricing — one rule for the cart, the plan and the quote (`apps.pricing.visit_price`)**

- **Changed** the platform fee is charged per professional visit (a `FIXED` fee of ₹29 is ₹29 on
  every `PlanUnit`), not once per booking split across its visits. The minimum visit charge was
  already per visit; the cart estimate now applies it per visit too, so the cart and the checkout
  agree.
- **Added** `visits` (`CartVisitEstimate[]`: `key`, `label`, `cart_item_ids`, `subtotal`,
  `minimum_visit_topup`, `platform_fee`, `tax`, `total`) and `platform_fee_per_visit` (`CartMoney`,
  null for a percentage fee) on `CartPriceSummary` (`estimate` of `GET /cart/`). `key` and `label`
  are the slot picker's `scheduling_group_key` and heading. The existing totals are the sums.

**WhatsApp opt-in with a consent receipt (`identity.services.set_whatsapp_updates`)**

- **Added** optional `whatsapp_updates` (boolean, nullable) on `OtpVerify` (`POST /auth/otp/verify/`
  and `POST /auth/mobile/otp/verify/`): the sign-in screen's switch. Applied only to a person who has
  never made a WhatsApp choice; omitted or null changes nothing.
- **Added** optional write-only `consent_source` (`settings` | `checkout` | `booking_page`) on
  `PUT /auth/privacy/preferences/`. A `WHATSAPP`/`whatsapp-updates` choice now also records (on) or
  withdraws (off) a `ConsentReceipt` with that source.

**Booking status link (`carts.tracking`)**

- **Added** `GET /track/{code}/` (no authentication, 60/min per IP, `Cache-Control: no-store`,
  `X-Robots-Tag: noindex`) → `TrackedBooking` (`booking_group_id`, `visits[]` with `service`,
  `starts_at`, `arrival_window_minutes`, `stage`, `professional_first_name`). Never an address,
  phone number, start code or price. 404 for an unknown code and for a booking that ended more than
  7 days ago. The code is `BookingGroup.tracking_code`, made the first time a message needs it.

**The visit clock (`fulfilment.visit_clock`)**

- **Added** `POST /partner/bookings/{booking_id}/confirm-attendance/` (`VersionedCommandSerializer`,
  `Idempotency-Key`) → `PartnerBooking`: "Yes, I'll be there".
- **Added** `assignment_acknowledged_at` on `PartnerBooking`; `instant_paused_until` on
  `PartnerProfile` (`GET /partner/me/`) and `PartnerPresence`.
- Behaviour: a late visit now notifies both sides; a visit not started by the end of its day is
  cancelled as a partner no-show with a full refund (refund reason `partner_no_show`), recorded as a
  `VISIT_NO_SHOW` standing event, and opens a `LATE_NO_SHOW` Operations case; a second no-show in 30
  days pauses the partner from instant and same-day offers for 7 days, a third also opens a review
  case. Partners are asked to confirm tomorrow's visits from 19:00; unconfirmed visits are flagged to
  Operations 3 hours before. Visits started 6+ hours ago with no report open a `PARTIAL_WORK` case.

**Operations**

- **Added** `GET /operations/notification-health/?hours=24` → `NotificationHealth` (`since`, `rows[]`
  per template code and channel: `total`, `sent`, `pending`, `failed`, `suppressed`,
  `problem_share`, `needs_attention`, `suppressed_reasons`, `delivery_problems`).

Migrations: `carts.0011_bookinggroup_tracking_code`, `partners.0033_visit_no_show_and_instant_pause`.

## 1.121.0 - Each "How it works" step has its own photo

Additive for clients. A service page's "How it works" steps all showed the same default photos;
each sub-service now has five photos of its own, one per step.

- **Added** `image_url` (string) on `ServicePolicy` (the `policies` of `GET /services/{slug}/`):
  the photo for a `PROCESS` step, in the public catalogue bucket at
  `/catalog/process-steps/<category>/<sub-service>/step-<n>.webp`. Empty for every other kind,
  and for a step with no photo yet; the website and the app then show their default photo, as
  before.
- Filled by `manage.py seed_process_step_images` (`--dry-run` to preview; safe to run again).
- Migration: `catalog.0026_service_policy_image_url` (one blank-default column).

## 1.120.0 - Why a booking was cancelled is kept

Additive for clients. The apps asked "Why do you want to cancel?" before cancelling a booking that
was not paid yet, but the answer was never sent, so it was lost.

- **Added** optional `reason` (`BookingGroupCancelReasonEnum`: `WAIT_OR_SCHEDULE`,
  `BOOKED_BY_MISTAKE`, `FOUND_ALTERNATIVE`, `PRICE`, `CHANGE_DETAILS`, `OTHER`) and optional
  `feedback` (string, at most 500 characters) on `BookingGroupCancelRequest`
  (`POST /booking-groups/{group_id}/cancel/`). An unknown `reason` is a `400`. A client that sends
  only `expected_version` still cancels, with nothing recorded.
- Stored on the booking group (`cancellation_reason`, `cancellation_feedback`); not published in
  any response.
- Migration: `carts.0010_bookinggroup_cancellation_reason` (two blank-default columns).

## 1.119.0 - A visit slot's hold has an end time, and an ended hold cannot be paid

Additive for clients. When a professional accepts a visit time on an A5 request, the slot is held
while the Customer pays the visit plan, for `M2_VISIT_PLAN_HOLD_SECONDS` (30 minutes). The screen
used to say the slot was "held until you do", because nothing published when the hold ends.

- **Added** `hold_expires_at` (date-time, nullable) on `VisitPlanState`
  (`GET /requirements/{requirement_id}/visit-plan/`): when the held slot is handed back if the plan
  is still unpaid; null when no slot is held.
- **Changed** `checkout_available` is false once that time has passed, even before the release sweep
  (every two minutes) hands the slot back; `POST .../visit-plan/checkout/` refuses the same case with
  `m2_visit_plan_not_chargeable`. A new checkout's payment attempt now expires when the hold does,
  instead of thirty minutes after the press.
- Migration: none.

## 1.118.0 - The booking chat works without AI

Additive for clients. The chat is always on now; one server switch, `AI_ASSISTANT_ENABLED`, picks
who answers it: the AI agent (`true`), or the guided chat (`false`, the default), which answers
from fixed steps and buttons over the same booking tools, calls no model and costs nothing per
message. Both speak this same API, so a client needs no switch of its own.

- **Added** `mode` (`AssistantModeEnum`: `ai`, `guided`) on `AssistantConversation`: who answers
  this conversation right now. Clients use it for wording only ("AI" is said only for `ai`); it
  can change between reads when the switch is flipped.
- **Removed** the `503` responses of `POST /assistant/conversations/` and
  `GET /assistant/conversation/`: switched off no longer means unavailable. `POST
  /assistant/conversation/messages/` keeps `503 assistant_unavailable` for the AI-only 24-hour cap.
- **Changed** all three assistant routes are signed-in only: a signed-out request answers
  `403 not_authenticated` and no conversation is created. The website and the app ask for login
  before opening the chat ("Ask AI"), so `signed_in` is now always `true`.
- **Behaviour** switched on without `GEMINI_API_KEY` and `GEMINI_MODEL`, the guided chat answers and
  `assistant.ai_not_configured` is logged, instead of every route answering `503`.
- Migration: none. Setting `ASSISTANT_ENABLED` is renamed `AI_ASSISTANT_ENABLED`; a server that
  still sets the old name gets the guided chat and a `manage.py check` warning (`assistant.W001`).
  The website's `NEXT_PUBLIC_ASSISTANT_ENABLED` is no longer read and can be deleted.

## 1.117.0 - Firebase sign-in removed

Breaking, with no live caller. Sign-in and the Operations step-up use the MSG91 codes Django sends
(`/auth/otp/*`, `/auth/mobile/otp/verify/`, `/auth/finance/step-up/*`). Production switched every
client over on 23 November 2026: the three websites build with the OTP flow, the Partner app's
minimum version is 1.2.0 (the first OTP build), the Customer app never shipped with Firebase, and
`FIREBASE_AUTH_ENABLED` was already off, so these paths answered `404` before this release.

- **Removed** `POST /auth/firebase/precheck/` (`FirebasePrecheckRequest`).
- **Removed** `POST /auth/firebase/verify/` (`FirebaseVerifyRequest`).
- **Removed** `POST /auth/firebase/step-up/` (`FirebaseStepUpRequest`). The step-up is
  `POST /auth/finance/step-up/code/` then `POST /auth/finance/step-up/`.
- **Removed** `POST /auth/mobile/firebase/verify/` (`MobileFirebaseVerifyRequest`).
- Migration: none. Settings `FIREBASE_AUTH_ENABLED`, `FIREBASE_PROJECT_ID`,
  `FIREBASE_CREDENTIALS_JSON` and `FIREBASE_TOKEN_MAX_AGE_SECONDS` are no longer read and can be
  deleted from the server's `.env`. Audit rows already written as `identity.firebase_login` and
  `identity.firebase_step_up` stay as history.

## 1.116.0 - Tax categories for the commercial policy form

Additive.

- **Added** `GET /operations/commercial-policies/tax-categories/` (`TaxCategoryUsage[]`): every
  tax category active services use, with `service_count`, `crew_and_project_service_count`
  (the A3/A5 services the commercial policy prices) and up to four `example_services`, so the
  policy form offers categories instead of asking Operations to type their codes.

## 1.115.0 - Who started a refund, and what it was for

Additive.

- **Added** `started_by` (`StartedByEnum`: `AUTOMATIC`, `CUSTOMER`, `OPERATIONS`) on
  `Refund`: whether the system asked for it (a cancellation, money that arrived after one), the
  customer's own action, or staff from the console.
- **Added** `paid_for` (`PaidForEnum`, nullable) on `Refund`: the purpose of the payment being
  refunded, so a refund reads as a rental, a home visit, a stay or a project stage.

## 1.114.0 - Step-up confirms the signed-in person's own number

- **Added** `POST /auth/finance/step-up/code/` (`StepUpCodeIssued`): sends a step-up code to the
  signed-in person's own number, taking no number from the request; returns the `OtpIssued` fields
  plus `phone_number_masked`.
- **Changed** `POST /auth/finance/step-up/` takes `StepUpVerify`: `challenge_id` and `code`.
  `phone_number` is optional and deprecated; a number other than the signed-in person's answers
  `403 step_up_identity_mismatch`. The code is checked against the signed-in person's own number,
  and verifying a step-up no longer creates an account for the number it was sent to.
- **Behaviour** `POST /auth/firebase/step-up/` answers a token for another number with
  `403 step_up_identity_mismatch` instead of a generic `403`.

## 1.113.0 - Bank accounts checked with the bank (Cashfree)

Additive.

- **Behaviour** `POST /partner/payout-account/` checks the account with the bank (Cashfree Bank
  Account Verification, a penny-drop) before registering it, when `PAYOUT_PROVIDER` is `cashfree`
  (and with a deterministic fake in development). RazorpayX deployments are not checked.
- **Added** `400 payout_account_not_valid_at_bank` on that endpoint: the bank says the account
  cannot receive money; `details.bank_status` is `INVALID_ACCOUNT_FAIL`, `ACCOUNT_BLOCKED`,
  `INVALID_IFSC_FAIL`, `NRE_ACCOUNT_FAIL` or `FRAUD_ACCOUNT`. Nothing is saved.
- **Added** `503 payout_account_bank_check_unavailable` (retryable): the check did not finish.
  Nothing is saved.
- **Added** `409 payout_account_in_use` on that endpoint: another partner's live account is the
  same bank account. Nothing is saved. On Cashfree, a bank account already registered as a
  beneficiary that no partner here holds is reused instead of refused.
- **Added** on `OperationsPayoutAccount`: `bank_check_provider`, `bank_checked_at`,
  `name_at_bank` (the holder name as the bank holds it), `name_match_result` (`DIRECT_MATCH`,
  `GOOD_PARTIAL_MATCH`, `MODERATE_PARTIAL_MATCH`, `POOR_PARTIAL_MATCH`, `NO_MATCH`, or empty),
  `name_match_score`, and `is_missing_required_bank_check`.
- **Behaviour** `POST /operations/payout-accounts/{account_id}/verify/` answers
  `409 payout_account_review_invalid` for an account that was never checked with the bank on a
  Cashfree deployment.

## 1.112.0 - What each Partner ledger line was for

Additive.

- **Added** `origin` (`PartnerLedgerSource`) on `PartnerLedgerEntry` (`GET /partner/ledger/` and
  the ledger adjustment response): the source of the line, so a statement reads as bookings.
  `type` (`PartnerLedgerSourceTypeEnum`: `HOME_VISIT`, `RENTAL`, `PROJECT_STAGE`,
  `PROJECT_RETENTION`, `BOOKING_FEE`, `SITE_VISIT`, `ADJUSTMENT`, `WITHDRAWAL_FEE`,
  `WITHDRAWAL_FEE_REFUND`, `OTHER`), `title` (the service or item name, untranslated),
  `stage_position` and `stage_label` for a project stage, `starts_on`/`ends_on`, and the id the
  Partner app opens: `booking_id`, `rental_booking_id` or `engagement_id`. A refund reversal
  carries its booking's origin; `kind: REVERSAL` says it was taken back.

## 1.111.0 - Payouts: one-person approval, review before acting, audit history

- **Added** `GET /operations/payout-batches/{batch_id}/preview/` (`PayoutBatchPreview`): what
  Approve or Pay would do now. Each reserved transfer with partner, amount, bank last four and
  IFSC, and `skip_reason` when the last-moment checks would skip it (`payouts_paused`,
  `partner_suspended`, `account_not_payable`, `earning_on_hold`, …); totals to send and to skip;
  `includes_actor` when it would pay the caller's own Partner account. Read-only, no step-up.
- **Added** `history` (`PayoutAuditEvent[]`) on `PayoutBatch` and `OperationsWithdrawal`: an
  append-only log of who proposed, approved, started payment, cancelled, requested, declined, and
  every Partner skipped with the reason. Names are resolved when read and are empty for a deleted
  account.
- **Added** `SELF` to `PayoutBatchApprovalBasisEnum`: the proposer approved their own run.
- **Behaviour** `POST /operations/payout-batches/{batch_id}/approve/` no longer answers
  `403 self_approval_denied` to the proposer; it approves with `approval_basis: SELF`.
- **Behaviour** approve, pay and withdrawal approve answer `403 self_payment_denied` when the
  payout includes the caller's own Partner account.

## 1.110.0 - Cashfree Payouts webhook

Additive.

- **Added** `POST /payout-webhooks/cashfree/`: Cashfree Payouts V2 transfer events
  (`TRANSFER_ACKNOWLEDGED`, `TRANSFER_SUCCESS`, `TRANSFER_FAILED`, `TRANSFER_REVERSED`,
  `TRANSFER_REJECTED`), verified by `x-webhook-signature` over `x-webhook-timestamp` and the raw
  body. Unauthenticated, like the RazorpayX one; answers `PayoutWebhookAccepted`, or
  `400 webhook_signature_invalid` / `400 webhook_invalid`. Used when `PAYOUT_PROVIDER=cashfree`.

## 1.109.0 - Employer onboarding: who is hiring

Additive, with behaviour changes to submitting an `EMPLOYER` application, to approving one, and to
`GET /partner/application/`. An employer now chooses whether they hire for themselves or for a
business; what they give, upload and have checked follows from that. Agencies are not supported.

**Applicant (`PartnerApplication`)**

- **Added** `employer` (null for other tracks): `hiring_as` (`INDIVIDUAL` | `BUSINESS`),
  `poster_role`, `id_document_type`, `email`, the individual's `area`, `city` and `pin_code`, a
  `business` object (null for an individual) and `missing_fields`, the details still needed, in
  screen order. `business` carries `trade_name`, `legal_name`, `legal_structure`,
  `business_category`, `company_size`, `gst_registered`, `gstin`, `business_proof_type`,
  `address`, `area`, `city`, `state`, `pin_code`, `latitude`, `longitude`, `logo_url` (absolute)
  and `website_url`.
- **Added** `offered_document_kinds`: the document slots to show. For an employer it is exactly
  `required_document_kinds`.
- **Added** document kinds `SELFIE`, `BUSINESS_PROOF` and `AUTHORIZATION_LETTER`. A `SELFIE` that is
  a PDF is refused with `409 document_selfie_image_only`.
- **Behaviour** `required_document_kinds` depends on the application. An employer needs
  `GOVERNMENT_ID` until they choose; then an individual also needs `SELFIE`, and a business
  `BUSINESS_PROOF`, plus `AUTHORIZATION_LETTER` when the person hiring is not the owner.
- **Behaviour** `business_details_complete` now means every detail the employer's type needs is
  given (`missing_fields` is empty). It is still always `true` for other tracks.
- **Behaviour** `POST /partner/application/submit/` for an `EMPLOYER` answers
  `409 partner_application_incomplete` naming the first missing detail ("Add your business address
  before sending.") and needs the documents for its type. An individual no longer needs business
  details.
- **Behaviour** `GET /partner/application/` is now the applicant's own view: it no longer shows the
  reviewer's id, decline reasons or reviewer hand-offs, as the other application reads already did.

**Saving an employer's details**

- **Added** `PATCH /partner/application/employer/`: `expected_version` and any of `display_name`,
  `hiring_as`, `poster_role`, `id_document_type`, `email`, `area`, `city`, `pin_code` and a
  `business` object. Returns the `PartnerApplication`. Switching `hiring_as` clears what the other
  type carried (for an individual: the business and its logo). `409 employer_track_required`
  (not a hire-staff application), `409 partner_application_version_conflict`,
  `409 partner_transition_not_allowed` (no longer editable). `400` with the field named, and one
  of: `pin_code_invalid`, `pin_incomplete`, `gstin_format`, `gstin_state`, `gstin_pan`,
  `gstin_checksum`, `gstin_needs_gst_registered`, `business_proof_mismatch`,
  `employer_field_not_for_type`.
- **Added** `POST` and `DELETE /partner/application/employer/logo/`: a business's public logo
  (multipart `file`; JPEG, PNG or WebP, up to 2 MB, checked by its first bytes). Returns the
  `PartnerApplication`. `400` `employer_logo_type`, `employer_logo_empty`,
  `employer_logo_too_large`, `employer_field_not_for_type` (not hiring for a business) and
  `file_required`.
- **Changed** `business_category` gains `SCHOOL`, `FACTORY`, `CONSTRUCTION`, `FACILITY`,
  `LOGISTICS`, `HOTEL` and `SALON`. Saved values stay valid.

**Operations**

- **Added** `OperationsPartnerApplicationDetail` as the response of
  `GET /operations/partner-applications/{id}/`: the `PartnerApplication` plus `employer_hints`
  (`code`, `level` `OK` | `WARN`, `message`; read-only, they never block anything) and
  `employer_checks` (every check this employer needs, each with `label`, `result`, `note`,
  `checked_by_name` and `checked_at`; `result` is null until set). Both are empty for other tracks
  and are never in the applicant's own read.
- **Added** `PUT /operations/partner-applications/{id}/employer-checks/{code}/` (`result` `PASS` |
  `FAIL`, `note`): returns the updated `employer_checks`. Only the reviewer holding the application
  (`409 partner_review_ownership_conflict` otherwise). `400 employer_check_not_applicable` (a check
  for the other type) and `400 employer_check_note_required` (a failed check needs a note).
- **Behaviour** `POST /operations/partner-applications/{id}/transition/` to `APPROVED` for an
  `EMPLOYER` answers `409 employer_checks_incomplete` until every required check is `PASS`; the
  missing codes are in `error.details.missing_codes`.
- **Added** the optional `track` filter on `GET /operations/partner-applications/` (an unknown
  value is a `400`), and `track` on each row.

**Jobs**

- **Added** `employer` on listings (`ListingSummary`, so on job cards and job detail): `name`,
  `kind` (`BUSINESS` | `INDIVIDUAL`), `locality`, `is_verified`, `logo_url`, `industry_label` and
  `size_label`. An individual is shown as a short name ("Priya S.") with their area and city only,
  never a full name or address.
- **Behaviour** `poster_name` on listings and `employer_name` on applications are that public name.
  For a business it is the trade name, else the legal name (as before).
- **Added** `400 job_text_asks_for_money` when a job's title, description or lists ask candidates
  to pay ("registration fee", "security deposit" and similar), on posting, editing and publishing,
  for every employer.
- **Added** the "Home & Personal" category to `GET /jobs/options`: nine household roles (house
  help, home cook, family driver, elderly caretaker, nanny, patient attendant, home tutor, gardener
  and watchman), open to every employer.

## 1.108.0 - Phase 2: supply targets, coverage flags, customers turned away, trend, recruitment

Additive changes for Operations (FLOW.md Phase 2).

- **Added** `GET` and `PUT /api/v1/operations/service-areas/{area_id}/targets/`: an area's overall and
  per-trade supply targets (empty or zero removes one) with approved partners and a flag each.
- **Added** `GET /api/v1/operations/recruitment-push/` (JSON or `format=csv`): red and amber areas with
  the shortfall per trade and a tagged apply link.
- **Added** to each area of `GET /api/v1/operations/coverage-lite/`: `approved_partners`,
  `target_partners`, `alert_below`, `flag` (RED, AMBER, GREEN, NONE), `trade_targets`,
  `turned_away_28d_count` and a 12-week `trend` (null for a week with no snapshot). The summary gains
  `total_turned_away_28d`, `red_areas`, `amber_areas`, `green_areas`, `trend_weeks` and `trend`.
- **Added** `customer_lookups_28d` to each group of `GET /api/v1/operations/area-requests/`.
- **Added** `area_details[]` (zone, hours set, offers the partner's services) and
  `services_not_offered[]` to the Operations partner-application read, empty in the applicant's own
  view; and `skill_code` on each service of an Operations service-area detail and on each trade of an
  area-request group. A new area now lists every offerable service, switched on or off.
- **Changed** (no schema change) the customer PIN check now records a turned-away customer, once per
  PIN, service and reason in five minutes.

## 1.107.0 - Area requests: dismiss one application's request, and notify results

Additive changes to the Phase 1b Operations area-request endpoints.

- **Added** optional `application_id` to `POST /api/v1/operations/area-requests/{postal_code}/dismiss/`.
  With it, only that application's request for the PIN is marked not valid (the application review
  screen). Without it, every open request for the PIN is dismissed (the Area requests screen).
- **Added** `skipped_applications` to the notify result: approved partners whose area could not be
  added with their usual hours (for example no hours to copy).
- **Changed** (no schema change) `POST .../area-requests/{postal_code}/notify/` now answers `409`
  `area_request_not_ready` when no open service area covers the PIN, and adds the area directly for
  approved partners (FLOW.md section 2). The list endpoint reports `DONE` for requests whose partner
  already holds a covering area, and leaves them out of the default list and the counts.

## 1.106.0 - Phase 1b: Operations Area Management, Area Requests, Partner Add Area, and Coverage Lite

Additive changes for Operations management tools (proposal 0030, FLOW.md Phase 1b).

- **Added** `ServiceArea.zone` field on `ServiceArea` reads (`ServiceAreaSerializer` and `PartnerServiceAreaOptionSerializer`).
- **Added** Operations Areas management endpoints:
  - `GET /api/v1/operations/service-areas/` and `POST /api/v1/operations/service-areas/`
  - `GET /api/v1/operations/service-areas/{area_id}/` and `PATCH /api/v1/operations/service-areas/{area_id}/`
  - `POST /api/v1/operations/service-areas/{area_id}/pins/` and `DELETE /api/v1/operations/service-areas/{area_id}/pins/{postal_code}/`
  - `POST /api/v1/operations/service-areas/{area_id}/services/`
  - `POST /api/v1/operations/service-areas/bulk-pins/preview/` and `POST /api/v1/operations/service-areas/bulk-pins/apply/`
- **Added** Operations Area Requests endpoints:
  - `GET /api/v1/operations/area-requests/` (grouped by PIN code with trades breakdown and live statuses)
  - `POST /api/v1/operations/area-requests/{postal_code}/notify/` (triggers area opened notifications to requesting partners)
  - `POST /api/v1/operations/area-requests/{postal_code}/dismiss/` ("Mark not valid")
- **Added** Command to add area to approved partner with schedule copying:
  - `POST /api/v1/operations/partners/{partner_id}/add-area/`
- **Added** Coverage Lite read-only reporting endpoint:
  - `GET /api/v1/operations/coverage-lite/` (supports `format=csv`)

## 1.105.0 - Step 3 "Where you work": asked PINs and area requests

Additive changes for the simplified Step 3 "Where you work" flow (proposal 0030, FLOW.md).

- **Added** `PartnerServiceAreaOption.postal_codes[]` on `GET /api/v1/service-areas/`.
- **Added** `requested_postal_codes[]` and `area_requests[]` (`id`, `postal_code`, `place`, `status`, `covering_area_id`, `covering_area_name`, `created_at`, `notified_at`, `dismissed_at`) on `PartnerApplication` reads.
- **Added** `requested_postal_codes` write field on `PATCH /api/v1/partner/application/` (SERVICES track only, max 5).
- **Added** `409 partner_service_areas_unavailable` error with details `unavailable_service_area_ids[]` when saving closed areas.
- **Added** `area_pending=true` filter on `GET /api/v1/operations/partner-applications/`.
- **Added** `area_pending` and `area_tag` on `OperationsApplicationQueueItem`.
- **Added** `POST /api/v1/operations/partner-applications/{id}/remove-area/` (`service_area_id`, `expected_version`, `reason`).
- **Behaviour** Submitting a partner application now succeeds with 0 service areas if at least 1 postal code is requested. Approval strictly requires at least 1 active linked service area.

## 1.104.0 - Employer business details

Additive, with one behaviour change to submitting an `EMPLOYER` application.

- **Added** `business_category` (`SHOP`, `CLINIC`, `OFFICE`, `RESTAURANT`, `OTHER`), `city` and
  `address` to `PartnerBusinessProfile` and to `PUT /partner/business-profile/` (all optional
  there). `legal_name` is the business name.
- **Added** `business_details_complete` (boolean) on `PartnerApplication`: an `EMPLOYER` has a
  business name, kind of business and city. Always `true` for other tracks.
- **Behaviour** `POST /partner/application/submit/` for an `EMPLOYER` answers
  `409 partner_application_incomplete` ("Add your business name, type and city before
  submitting.") until those three are given.
- **Behaviour** `poster_name` on listings and `employer_name` on applications are the employer's
  business name when one is given, else the person's name (as before).

## 1.103.0 - Hiring outcome: Hired, allowed stage moves, close a job as filled

Additive, with one behaviour change to applicant status updates.

- **Added** `HIRED` to the job application status (`Application.status`): the employer took the
  person on. Final. The candidate is told ("Congratulations! The employer has hired you.").
- **Added** `counts.hired` on `PartnerListing`, so the apps can offer to close a job as filled once
  hires reach `vacancies`.
- **Added** action `fill` on `POST /partner/listings/{listing_id}/{action}`: closes the job, moves
  every applicant still being considered to `REJECTED` (audited as "Position filled", told "This
  position has been filled"), and cancels their open interviews. Needs at least one `HIRED`
  applicant (`409 listing_state_conflict` otherwise). On a closed job it changes nothing.
- **Behaviour** `POST /partner/listing-applications/{id}/status` now allows only these moves and
  answers `409 listing_state_conflict` for any other: Submitted/Under review → Shortlisted,
  Interview, Connected, Not selected; Shortlisted → Interview, Connected, Not selected; Interview →
  Connected, Hired, Not selected; Contacted → Interview, Connected, Hired, Not selected; Connected →
  Hired, Not selected; Not selected → Interview (re-invite). Hired, Withdrawn and Expired are final.
  Asking for the current status again changes nothing (safe to retry).
- **Behaviour** `reveal-contact` moves only a new, in-review or shortlisted applicant to
  `CONTACTED`; an interviewee or hire keeps their stage.
- **Behaviour** the employer is now notified (`job_application_received`) for every application,
  not only quick applies.

## 1.102.0 - Account deletion: grace period, holds, erasure and an Operations queue

Additive, with one behaviour change to `POST /auth/privacy/requests/` for `kind: ERASURE`.

- **Behaviour** `POST /auth/privacy/requests/` with `ERASURE` now closes the account: every other
  session is signed out at once, the calling session ends within 10 minutes (so the app can show
  its confirmation and sign itself out), and a Partner is taken offline. The account is erased at
  `scheduled_for` (30 days, `ACCOUNT_DELETION_GRACE_DAYS`) unless the person signs in again
  first, which cancels the request and leaves an in-app notice (`account_deletion_cancelled`).
  Repeating the request returns the open one instead of filing a second.
- **Added** `409 account_deletion_open_work` on that call while the person has open bookings
  (as Customer or Partner): finish or cancel them first.
- **Added** `PrivacyRequest.scheduled_for` and `PrivacyRequest.cancelled_at`, and the status
  `CANCELLED` (signed in again, or cancelled by support).
- **Added** Operations queue `GET /operations/privacy-requests/?state=open|closed|all&kind=`
  (`OperationsPrivacyRequest[]`: the person, the request, its notes and the live `holds`:
  `open_work`, `money_owed`, `wallet_balance`), and commands on one request: `hold/`,
  `release/`, `cancel/`, `reject/` (each with `reason`), `complete/` (ACCESS, with `note`) and
  `erase/` (erase now; needs a recent Operations step-up; `409 account_deletion_held` lists what
  is unsettled).
- **Added** `POST /operations/users/{user_id}/deletion-request/` (`reason`): file a deletion for
  somebody who reached support instead of the app.
- **Scheduled** hourly erasure of due requests. A request that cannot be erased yet moves to
  `IN_REVIEW` with the hold in its notes and is re-checked every run; one an operator held waits
  for a release.

## 1.101.0 - One-read catalogue for "Your work", and two submit rules

Additive, with two behaviour changes to `POST /partner/application/submit/`.

- **Added** `GET /partner/work-catalog/` (`PartnerWorkCategory[]`): the trades an applicant can
  offer, each with its services and their variants (`id`, `code`, `name`, `required_skill_code`),
  in one read. Public and cacheable for five minutes (`Cache-Control: public, max-age=300`), like
  the catalog it reads. It returns exactly the variants `GET /services/{slug}/configuration/`
  publishes, for every active trade category, so the onboarding apps no longer make one request
  per category and one per service. Categories that are their own way to join are left out:
  `rooms-pg-hostel`, `rooms-pg-hostel-hotels`, `rental-services`, `workforce-and-projects` and
  `career-jobs` (hiring is the `EMPLOYER` track). A trade with nothing open is listed with
  `services: []`.
- **Behaviour** `POST /partner/application/submit/` for a services application now answers
  `409 partner_application_incomplete` ("Tell us how many years of experience you have before
  submitting.") when `experience_years` is below 1. The apps already refuse to continue past
  "About you" without it. Stay hosts, rental owners and employers are not asked.
- **Behaviour** an `EMPLOYER` application is submitted like a stay host's: who they are, the
  agreements and the identity document. It was wrongly required to have trades, service areas and
  working hours, which that track never shows, so it could not be sent.

## 1.100.0 - AI booking assistant

Additive. Off unless `ASSISTANT_ENABLED` is set; every route answers `503 assistant_unavailable`
until then.

- **Added** `POST /assistant/conversations/` (no body → `AssistantConversationCreated`): starts a
  chat and returns `conversation_token` once. The token is sent as the `X-Assistant-Token` header
  on the two routes below and is never stored server-side, only its hash. Works signed out;
  throttled per user or IP (`assistant_conversation`, 20/hour).
- **Added** `GET /assistant/conversation/` (`AssistantConversation`): the visible messages
  (`sequence`, `sender`, `text`, `actions`, `created_at`), `is_answering`, `signed_in` and
  `has_open_booking`. Safe to poll; while a booking made in the chat is open, a poll posts the
  booking's progress (assigning, awaiting payment, confirmed, not booked) as a server-written
  message. `404 assistant_conversation_not_found` for an unknown token or another Customer's
  conversation. A signed-out conversation is claimed by the first signed-in Customer who opens it.
- **Added** `POST /assistant/conversation/messages/` (`AssistantMessageCreate`: `text`,
  `client_message_id` → `AssistantTurn`): the Customer's message and every message it produced.
  Resending a `client_message_id` replays the stored answer. `409 assistant_busy` while a previous
  message is still being answered, `429 assistant_limit_reached` past
  `ASSISTANT_MAX_USER_MESSAGES_PER_SESSION`, `503 assistant_unavailable` when disabled, not
  configured or past the daily cap. Throttled per user or IP (`assistant_message`, 120/hour).
- `AssistantAction.action_type` is one of `QUICK_REPLY` (send `message` when tapped), `LOGIN`,
  `ADD_ADDRESS`, `OPEN_LINK`, `QUOTE` (`amount`, `lines`, confirm by sending `message`), `PAY` and
  `VIEW_BOOKING` (`href` is the existing booking page, where payment happens).
- `X-Assistant-Token` is added to `CORS_ALLOW_HEADERS`.

## 1.99.0 - WhatsApp channel for message preferences

Additive.

- **Added** `WHATSAPP` to `CommunicationPreference.channel` (`GET`/`PUT
  /auth/privacy/preferences/`). WhatsApp is opt-in: nothing is sent on it until the person stores
  `{"channel": "WHATSAPP", "purpose": "whatsapp-updates", "is_enabled": true}`. One switch covers
  every WhatsApp message, for Customers and Partners alike. Turning it off is the same call with
  `is_enabled: false`.
- **Behaviour**: a captured booking payment now also sends the Customer an in-app
  `customer_booking_confirmed` notice (one per order), alongside the Partner's existing one.
- Not a client route: Meta's status callbacks arrive at `/api/v1/notification-webhooks/whatsapp/`,
  a signed plain Django view outside this contract.

## 1.98.0 - Operations console: customers, cancel a visit, versioned rental fee, partner import

Additive.

- **Added** `stuck` on `GET /operations/requests/`: only the requests in one stuck queue
  (`unmatched`, `under_quoted`, `sla_breached`, `unconfirmed`, `inactive`, `unreconciled`,
  `cancellation_unanswered`, `case_response_overdue`). The codes and their definitions are the
  same as the stuck-queue summary's, so a queue's depth and its listed requests cannot disagree.
  A case past its deadline that is not about a request counts in the depth but has no row.
  `400` for any other code.
- **Changed** `POST /operations/partners/import/` to proposal 0029, replacing the untyped endpoint.
  `multipart/form-data` with `file` and `mode` (`check` or `import`; replaces the string
  `dry_run`). `check` validates and changes nothing. `import` needs `Idempotency-Key`, re-checks
  the file and creates every ready row in one transaction: a user, the partner role, a profile and
  a **DRAFT** application (plus one service area and its skills for `SERVICES`), with an
  `operations_import` transition naming the importer. Nobody is approved. Responds
  `PartnerImportResult` (`mode`, `file_sha256`, `summary`, `rows[]` with `problems[]` per row).
  Errors: `400 import_file_missing | import_file_invalid | import_columns_invalid |
  import_too_many_rows`, `413 import_file_too_large`, `422 import_has_row_errors`,
  `409 import_conflict`. Behaviour change: the old endpoint created bare profiles with no
  application, which reviewers never saw.
- **Added** `GET /operations/customers/` (`?q=` a name, or a mobile number typed any way;
  cursor-paged, newest first): `OperationsCustomerRow` with `is_blocked` and `is_partner`.
- **Added** `GET /operations/customers/{customer_id}/` (`OperationsCustomerRecord`): contact
  details, `is_blocked` and the latest `block` (reason, when, by whom), `partner_id` when the person
  is also a partner, `wallet_balance_paise`, `coins_spendable`, the 25 most recent `bookings` across
  home visits, rentals, stays and crew or project requests, `open_quotes` (unpaid, unexpired quotes
  Operations can check out for them), and `open_cases`. `404` for anyone who is not a customer.
- **Added** `POST /operations/customers/{customer_id}/block/` (`blocked`, `reason`): blocks or
  unblocks the account, revokes every session on block, and writes an access-audit row. Staff
  accounts and the caller's own account are refused (`400 account_block_refused`). Repeating the
  current state changes nothing.
- **Changed** sign-in for a blocked account: a correct OTP, or a Firebase token, for an inactive
  account now answers `403 account_blocked` ("This account is blocked. Contact Vsolve support.")
  instead of signing in a session that then silently failed.
- **Added** `POST /operations/bookings/{booking_id}/cancel/` (`expected_version`, `reason`,
  `full_refund`; `Idempotency-Key`; recent Operations step-up): Operations cancels a home-service
  visit and refunds it in one step, through the customer cancellation's refund and reservation
  release. `full_refund: true` waives the fee (recorded as waiver `operations`); `false` applies the
  customer's fee ladder. Refused, as for the customer, once work has started. Answers
  `OperationsBooking`.
- **Added** `operations_cancellation` on `OperationsBooking`: `refundable_paise`,
  `policy_fee_paise`, `policy_fee_waiver`, `currency` — the two amounts the confirm step offers —
  or `null` when the visit cannot be cancelled.
- **Added** `GET /operations/partners/{partner_id}/activity/` (`OperationsPartnerActivity`): the
  partner's payout `balance` (available, withdrawable, clearing, held, pending, reserved, paid —
  the same figures as payouts) and their 25 most recent `bookings` across home visits, rental items,
  hosted stays and crew or project engagements.
- **Changed** the rental platform fee to versions, like the commercial policy. `GET
  /ops/rentals/platform-fee` now answers `OpsRentalPlatformFee`: `percent` (in force now),
  `current`, `upcoming` and `history` (`RentalPlatformFeeVersion`: `version`, `percent`,
  `effective_from`, `approval_reference`, `created_by_name`). **Removed** `PUT`; **added** `POST`
  (`percent`, `approval_reference`, optional `effective_from`, default now) which adds a version and
  answers `201`. It is refused (`400`) without an approval reference, when it starts in the past, or
  when it does not start after the latest version. **Added** `DELETE
  /ops/rentals/platform-fee/{version_id}` to withdraw a version that has not taken effect. The
  public `GET /rentals/platform-fee` is unchanged. A migration copies the existing fee into
  version 1; bookings already store their own fee and are untouched.
- **Added** `phone_number` on `OperationsPartnerDetail` (`GET /operations/partners/{partner_id}/`),
  so the record can call the partner; the directory rows already had it.

## 1.97.0 - Job listings publish their photos

Additive.

- **Added** `media` (`ListingMedia[]`: `id`, `kind`, `url`, `alt_text`, `display_order`) to
  `ListingSummary` and everything built on it. A listing's own photos, empty when it has none. The
  list endpoints prefetch it, so it adds one query, not one per row.

## 1.96.0 - Accepting is final, visit route, partner hours on the record, mobile search, and background presence

Additive, with three behaviour changes to existing endpoints.

- **Added** `POST /partner/bookings/{booking_id}/route/` (`PartnerRouteOriginRequest` →
  `PartnerVisitRoute`): the two-wheeler road route, with live traffic, from where the Partner is
  to the visit — `encoded_polyline`, `distance_meters`, `duration_seconds`, `server_now`. Served
  under the same gate as `site_address`; the line ends at the Customer's pin, which is still never
  published as separate coordinates. `409 site_details_locked` before the unlock or once the visit
  is over, `503 routing_unavailable` without a provider (the app falls back to `directions_url`).
  The Partner's position is used for this one request and not stored.
- **Added** `q` on `GET /operations/partners/`: a name, or a mobile number typed any way
  (spaces, `+91`, a leading `0` and dashes are ignored; four or more digits match part of a
  number).
- **Added** `phone_number` on each directory row.
- **Added** `GET /operations/partners/{partner_id}/availability/`: the partner's current rules
  and exceptions, the service areas they serve, and their active consent receipts, so a change
  is made against what is there with no ids typed. `PUT` is unchanged.
- **Changed** `POST /partner/offers/{offer_id}/accept/` on a Fulfilment Unit offer now answers
  `COMMITTED`: accepting is final and there is no undo window. `.../commit/` on a committed offer
  answers it unchanged (older apps still send it); `.../undo/` is `400 offer_invalid`.
  `undo_deadline` is the instant of acceptance. `ACCEPTED_PENDING_UNDO` stays in the enum for
  offers written before this release.
- **Changed** `POST /partner/push-subscriptions/sync/` and `POST /customer/push-subscriptions/sync/`
  no longer answer `403` when another account last used the device: the subscription moves to the
  account now signed in on it, as it already has at OneSignal.
- **Changed** presence: a Partner whose phone has a live OneSignal subscription stays online with
  the app closed for up to `PARTNER_PRESENCE_BACKGROUND_TTL_SECONDS` (2 hours) after last opening
  it, instead of 90 seconds; letting `PARTNER_MAX_CONSECUTIVE_MISSED_OFFERS` (2) offers lapse in a
  row ends the session. Either way the Partner gets the `partner_went_offline` notice.
- **Added** notification target kinds `BOOKING` (Partner, a Booking id → the job) and
  `BOOKING_GROUP` (Customer, a Booking Group id → the booking page), used by the new notices
  `partner_booking_confirmed`, `partner_visit_time_to_leave`, `partner_went_offline`,
  `customer_visit_en_route`, `customer_visit_arrived` and `customer_visit_work_submitted`.
- Removed: none. Renamed: none.

## 1.95.0 - Each app reads only its own side's notifications

Additive. One person can be a Customer and a Partner; until now the customer app's bell also
showed their partner notices.

- **Added** optional query parameter `audience` (`customer` | `partner` | `operations`) on
  `GET /notifications/`, `GET /notifications/unread-count/` and `POST /notifications/read/`. The
  app names its own side; the feed, the badge and "mark all read" then cover only that side.
  Left out, the session's active role decides (customer when the session has none). Any other
  value is `400 validation_error`.
- Removed: none. Renamed: none.

## 1.94.0 - Firebase sign-in for the apps, and address search

Additive.

- **Added** `POST /auth/mobile/firebase/verify/` (`MobileFirebaseVerifyRequest` →
  `MobileAuthenticatedSession`): the web's Firebase verify body (`id_token`, `intended_role`,
  `referral_code`, `device_label`) with a required `device_identifier`. Same checks as
  `POST /auth/firebase/verify/`, answered with `session_token` for bearer auth instead of cookies.
  `404` while Firebase auth is off. The apps send `POST /auth/firebase/precheck/` first, as the web.
- **Added** `GET /geocoding/search/?q=` (`PlaceSearchResponse`: `results[]` of `{label, latitude,
  longitude}`, at most five, India only): address search for the apps, which cannot load Google's
  browser library. `q` is 3–200 characters. A result only places the pin; the address text comes
  from `POST /geocoding/reverse/`. `503 geocoding_unavailable` without a provider.
- Removed: none. Renamed: none.

## 1.93.0 - Mobile app sign-in, push devices and version check

Additive. Published from the `mobile-expo-apps` branch's backend, which already served these
routes; the mobile apps were calling them outside the contract.

- **Added** `POST /auth/mobile/otp/verify/` (`MobileOtpVerifyRequest` → `MobileAuthenticatedSession`):
  the web OTP body plus a required `device_identifier` (and optional `device_label`). Returns
  `session_token` for bearer auth instead of setting a cookie.
- **Added** `POST /mobile/devices/` (`PushDeviceRegisterRequest` → `PushDevice`): register an Expo
  push token for the signed-in session (`app`, `platform` `ios`/`android`, `app_version`).
- **Added** `POST /mobile/devices/unregister/` (`PushDeviceUnregisterRequest`, `204`).
- **Added** `GET /mobile/app-config/` (`AppConfig`): `minimum_version`, `latest_version`,
  `update_required`, `store_url`, for the "please update" screen.
- **Development only** (mounted only under `DEBUG` or development storage; production refuses
  both): `POST /dev/mobile/test-push/` and `GET`/`PUT /dev-storage/{bucket}/{object_key}`.
- **Fixed**: `GET`/`PATCH /customer/notification-preferences/` and
  `/partner/notification-preferences/` now publish their real bodies (`PushPreferences`,
  `PatchedPushPreferenceUpdateRequest`); 1.90.0 described them in prose only.
- Removed: none. Renamed: none (`PlatformEnum` is pinned so the new `platform` choice set does
  not rename it).

## 1.92.0 - Cases say who they are about, and can be searched

Additive, Operations only.

- **Added** `people` on `OperationsCase` and `OperationsCaseList`: `[{role, name, phone}]` for
  everyone the case's subject names (customer, partner, vendor, employer, applicant).
- **Added** `owner_name` on both: who claimed it, by name. `owner_id` is unchanged.
- **Added** `q` and `severity` filters on `GET /operations/cases/`. `q` matches the summary, a
  customer's or partner's name or phone, or a case, booking, order, request or engagement id.

## 1.91.0 - Operations lists for home services, crew and projects, and job applicants

Additive, Operations only. The Operations console is the only consumer.

- **Added** `GET /operations/bookings/`: every home-service visit, newest first. Filters
  `status` (one or a comma list), `q` (customer or partner name or phone, booking, order or
  booking-group id), `late=true`, `date_from` / `date_to` (visit day). Rows are
  `OperationsBookingRow`: who, what (`services`), where (`area`), `total_paise`, `is_late`.
- **Added** `GET /ops/home-services/money` and `/money/payments`: the shared `MoneySummary` and
  `MoneyPayment` shapes, for visit payments and scope changes. Commission and partner earnings
  are counted when the earning is written (at completion).
- **Added** `GET /operations/requests/`: every crew (A3) and project (A5) request, not only stuck
  ones. Filters `status`, `open=true`, `archetype`, `q`. Rows carry the engaged vendor and value.
- **Added** `GET /ops/workforce/money` and `/money/payments`: Vsolve's fees, visit charges and
  project money held for vendors, reported separately.
- **Added** `GET /ops/listings/{listing_id}/applications`: who applied to one job.

## 1.90.0 - Every payment goes through Razorpay Checkout; Partner onboarding updates

Breaking for clients that used the development "Mark as paid" shortcut. The Customer and Partner
apps are updated with this change.

- **Removed** `POST /payment-attempts/{attempt_id}/simulate-capture/`.
- **Removed** `simulated_capture_available` from `PaymentAttempt`, `RentalDeposit`, `BookingFee`
  and `VisitPlan`. A pending payment is always paid by opening Razorpay Checkout; locally that is
  Razorpay test mode.
- **Added** to `PartnerDocument`: `can_replace` and `file_name`.
- **Added** to `PartnerApplication`: `can_edit`, `required_document_kinds`, and `consents_complete`.
- **Notifications**: in-app notices and OneSignal web push for partner application milestones.
- **Published**: the customer and partner `notification-preferences` and push subscription endpoints.

## 1.89.0 - Operations reports an admin can use without knowing codes

Operations only. The Reports page is the only consumer and is updated with this change.

- **Changed** `GET /ops/reports/` (`OpsReportCatalogItem`): each report adds `group` and
  `description`. `filters` is now a list of `{key, label, kind, options}`: `kind` is `date`,
  `choice` (pick one of `options`, each `{value, label, group}`) or `partner` (search
  `partner-options`). `columns` is now `{key, label, kind, sortable}`.
- **Changed** `GET /ops/reports/{report_id}/` (`OpsReportPreviewResponse`):
  - `columns` uses that shape.
  - `totals` is a list of `{key, label, kind, value}`, computed over every matching row.
  - It pages with `limit` (default 50, max 200) and `offset`, and takes `q` (search) and
    `sort` (a sortable column key, `-` for descending).
  - Rows are ready to read: names instead of ids, a short `reference`, status labels. Money
    is in paise and dates are ISO 8601.
  - It adds `export_row_limit`. `filters_applied` is removed.
- **Fixed**: `date_end` now includes the whole day. It used to stop at midnight, so a one-day
  range was empty.
- A `choice` value outside its options, a malformed partner id or date, or an end before the
  start is `400` (`invalid_filter`, `invalid_date`).
- **Added** `GET /ops/reports/partner-options/?q=` (or `?id=`): partners by name or phone, as
  options.
- **Removed**: the bookings `archetype` filter and column (an internal code). Use the
  `service` filter instead.
- **Replaced**: the stays report's `mode` filter. `stays` is now stay reservations, and
  `stay_enquiries` is new.
- **Added** the `stay_subscriptions` report. `subscriptions` is job plans.
- Exports (`.csv`, `.xlsx`, `.pdf`) use the same columns, write money in rupees, and are named
  after the report and dates. More than 5,000 rows is refused with `400 export_too_large`
  instead of being cut short.

## 1.88.0 - Operations sees each marketplace service's money

Additive. Operations only.

- `GET /ops/rentals/money`, `GET /ops/stays/money` and `GET /ops/listings/money`
  (`MoneySummary`): for one service only, the money it earned in `?period=` (`this_month`,
  the default, `last_month` or `all`; anything else is `400 invalid_period`). It returns:
  - `model`: how the service earns.
  - `totals`: labelled cards (`kind` is `money` in paise, `count` or `percent`).
  - `plans`: per subscription plan, purchases, partners on it now, and net revenue. Empty for
    rentals.
  - `listing_counts`: every listing of that service by state, as true totals.
- `GET /ops/{rentals,stays,listings}/money/payments` (`MoneyPayment[]`, `limit`/`offset`):
  who paid in the period, newest first.
- A purchase counts once its payment was captured, at the amount paid then; successful refunds
  are subtracted. Rentals count only the platform fee (refunds there are usually the returned
  deposit, so they are listed but not subtracted), and a booking cancelled after payment earns
  nothing. A stay guest's reservation payment is the host's money and is reported apart from
  revenue.
- Removed: none. Renamed: none.

## 1.87.0 - Browse stays and rentals near a place

Additive.

- `GET /stays` and `GET /rentals` take optional `lat` and `lng`: the place the customer searched
  (or their phone's location). With them, results are only listings within 25 km, nearest first;
  the default "newest" order is replaced by distance (a stay's price or rating sort still
  applies). `location` is then the place's name, used only to keep a listing that has no pin
  yet; those sort last. One without the other, or an out-of-range value, is refused with `400`.
- `PropertySummary` and `RentalAsset` add `distance_km` (number, one decimal, nullable): km from
  the searched point. Null when no point was sent and for a listing with no pin. A stay's
  distance is measured from its area pin, never the host's exact pin.
- Removed: none. Renamed: none.

## 1.86.0 - The owner can route to a rental delivery

Additive.

- `DeliveryAddressRequest` (inside `POST /rentals/book`) takes optional `latitude` and
  `longitude` — the customer's saved-address pin. Both or neither (`pin_incomplete`); an
  out-of-range pin is refused with `delivery_address_invalid`. They are kept on the booking's
  `delivery_address`.
- `PartnerRentalBooking` (and `OpsRentalBooking`) add `delivery_directions_url`: a Google Maps
  route to that pin. Empty for self pickup, and for a delivery address with no pin.
- Removed: none. Renamed: none.

## 1.85.1 - "No payout account" follows the error envelope

**Partners**

- `GET /partner/payout-account/` now answers a Partner with no bank account with the standard
  error envelope, code `payout_account_not_found`, as its published `404` always said. It used to
  send a bare `{"detail": ...}` body, which clients read as a malformed response rather than as
  "none yet". No shape changes elsewhere.

## 1.85.0 - Partner withdrawals, the lock-free send, entry-level holds

**Partners**

- `GET /partner/withdrawals/preview/` says what tapping Withdraw would do right now:
  `is_enabled` (false while `PAYOUT_WITHDRAW_ENABLED` is off — draw no button), `can_withdraw`,
  `refusal_reason` + `refusal_message`, `amount_paise` (the whole available balance), `fee_paise`,
  `send_paise`, `needs_review` + `review_reasons`, the limits, and `account_payable_from` while a
  new bank account is cooling. Built by the same rules as the request.
- `POST /partner/withdrawals/` (no body, `Idempotency-Key` required, rate-limited) withdraws the
  whole available balance. `409 withdrawal_refused` carries `details.reason`, one of
  `withdrawals_disabled`, `payouts_paused`, `partner_suspended`, `no_payout_account`,
  `account_under_review`, `account_rejected`, `account_cooling`, `withdrawal_in_progress`,
  `daily_limit_reached`, `below_minimum`, `extra_withdrawals_unavailable`, and a message written
  for the Partner.
- `GET /partner/withdrawals/` lists them, newest first. `status` is `REQUESTED`, `SENT`, `PAID` or
  `FAILED` (money back in the balance, with `failure_message`); `is_awaiting_review`,
  `balance_paise`, `fee_paise`, `amount_paise`, `utr`.
- `LedgerEntryKindEnum` adds `FEE`: the cost of an extra withdrawal, a negative line of that
  withdrawal. A failed, declined or reversed withdrawal gives it back as an `ADJUSTMENT`.

**Operations**

- `GET /operations/withdrawals/?status=` — `PENDING_APPROVAL` (default, oldest first) is the
  queue: the first payout to a bank account (`first_payout_to_account`) and balances above the
  maximum (`over_maximum`). `POST …/{batch_id}/approve/` (step-up) sends it;
  `POST …/{batch_id}/decline/` (with a `reason` the Partner reads) returns the money.
- `PayoutBatch` and its list row add `kind` (`RUN` or `WITHDRAWAL`) and `approval_basis`
  (`OPERATIONS` or `POLICY`). `GET /operations/payout-batches/` takes `kind`. The run commands
  (approve, pay, cancel) refuse a withdrawal.
- `PayoutBatchItem.status` adds `SUBMITTING`: claimed for sending, the provider call in progress
  with no database lock held. One left there over 10 minutes is looked up by reference, never
  re-sent. A transfer is also released unsent with `withdrawals_disabled` when withdrawals were
  switched off before it left.

**Behind the contract**

- An Operations case on an M2 engagement now also holds each of its unpaid entries explicitly,
  reserved ones included, so a transfer already carrying one is stopped at the moment of sending.
  Every case lifts only its own holds when it resolves.

## 1.84.0 - Payout money correctness: one transfer per Partner, clearing, explicit holds

**Partners**

- `GET /partner/earnings/` adds `clearing_paise` (earned, waiting out the Customer's 72-hour
  dispute window), `held_paise` (frozen by a dispute or an Operations case) and
  `withdrawable_paise` (`available_paise`, never below zero). `pending_paise` is now
  `held_paise + clearing_paise`, and `available_paise` is what can actually be paid now: cleared,
  not on hold, with refunds already subtracted. It can be negative when refunds exceed what has
  cleared. Every unpaid rupee is in exactly one of available, clearing, held or reserved.
- `PartnerLedgerEntry` adds `clears_at` (not payable before this instant; null for lines that
  count at once, such as corrections and refunds) and `is_on_hold`.

**Operations**

- A payout batch now holds **one transfer per Partner**, covering every cleared, unheld earning
  in the period plus every unpaid refund. `PayoutBatchItem.ledger_entry_id` is removed;
  `entry_count` says how many ledger lines a transfer covers. A Partner whose total is below the
  minimum (₹1), or negative, is carried to a later run.
- `PayoutBatchItem` adds RazorpayX tracking data: `provider_status`, `utr`, `mode`, `fees_paise`,
  `tax_paise` and `status_reason`. They never change the decided `status`.
- `PayoutBatchItem.status` adds `REVERSED`: paid, then returned by the bank. The money is back in
  the Partner's balance exactly once. `FAILED`, `REVERSED` and `RELEASED` are final; a late
  `processed` after any of them changes nothing.
- A transfer is re-checked just before it is sent. It is released unsent (`RELEASED`) with
  `failure_code` `payouts_paused`, `partner_suspended`, `account_not_payable` or
  `earning_on_hold` when the case applies.
- A payout whose submission got no clear answer is looked up at RazorpayX by its reference,
  never sent again. Still unknown 24 hours later, it is `FAILED` with `provider_never_received`
  and its money returns to the pool.

**Payout webhooks**

- `POST /payout-webhooks/razorpayx/` reads `X-Razorpay-Event-Id`. A redelivery with an id
  already recorded changes nothing (`applied: false`). `payout.updated` and in-flight statuses
  update tracking data only.

**Behind the contract**

- Disputes and cases freeze money with an explicit `PartnerEarningHold` on the booking: a
  completion dispute, a quality dispute (which previously froze nothing once the earning was
  available), a payout-holding Operations case, and a rental deposit dispute. Each cause lifts
  only its own hold; the money stays frozen until the last one is decided.
- A rental deposit dispute no longer flips an already-paid earning back to `PENDING`, which let
  the dispute's decision make paid money payable a second time.
- New settings: `PAYOUT_CLEARING_HOURS` (default 72; production refuses less than the quality
  dispute window) and `PAYOUT_MINIMUM_PAISE` (default 100, RazorpayX's minimum).

## 1.83.0 - Payout account holder name follows RazorpayX's contact-name rules

**Partners**

- `POST /partner/payout-account/`: `holder_name` is now 3 to 50 characters (was 2 to 140) of
  letters, numbers, spaces and `’ - _ / ( ) .`, ending in a letter, number or full stop. The name
  becomes the RazorpayX contact name, and RazorpayX refuses anything else with an error the Partner
  could only read as "details not accepted"; it is now a `400` on `holder_name` that says what to
  change. A straight or left apostrophe is stored as `’`, and runs of spaces collapse to one.

**Behind the contract (no shape change)**

- RazorpayX payout requests now fit RazorpayX's limits: `X-Payout-Idempotency` is a 36-character
  key (it was 80 characters with colons, which RazorpayX refuses), and `reference_id` is the item
  id as 32 hex characters (it was `<batch reference>:<item id>`, over RazorpayX's 40). The batch
  reference moves to the payout's `notes`, and `narration` is `VSolveHub payout`.
- A refused payout records RazorpayX's reason in `PayoutBatchItem.failure_code`, for example
  `input_validation_failed-fund_account_id` instead of `provider_rejected`.
- `PAYOUT_ACCOUNT_COOLING_HOURS` (default 24; production refuses less) replaces the hard-coded
  24-hour cooling period on new and changed payout accounts. Non-production settings refuse
  `rzp_live_` RazorpayX keys.

## 1.82.0 - Booked-visit time gates, address disclosure, start code, late-capture refunds

**Partners — booked visits (`/partner/bookings/…`)**

- `POST …/en-route/` and `…/arrived/` are now gated by the server clock, measured from
  `scheduled_start`. On the way opens 60 minutes before the start; arrived opens 30 minutes
  before. Both close at the scheduled end (the later of the job's duration and the promised arrival
  window) plus 30 minutes. Outside the window the command returns `409` with
  `booking_action_not_yet_allowed` (retryable — the same `Idempotency-Key` runs fresh once it
  opens) or `booking_action_window_closed` (not retryable). `details` carries `action`,
  `opens_at`, `closes_at` and `server_now`.
- `PartnerBooking` adds `gates` (`PartnerBookingGates`: `address_unlocks_at`,
  `en_route_opens_at`, `en_route_closes_at`, `arrival_opens_at`, `arrival_closes_at`) and
  `allowed_actions` (`AllowedActionsEnum`) — what the commands would accept right now.
- `PartnerBooking` adds `site_address` (`PartnerSiteAddress`, the M2 visit's shape),
  `directions_url` (Google Maps route), `customer_first_name` and `customer_phone`. All four are
  `null` until 120 minutes before the start, and `null` again once the visit is no longer live
  (submitted, settled, cancelled, released).
- `approximate_area` is now the Customer's locality, not the service area's name.

**Customers**

- `CustomerBooking.partner_phone`: the assigned Partner's number, inside the same window.
- `POST /bookings/{booking_id}/start-otp/` returns the start code in the new `code` field to the
  Booking's own Customer. Job start no longer depends on an SMS arriving; the SMS is a courtesy
  copy. Inside the resend cooldown the still-live code is returned again instead of `429`.
  `development_code` keeps its old meaning (populated only where development codes are enabled).
- The after-arrival cancellation band (₹149) now applies only after an arrival inside the arrival
  window **and** the Customer-unavailable wait **and** one contact attempt at each configured offset
  (0 and 5 minutes). Otherwise the ordinary time band applies.
- `POST /booking-groups/{group_id}/cancel/` expires any payment attempt still open on the group and
  releases its wallet and coin funding.

**Operations**

- `OperationsBooking` adds `site_address`, `customer_name`, `customer_phone` and
  `partner_phone`, without the Partner's time gate.

**Payments (no shape change)**

- A capture on a booking group that is no longer `PAYMENT_PENDING` (cancelled, expired) is refunded
  in full (`reason_code: capture_after_terminal`) with an open `FinancialException`, instead of
  re-booking released Partners.
- `payment.authorized` on a booking payment is now captured through the Razorpay API while the group
  is payable; otherwise the authorization is left uncaptured for the gateway to release, the attempt
  is `EXPIRED` (`authorized_after_terminal`) and a `FinancialException`
  (`authorized_not_captured`) is opened.

- Removed: none. Renamed: none.

## 1.81.0 - Partner review: decline, release, notices; active partners only

**Operations**

- `PartnerApplicationStatusEnum` adds `DECLINED`: final, set by the assigned reviewer from
  `UNDER_REVIEW` with a required `reason` (`POST /operations/partner-applications/{id}/transition/`,
  `target_status: "DECLINED"`). A declined application cannot be edited or resubmitted. The reason
  is kept on the transition; the applicant is told only that it was not approved.
- `POST /operations/partner-applications/{application_id}/release/` (`{expected_version}`): any
  Operations user hands a claimed application back to the queue — `UNDER_REVIEW` returns to
  `SUBMITTED` with no reviewer, so anyone can claim it. `409` when nobody holds it or it is not
  waiting for review.

**Partners**

- Every decision — approved, changes required, declined, suspended, offboarded, reinstated —
  writes an in-app notice to the Partner (`partner_application_*` / `partner_account_*`
  templates). Only the change request includes Operations' words.
- A Partner approved on the **Rent out items** track can now post rental ads; approval is the
  permission, as it already was for stays and jobs.

**Suspension now reaches every listing.** Rentals, stays and jobs from a Partner whose application
is not `APPROVED` (suspended, offboarded) disappear from `GET /rentals`, `/stays`, `/listings` and
their detail pages, and booking, enquiring, reserving or applying is refused. The Partner cannot
create new ads, properties or job posts either. Reinstating brings all of it back.

- Removed: none. Renamed: none.

## 1.80.0 - Rental lists page again

**BREAKING for the rental lists below.** 1.71.0 paginated them; a later change returned them
to unbounded arrays. They page again in the shared envelope `{next, previous, results}`: newest
first, follow `next` (`?cursor=`) until it is `null`, 20 per page (50 for Operations). A blank or
stale `cursor` → `400 cursor_invalid`.

| Endpoint | Page component | Filters |
|---|---|---|
| `GET /me/rentals` | `RentalBookingPage` | `status` (one or comma list; unknown → 400) |
| `GET /partner/rentals/bookings` | `PartnerRentalBookingPage` | `status` (one or comma list; unknown → 400) |
| `GET /ops/rentals` | `RentalAssetPage` | `moderation_status` (one or comma list; unknown → 400) |
| `GET /ops/rentals/bookings` | `OpsRentalBookingPage` | `status` (one or comma list), `q` — **restored**; it had been removed while the admin screen still called it |

`GET /rentals` (public browse) stays an array and is bounded again like `/stays` and `/listings`:
`limit` (default 24, max 60) and `offset`, newest first. A full page means there may be more.

## 1.79.0 - Safety stories and promo banners

Additive.

- `GET /safety-stories/` (`PublicSafetyStory`): active, published safety stories for customers.
- `GET, POST /ops/stories/` and `GET, PATCH, DELETE /ops/stories/{story_id}/` (`OpsSafetyStory`,
  `OpsSafetyStoryCreateRequest`, `PatchedOpsSafetyStoryUpdateRequest`): Operations endpoints for
  managing safety stories.
- `GET /promo-banners/` (`PromoBanner`): display-only promotional banners filtered by `?category=`.
- Removed: none. Renamed: none.

## 1.78.0 - Contact form, published cancellation policy, honest receipts

Additive.

- `POST /support/contact/` (`ContactMessageRequest`, public, `5/hour` per client):
  `{name, phone_number?, email?, topic, message}`, where `topic` is `booking | payment | partner |
  feedback | other` and at least one of phone or email is required. Opens an Operations case of the
  new kind `CONTACT` (owned by Booking support) and answers `201 {reference}`, e.g. `C-1A2B3C4D`.
  A signed-in sender is recorded on the case.
- `OperationsCase.kind` gains `CONTACT`, the one kind with **no subject** (every subject id is
  `null`); it resolves as `ANSWERED`, `DUPLICATE` or `SPAM`. Every other kind still has exactly one
  subject.
- `GET /legal/cancellation-policy/` (`PublishedCancellationPolicy`, public): the cancellation ladder
  new bookings get today, `{code, version, effective_from, bands[{code, condition_text, fee}],
  reschedule_free_notice_hours, quality_dispute_window_hours}`. `404` when none is published.
- `GET /legal/sample-receipt/` (public): the booking receipt PDF filled with invented values and
  watermarked SAMPLE, served inline.
- `TaxDocument` adds `title`: `"Payment receipt"` until the issuer's GSTIN is configured, then
  `"Tax invoice"`; `"Credit note"` for a credit note. The downloaded PDF uses the same title and,
  without a GSTIN, no longer itemises tax or prints a placeholder address.
- Removed: none. Renamed: none.

## 1.77.0 - Operations sign in with Firebase

Additive. Operations can sign in and confirm money-moving actions with Firebase phone
verification, so the console no longer depends on Django's own OTP provider (MSG91).

- `POST /auth/firebase/precheck/` and `POST /auth/firebase/verify/` now accept
  `intended_role: "operations"`. It behaves like `"partner"`: a number with no active
  Operations grant gets `404 no_account_for_role`. Nobody gains Operations by signing in;
  grants are still made on the server. (Before this release `"operations"` was refused with
  `400 invalid_otp`.)
- `POST /auth/firebase/step-up/` (`FirebaseStepUp`): `{id_token}` from a phone verification
  just completed for the signed-in person's own number. Stamps the session's
  `stepped_up_at` exactly like `POST /auth/finance/step-up/` and returns `StepUpSession`.
  Errors: `400 invalid_otp` (invalid, stale or already-used token), `403` (the verified
  number is not the signed-in person's), `404` (Firebase auth disabled), `429`.
- Removed: none. Renamed: none.

## 1.76.0 - Partner bank accounts and payout webhooks

Additive. Partners can now add the bank account they are paid into, and Operations reviews it
before any money can be sent there.

- `POST /partner/payout-account/` (`PartnerPayoutAccountCreate`):
  `{holder_name, account_number, confirm_account_number, ifsc}`. Registers the account with the
  payout provider and returns `PartnerPayoutAccount` with `status: PENDING`. The full account
  number is write-only; only `account_last4` is ever returned. A new submission replaces the
  previous account (`REPLACED`) and restarts the 24-hour cooling period. Errors: `400` field
  errors or `payout_account_rejected`, `429` (10 per hour), `503 payout_accounts_unavailable`
  (no provider configured) or `payout_account_provider_unavailable` (retryable; nothing saved).
- `PartnerPayoutAccount` adds `rejection_reason` (empty unless `REJECTED`).
- `GET /operations/payout-accounts/?status=` (`OperationsPayoutAccountPage`), default `PENDING`.
  Items carry the Partner's name and phone, the masked account, and
  `is_registered_with_provider`.
- `POST /operations/payout-accounts/{account_id}/verify/` and `.../reject/` (`{reason}`). Both
  need an Operations step-up (`401`/`403` without one). The person who registered an account
  cannot review it (`403 payout_account_self_review`); a decided account → `409
  payout_account_review_invalid`. A verified account is payable once `effective_from` passes.
- `POST /payout-webhooks/razorpayx/`: RazorpayX `payout.*` events, signed with
  `X-Razorpay-Signature`. Unsigned or forged → `400`. Responds `{accepted, applied}`.

## 1.75.0 - Closed dates for rental pickups

Additive.

- `PickupHours` adds `closed_dates`: the owner's upcoming dates with no pickups or returns, whatever
  the weekly hours say (holidays). Past dates are never listed.
- `PickupHoursUpdateRequest` (`PUT /partner/rentals/pickup-hours`) takes optional `closed_dates`
  (up to 366). Sent, it replaces the list; past dates in it are dropped. Left out, the existing
  closed dates are kept.
- A booking whose pickup or return day is a closed date is refused with `pickup_date_closed` /
  `return_date_closed`, alongside the existing closed-weekday codes. An item can still be out with
  the customer across a closed date.
- Removed: none. Renamed: none.

## 1.74.1 - Approving with no reason

Fix. `OperationsTransitionRequest.reason` now defaults to `""`. Leaving it out of
`POST /operations/partner-applications/{application_id}/transition/` used to fail with a `500` on
every decision that does not need a reason (Approve, Start review); it now means "no reason".
Decisions that require one still refuse a blank reason with `409 partner_transition_not_allowed`.

## 1.74.0 - Directions to the Customer's pin

Additive. Proposal 0028 (B4).

- `PartnerSiteAddress` (enquiry invitations) and `EngagementSiteAddress` add `directions_url`: a
  Google Maps route to the Customer's pinned address, under the same disclosure gate as the
  address text. Empty when the address has no pin. The pin is not exposed as separate
  coordinates.
- Removed: none. Renamed: none.

## 1.73.0 - Map pins for rental pickup and stay properties

Additive. Proposal 0028 (B1–B3).

- **Rental pickup pin.** `CreateAssetRequest` and `PatchedUpdateAssetRequest` (`POST` / `PATCH`
  of partner rental assets) take `pickup_latitude` and `pickup_longitude` (six-decimal strings,
  nullable). Send both or neither: one alone → `400` with `pin_incomplete` on `pickup_latitude`.
  Two nulls clear the pin; omitting both in a `PATCH` keeps it, including when the address text
  changes.
- `RentalAsset` (and every serializer built on it) adds read-only `pickup_latitude` /
  `pickup_longitude`. `PickupAddress` adds `latitude` / `longitude` (nullable), and its `maps_url`
  now opens the exact pin when there is one; without a pin it is the address search it was.
- **Stay property pin.** `CreatePropertyRequest` and `PatchedUpdatePropertyRequest` take
  `latitude` and `longitude` with the same both-or-neither rule. `PartnerProperty` (the
  host's own view) returns the exact pin. Guests never see it: `Property` adds read-only
  `area_latitude` / `area_longitude`, the pin rounded to two decimals (about 1 km), `null` when
  the host has not pinned the property.
- **Reverse geocoding** (`POST /geocoding/reverse/`) now answers from Google. The response shape
  is unchanged; `provider` reads `google`.
- Removed: none. Renamed: none.

## 1.72.0 - Referral rewards on their way

Additive. Customers can see what a referral will pay and when, before it lands.

- `ReferralAttribution` adds `reward_wallet_paise`, `reward_coins` (nullable) and
  `reward_is_estimate`. Paid referrals show what was paid; pending and booked ones show what is
  expected at the tier they are likely to be paid in (`reward_is_estimate: true`). `null` for not
  eligible and reversed referrals.
- `CustomerReferralSummary` adds `waiting_booking_count` (joined, no completed booking yet),
  `reward_on_the_way_count`, `on_the_way_paise`, `on_the_way_coins` (booked, reward held),
  `reward_hold_days`, and `welcome_reward` (`WelcomeReward`, nullable): the signed-in customer's
  own reward for joining with a code — `{status, wallet_paise, coins, reward_available_at}` —
  until it is paid.
- Payout amounts are unchanged; payouts and these figures now share one calculation.
- Removed: none. Renamed: none.

## 1.71.0 - Cancellation rules; pagination

**Cancellations.**

- `POST /ops/rentals/bookings/{booking_id}/cancel` now **requires** a body `{reason}` (max 480).
  A missing or blank reason → `400`.
- `RentalBooking` (and `OpsRentalBooking`, `PartnerRentalBooking`) add `cancelled_at` and
  `cancellation_reason`, stamped on every cancel. Customer and partner cancels may leave the
  reason blank.
- `POST /ops/stays/reservations/{reservation_id}/cancel` refuses a reservation that is
  `CHECKED_IN`, `CHECKED_OUT` or `NO_SHOW` (state error). Only `HELD`, `PAYMENT_PENDING` and
  `CONFIRMED` can be cancelled with a full refund; an already `CANCELLED` one is returned as is.

**Pagination — BREAKING for the lists below.** Lists that grow with use now return one page at a
time in the envelope the older lists already use: `{next, previous, results}`. Follow `next` (an
absolute URL carrying `?cursor=`) until it is `null`. Newest first; 20 per page for customers and
partners, 50 for Operations. A blank or stale `cursor` → `400 cursor_invalid`.

| Endpoint | Page component | New filters |
|---|---|---|
| `GET /customer/wallet/transactions/` | `WalletTransactionPage` | — (was limit/offset at runtime while the contract said array) |
| `GET /customer/coins/transactions/` | `CoinTransactionPage` | — |
| `GET /customer/referral/attributions/` | `ReferralAttributionPage` | — (was capped at 100) |
| `GET /me/rentals` | `RentalBookingPage` | `status` (comma list) |
| `GET /me/stay-reservations` | `StayReservationPage` | — |
| `GET /me/stay-enquiries` | `StayEnquiryPage` | — |
| `GET /me/stay-visits` | `StayVisitPage` | — |
| `GET /my/listing-applications` | `ApplicationPage` | `status`, `listing` |
| `GET /partner/rentals/bookings` | `PartnerRentalBookingPage` | `status` (comma list; unknown → 400) |
| `GET /partner/stays/reservations` | `PartnerStayReservationPage` | `status` (comma list) |
| `GET /partner/stays/enquiries` | `PartnerStayEnquiryPage` | `status` (comma list) |
| `GET /partner/stays/visits` | `PartnerStayVisitPage` | `status` (comma list); ordered by visit date |
| `GET /partner/listings/{listing_id}/applications` | `PartnerApplicationPage` | `status` |
| `GET /ops/rentals` | `RentalAssetPage` | `moderation_status` |
| `GET /ops/rentals/bookings` | `OpsRentalBookingPage` | `status` (comma list), `q` (was capped at 200) |
| `GET /ops/stays` | `PropertyPage` | `moderation_status` |
| `GET /ops/stays/reservations` | `OpsStayReservationPage` | `status`, `q` |
| `GET /ops/stays/enquiries` | `OpsStayEnquiryPage` | — |
| `GET /ops/listings` | `OpsListingPage` | `moderation_status`, `status` (comma list), `q` |
| `GET /ops/referral/attributions/` | `OpsReferralAttributionPage` | — (was capped at 200) |

`status` accepts one state or several separated by commas where noted.

**Public browse stays an array**, now bounded: `GET /rentals`, `GET /listings` and `GET /stays`
take `limit` (default 24, max 60) and `offset`. A full page means there may be more. `/stays`
used to return every row when `limit` was omitted.

Indexes on `created_at` for rental bookings, stay reservations, stay enquiries and job
applications (migrations `rental 0019`, `stay 0023`, `listings 0017`).

- Removed: none. Renamed: none.

## 1.70.0 - Operations: rental booking list, case source

Additive, Operations only.

- New `GET /ops/rentals/bookings` (`?status=` one `RentalBooking.Status`, unknown value → 400):
  newest 200 bookings as `OpsRentalBooking` — every `RentalBooking` field plus
  `customer_name`, `customer_phone`, `partner_id`, `partner_name`. `handover_pin` is always
  `null` here. Gives Operations the delivery requests, payments and cancellations it could not see.
- `OperationsCase` adds `source_kind` and `source_id` (both nullable): the row that opened an M2
  case, e.g. `engagement_stage` or `safety_incident`. The console uses them to decide the disputed
  stage or the safety report from the case. `null` for cases opened by hand or by M1.
- `OperationsPartnerDetail` adds `business_profile` (`PartnerBusinessProfile`, nullable): the
  legal name, GSTIN and verification time Operations checks before
  `POST /operations/partners/{partner_id}/tax-profile/verify/`.
- `OperationsBooking` adds `replacement_offer_id` (nullable): the committed replacement offer
  `POST /operations/bookings/{booking_id}/recover/` adopts. Set only while the Booking is
  `RECOVERY_REQUIRED` and a replacement Partner has committed.
- New `GET /operations/commercial-policies/` (`m2_operations_commercial_policy_list`): every
  `CommercialPolicy` version, newest first (at most 50). Read-only; activation is unchanged.
- New `GET /operations/engagements/{engagement_id}/project/` (`m2_operations_project_read`): the
  same `ProjectPlan` the parties read, for Operations, so it can price a transfer or end a project.
- `RequestTimeline` adds `engagement_id` (nullable): the request's engagement once booked.
- Removed: none. Renamed: none.

## 1.69.0 - Stay room looks; job skills accumulate

**Stays: looks.** A room type can now hold rooms that look different. `RoomLook` is a named photo
set inside a type; every room belongs to one. Guests see one card per look.

- `Unit` (public and partner) adds `looks[]`: `{id, name, display_name, display_order, media[],
  available_count, room_count}`. No room numbers. `media` still lists every photo of the type.
- `Room` (partner) adds `look`.
- New partner endpoints: `POST /partner/stays/units/{unit_id}/looks` (name required),
  `PATCH`/`DELETE /partner/stays/looks/{look_id}`, `POST /partner/stays/looks/{look_id}/media`.
- `POST /partner/stays/units/{unit_id}/rooms` accepts `look_id`, or `new_look {name, image_urls}`.
  `PATCH /partner/stays/rooms/{room_id}` accepts `look_id` to move a room.
- `POST /stays/enquire` and `POST /stays/visits` accept `look_id`. Enquiries and visits add
  `look`, and their `unit_name` reads "1 BHK · With balcony" when a named look was chosen.
- Errors: `look_name_required`, `look_name_taken`, `look_mismatch`, `look_has_rooms`,
  `last_look_of_type`.

**Jobs: skills accumulate.** Applying never replaces a seeker's skills; each application's
skills and job title are added. `JobSeekerProfile` adds read-only `skill_groups[]`
(`{category, role, skills[], added_at}`), for the seeker only. `POST /listings/{listing_id}/quick-apply`
accepts `skills` (the job's skills the seeker ticked). Caps rise to 60 skills and 10 roles.

- Removed: none. Renamed: none.

## 1.68.0 - Rentals: self pickup address and hours, partner-arranged delivery

A rental is now received one of two ways, chosen at booking.

**Self pickup.** `RentalAsset` carries the pickup address as text (`pickup_address_line`,
`pickup_area`, `pickup_city`, `pickup_pincode`) and a server-built `pickup_address` object whose
`maps_url` is a Google Maps search for that address. The item page (`GET /rentals/{key}`, now
`RentalAssetDetail`) and every booking carry `pickup_hours`: the owner's open weekdays and hours
(`days[]` Monday first, `is_set`, `summary`). Owners read and replace their hours with
`GET`/`PUT /partner/rentals/pickup-hours`. A booking whose pickup or return day falls on a closed
day is refused (`pickup_day_closed`, `return_day_closed`).

**Partner-arranged delivery.** `POST /rentals/book` accepts `pickup_or_delivery_mode: DELIVERY`
with `delivery_address` and `delivery_note` on items whose `delivery_available` is true. Nothing
is charged: the booking is `AWAITING_TRANSPORT_QUOTE` and carries a `transport` object. The owner
answers with `POST /partner/rentals/bookings/{id}/transport/{quote|decline|out-for-delivery}`; the
customer with `POST /me/rentals/{id}/transport/{accept|reject|switch-to-pickup}`. `accept` starts
one payment for rent, platform fee, deposit and transport (`amount_due_paise`). The booking
snapshots `transport_paise`, `transport_fee_percent` and `transport_fee_paise`;
`GET /rentals/platform-fee` adds `transport_fee_percent` (0).

- Renamed: the booking status enum `StatusD8aEnum` is now `RentalBookingStatusEnum` (it gained
  `AWAITING_TRANSPORT_QUOTE`, which changed its generated name). No app referenced it by name.
- Removed: none. `pickup_or_delivery_mode` was a free string that the server always forced to
  `PICKUP`; it is now the `RentalBookingModeEnum` choice and `DELIVERY` is honoured.

## 1.67.0 - Native apps sign in with a bearer session

The phone apps use the same Django session as the web, carried as `Authorization: Bearer`
instead of a cookie. Four endpoints publish that:

- `POST /api/v1/auth/mobile/otp/verify/` checks the same OTP as the web and returns the session
  key as `session_token`. The response sets no session or CSRF cookie.
- `POST /api/v1/mobile/devices/` registers an Expo push token for the current session. Sending
  the same token again re-binds it and clears a previous disable.
- `POST /api/v1/mobile/devices/unregister/` disables the caller's token. An unknown token answers
  204 and changes nothing.
- `GET /api/v1/mobile/app-config/` tells an installation whether its version is still allowed,
  and where to get the store update.

- Removed: none.

## 1.66.0 - A requested price reduction becomes an overall estimate discount

The Partner no longer has to rebuild an estimate to answer a Customer's price request. Two new
Partner commands sit on the open revision request:

- `.../discount/preview/` returns the server-calculated customer total, tax, Partner receipt and
  payment allocations without writing anything.
- `.../discount/apply/` applies that confirmed figure idempotently as a new immutable proposal
  revision, supersedes the old estimate and answers the request in the same transaction.

The command accepts either `PERCENT` plus `discount_bps`, or `FIXED` plus the desired
`final_total_paise`; both are capped at 15% of the current total. The estimate records
`discount_kind`, `discount_bps`, `discount_base_paise`, `discount_paise` and `discount_source`.
`total_paise` and `customer_total_paise` are the final discounted payable amount.

The discount is not a negative named charge. Item, labour, material and charge rows remain at the
rates the Partner authored; the calculator allocates one first-class concession across their tax
groups and payment parts in integer paise, then recalculates tax, platform fees, commission,
withholding and Partner net. Stage and material responses expose `discount_paise` and
`discounted_amount_paise`, and the financial preview exposes its undiscounted total and savings.

- Removed: none.

## 1.61.0 - A project estimate is revisable until the customer chooses it

A vendor could correct an A5 estimate for five minutes after sending it, and not one second
longer. That made projects the odd one out — an A3 quote has always been revisable for as long as
it is live — and it left a Partner looking at a price they could no longer fix while the Customer
was still deciding.

`POST /api/v1/proposals/` now accepts a revision for as long as the vendor's latest estimate is
`SUBMITTED` or `WITHDRAWN`. The line is the Customer's decision rather than a clock: submission
still refuses once the requirement is `SELECTED` or `ENGAGED`, taking the requirement's row lock
first, so a revision racing an acceptance cannot both win. `WITHDRAWN` is included because the
withdraw dialog has always told vendors "your enquiry stays open, so you can send a new one" — a
promise this endpoint refused to keep for projects.

An `EXPIRED` estimate is unchanged: it is superseded only after the Customer asks whether the
price still stands.

Nothing about the record changes. Supersession stays append-only, so the Customer keeps seeing
every version they were offered, and `m2.proposal.submitted` still fires per proposal id, so each
revision announces itself.

- Removed: `Proposal.revision_expires_at`. It published the end of the five-minute window and had
  no other meaning; a field that could only ever return null now would be a worse answer than no
  field. Clients that gated a "revise" control on it should read `status` instead.

## 1.60.0 - Partner earnings separate direct payments from Vsolve payouts

`PartnerPerformance` now includes `today_direct_paise`, `month_direct_paise` and
`lifetime_direct_paise`. These are mutually confirmed A3 crew-day amounts paid by the Customer
straight to the Partner. They contribute to the existing total earnings fields and trend, while
`PartnerBalance` remains the amount Vsolve collected and can actually pay out.

Completed A3/A5 engagements are counted once from their durable completion timestamp. A5 stage
earnings and retention releases still move money, but no longer inflate the number of jobs done.

- Removed: none.

## 1.59.0 - Two questions after a job, and both read per service

A customer is now asked two separate things when work finishes, and they are kept apart on purpose.
A five-star crew booked through a confusing checkout is `partner 5 / platform 2`, and one blended
score hides exactly the finding worth having.

**"How was your partner"** is unchanged: `ServiceRating`, one per participant per job.

**"How was Vsolve"** is new. `POST /api/v1/engagements/{id}/platform-feedback/` and the matching
`/bookings/{id}/` route record a score, a set of chips and an optional note. `GET` on either
returns `can_submit`, the caller's own submission, and **`available_tags`** — the chip vocabulary,
server-authored, so no client hardcodes it and two apps cannot drift into two sets of counts that
look like one.

- Everything is individually optional; only the wholly empty submission is refused
  (`feedback_empty`). Someone who taps one chip and closes has told us the useful thing, and
  demanding a star first would lose it.
- `ALL_GOOD` is exclusive. Sending it with a complaint is refused (`feedback_tags_invalid`) rather
  than silently resolved — either half might be the one they meant.
- Only the customer is asked. The same question put to a Partner would collect a different thing
  under the same label.

**Both records carry the service they were about.** `ServiceRating` and `PlatformFeedback` each
store a `ServiceVariant` resolved **by the server**, never sent by a client — feedback whose
subject the rater picks is feedback you cannot aggregate. An engagement always resolves, from its
requirement. A catalogue booking may not: its visit can cover several cart items, and one that
covered a deep clean and a tap repair is not evidence about either service alone. Unresolvable is
recorded as null and counted separately, never assigned to whichever line came first.

**Operations reads both per service.** `GET /api/v1/operations/service-feedback/` returns one row
per service with the partner score and the platform score **side by side and never blended**, plus
a chip histogram, worst platform score first. A service nobody has rated sorts last — silence is
not a bad score. `GET /api/v1/operations/service-feedback/{variant_id}/notes/` returns the written
notes, each carrying the same customer's partner rating for that job, because `platform 2 /
partner 5` is invisible when the two are read apart.
`.../service-feedback/unattributed/notes/` serves the multi-service bucket.

**`RatingSummary.my_rating` is published again, to its author only.** 1.57.0 pinned it to null
along with `ratings`, which went a step too far: it left a rated job indistinguishable from an
unrated one on the customer's own screen, so somebody who had already rated saw no dialog, no
confirmation and no record. `ratings` stays empty — the **counterparty's** score and comment remain
private, which is what that release was actually protecting.

- Removed: none.

## 1.58.0 - A crew name that can be corrected, and a document behind the verification

Three gaps in the crew surface, all of which had a rule with no exit.

**A crew member's name is now a per-roster label.** `CrewMemberUpdateRequest` gains
**`display_name`**, which writes `PartnerCrewMembership.display_name` and never the shared
`CrewMember`. The name was previously read-only because the global row is shared by every agency
that resolved to the same number — correct as far as it went, and it left a typo permanently
unfixable: the screen's advice to archive and re-add cannot work, because `add_crew_to_roster`
resolves by `identity_hash` and `get_or_create` ignores `defaults` on a hit. Blank clears the
override and falls back to the global record. Every partner-, customer- and Operations-facing
projection of a crew name now reads the membership label first, including the shift-day crew rows
and the refusal messages that name a worker.

**A crew member's gender is editable by the only agency that has them.** `CrewMember.gender` stays
on the shared crew record — a Customer's men/women split is checked against it at accept and again
at assignment, so it cannot become per-roster without two agencies staffing one wedding from two
answers. But first-write-wins was applied unconditionally, including to a worker **nobody else
held**, where the refusal protected no one and left the record permanently wrong. It now applies
only when a second agency has the worker on an active roster; that case still answers
`m2_crew_gender_conflict`. Whether a worker is shared is deliberately **not published** — that is
the fact `crew_roster` suppresses `crew_member_id` to hide — so clients offer the field
unconditionally and surface the refusal. Clearing a recorded gender remains unavailable.

**Operations can settle a disputed gender.** New
`POST /api/v1/operations/crew-memberships/{membership_id}/gender/`
(`m2_operations_crew_gender_correct`). `CrewMember.gender` is one row per person, so the
Partner-facing rule stays first-write-wins and a contradiction is still refused with
`m2_crew_gender_conflict` — but that refusal told the Partner to *contact support*, and support had
no endpoint, so a worker recorded wrongly by whichever agency typed first lost gendered work
permanently. A reason is required and the previous value is written to the audit event. Clearing is
not offered; `UNDISCLOSED` is the value for a worker who declined to say.

**Crew identity documents exist.** Until now `documents_verified_at` recorded that a reviewer had
checked something, with nothing anywhere in the system to check.

- `POST /api/v1/partner/crew/{membership_id}/documents/` (`m2_partner_crew_document_upload`)
  issues a short-lived signed upload against declared kind, media type, size and SHA-256.
- `PUT` on the same path (`m2_partner_crew_document_submit`) confirms the upload; the stored object
  is streamed back and compared against what was declared before any reviewer sees it.
- `GET /api/v1/operations/crew-memberships/{membership_id}/documents/`
  (`m2_operations_crew_documents`) publishes each live document with a short-lived signed
  `review_url`. It is **nullable**: a storage outage degrades the screen to one missing preview
  rather than an error page hiding everyone else in the queue.
- `POST /api/v1/operations/crew-documents/{document_id}/review/`
  (`m2_operations_crew_document_review`) approves or rejects one document. Approving the last
  required kind verifies the membership through the existing `verify_crew_documents` command;
  rejecting a required kind withdraws verification, carrying the rejection's reason. A rejection
  requires a reason.
- `CrewMember` gains **`documents`**: per-kind status and, on a rejection, the reason — so a
  Partner's roster can tell "waiting on Operations" apart from "waiting on you". No reviewer
  identity and no file link is published to a Partner.

**The verification queue can show verified crew.** `m2_operations_crew_verification_queue` gains a
**`state`** parameter (`PENDING`, the default, / `VERIFIED` / `ALL`). `verify_crew_documents` has
always been able to *un*-verify, and no screen could reach a verified membership to do it.
`CrewMembershipVerificationRow` gains **`gender`**, **`documents_pending`** and
**`documents_approved`**, so a queue row distinguishes "nobody has uploaded anything" from "there
is a file to open".

- Removed: none. `display_name` stays read-only on `CrewMember` responses and still resolves to
  the same string for any roster that has not set an override.

## 1.57.0 - Booking-level ratings stay private

- Rating submission is unchanged: a Customer and Partner may each rate a completed booking or
  engagement once, and the immutable stored score continues to feed aggregate marketplace trust.
- `RatingSummary.my_rating` is now always `null` and `RatingSummary.ratings` is always empty.
  They remain temporarily as compatibility fields for generated clients, but booking screens can
  no longer display “Customer rating”, “Partner rating” or “Your rating” with an individual score
  or comment.
- Overall Partner rating and rating count are unchanged; those aggregates remain the only rating
  values intended for display.
- Removed: no contract fields in this compatibility release.

## 1.56.0 - Crew booking fee development capture

- `BookingFee` gains **`simulated_capture_available`**. It is true only when the server's
  fail-closed development simulator setting is enabled and the fee's own payment attempt uses the
  fake provider. The Customer can therefore offer the same one-click **Mark as paid** recovery as
  visit plans after either a fresh checkout or a page reload, without inferring environment or
  provider policy in the browser.
- The existing `payment_attempt_simulate_capture` operation already accepts `M2_BOOKING_FEE` and
  routes it through the real capture completion: the fee becomes active, the crew booking becomes
  confirmed and the engagement is created in the same transaction.
- Removed: none.

## 1.55.0 - Which role a worker was named into, recorded before it is enforced

- `StageCrewAssignment` gains **`role_code`**, published on every shift-day crew row, and the crew
  assign command accepts an optional **`roles`** map (membership id -> role code). Blank on every
  job that asks for no roles, which is most of them. A code the requirement does not publish is
  dropped rather than refused: it describes how a crew is arranged, not who is turning up.
- New **`role_fulfilment`** on the shift-day read and the assign response: per role, `wanted_men` /
  `wanted_women` against `named_men` / `named_women`, plus `is_met` and a server-composed `gap`
  ("1 woman short") so two clients cannot word the same shortfall differently.
- **This is a warning, not a gate.** `assign_crew` still refuses on totals -- five men and two
  women, roles collapsed -- and that is deliberately a floor rather than the promise the offer
  screen makes: a lead can satisfy it with both women on setup while the Customer asked for them on
  the serving line. `role_fulfilment` is what lets a screen say so without blocking a supervisor
  who has a good reason to swap somebody on the morning of an event, which is ordinary and which
  the attendance shortfall path already settles.
- Recorded now, enforced later if ever. The strictness is a branch in `_assert_mix_met` and can
  change any day; the column cannot be backfilled, because a shift settled without it is history
  nobody can reconstruct.

## 1.54.0 - Recording what a worker is, on a row several agencies share

- `CrewMember` (the roster read) gains **`gender`**: `MAN` / `WOMAN` / `OTHER` / `UNDISCLOSED`, or
  blank when nobody has recorded it. `CrewMemberCreateRequest` and the crew `PATCH` accept it.
- **First write wins.** `CrewMember` is one row per person across every agency that has registered
  them, so this field is shared. A blank accepts, the same value is a no-op, and a contradiction is
  refused with the new **`m2_crew_gender_conflict`** (409) rather than overwritten -- silently
  flipping it would change which jobs the *other* agency is dispatched for, without them touching
  anything. There is no way to clear a recorded value.
- `display_name` remains read-only for the same underlying reason and a different one: a name is
  something an agency typed and might want to change, so one agency editing it would rename the
  person on every other roster. Gender is a fact about the person, so it is editable-once instead
  of not editable at all.
- Blank is never male. Every row that existed before 1.53.0 starts blank, and blank, `OTHER` and
  `UNDISCLOSED` alike fill a headcount and no gendered slot.

## 1.53.0 - The crew mix a Partner can see, and the roster that has to meet it

- **`CrewMixLine`** is new, and `EnquiryDetail` and the A3 crew offer both gain `crew_mix`: a
  list of `{role_code, role_label, men, women, total}` in the catalogue's own order and words.
  Structured rather than prose, because the Partner does not read this so much as *check* it --
  the offer screen counts a roster against it before accepting, and the assignment screen ticks
  each role off as names are added. Roles nobody asked for are absent, not zeroed.
- The men/women halves are **real catalogue questions** now (`<role>_men`, `<role>_women`,
  `INTEGER`, optional) on a new `event-staff-by-the-day` configuration version. They replace the
  client-invented `<role>__men` answer keys, which were not in any schema, were invisible to
  `brief`, and would have been refused by `validate_scope` the first time an event-staff
  requirement reached `submit_requirement`.
- **`staff_preference` (`any` / `female` / `male`) is removed.** It asked once for the whole crew
  what the roles now ask per role, and a Customer could answer it in contradiction of the counts
  with nobody downstream able to see the disagreement. Requirements pin a `configuration`, so
  in-flight ones keep reading the version they were captured under.
- The gendered codes are excluded from `brief`'s prose lines, the way `worker_count` and
  `duration_days` already are: twelve lines reading "Waiters and serving staff - men: 3" is a
  spreadsheet, not a brief.
- New refusal **`m2_crew_mix_unmet`** (409) on `POST /partner/crew-offers/{id}/accept/` and on
  `assign_crew`. Distinct from `m2_roster_insufficient` because the remedies differ: one lead
  needs more people, the other needs different people.
- New matching exclusion reason **`crew_mix_unmet`**. Dispatch is deliberately unknown-tolerant --
  a lead is excluded only when even counting every gender-unrecorded worker as the needed gender
  leaves them short, so a roster nobody has been asked about stays in the pool.

## 1.52.0 - Offers that interrupt, waves that refill, and the visit-day contact rung

- `EnquiryDetailSerializer` gains `customer_name` and `customer_phone`, both nullable. The name —
  first name only — discloses with the site address (a paid plan visit `SCHEDULED` or
  `IN_PROGRESS`); the phone only from two hours before the slot (the arrival-code window) until
  the visit completes, and disappears again after. Full contact both ways stays on the
  engagement's `contact_released_at`, unchanged.
- New outbox event `m2.fixed_visit_offer.received`, routed to the vendor's in-app feed (target
  `PROJECT_INVITATION`) and carried on the partner SSE stream — the one offer type that
  previously reached nobody. `m2.crew_offer.invited` joins the stream purposes too.
- New outbox event `m2.quote_wave.thin_supply`, routed to the Customer once per requirement when
  a wave top-up finds no eligible vendor while the quote count is below what was promised.
- `M2VariantConfiguration.fixed_visit_offer_timeout_seconds` (nullable): the fixed-visit offer's
  wall-clock answer window, capping the borrowed business-hours deadline. Behavioural, not
  contractual: declines now refill quote slots, and searching visit shares re-dispatch until
  `starts_at - 15min` instead of settling `NO_PROFESSIONAL_FOUND` on the first dead wave.
- Removed: none.

## 1.49.0 - The crew booking, readable from one engagement

- `EngagementSerializer` gains four nullable fields. `crew_terms` is the frozen rate-card
  snapshot behind an A3 agreement (headcount, days, per-worker day rate, the lead's daily and
  total receipt, the booking fee, shift length, overtime rate, add-ons, inclusions) — null on a
  quote-flow engagement. `site_address`, `customer_contact` and `partner_contact` are disclosed
  once `contact_released_at` is stamped, which on A3 is the moment the booking fee verifies;
  before this a confirmed lead had no endpoint that told them where to go.
- `EngagementStageSerializer.shift_summary`: the state of a crew day at a glance (crew named,
  arrival, the supervisor's count, the customer's answer, the settlement status and amount) so
  a job page can draw every day without one shift-day read per day. Null on project stages.
- New outbox events, all routed to the vendor's in-app feed: `m2.crew_offer.invited` (the
  push a lead never had), `m2.booking_fee.forfeited` (travel compensation landed),
  `m2.shift.attendance_confirmed` (the customer agreed the count — collect this much),
  `m2.shift.attendance_disputed`, and `m2.vendor.cash_demand_reported`. `m2.booking_fee.waived`
  and `m2.crew.vendor_no_show` now reach both sides. On a `LEAD_ONLY` engagement the partner
  copy for `m2.engagement.opened` and `m2.stage.disputed` no longer talks about a quote or a
  held payment.
- Notification target kind `CREW_OFFER` (id = the invitation) — opens the offer screen rather
  than the enquiry inbox.

## 1.48.0 - The vendor price book, wired; estimates carry a shopping list

- New Partner operations `GET /partner/price-book/` (`m2_partner_price_book_read`) and
  `PUT /partner/price-book/items/{work_item_id}/` (`m2_partner_price_book_item_set`): the
  ops-curated work-item catalogue for the Partner's skills and one city, each entry carrying the
  reference rate, the allowed band, the Partner's own rate and `is_default_rate` (true until they
  save one — an unsaved rate *is* the city reference, so a new Partner can quote on day one).
- New Operations operations for the catalogue (`/operations/work-items/…`), the guardrail
  policy (`/operations/quote-guardrails/…`) and the custom-item queue
  (`/operations/custom-item-reviews/…`).
- `WorkItem` publishes `group` (the composer tab), `material_recipe` (what one unit consumes)
  and `bundle_quantities` (quick-set quantities keyed by set code).
- `ProposalItemLine` gains optional `work_item_id` and `is_custom`; `category` is now optional. A
  catalogue line is band-checked at preview and submission (`rate_outside_band`); a custom line
  is accepted as-is once its title passes contact screening (`custom_title_screened`). There is
  no review queue and no share cap — an on-site estimate must be able to go out.
- `ProposalCreateRequest` accepts `material_list` (what the Customer should buy — quantities and
  a spec, never money; materials are always the Customer's to purchase) and
  `material_brand_tier` (`STANDARD` / `PREMIUM` / blank). `Proposal` and `CustomerProposal`
  publish both. `ProposalFinancialSummary` (the preview) publishes `suggested_material_list`,
  built from the tapped catalogue items' recipes and rounded up to sellable packs.
- `EnquiryDetail` gains `brief`: the Customer's answers as `{code, question, value}` lines in
  the catalogue's own words (option labels, not codes) — the projection `CrewOffer.brief` has
  carried since 1.46.0. `answers` remains for compatibility.
- New `GET /requirements/{id}/quotes/{proposal_id}/shopping-list/download/` (`m2_quote_shopping_list_pdf`):
  the estimate's shopping list as a V Solve Hub-branded PDF naming the professional; quantities
  and specs only. Same entitlement as `m2_quote_list`.
- `EnquirySummary`/`EnquiryDetail` gain `pricing_skill_code`: the trade whose price book the
  composer opens (`electrician` for a rewiring, a consultation or a day-hire alike; falls back to
  the dispatch skill). `GET /partner/price-book/` accepts `?skill=` to narrow to that trade, and
  every `PriceBookEntry` carries `trade_code` / `trade_name`. Additive.
- `Engagement` gains `service_name` and `service_slug` (read through the requirement), so the
  agreement screens title themselves "Full home rewiring" rather than "Project". Additive.
- New partner notification `m2.visit.booked` (template `m2_visit_booked_partner`) when a plan
  payment confirms a held visit. Not a contract operation; recorded because clients render it.
- Removed: `Proposal.misc_bps` / `margin_bps` columns (never published, never written).

## 1.47.0 - Estimates a Customer can act on

- `CustomerProposal` gains `scope_summary`, `questions` (the clarification thread with that
  vendor, both directions) and `revision_request` (the Customer's latest ask for a change, or
  null). `CustomerProposal.vendor` now also carries `rating_average` (nullable), `rating_count`,
  `jobs_completed`, `experience_years` and `active_since` — read at request time from completed
  engagements and Customer ratings, never stored and never an input to matching.
- `Proposal` (the vendor's own read) gains `scope_summary` and `revision_request`;
  `ProposalCreateRequest` accepts `scope_summary`.
- New `POST /requirements/{id}/quotes/{proposal_id}/revision-request/`
  (`m2_quote_revision_request`): the Customer asks for a different estimate with a reason
  (`RevisionRequestReasonCodeEnum`), named lines to leave out and a note. Carries no price. One
  open request per estimate; a second call re-reads the first. An open request keeps the A5
  five-minute revision window open until the vendor supersedes (which answers it) or declines.
- New `POST /proposals/{id}/revision-requests/{request_id}/decline/`
  (`m2_proposal_revision_decline`) for the vendor.
- New `GET /requirements/{id}/questions/` (`m2_requirement_question_list`): every question on a
  request, readable at any status so a Customer can answer a professional's pre-visit question.
- An expired A5 estimate with a revalidation request can now be superseded — previously the
  revision window refused the very revision `m2_quote_revalidate` asked for.

## 1.46.0 - Crew offers carry the Customer's brief

- `CrewOffer` and `CrewOfferAccepted` gain `brief`: the Customer's answers beyond headcount and
  days, as `{code, question, value}` lines resolved server-side from the variant's question schema
  (option labels rather than codes, `Yes`/`No` for booleans, zero counts omitted, sizing codes
  omitted). Additive; empty for a form that asks nothing beyond a size.
- No operation, path or status change. The event-staff catalogue now publishes an occasion, a
  guest band, a service style, per-role counts, a dress code, a staff-meal flag and a staff
  preference on the same `ServiceQuestion` shapes already in the schema.

## 1.44.0 - Customer-booked visits and server-priced estimates

- Added Customer signed-slot discovery, exact 1/2/3 slot selection, per-slot matching status and
  unmatched-slot replacement operations.
- Partner offers now publish the immutable visit time, duration, earning and response deadline;
  acceptance is first-wins and returns `slot_taken` after another professional commits.
- Removed initial Partner visit-slot selection and requirement media-upload operations from the
  published flow. Historical attachment records and project stage evidence remain intact.
- Added `ITEM_WISE` and `LABOUR_WISE` estimate shapes, controlled named charges, material advances,
  Partner-defined installments and the authoritative price-preview operation.
- Proposal writes no longer accept tax basis, tax amount or commission treatment. Django publishes
  the immutable policy/tax calculation, Partner quote, Customer total and Partner settlement values.
- Paid estimate calculation fails closed with `m2_financial_policy_unavailable` until an approved,
  effective Operations policy and canonical Partner tax profile exist.
- Added Operations-only policy activation and Partner tax-profile verification operations. Policy
  versions carry a Finance/legal approval reference and explicit supplier, fee, commission,
  withholding and mixed service/material/charge tax-category decisions.
- Engagement installments publish an immutable funding breakdown for Partner-service amount, tax,
  separately customer-paid platform fee/tax and final amount due.

> Entries for 1.19.0 and 1.20.0 were never written. This file therefore jumps 1.18.0 → 1.21.0.
> The gap is recorded rather than backfilled, because inventing a description of a change nobody
> documented is worse than an honest hole.

## 1.43.0 - Icon-first service discovery

Customer clients can now load the complete offerable service catalogue with one cacheable request:
`GET /api/v1/services/` (`catalog_service_index`). Each compact `ServiceIndexItem` contains only
service identity, category/subcategory identity and ordering, plus the backend-owned `icon_key`.
It deliberately contains no cover image, description, pricing, question or policy payload.

`icon_key` is also additive on the existing service-card and service-detail schemas. Its
`IconKeyEnum` is a controlled semantic vocabulary; clients map those values to their own approved
icon components and must not infer icons from service names. The database constraint and catalogue
seeds ensure published values are supported, with `service` reserved as the explicit generic icon
for a genuinely new service type.

The index includes active services that are either currently priceable A1 tasks or active A3/A5
requirement services, excludes unpublished/unofferable services, and preserves Operations-managed
category, subcategory and service ordering with deterministic tie-breakers.

**Breaking/removal notes:** none. Existing category listing, category service listing, service
detail, media and pricing fields remain available on their existing operations.

## 1.42.0 - Accepted jobs retain their service scope

The Partner booking projection now publishes `service_lines` and `requirements`, copied from the
immutable fulfilment-unit snapshots that produced the accepted offer. This keeps each booked
service, quantity, structured scope and required equipment visible before start-OTP verification
materializes operational `work_tasks`.

The projection remains unit-scoped and contains no Customer identity, contact details, exact
address, invoice, Booking Group identifier or sibling-unit data.

## 1.41.0 - Project enquiries reveal place progressively

Partner enquiry summaries now publish `approximate_area`, a locality-level label with no street,
building, coordinates, customer identity or contact details. `EnquiryDetail.site_address` is
nullable and remains null before visit commitment and while the first visit is held for Customer
payment. It is populated only when a paid A5 plan visit reaches `SCHEDULED` or `IN_PROGRESS`.

The exact destination contains address lines, landmark, locality, city, state and postal code. It
still contains no Customer name, phone number, email or coordinates. The disclosure lets the
Partner travel to a booked visit without turning an unaccepted enquiry into an off-platform lead.

## 1.40.0 - A booked job keeps its offer context

The Partner booking projection now publishes `display_title`, `approximate_area` and
`estimated_earning`. These are durable booked-scope values available while a booking is still
`CONFIRMED`, before `work_tasks` are materialized at work start and before settlement creates the
final `earning` ledger entry.

`estimated_earning` carries gross, commission, net and currency using the same frozen quote and
commission policy shown in the accepted offer. It is an estimate, not a replacement for `earning`:
completion outcomes and accepted amendments can change the final amount. The projection continues
to withhold the Customer's invoice, exact address, Booking Group id and sibling-unit data.

## 1.34.0 - Somebody is finally told

**The in-app notification feed.** M2 emitted thirty-nine outbox events and three had consumers;
the rest exhausted their nine attempts against `No handler registered.` and stopped. Every deadline
the product runs on — the booking-fee hold, the visit-plan hold, the post-visit estimate window,
the stage review that auto-approves and releases money — was written assuming the other party finds
out, and nothing told them. This release publishes the surface that does.

Additive, verified rather than asserted: paths, `operationId`s and schema component names were
each name-diffed against the committed 1.33.0 contract. **Paths 257 → 260, operations 287 → 290,
schema components 508 → 513. Removed: none.**

### 1. Read what you have been told

`GET /api/v1/notifications/` — `notification_feed_list`. Cursor-paginated (`NotificationPage`,
page size 20, newest first), scoped to the session. There is no recipient parameter: a Customer, a
labour lead and an operator all read their own feed through this one route, which is why it carries
no role prefix.

Each `Notification` publishes `id`, `purpose`, `title`, `body`, `target`, `created_at`, `read_at`.

**`title` and `body` are rendered per request, not stored.** `NotificationIntent.context` holds the
values a template needs and never the rendered message, so the feed always shows today's copy and
the row never holds a sentence containing somebody's address. A client must not cache them as
immutable.

**`target` is nullable and is not a URL.** It is `{kind, id}` — `ENGAGEMENT` or `REQUIREMENT` —
because the customer and partner apps route the same engagement to different paths, and publishing
a link here would make Django the owner of two route tables it cannot see. `null` is a real answer:
a notice about something with no page left to open should lead nowhere rather than to a 404.

### 2. The badge

`GET /api/v1/notifications/unread-count/` — `notification_unread_count`, returning
`UnreadNotificationCount` (`{"unread": <int>}`).

Its own endpoint rather than a field on the feed page, and the split is load-bearing: this is
polled on every authenticated screen in both apps while the feed itself is read only when somebody
opens the panel. Putting the count on the page would turn a cheap poll into a page fetch every few
seconds.

### 3. Mark read

`POST /api/v1/notifications/read/` — `notification_mark_read`, taking
`MarkNotificationReadRequestRequest` and returning the same `UnreadNotificationCount` so a client
never needs a second round trip to move its badge.

Exactly one of `notification_id` or `all` is required; sending both or neither is a
`validation_error`. Marking read is idempotent and keeps the **first** `read_at` — "when did they
first see this" is the question an escalation asks before it climbs, and a re-tap that moved the
timestamp would make a notice look freshly seen every time the panel reopened.

Reads are exempt from throttling through `ThrottledWriteMixin`; the write carries the new
`m2_notification_read` scope at 300/hour.

**The refusal it produces**

**`notification_not_found`** — HTTP 404, **not retryable**. Returned when the notice is not this
person's. 404 rather than 403 for the reason the requirement selectors already give: existence is
itself private, and a 403 confirms a record is there to be found. New, and not in the frozen error
table, so until `packages/api-client/src/errors.ts` carries it a client falls through to the
generic refusal path.

### 4. What is not here

`NotificationIntent.Channel` gained `IN_APP`, but the enum is not published — no operation exposes
a channel — so this is a model change with no wire surface.

Thirteen outbox events now reach the feed. **Twenty-three do not**, and two moments emit no event
at all and therefore cannot: the A5 visit-slot confirmation that starts the plan-payment hold, and
the A3 day start. Both need a new emit and are recorded as open work in
`docs/superpowers/plans/2026-08-15-in-app-notifications.md` rather than left to be discovered.

## 1.33.0 - One enum value, and a wave that is otherwise not contractual

**Wave C7 — security, observability and release readiness.** Most of this wave never reaches the
wire: it is guards, rate limits, metrics, retention, a watchdog and runbooks. What does reach it is
one new read, one enum value, one new request body and one field — and three of those four exist
because a screen somebody had already built could not tell the truth without them.

Additive, verified rather than asserted: every path, `operationId` and schema component was
name-diffed against the committed 1.32.0 contract before publishing. **Paths 256 → 257, operations
286 → 287, components 511 → 514. Removed: none.**

### 1. The A3 decline alarm can finally be looked at

`GET /api/v1/operations/rate-cards/decline-alarm/` — `m2_operations_decline_alarm_read`.

The decline data has been recorded since C4, the threshold has been an owner-blocked configuration
column since C2R, and `sweep_rate_card_decline_alarm` has been paging Operations by email since
then. **Nothing published a reading.** `M2-FE-713` is specified as an alarm rather than a report —
a sustained crew-offer decline rate is a supply failure somebody has to act on *today* — and the
Operations panel built against the gap correctly refused to show a green state, hard-typing `armed`
as `false` so no later edit could quietly add a pass. That was right for a missing endpoint and a
bad permanent outcome.

**Build the panel around `armed`.** It is published, not inferred, because three states need three
different sentences and only two of them are about the numbers:

* `armed: true, breached: false` — a threshold is set and the rate is under it. The only green.
* `armed: false` — owner decision 13 is open for that card's skill, so **no alarm can ever fire**.
  The rate is still measured and published (measurement never waits on the owner; only the
  judgement does), and rendering it green would be a lie.
* `armed: true` with `offers` below `minimum_offers` — a threshold exists and too few offers have
  gone out for the rate to mean anything yet.

`threshold_basis_points` and `minimum_offers` are **nullable**, because an unarmed card has neither
and a `0` in their place would read as "alarm on everything". Unarmed cards are returned rather
than filtered out: the most useful thing this endpoint can say on the day supply fails is *nothing
here is watching*, and a list that omitted them would say the opposite by being short.
`window_hours` is published so a client cannot pair a 24-hour rate with a threshold that pages on a
different window. An empty `readings` means no card is published at all — a different and worse
state than every card being quiet.

### 2. `PartnerSkillOption` gains `id`

`m2_rate_card_publish` takes `skill_id` as a uuid and `GET /api/v1/partner/skills/` was the only
endpoint listing skills — publishing `code`, `name` and `description` and withholding the id. So
the form that decides **what every A3 customer in a city is charged** required an operator to type
a uuid they had no way to look up. Paste the wrong one and the price is published against the wrong
trade, and it is priced into every booking until somebody notices.

Read-only and additive; the applicant-onboarding chooser that already reads this list is unaffected.

### 3. `m2_operations_assisted_proposal` takes `AssistedProposalRequest`, and consent now bites

`capture_assisted_proposal` has always refused without `consent_recorded` — its own docstring, this
endpoint's published description and `M2-AC-802` all say so — but **the view passed `true`
unconditionally**, so the refusal could not fire and every assisted quote wrote an audit row
asserting a consent nobody had recorded. That is worse than having no consent field: it puts a
false statement into the record of a real vendor's price.

The request body is now `AssistedProposalRequest` — `ProposalCreateRequest` plus
`consent_recorded`. `ProposalCreateRequest` itself is **untouched**, because a vendor submitting
their own quote is not consenting on anybody's behalf.

**`consent_recorded` is optional on the wire and defaults to `false`.** A required field would be a
breaking change; an optional one that defaults to the refusing value is additive on the wire and
fails closed in behaviour. A client that has not been updated now gets a clear `409
m2_requirement_transition_not_allowed` instead of silently continuing to write the false row. **The
assisted-proposal form needs a consent checkbox**, exactly as the assisted-clarification form
already has one.

### 4. `KillSwitchScopeEnum` gains `M2_PURCHASES`

`M2-BE-810` requires that a feature flag gate **new purchases only**, and this is the flag. Engaged through the existing published pair —
`POST /api/v1/operations/kill-switches/` and `.../release/` — with the actor and reason those
already require, and read by `apps.requirements.purchase_gates`.

An admin screen that renders the scope list from the enum gets a new row and needs no other change.
A screen that renders scopes from a hand-written list will be missing one.

### What it stops, and what it deliberately does not

Gated: the A3 instant booking (`m2_rate_card_book`), the A3 unlock checkout
(`m2_requirement_unlock_create`) and the A5 visit-plan choice (`m2_requirement_visit_plan_create`).
All three run **before any vendor has been asked for anything**.

Not gated, and this is the point of the task rather than an omission: the booking-fee checkout and
the visit-plan checkout (a vendor is already holding a slot or a Saturday, and the payment is what
resolves that hold either way), every provider callback, stage and amendment funding, and every
refund, forfeit, payout and cancellation. **A flag that strands a funded stage is worse than no
flag**, and a pause must never make money harder to give back than it was to take.

### The refusal it produces

**`m2_purchases_paused`** — HTTP 409, **retryable**. New, and not in the frozen 29 codes, so until
`packages/api-client/src/errors.ts` carries it a client falls through to the generic refusal path.
Logged in `frontend-execution-plan.md` §7.

Deliberately its own code rather than reusing `m2_policy_unavailable`: that one means "nobody has
decided this yet, and only an owner decision fixes it", and this one means "we decided, and we have
stopped selling for a moment". Time helps with the second and not the first, which is why only this
one is retryable.

### Not published, and named so it is not looked for

The **erasure workflow** (`M2-BE-805`) ships as a management command,
`manage.py redact_m2_requirement`, not as an endpoint. It is rare, irreversible and needs a named
human on the audit row, and no screen consumes it yet. An Operations API surface for it is an M3
item and is recorded in §7 rather than half-built here.

## 1.32.0 - What happens when it goes wrong, and the workspace that fixes it

**Wave C6.** Twenty-three new paths: seven a Customer or a Partner calls, sixteen only Operations
can. This is the release the **admin app's M2 screens are built against**, so the sections below
are ordered as screens rather than as endpoints, and every refusal a screen has to render is named
where it happens.

Additive, verified rather than asserted: every path, `operationId` and schema component was diffed
against the committed 1.31.0 contract before publishing. **Removed: none** — 233 → 256 paths,
262 → 286 operations, 470 → 506 components. Four existing components gained values or fields and
none changed meaning; they are the four traps below.

### Why

C0–C5 built the money. This is its other half. A booking fee could be charged, earned, forfeited
and refunded, and a visit share could be earned or refunded — but nothing could be **disputed**,
nobody could **appeal**, no case held a payout, and the only way to recover a stuck request was to
edit the database. `04-acceptance-and-cutover.md` fails a scenario outright for that last one.

### The four traps

**1. `OperationsCaseKindEnum` gains four values, and `OperationsCase` gains two subjects.**
`CANCELLATION_CONFLICT`, `ATTENDANCE`, `STAGE`, `OFF_PLATFORM` and `CHARGEBACK` are M2 case kinds,
and a case may now be about a `requirement_id` or an `engagement_id` instead of a
`booking_id`/`order_id`/`partner_id`. A `switch` over case kind that was exhaustive at 1.31.0 is
not exhaustive now, and **a subject switch that assumed three keys will show a case about nothing**
— all five subject fields are nullable and exactly one is set. `allowed_resolutions` is still
published per case, so the resolve dialog needs no new copy of the rule.

**2. `OperationsCaseEventKindEnum` gains six values.** `EVIDENCE`, `DEADLINE_SET`,
`APPEAL_REQUESTED`, `APPEAL_DECIDED`, `OVERRIDE` and `PAYOUT_HOLD_CHANGED`. An event trail that
renders unknown kinds as blank rows will render six kinds of blank row.

**3. `BookingFeeStatusEnum` gains `WAIVED`, and it is not a charge.** A `WAIVED` fee carries the
published amount but **collected nothing**: it is the free re-dispatch after a vendor no-show.
Rendering `amount_paise` next to it as money the Customer paid is wrong in the one place it matters
most. Show it as "replacement crew, no charge".

**4. `within_budget` is nullable and `null` is not `false`.** On `m2_operations_touch_metric`, a
null budget means the owner has not set one. `false` reads as a breach and `true` as a pass;
neither is known. Render "no budget set".

### The screens

**Request timeline** — `GET /operations/requests/{requirement_id}/timeline/`. One chronological
history: transitions, snapshots, invitations and cascade offers **with the vendor named**,
questions, proposals, site visits, booking fee, unlock, visit plan and its shares, engagement and
stages, cases, cancellations and Operations touches. Events are `{at, type, detail}` with `detail`
a free-form object per type — deliberately, because a booking fee and a question have nothing in
common but a timestamp. This is the read a support agent makes a money decision from, so it is
assembled from the aggregates and not from a projection table.

**Recovery actions** — `rematch/`, `deadline/`, `reclassification/`, `refund-review/`, all under
`/operations/requests/{requirement_id}/`. Each takes a **required `reason`** and returns the
refreshed timeline, so the screen never has to re-fetch to show what it just did. Two behaviours
worth building against: `rematch` advances the **cascade** on a rate-card A3 booking and runs an
**invitation wave** on everything else, from one button; and `deadline` moves `service_by`
**forward only** — a negative extension is refused, not clamped.

`refund-review/` **records a decision and moves no money**, on purpose. Refunds execute through the
product that owns them. An Operations screen that offered an amount field would be offering a
second refund path with none of the first's reconciliation.

**Queues** — `GET /operations/queues/`. Eight queues with `code`, `queue_label`, `depth`,
`oldest_at` and `recovery_action`. `recovery_action` is published rather than inferred from the
code, exactly as `recovery_action` is on M1 Booking Groups, so the console renders a real button;
an empty string means only a person can decide. Note **`queue_label`, not `label`** — third wave
running that `label` collides with DRF's own `Serializer.label`, so every human-readable name on an
M2 shape is `<thing>_label`.

**Crew verification** — `GET /operations/crew-memberships/` and
`POST /operations/crew-memberships/{membership_id}/verification/`. **This is the writer
`PartnerCrewMembership.documents_verified_at` never had.** Four readers, no writer: every vendor's
verified roster was zero in every environment, so the A3 cascade excluded every lead and
`accept_crew_offer` answered `m2_roster_insufficient`. Verifying needs no reason; **un-verifying
does**, and the command refuses without one — build the negative path with a required field.

**Cases** — the existing `/operations/cases/` surface, plus three commands:
`response-deadline/`, `appeal-decision/` and `override/`. All three take `expected_version` like
every other case command. Two behaviours to build for: an **overturned** appeal reopens the case
to `IN_PROGRESS` and clears the resolution rather than re-deciding it, so the screen must return to
the working state; and an **override** is still checked against `allowed_resolutions` — it reaches
a different documented outcome, never an undocumented one.

**Chargebacks and reconciliation** — `POST /operations/payments/{payment_attempt_id}/chargeback/`
and `GET /operations/reconciliation/`. Recording a chargeback opens a `CHARGEBACK` case, which
**holds payout**. The fee row itself does not move: a chargeback is a claim in progress, and
marking an earned fee refunded would tell both parties a decision had been taken that has not.

**Assisted capture** — `POST /operations/enquiries/{invitation_id}/assisted-clarification/` and
`POST /operations/assisted-proposals/`. Both refuse without `consent_recorded`. The assisted
proposal reuses `ProposalCreateSerializer` unchanged and writes `vendor_confirmed_at: null`, so
**the Customer cannot see it until the vendor confirms it themselves**. Build the "captured,
awaiting vendor confirmation" state; there is no way to skip it.

### The party surface

Seven paths the Customer and the Partner apps call. `GET`/`POST
/requirements/{requirement_id}/cancellation/` evaluates a cancellation **before executing it** and
returns either `EXECUTED` or `AWAITING_CONFIRMATION` with a deadline; `POST
/cancellations/{id}/decision/` is the counterparty's confirm-or-dispute. Disputing settles nothing
and opens a case that freezes the vendor's unpaid earnings.

`remedy` on `RequirementCancellation` is a free-form object keyed by product (`booking_fee`,
`unlock`, `visit_plan`, `project`, `service_payment`), each with its own `remedy_code` and paise.
It is not one number because a cancelled A5 request genuinely has three outcomes at once. The A3
`service_payment` entry always reads `no_platform_money` with a sentence saying wages are paid
directly to the lead — required copy, not a placeholder.

`POST /engagements/{engagement_id}/warranty-claim/` closes a hole `M2-BE-546` left: retention was
held back against a warranty promise with **no published way to call on it**, because the
stage-dispute command accepts only a stage in `AWAITING_REVIEW` and by warranty time every stage is
settled. Raising a claim opens a `QUALITY` case and stops the warranty sweep releasing the
retention while it is open.

`POST /cases/{case_id}/evidence/` has **no file field and will not get one**. Evidence points at a
`requirement_attachment_id` or a `stage_evidence_id` that already came through one of the two
verified upload rails, so there is one scan pipeline. A file the party has not uploaded yet is
uploaded there first.

### New paths

| Path | operationId |
|---|---|
| `GET`/`POST /requirements/{requirement_id}/cancellation/` | `m2_cancellation_read`, `m2_cancellation_request` |
| `POST /cancellations/{cancellation_id}/decision/` | `m2_cancellation_decide` |
| `GET /engagements/{engagement_id}/cases/` | `m2_engagement_cases` |
| `POST /engagements/{engagement_id}/warranty-claim/` | `m2_warranty_claim_raise` |
| `POST /cases/{case_id}/evidence/` | `m2_case_evidence_submit` |
| `POST /cases/{case_id}/appeal/` | `m2_case_appeal_request` |
| `GET /operations/requests/{requirement_id}/timeline/` | `m2_operations_request_timeline` |
| `POST /operations/requests/{requirement_id}/rematch/` | `m2_operations_rematch` |
| `POST /operations/requests/{requirement_id}/deadline/` | `m2_operations_extend_deadline` |
| `POST /operations/requests/{requirement_id}/reclassification/` | `m2_operations_reclassify` |
| `POST /operations/requests/{requirement_id}/refund-review/` | `m2_operations_refund_review` |
| `GET /operations/requests/{requirement_id}/touch-metric/` | `m2_operations_touch_metric` |
| `POST /operations/enquiries/{invitation_id}/assisted-clarification/` | `m2_operations_assisted_clarification` |
| `POST /operations/assisted-proposals/` | `m2_operations_assisted_proposal` |
| `GET /operations/crew-memberships/` | `m2_operations_crew_verification_queue` |
| `POST /operations/crew-memberships/{membership_id}/verification/` | `m2_operations_crew_verify` |
| `GET /operations/queues/` | `m2_operations_queues` |
| `GET /operations/metrics/touches/` | `m2_operations_touch_rollup` |
| `POST /operations/payments/{payment_attempt_id}/chargeback/` | `m2_operations_record_chargeback` |
| `GET /operations/reconciliation/` | `m2_operations_reconciliation_summary` |
| `POST /operations/cases/{case_id}/response-deadline/` | `operations_case_set_response_deadline` |
| `POST /operations/cases/{case_id}/appeal-decision/` | `operations_case_decide_appeal` |
| `POST /operations/cases/{case_id}/override/` | `operations_case_override_outcome` |

### Refusals worth building for

| Code | Where | What the screen should say |
|---|---|---|
| `m2_policy_unavailable` | cancellation of a paid A3 booking; appeal of a resolved case | The owner has not set the free-cancel window T, or the appeal window. Support can help. **Not** a retry. |
| `m2_requirement_transition_not_allowed` | cancellation, warranty claim, crew un-verification, deadline | The state does not allow it, or a required reason is missing. The message names which. |
| `m2_booking_fee_not_chargeable` | booking-fee checkout on a re-dispatched booking | "Your replacement crew is free — there is nothing more to pay." |
| `404` | any case or cancellation the caller is not a party to | Existence itself is private. Never a `403`. |

### What is deliberately absent

No route lets Operations accept an offer for a vendor, publish a vendor's price without them, or
move an arbitrary amount of money. `07-state-machines-and-permissions.md` §7's "may never" column
is enforced by there being no endpoint, not by a check.

## 1.31.0 - The project: what was agreed, what changed, and who finishes it

**Wave C5 ([ADR-0008](../../docs/adr/0008-m2-visit-first-estimation-for-a5.md), with the two
amendments in its status block).** Eight new paths on the A5 half of the engagement spine — the
mirror of 1.30.0's shift-day block, for the other archetype. Additive: no path, operation or
schema component published before is removed, renamed or reshaped, verified by diffing every
component name, path and `operationId` against the committed contract before publishing. Exactly
**two** existing components changed at all: `EngagementStageStatusEnum` gained a value, which is
the trap below, and `DaySettlement.shortfall_choice` widened to admit the value it has always
actually carried, which is under "three shift-day defects" at the end.

### Why

1.25.0 built one stage spine for both archetypes and 1.30.0 spent it on A3's shift-days. This is
the A5 half: a stage is a **milestone** rather than a day, so it has a deliverable, a date that can
legitimately move, and a vendor who might walk away from it halfway through.

Three things a project has that a shift-day does not, and each is a new record because the spine
genuinely has no room for it:

- a **schedule can move with no money moving**. The M1 amendment engine cannot express that —
  `requirements_engagement_amendment_moves_money` refuses a zero delta at the database, on purpose
  — so a Customer-caused delay is its own record with **no amount field anywhere on it**;
- a **vendor can change**, which is the one term an engagement freezes that no amendment was
  designed to move;
- a **deliverable can be a file**, because Event and Media work is finished by handing something
  over rather than by standing somewhere.

### The trap

**`EngagementStageStatusEnum` gains `CANCELLED`.** A cancelled milestone is one a recovery took out of the live agreement — a
vendor transfer or an early termination — and it **keeps its `amount_paise` and its whole funding
history**, because the agreement was that big and the money was collected. Two consequences for a
client:

- a `switch` over stage status that was exhaustive at 1.30.0 is not exhaustive now, on **both**
  archetypes: the enum is shared, even though only A5 can currently produce the value;
- a cancelled milestone carrying `cancellation_reason_code: material_advance_left_with_vendor` is
  **not going to be refunded**, ever, by any command. Render it as an open question for support.
  Showing it as a pending refund promises something nothing in this system will do.

### The second trap, which is a field name

**`milestone_label`, not `label`.** `label` is DRF's own `Serializer` attribute and a field of that
name shadows it — mypy refuses the assignment and DRF resolves it at random. Wave C4 hit exactly
this with `ShiftDay.day_label` and it is recorded again because `label` is the obvious guess. Its
frozen twin is `original_milestone_label`, so the pairing stays mechanical: every "as agreed"
reading is `original_` plus the current field's own name.

### New paths

| Path | operationId |
|---|---|
| `GET /engagements/{engagement_id}/project/` | `m2_project_read` |
| `POST /engagement-stages/{stage_id}/delay-claim/` | `m2_project_delay_claim_raise` |
| `POST /project-delay-claims/{delay_claim_id}/decision/` | `m2_project_delay_claim_decide` |
| `POST /engagements/{engagement_id}/handover/` | `m2_project_handover_submit` |
| `POST /engagements/{engagement_id}/handover/acceptance/` | `m2_project_handover_accept` |
| `POST /engagements/{engagement_id}/transfer/` | `m2_project_transfer_propose` |
| `POST /project-transfers/{project_transfer_id}/decision/` | `m2_project_transfer_decide` |
| `POST /engagements/{engagement_id}/termination/` | `m2_project_terminate` |

### One read, not five

`m2_project_read` returns the milestone list, the money, the warranty retention, the handover and
whatever recovery is in flight, together — the same reasoning `m2_shift_day_read` gives on the
other archetype. They are one screen at five moments of one project, and a client assembling them
from five endpoints renders four of them against a state the fifth has already left.

It refuses with `m2_stage_transition_not_allowed` on an A3 engagement, exactly as the shift-day
read refuses on an A5 one. The archetype is the guard, server-side, in both directions.

**Every milestone carries two readings** (`M2-BE-549`). The `original_*` fields are what was agreed
when the estimate was selected; the plain fields are what stands now; `schedule_shift_days` is the
difference in days, computed server-side because a date difference computed in a browser is a date
difference in whatever timezone that browser is in. A project screen that can only say what is due
now is useless in the argument it exists for.

`ProjectMilestone.status`, `.kind` and `.funding_state` are `ChoiceField`s over the components
published since 1.24.0, not bare strings — the same gap 1.30.0 closed on `CrewOffer.status`. They
reuse `EngagementStageStatusEnum`, `EngagementStageKindEnum` and `EngagementStageFundingStateEnum`
rather than splitting new ones.

### The delay claim carries no money, and cannot

`DelayClaimCreateRequest` has a `reason_code`, a `description`, `extension_days` and evidence ids.
There is no amount on it, and none on `ProjectDelayClaim` either. A delay that costs money is extra
work, and extra work is a scope amendment at `POST /engagements/{id}/amendments/` which the
Customer accepts and pays for. One record that could do both would let "the site was locked on
Tuesday" arrive as a bill.

Evidence is the stage's **own** `StageEvidence` rows, uploaded through the rail that already exists
(`POST /engagement-stages/{id}/evidence/uploads/`, then the finalize call). That endpoint now
accepts uploads on a `PENDING` stage as well — a customer-caused delay is a claim about work that
never started, and refusing evidence until it starts would make the one claim that most needs a
photograph the one claim that cannot carry one.

Accepting shifts **this milestone and every one after it**, because a project is a sequence. A
milestone with no date is left without one rather than given one. **Silence expires the claim
rather than granting it** — `sweep_delay_claims`, every 15 minutes.

### The transfer settles its delta structurally, and has no checkout

`m2_project_transfer_propose` is Operations; `m2_project_transfer_decide` is the **Customer**, and
that split is the point — their remaining cost changes, and
[07 §7](../../Django_Next.js_Plan/M2/07-state-machines-and-permissions.md) does not let Operations
change somebody's agreement for them.

The replacement prices **every unfinished milestone individually**. A vendor who names one number
for "the rest of it" has not said which of the agreed milestones they are doing. Read the list to
price from `m2_project_read`: every milestone whose status is `PENDING`, `IN_PROGRESS`,
`AWAITING_REVIEW` or `CORRECTION_REQUESTED`, **excluding** a `MATERIAL_ADVANCE` that has been
funded.

On acceptance, in one transaction: every transferable milestone refunds what the Customer funded
and the abandoning vendor never earned, drops back to `REQUIRED`, and is repriced to the
replacement's number; `amendment_delta_paise` moves by exactly the difference so
`staged_total = total + amendment_delta` still holds by constraint. **So there is no transfer
checkout and no new payment purpose.** The money asked for afterwards is the ordinary stage funding
that was always going to be asked for, at a price the Customer accepted before any of it moved.
That is what stops anybody paying twice.

Two things a client must handle:

- **the engagement returns to `PENDING_START` and `work_may_start_at` is cleared.** The replacement
  has nothing funded and no clearance. Fund the first milestone at
  `POST /engagement-stages/{id}/funding/` exactly as at the start of the project;
- **a disputed milestone blocks the whole transfer** with `m2_stage_disputed`, at proposal **and**
  again at acceptance. Decide it at `POST /engagement-stages/{id}/dispute/decision/` first.
  Transferring around a dispute would close the objection by moving it out of the agreement.

### Warranty retention, and why `COMPLETED` is not always what you get back

`m2_engagement_completion_accept` is unchanged in shape and has three new refusals — an open stage,
a disputed stage, and a **submitted handover the Customer has not accepted**. That last refusal is
the entire mechanism keeping Event and Media delivery on the platform: a vendor who hands over
privately has an engagement that will not close and a retention that will not release.

**Read `status` from the response rather than assuming the transition you asked for.** An A5
engagement that withheld retention moves straight to `WARRANTY`, not `COMPLETED`, and
`warranty_ends_at` on the project read says when the hold-back releases and the engagement becomes
`CLOSED`. An engagement with no warranty is terminal at `COMPLETED` and never reaches `CLOSED` —
that status means "the warranty period is over", and a status meaning two different things
depending on the variant would be worse than one fewer status.

Retention is **payout-side money**. The Customer still funds every milestone at face value; what it
changes is how much of an approved milestone the vendor may draw before the warranty is over. It
is allocated against the cumulative approved total, the way commission has been since 1.25.0,
because "hold it back from the final milestone" stops being computable the moment an amendment
appends one.

### Two owner-blocked values, both failing closed

`warranty_retention_basis_points` and `warranty_window_days`, per variant. Unset, **an A5 estimate
that carries `warranty_terms` is refused at submission** with `m2_policy_unavailable` — this is a
new refusal on the existing `m2_proposal_create`, and it is `M2-BE-546`'s rule stated where it can
still be acted on: a variant either funds retention or does not advertise warranty. An estimate
with no warranty terms is unaffected and always has been; this refuses a claim, not a quote.

`manage.py seed_m2_demo` writes both (5% held for 90 days, invented, marked as dev-only), so the
walkthrough runs.

### Also in this release

`m2_project_terminate` ends a project with milestones outstanding and no replacement. It carries
**no remedy** — no penalty, no forfeit, no compensation — because who owes whom what when a project
ends early is the cancellation policy engine in Wave C6. What it does is return money nobody
earned, which is the absence of a remedy rather than one. A funded material advance is not returned
and not clawed back: the vendor spent it on goods.

### Three shift-day defects closed with it, reported by the frontend columns against 1.30.0

All three are on A3's surface rather than this wave's, and all three are one file deep. Leaving
them would have made the workarounds permanent.

**`DaySettlement.upi_payment_link` had no writer on the read path — and this is the fourth
reader-with-no-writer in four waves.** `DaySettlement` has no such column; the value is computed by
`workforce.upi_payment_link`, and the only thing that ever populated it was a manual injection into
the settlement *command's* response body. So the deep link was **absent before the tap and gone
after a reload**, never appearing on `m2_shift_day_read` — the screen a Customer actually opens in
the evening — even though that response declared the field. DRF made it invisible rather than loud,
answering `null` for the missing attribute instead of raising, so nothing failed and the one
convenience `M2-BE-536` exists to offer simply was not there. It is now a `SerializerMethodField`
on the serializer itself, so both surfaces get it and there is no second place to forget.
**The wire shape is unchanged** — `string`, `nullable`, `readOnly`, exactly as at 1.30.0. The shape
was always right; only the value was missing. No client change is needed, and a client that
special-cased the absence can stop.

**`DaySettlement.shortfall_choice` excluded its own resting value.** The column is `blank=True` and
rests at `""` — no shortfall, nothing chosen — but the response rendered it from
`ShortfallChoice.choices`, which does not contain the empty string. Every settlement that never had
a shortfall therefore carried a value the schema called impossible. It is now
`oneOf: [ShortfallChoiceEnum, BlankEnum]`, which is a **widening of an existing property** and the
third thing on this page a client should look at: a field typed as the bare enum now types as a
union, and `BlankEnum` is already in the schema so no component is added. The **request** shape has
had `allow_blank=True` since 1.30.0; only the response was wrong.

**`MAXIMUM_DISPUTED_WORKERS` was enforced and published nowhere.** `worker_details` on
`ShiftAttendanceResponseRequest` is capped at 40 server-side and the bound existed only as a `400`
a client discovered by hitting it. It is now published — as a `description` rather than `maxItems`,
because `max_length` on a DRF `ListSerializer` is enforced at runtime and drf-spectacular emits no
`maxItems` for it. The number is imported from the domain rather than retyped, so the published
bound and the enforced one cannot drift.

## 1.30.0 - The shift-day: who came, what it is worth, and who says it was paid

**Wave C4 ([ADR-0009](../../docs/adr/0009-m2-rate-card-instant-dispatch-for-a3.md)).** Ten new
paths on the far side of 1.29.0's booking fee. Entirely additive — nothing published before is
removed, renamed or reshaped, verified by diffing every component name and path against the
committed contract before publishing.

### Why

1.29.0 got a crew confirmed at a published price. This is the week that follows: the days
themselves, the named people on each one, the supervisor's count at seven in the evening, the
Customer's one tap on it, and the amount the two of them settle between themselves.

### New paths

| Path | operationId |
|---|---|
| `GET /engagement-stages/{stage_id}/shift/` | `m2_shift_day_read` |
| `POST /engagement-stages/{stage_id}/crew/` | `m2_shift_crew_assign` |
| `POST /engagement-stages/{stage_id}/arrival/` | `m2_shift_arrival_confirm` |
| `POST /engagement-stages/{stage_id}/attendance/` | `m2_shift_attendance_confirm` |
| `POST /engagement-stages/{stage_id}/attendance/response/` | `m2_shift_attendance_respond` |
| `POST /engagement-stages/{stage_id}/settlement/` | `m2_shift_day_settled_confirm` |
| `POST /engagement-stages/{stage_id}/extras/` | `m2_shift_extra_propose` |
| `GET`/`POST /engagements/{id}/safety-incidents/` | `m2_safety_incident_list` / `m2_safety_incident_report` |
| `POST /engagements/{id}/cash-demand/` | `m2_cash_demand_report` |
| `POST /operations/safety-incidents/{id}/decision/` | `m2_safety_incident_decide` |

New components: `ShiftDay`, `StageCrewMember`, `StageCrewList`, `CrewAssignRequest`,
`ShiftAttendance`, `ShiftAttendanceRecordRequest`, `ShiftAttendanceResponseRequest`,
`DisputedWorkerRequest`, `DaySettlement`, `ShiftExtraRequest`, `SafetyIncident`,
`SafetyIncidentList`, `SafetyIncidentReportRequest`, `SafetyIncidentDecisionRequest`,
`CashDemandReport`, `CashDemandRequest`, plus eight named enums.

`PartnerBusinessProfile` gains **`upi_vpa`**, readable and writable on the existing
`m2_partner_business_profile_read` / `_replace` pair. It is the lead's own UPI ID and it is
deliberately not on the payout account: that table is where Vsolve pays somebody, this is where
somebody else pays them, and a collection handle in the payout table is the first step to a
settlement job finding it.

### Everything hangs off a **stage**, not the engagement

An A3 stage **is a shift-day**. Assignment is per stage because a four-day job legitimately has a
different gang on day three, and a per-engagement roster would either forbid that or record a lie
about who was there. `ShiftDay.scheduled_on` is the day, and it is now written when the engagement
opens — until this wave it was null on every A3 engagement, which made the whole crew surface
unreachable.

### The two traps a client would otherwise step in

- **`ShiftDay.attendance` and `ShiftDay.settlement` are `null` until a command touches the day**,
  and that is a real state rather than a missing one. Reading a shift-day creates nothing. Render
  "nothing recorded yet" rather than treating `null` as a load failure.
- **`ShiftDay.day_label`, not `label`.** `label` is DRF's own `Serializer` attribute and a field of
  that name shadows it. The shift-day's name ("Day 3") is therefore `day_label`.

Two further shapes worth reading before building against them. `StageCrewMember.membership_id` is
**`null` for the Customer** and populated for the Partner — crew identity is global, and the global
`crew_member_id` is published to nobody. And `ShiftExtraRequest` has **no amount field**: the vendor
says what and how much of it, the server prices it from the card frozen at booking.

### Money, said plainly, again

**No path in this release moves money.** `DaySettlement.amount_paise` is the published figure the
two parties exchange peer-to-peer — present workers at the day rate plus extras both sides accepted
through the amendment engine — and `upi_payment_link` is a deep link into the Customer's own UPI
app at that amount. A convenience, not a rail; `null` whenever the lead has published no VPA, which
is an ordinary state. There is no checkout, no funding call and no payout release on the A3
shift-day path, and none may be added.

`m2_shift_day_settled_confirm` records **who tapped** and nothing else. One tap leaves the row at
`SUPERVISOR_CLAIMED` or `CUSTOMER_CLAIMED`, which is what Operations reads as *unproven* — a
different sentence from either "they were paid" or "they were not". Only both taps make `SETTLED`,
and the amount freezes there.

### Error codes reachable for the first time

- `m2_crew_conflict` — the cross-agency one. The same **person**, promised through two agencies on
  one date, is refused here and by a partial unique index, so two supervisors tapping at the same
  instant cannot both win. Also raised for an unverified worker and for a declared day off.
- `m2_crew_roster_required` — the progressive gate, at the first assignment rather than at
  registration.
- `m2_amendment_required` on a shift extra — this booking publishes no overtime or add-on rate (the
  quote-flow fallback never published one), or the retroactive overtime window has closed. Overtime
  outside the window is **unpaid**, which is the rule and not a failure.
- `m2_policy_unavailable` on a **retroactive** overtime request while the owner has set no window.
  Overtime proposed while the shift is still running is unaffected. This is the only owner-blocked
  value in the wave that refuses a command; the standing thresholds refuse nothing and simply mean
  no demotion and no removal fires while the events accumulate.

`m2_booking_fee_payment_pending` is **still declared and raised by no path** — unchanged from
1.29.0 and recorded again rather than quietly removed.

### Five corrections to the 1.29.0 A3 surface

Four were logged against C2R by the Partner column and one was found here. They ship in this
release because they are all one file deep and leaving them would make the frontend build its
workarounds permanent.

**1. `BookingFee.OFFER_ACCEPTED` now has a writer.** §4c draws the fee starting at
`OFFER_ACCEPTED`, and no path persisted it: `accept_crew_offer` wrote no row and the checkout built
one straight into `PENDING`. So `RateCardState.booking_fee` was **`null`** between a lead taking the
job and the Customer paying, and a client gating its pay button on that status could never offer
it. The charge itself was never blocked — `checkout_available` keys on `booking.status ==
OFFER_HELD` and tolerates a missing fee row — but **`m2_booking_fee_cancel` was**, refusing with
"There is no booking fee on this request" in exactly the window it was written for. Accepting now
opens the fee in `OFFER_ACCEPTED`; a lapsed hold releases it as `FAILED` with
`failure_code: "offer_hold_released"`, so it never blocks the next lead. **Clients should now
expect `booking_fee` to be non-null from acceptance onward, and should still gate the pay button on
`checkout_available` rather than on the status.**

**2. `m2_crew_offer_accept` no longer returns the Customer's money to the lead.** It returned
`RateCardBooking`, which carries `total_customer_paise`, `booking_fee_paise` and `day_rate_paise` —
the three numbers the crew-offer *list* is scrupulous about withholding. The discipline was resting
on the client choosing not to render them. The response is now **`CrewOfferAccepted`**: the same
job at the lead's own disclosure — headcount, days, `lead_day_receipt_paise`,
`lead_receipt_paise`, the day length, the overtime and add-on rates, the inclusions and
`hold_expires_at`.

> **This is the one response-shape change in 1.30.0 and it needs a client regeneration.**
> `RateCardBooking` is **not** removed or renamed — `m2_rate_card_read` still returns it to the
> Customer, whose booking it is. Only which schema the *accept* operation answers with has changed.

**3. `CrewOffer.status` is published as `VendorInvitationStatusEnum`** instead of a bare string. The
enum has been in the schema since 1.21.0; the field simply failed to say which vocabulary it spoke.

**4. `CrewOffer.decline_reason_code` — new.** A decline confirmation could only show what the client
sent, not what the server recorded. Empty on a live offer.

**5. `crew_offer.view` / `.accept` / `.decline` join the A3 workspace actions.** The partner crew-offer
screen was mounted behind `enquiry.accept`, which is correct today and wrong the day Operations
wants to stop offering instant crew without also stopping quote enquiries.

## 1.29.0 - The A3 front door: a published rate, a crew offer, a booking fee

**Wave C2R, revision 4 ([ADR-0009](../../docs/adr/0009-m2-rate-card-instant-dispatch-for-a3.md)).**
Ten new paths and the aggregates behind them. Entirely additive — the A3 unlock surface published
at 1.24.0 is untouched and keeps working, demoted to the thin-supply fallback rather than removed.

### Why

Day labour is a commodity at a street rate the whole market already knows. Quote-first made a
customer wait 72 hours and pay a paywall to compare numbers the street agrees on, and it left the
on-site renegotiation — "third floor, no lift? Extra, bhaiya" — nowhere to be caught. The unit of
value is a confirmed crew at a published price, so Operations publishes the price and the platform
sells the booking.

### New paths

| Path | operationId |
|---|---|
| `GET /requirements/{id}/rate-card/` | `m2_rate_card_read` |
| `POST /requirements/{id}/rate-card/book/` | `m2_rate_card_book` |
| `POST /requirements/{id}/booking-fee/checkout/` | `m2_booking_fee_checkout_create` |
| `POST /requirements/{id}/booking-fee/cancel/` | `m2_booking_fee_cancel` |
| `POST /requirements/{id}/crew/arrival/` | `m2_crew_arrival_confirm` |
| `POST /requirements/{id}/crew/no-show/` | `m2_crew_no_show_report` |
| `GET /partner/crew-offers/` | `m2_crew_offer_list` |
| `POST /partner/crew-offers/{invitation_id}/accept/` | `m2_crew_offer_accept` |
| `POST /partner/crew-offers/{invitation_id}/decline/` | `m2_crew_offer_decline` |
| `GET`/`POST /operations/rate-cards/` | `m2_rate_card_list` / `m2_rate_card_publish` |

New components: `RateCard`, `RateCardList`, `RateCardPublishRequest`, `RateCardState`,
`RateCardBooking`, `RateCardBookingStatusEnum`, `RateCardBookRequest`, `RatePreview`, `BookingFee`,
`BookingFeeStatusEnum`, `CrewOffer`, `CrewOfferList`, `CrewOfferDeclineRequest`,
`CrewOfferDeclineReasonCodeEnum`.

Crew no-show deliberately **reuses** `VisitNoShowPartyEnum` rather than naming a fifth enum: the
party that failed to appear is the same question with the same two answers, and a second
vocabulary for it is how two names for one fact start disagreeing.

### Error codes reachable for the first time

- `m2_rate_card_unavailable` — no live card for this city and skill. **Fail-closed**: no card means
  no instant booking, never a guessed price. Also raised when the area carries no `state_code`,
  because the wage-floor check cannot run without one and a guard that silently skips is
  indistinguishable from one that passed.
- `m2_roster_insufficient` — the lead's verified roster is smaller than the requested headcount.
- `m2_booking_fee_not_chargeable` — no accepted offer is being held, so there is nothing to pay for.

`m2_booking_fee_payment_pending` is **declared and not yet raised by any path**. Its description
claims it is the refusal returned while a charge is unresolved; nothing returns it today. Recorded
here rather than quietly removed, because the client contract already mentions it — see the C2R
entry in `frontend-execution-plan.md` §7.

### Money, said plainly

The booking fee is the **only** money Vsolve collects on the A3 rate-card path. Wages are paid
direct, daily, peer-to-peer at day end and the platform never holds them — no endpoint here moves
wage money, and none should be added. `RateCard` publishes the three components separately
(worker day-wage, supervision margin, platform booking fee) precisely so both disclosure screens
can show what the customer is paying for without either side inferring it.

## 1.28.0 - The requirement flow can find the variant it needs

**One new field on `ServiceDetail`, and it is the other half of 1.27.0's fix.**

1.27.0 got M2 services into the catalog and onto their own pages. Opening one still landed on
**"We do not take requests for this yet"** over a service that was fully configured to take them.

### Why

`ServiceDetail.variants` is built from `_public_variants`, which filters
`booking_archetype=A1_TASK_VISIT` — it is the **A1 task list**, and the booking workspace turns
each row into a priced task line. `/requests/new/[service]` resolved its variant by searching that
list for an A3 or A5 archetype, which it could never contain. So the flow found nothing, and its
honest empty state fired on a service that was not empty.

### `ServiceDetail.requirement_variants` — new, required

`RequirementVariant[]`: `{id, code, name, description, fulfilment_archetype, questions}`. Empty for
ordinary A1 work.

**Deliberately not `ServiceVariantConfiguration`.** That shape carries `starting_price`,
`minimum_service_subtotal` and `task_lines`, all read from annotations only the priced selector
adds — serializing an M2 variant through it raises `AttributeError`, and it would be the wrong
shape if it worked, because a variant priced by vendor quote has no money fields to publish.

`questions` is the load-bearing part. Screen 1 of the four-screen flow renders exactly those rows
and `submit_requirement` validates the answers against the same authored schema, so a variant
published without them is a first screen with nothing to ask.

The client's `RequirementVariant` type was aliased to `ServiceVariantConfiguration` and typechecked
only because the flow was never handed a real M2 variant. Both halves are corrected together.

## 1.27.0 - The catalog can offer a service it cannot price

**No new path. One field added, one field made nullable — and it fixes a defect that made every M2
service invisible and every M2 service page a `404`.**

### The defect

`public_services_for_category` gated on `has_current_rate`. That is the M1 rule and it is correct
for A1: a task nobody has priced must not appear bookable. **An A3 or A5 service has no
`ServiceRate` by design** — its price is the vendor's quote — so the gate excluded every M2 service
from the catalog. `public_service_by_slug` carried the same rule as `if not public_variants: raise
NotFound`, so the service *pages* answered `404` too.

Nothing was wrong in the data. With the demo seed loaded, `workforce-and-projects` was an active
category containing two `ACTIVE` services, with active variants and `ACTIVE` M2 configurations, and
`public_services_for_category("workforce-and-projects")` returned `[]`.

The rule is now **"a service is offerable when it can be priced *or* when it can be asked about"**,
in one shared `_offerable_services()` that all three listing selectors use. `README.md` §"Customer,
Partner and Operations surfaces" is explicit that this is one catalog and the archetype chooses the
action, so the fix belongs in the gate rather than in a second M2-only listing.

### `ServiceCard.request_archetypes` — new, required

`string[]`. The guided-requirement lifecycles this service accepts: `["A3_TIME_BLOCK"]`,
`["A5_CUSTOM_PROJECT"]`, both, or **`[]` for ordinary A1 work**.

This is the field `M2-FE-201` has been asking for since 12 August. A client could not tell an M2
service from an A1 one: `bookable_variant_id` is the A1 path and there was nothing for the other, so
the category picker offered every service and the next screen told the Customer we do not cover this
one. Non-empty means render "Tell us what you need"; empty means "Check price and availability".

### `ServiceCard.starting_price` — now nullable

**This is a breaking read-shape change and clients must handle `null`.**

`null` is the honest answer for an M2 service, not a missing value: there is no rate, so there is no
number, and "starts at ₹X" would be one this platform invented. `bookable_variant_id` is already
`null` for the same services, so the A1 add-to-cart path stays closed by construction.

The guard is also a crash fix. `get_starting_price` called `min()` over the priced variants
unconditionally, which raises `ValueError` on an empty sequence. It could not fire while the gate
required a rate; widening the gate is what made an unpriced service reachable.

## 1.26.0 - M2 Wave C3.5: the defects Wave I found, and a demo that can actually be walked

**Three new paths and three new operations (78 M2 operations → 81), plus eight additive fields and
one breaking request-shape change, named below. No path was removed, no operation changed its
method or route, and no published schema component was renamed** — checked by diffing generated
component names against the committed contract, which is the standing check the 1.24.0 and 1.25.0
notes both ask for. 402 components → 410; nothing left the set.

This release closes defects rather than opening a phase. Three frontend agents built against 1.25.0
and logged thirty-four findings in `Django_Next.js_Plan/M2/frontend-execution-plan.md` §7; roughly a
dozen of them were the backend's, and they are answered here.

### The three new paths

| Path | Method | Operation |
|---|---|---|
| `/api/v1/requirements/{requirement_id}/vendor-cards/` | `GET` | `m2_vendor_card_list` |
| `/api/v1/requirements/{requirement_id}/quotes/{proposal_id}/questions/` | `POST` | `m2_customer_question_create` |
| `/api/v1/partner/questions/{question_id}/answer/` | `POST` | `m2_partner_question_answer` |

**`VendorCardSerializer` existed on no path.** The shape was built in Wave C2 and never wired, so
`M2-FE-419` — the A5 responding pool, before any visit is confirmed — had no data source and
rendered an honest empty state. The read is now published, on the disclosure ladder `README.md`
defines: verification badge, vendor type and a **distance band** for every responding vendor; the
vendor's **name once they hold a confirmed visit slot**, because somebody entering a home has to be
nameable; and **no contact details at any status**, which the engagement releases and the plan fee
does not. A3 answers `400 m2_lifecycle_not_supported` — its pre-unlock surface is the quote teaser,
and a second one would be a way around the unlock.

`distance_band_km` is the 5 km band the matcher ranked on, read back out of the invitation's own
`ranking_provenance` rather than recomputed. That is deliberate: a band recomputed on each read
would move as the vendor drives around, and a Customer would watch "12 km away" become "4 km away"
with nothing having happened. It is `null` when no fresh position exists for that vendor — the
ordinary case for an agency that never runs the technician app — and it is published as `null`
rather than filled with the pool median, because the median is a *ranking* device and printing it
on a card would state a distance nobody measured.

**No rating is published, and that is a decision rather than an omission.** `README.md` lists a
rating among the four pre-confirmation signals and this platform has no review model: `carts`'
professional card already refuses to publish one for exactly this reason. A star count invented in
a serializer would be the API deciding what a vendor's reputation is. The field arrives when a
review aggregate does; `M2-FE-401` and `M2-FE-419` should keep rendering the three signals that
exist.

**Clarification now runs both ways.** `M2-FE-409` asked for Customer-initiated clarification and
only the vendor could open a question. A Customer may now ask the professional behind one quote,
and the vendor answers on the mirror route. Two shape decisions:

- the question hangs off a **proposal**, not the requirement, so it reaches the vendor who wrote
  that quote — a question aimed at the pool is a broadcast nobody owns, and it reuses the existing
  non-nullable `RequirementQuestion.invitation` rather than making it nullable;
- it is **gated on the archetype's paywall** (`403 m2_unlock_required` on A3,
  `409 m2_visit_plan_required` on A5). Before the fee the vendors are deliberately not addressable
   — that is the whole teaser rule — so an ungated question would be a channel around it.

`RequirementQuestion` gains **`asked_by_role`** (`CUSTOMER` | `VENDOR` | `OPERATIONS`), because a
client with no direction field renders both halves of a two-way conversation as though the other
side started it. Derived by identity comparison against two non-null foreign keys, so each of the
three answers is a fact rather than an inference. Each answer route refuses a question its own side
asked: answering your own question is a monologue that closes the row before the counterparty sees
it.

### The material line — a product defect, not a missing field

`M2-FE-315` reported that material lines had no row shape and were being sent as **stages**, because
the wire carried exactly one money-carrying row type. A stage is a unit of evidence, approval and
release, so a bag of cement arrived as a fundable milestone somebody had to approve as work. That is
the thing `M2-BE-543` exists to prevent: *material money is spent, not earned, so it cannot be
recovered like an unearned work stage when a project ends early.*

- **`ProposalMaterialLine`** is published — `{title, quantity, unit, amount_paise}` — and
  `Proposal.material_lines` carries it on every proposal read. `quantity` and `unit` are there
  because "cement, 1,20,000 paise" and "cement, 40 bags at 3,000" are the difference between two
  quotes a Customer can compare and two they cannot; `unit` is free text because bags, cubic metres
  and running feet are all real and a closed vocabulary would refuse whichever trade nobody thought
  of. **Refused on an A3 quote** (`400 m2_proposal_invalid_shape`).
- **Reconciliation moved with it.** `_assert_a5_shape` now requires
  `Σ stages + Σ material lines == total_paise`. A material-only estimate is still refused: "we will
  buy materials and do no work" is not a project, and it is exactly the shape an advance-harvesting
  vendor sends.
- **`EngagementStage.kind`** is published — `WORK` | `MATERIAL_ADVANCE`. There is still one money
  spine (a second table for materials would be the duplication this plan forbids), and
  `staged_total_paise = total_paise` still holds by database constraint; what the column buys is the
  three places the two rows now genuinely differ:
  - material stages fund through **`PaymentAttempt.Purpose.M2_MATERIAL_ADVANCE`**, which already
    existed and had no writer, instead of `M2_STAGE_FUNDING`;
  - they are laid out **after** every work milestone, because funding runs in position order and a
    project whose first collection is a materials advance is the prepay-then-vanish shape staged
    funding exists to prevent;
  - **`route_suspended_capability_engagements` no longer claws them back.** A funded, unstarted
    *work* stage still refunds when a capability is suspended; a funded material advance is flagged
    for replacement instead, because the vendor has bought the cement and refunding it automatically
    would be a cron job deciding a goods dispute.

  `kind` is immutable after creation, enforced in `save()` beside the existing `amount_paise` guard.
  There is no legitimate write: which recovery rule a row lives under is decided by the estimate the
  Customer selected.

### Small reads that were load-bearing

| Field | On | Why it was missing mattered |
|---|---|---|
| `service_name` | `EnquirySummary` | It landed on `EnquiryDetail` at 1.24.0 and not on the list, so the **Partner inbox** went on de-slugging `category_slug` into a title. |
| `timezone` | `SiteVisit` | A visit is booked against the same `carts.availability` grid `BookingWindows` publishes a zone for, and carried only an instant — so `formatVisitSlot` fell back to a deprecated Hyderabad-only constant. |
| `access_receipt` | `Engagement` | `M2-FE-418` asks the agreement screen for a receipt and there was nothing to link to. Carries the durable `M2A-` number already allocated for the A3 unlock or the A5 visit plan, in the `series-sequence` shape `TaxDocumentSerializer` publishes. **Not an invoice** — GST treatment of both access fees is blocking owner decision 5. `null` when no fee was charged, which is real: a plan covered entirely by a reclassification credit takes no payment. |
| `is_verified` | `QuoteTeaser`, `VendorCard` | **It was hardcoded `true`.** It now reads an Operations-approved `PartnerApplication`, which is what `assert_kyc_complete` gates the first accept on. A badge that is always on is not a badge, and it is one of four signals a Customer weighs before paying. |

**A funded total on `Engagement` was already closed** — `funded_total_paise` and its five siblings
shipped at 1.25.0. `M2-FE-608`'s note was written against 1.24.0; `packages/query`'s
`fundedTotalPaise` helper can be deleted in favour of the server's own column, which is a
constraint-checked number rather than a client sum.

### One breaking request-shape change

**`VisitNoShowRequest.reason_code` is now a required `VisitNoShowReasonEnum`.** It was an
unconstrained slug declared required with an empty default, so the Partner app sent it blank rather
than invent a vocabulary Operations would then have to report on (`M2-FE-314`). Six codes:
`NOBODY_ON_SITE`, `SITE_INACCESSIBLE`, `ADDRESS_WRONG`, `VENDOR_DID_NOT_ARRIVE`,
`CANCELLED_ON_THE_DAY`, `OTHER`.

They are about the **fact**, not the settlement. The settlement is decided by `party` and is not
something either side may nominate: a vendor no-show replaces the slot at no charge to the Customer,
and a Customer no-show still pays the vendor's visit payout because they travelled. A reason code
that could move money would be a refund button labelled as a dropdown. The model column stays an
unconstrained slug, because it also carries the platform's own writes from the sweeps.

**A caller sending `reason_code: ""` now gets a `400`.** Regenerate the client before calling this
route.

### Two defects found while wiring it, both live

**`select_for_update()` beside `select_related()` over a nullable foreign key is a `500` on
PostgreSQL** — `FOR UPDATE cannot be applied to the nullable side of an outer join`. Twenty-four
sites had it, covering most of the C2 and C3 money surface: `submit_proposal`, `create_unlock_checkout`,
`choose_visit_plan`, `complete_visit_plan`, `complete_plan_visit`, `report_visit_no_show`,
`select_proposal`, `reconfirm_selection`, `complete_stage_funding`, every amendment command, and
**two M1 commands in `fulfilment/amendments.py`** that Wave C3 broke by making `ScopeAmendment.booking`
nullable — an inner join became an outer one and the lock became illegal. Every site now locks
`of=("self",)`, which is what each of them intended: they lock the row they fetched and re-read
related state without needing it locked. Found by running the new seed and driving a walkthrough,
not by reading.

**An A5 plan visit could be rescheduled off its own grid reservation.** `schedule_site_visit` moved
`scheduled_for` and left the `assignments.Reservation` where it was, so the vendor's diary stayed
blocked at a time nobody was coming and open at the time they were — and the A1 checkout could
double-book the new slot that same afternoon without the exclusion constraint ever seeing it. A plan
visit now reschedules through the same grid it was booked on: check, release, re-take, in that
order, at the same width and preserving tentative-or-confirmed state so a reschedule cannot harden
a hold the Customer has not paid for. `409 m2_visit_slot_unavailable` when the new time is not free.
An ad-hoc A3 visit holds no reservation and keeps the simple move.

### Enum names

Three new components, all named in `ENUM_NAME_OVERRIDES` on arrival rather than after a rename
breaks a client: **`EngagementStageKindEnum`** — `kind` is now the most contested field name in the
schema at twelve choice sets — plus **`VisitNoShowReasonEnum`** and **`QuestionAskerRoleEnum`**,
both serializer-layer vocabularies published for the reason `InvitationDeclineReasonEnum` is: the
model column also carries the platform's own writes and constraining it would refuse them.

### Not in this release

- **The frontend client is not regenerated.** `frontend/packages/api-client/src/generated/**` is
  frozen and only the orchestrator regenerates it. **1.26.0 needs regeneration** before either
  frontend column can consume any of this — and the no-show change means an un-regenerated client
  will start receiving `400`s on that one route.
- **No rating**, for the reason above.
- **Contact disclosure and the callback flow** remain untouched, deliberately: both need an owner
  decision, and publishing a disclosure surface before that decision would be the product making it.

## 1.25.0 - M2 Wave C3: the engagement spine, one set of stage commands for both archetypes

**Fifteen new paths and sixteen new operations (62 M2 operations → 78). Additive only: no path was
removed, no operation changed its method or route, and no published schema component was renamed.**

Wave C2 created the `Engagement` and froze its terms; it deliberately left the **stage command
spine** absent rather than half-built. This is that spine, and it is built once. A stage is a
shift-day on A3 and a milestone on A5, and every command below is the same command for both. The
archetype changes only what those commands *refuse* and what money they move — never the route, the
shape or the state machine.

### The stage spine

| Path | Method | Operation |
|---|---|---|
| `/api/v1/engagement-stages/{stage_id}/` | `GET` | `m2_stage_read` |
| `/api/v1/engagement-stages/{stage_id}/start/` | `POST` | `m2_stage_start` |
| `/api/v1/engagement-stages/{stage_id}/evidence/uploads/` | `POST` | `m2_stage_evidence_upload_create` |
| `/api/v1/engagement-stages/{stage_id}/evidence/` | `POST` | `m2_stage_evidence_finalize` |
| `/api/v1/engagement-stages/{stage_id}/submit/` | `POST` | `m2_stage_evidence_submit` |
| `/api/v1/engagement-stages/{stage_id}/approve/` | `POST` | `m2_stage_approve` |
| `/api/v1/engagement-stages/{stage_id}/correction/` | `POST` | `m2_stage_request_correction` |
| `/api/v1/engagement-stages/{stage_id}/dispute/` | `POST` | `m2_stage_dispute` |
| `/api/v1/engagement-stages/{stage_id}/dispute/decision/` | `POST` | `m2_stage_dispute_resolve` |

`EngagementStage` gains the four money numbers and the two clocks the spine turns on:
`funded_paise`, `approved_amount_paise`, `released_amount_paise`, `refunded_amount_paise`,
`review_due_at`, `payout_release_due_at`, plus `correction_note`, `dispute_reason_code`, an
`evidence[]` array and five timestamps. **Both `*_due_at` fields are nullable and their nulls are
real policy states, not missing data**: no review window is configured, so this stage will never
auto-approve; no payout hold is configured, so its payout does not release on a clock. Render
nothing there rather than a countdown to a deadline nobody set.

**Starting.** `PENDING → IN_PROGRESS`, and `CORRECTION_REQUESTED → IN_PROGRESS` after the Customer
sends work back. A5 requires **verified funding at face value** (`409 m2_stage_not_funded`) — the
visit-plan money settles per share and never discounts a stage — so a funded A5 stage is already
`IN_PROGRESS` and `m2_stage_start` is an idempotent no-op on it.

**Evidence.** Presign, upload direct to storage, finalize. The server names the object key and
records the size, media type and SHA-256 it expects; finalization fetches the object back and
compares. `object_key` is never published — a storage path is an enumeration surface — and
`processing_status` lands `PENDING`, because "matches the checksum" and "is safe" are different
questions. `m2_stage_evidence_submit` then moves `IN_PROGRESS → AWAITING_REVIEW` and starts the
review clock. Its `note` is **required** and is stored as its own append-only evidence row, so a
correction cycle leaves both accounts readable: what the vendor said the first time, and what they
said after the Customer pushed back. Resubmitting restarts the review window from zero, because the
Customer is looking at different evidence.

**Approval and release.** `AWAITING_REVIEW → APPROVED`. On a managed (A5) engagement this writes
the vendor's earning **held** on the M1 payout rails and stamps `payout_release_due_at` — the
dispute window — and the money becomes payable when that window closes and the vendor's payout
account is verified. On `LEAD_ONLY` (A3) nothing is held because nothing was collected, so the
stage goes straight to `RELEASED`.

**Correction is not an amendment.** It asks for the agreed work to be done properly; it does not
change what the agreed work is, and it moves no money. A Customer who wants something different is
asking for a change order, which needs the vendor's agreement.

**Dispute stops only the disputed allocation.** Every other stage carries on and any payout already
released stays released. The engagement shows `DISPUTED` alongside and returns to `ACTIVE` when the
last disputed stage is resolved. `m2_stage_dispute_resolve` is Operations-only and offers two
outcomes, not three: a partial outcome is a scope amendment both sides accept, never an operator
quietly repricing a stage.

**The review timeout.** `AWAITING_REVIEW → APPROVED` on timeout, **except while the stage is
`DISPUTED`** — `409 m2_stage_disputed`. Enforced twice on purpose: a disputed stage has its
`review_due_at` cleared so the sweep cannot see it, and the command re-checks under the row lock,
because a Customer can dispute in the window between the sweep reading a list and the task acting
on one entry.

### Scope amendments — through the M1 engine, not beside it

| Path | Method | Operation |
|---|---|---|
| `/api/v1/engagements/{engagement_id}/amendments/` | `GET` | `m2_engagement_amendment_list` |
| `/api/v1/engagements/{engagement_id}/amendments/` | `POST` | `m2_engagement_amendment_create` |
| `/api/v1/engagement-amendments/{engagement_amendment_id}/accept/` | `POST` | `m2_engagement_amendment_decide` |
| `/api/v1/engagement-amendments/{engagement_amendment_id}/decline/` | `POST` | `m2_engagement_amendment_decline` |

A3 time extensions and A5 change orders are both scope amendments and both run on
`fulfilment.ScopeAmendment` — the same status machine, the same lines, the same expiry rule. M2 adds
two line kinds because an engagement has no catalog task to price from, which is the documented M1
boundary stated as an extension rather than worked around. **`ScopeAmendmentLineKindEnum` gains
`LABOUR_DAY` and `PROJECT_WORK`** (additive; existing values unchanged).

**The archetype fixes the shape and the pricing authority.** An A3 engagement takes a
`TIME_EXTENSION`, priced by the **server** from the worker-day rate frozen at reconfirmation: the
vendor names days, never money, because a vendor who could name the money could re-price a job the
Customer already committed to. An A5 engagement takes a `CHANGE_ORDER`, priced by the vendor line by
line, because a bespoke outcome has no catalog rate — and the server still sums the lines and
rejects any client-supplied total. Line `amount_paise` is **signed** on the wire: negative removes
scope. One live change request per engagement.

**Money before scope.** Accepting does not change the agreed work until the money has moved. The
response carries `checkout`, and its three states are the three routes:

- `null` on `LEAD_ONLY` (A3) — no platform money exists to move, so the amendment authorizes on
  acceptance and the extra shift-days appear immediately.
- `null` on a managed negative delta — the refund is issued against the stage's own funding payment
  **before** the scope shrinks, so there is no instant in which the Customer owns less work than
  they have paid for.
- A `PaymentAttempt` on a managed positive delta — and **nothing changes until a verified provider
  callback**. Repeating the acceptance while that payment is pending returns the same attempt
  rather than starting a second charge.

`PaymentAttempt.Purpose` gains **`M2_SCOPE_AMENDMENT`** (additive). Deliberately not
`SCOPE_AMENDMENT_REVISION`: that purpose's capture handler resolves a `PriceRevision` by `Booking`,
which an M2 engagement does not have, so reusing it would route an M2 payment into a lookup that
cannot succeed.

### The engagement, read back

| Path | Method | Operation |
|---|---|---|
| `/api/v1/engagements/` | `GET` | `m2_engagement_list` |
| `/api/v1/engagements/{engagement_id}/events/` | `GET` | `m2_engagement_event_list` |
| `/api/v1/engagements/{engagement_id}/completion/` | `POST` | `m2_engagement_completion_accept` |

`m2_engagement_list` is a cursor page over the caller's engagements. A `role` query parameter picks
Customer or Partner and defaults to whichever the caller can be, so one route serves both apps.

`m2_engagement_event_list` is the agreement's own history. `actor_is_system` separates a decision
somebody made from one a clock made — "approved by you" and "approved because the review window
closed" are different sentences, and a timeline that renders them identically is lying about who
decided. Actor identity itself is never published: the counterparty's user id is not the caller's
business.

`m2_engagement_completion_accept` is `COMPLETING → COMPLETED`, and it closes the requirement as
`CLOSED_COMPLETE` — the last transition in `07-state-machines-and-permissions.md` §1, which until
now had nothing to drive it. An engagement reaches `COMPLETING` on its own when every stage is
released; this is the separate fact that the Customer agrees it is done.

**`Engagement` gains six money fields**: `staged_total_paise`, `amendment_delta_paise`,
`funded_total_paise`, `approved_total_paise`, `released_total_paise`, `refunded_total_paise`, plus
`disputed_at` and `completed_at`. `staged_total_paise` always equals `total_paise +
amendment_delta_paise` **by database constraint**, so a client can render "agreed, then changed by,
now owed" without doing arithmetic the server has not already checked. `total_paise` never moves:
an accepted amendment moves the delta, so the number both parties originally agreed to stays
readable beside the number they now owe.

### New error codes

| Code | Status | Retryable | Meaning |
|---|---|---|---|
| `m2_stage_transition_not_allowed` | 409 | no | The stage is not in a status this command can move it from |
| `m2_stage_disputed` | 409 | no | A disputed stage does not move on a clock or on a Customer approval |
| `m2_amendment_required` | 409 | no | The change needs an accepted amendment (or the engagement carries no agreed rate to price one from) |
| `m2_amendment_not_actionable` | 409 | no | The change request expired, already has a decision, or one is already open |

`m2_stage_disputed` and `m2_amendment_required` are §8 codes.
`m2_stage_transition_not_allowed` and `m2_amendment_not_actionable` are new here, and follow the
rule the two Wave C2 additions established: a refusal whose recovery is genuinely different from
every published code gets its own, and the reason is written down rather than discovered later. The
first is distinct from `m2_requirement_transition_not_allowed` because a Partner reading "this
request cannot do that" about a shift-day is told about the wrong object entirely; the second is
distinct from `m2_amendment_required`, which says the opposite thing.

`m2_policy_unavailable` reaches two new places, and both are fail-closed by design:
`m2_engagement_amendment_create` refuses when the amendment response window is unset — an amendment
with no deadline is an open-ended claim on somebody's money, and `ScopeAmendment.expires_at` is not
nullable — and `m2_stage_approve` still succeeds when the payout-hold window is unset, but the
earning it writes then has no automatic release.

### One changed refusal on an existing operation

**`m2_proposal_submit` now checks that an A3 total reconciles.** `total_paise` must equal
`rate_paise_per_worker_day x worker_count x minimum_days`, refused with `400
m2_proposal_invalid_shape`. This was a real defect rather than a tidiness gap: an A3 engagement lays
out one stage per shift-day at `rate x workers`, so a vendor who quoted a total unrelated to their
own rate produced an agreement whose stages could never add up to it — and this release makes that
reconciliation a database constraint, which would have turned a bad quote into a 500 at
reconfirmation. Refused rather than silently derived, because a composer whose displayed total
quietly becomes a different number is worse than one that says which number is wrong, and the
wage-floor guard beside it only ever measured the *rate*.

### Enum naming: one rename prevented, four new sets named

Read this before adding a field over an existing choice set. The 1.24.0 note about `ReasonEnum`
happened again and was caught the same way.

**`ProcessingStatusEnum` is pinned in `ENUM_NAME_OVERRIDES`.** `WorkEvidence.ProcessingStatus` was
the only `processing_status` choice set in the schema, so it published as the bare
`ProcessingStatusEnum` — which M1 clients import. Adding a second `processing_status` field in this
wave made the generator disambiguate both and rename it to `WorkEvidenceProcessingStatusEnum`, a
break for an app that had not changed. Pinned, so the published name is unchanged.

**`StageEvidence.ProcessingStatus` is an alias of `RequirementAttachment.ProcessingStatus`, not a
copy.** One scan pipeline produces one vocabulary, and a second identical `TextChoices` would have
published a second identical component — which the generator resolves by renaming *both*, taking
`ScanStatusEnum` with it. Aliasing avoids the collision at the source instead of papering over it.

Four new sets named on arrival: `StageEvidenceKindEnum`, `EngagementAmendmentKindEnum`,
`StageDisputeReasonEnum`, `StageDisputeOutcomeEnum`. `kind`, `reason_code` and `outcome` are all
names another app will reuse.

### Also in this release, and not cosmetic

**`payment_attempt_simulate_capture` now works for checkout-free purposes.** Ownership used to be
resolved through the `CheckoutSession` alone, so every M2 charge — unlock, visit plan, stage
funding, and now amendments — was **impossible to capture through it at all**. That made the entire
M2 commercial flow undrivable by hand in development, which matters because `milestones.md` proves
every M2 money path with a provider test callback and this is the door those callbacks come through.
Ownership is now resolved against the M2 aggregate that actually records a customer; a purpose with
no resolvable owner is still refused, because a permissive default on a money endpoint is the wrong
direction to guess in.

## 1.24.0 - M2 Wave C2: the A3 unlock, the A5 visit plan, selection, reconfirmation and the engagement

**Fourteen new paths and nineteen new operations (43 M2 operations → 62). Additive only: no path
was removed, no operation changed its method or route, and one existing operation gained a `GET`.**

This is the commercially load-bearing wave. Every money path in it obeys one rule, and the whole
model rests on it: **only a verified provider callback grants anything.** A client redirect saying
"payment succeeded" is a claim made by the party that benefits from it, and no endpoint here reads
one. The checkout responses below tell you an attempt exists; whether the Customer *has* an unlock
or a charged plan is the `unlock` / `plan` object on the state read beside it.

### The A3 quote unlock

| Path | Method | Operation |
|---|---|---|
| `/api/v1/requirements/{requirement_id}/unlock/` | `GET` | `m2_unlock_read` |
| `/api/v1/requirements/{requirement_id}/unlock/` | `POST` | `m2_unlock_checkout_create` |

`GET` publishes `UnlockState`: the unlock in any state (or `null`), `is_available`, `price_paise`,
`usable_quote_count`, `can_read_full_quotes` and `server_now`.

**`price_paise` is nullable and that is a real state, not a placeholder.** The unlock price is
blocking owner decision 1, so `apps.requirements.pricing` reads it from an effective-dated
`M2AccessPrice` row and **fails closed** when none is loaded. The screen must say we cannot offer
this yet; it must not render INR 149. `POST` refuses the same case with `409
m2_access_price_unavailable`.

`POST` refuses unless at least one **usable** quote is live at that instant
(`409 m2_unlock_not_available`), and `400 m2_lifecycle_not_supported` on an A5 request. Repeating
it while a previous attempt is pending returns that attempt rather than starting a second charge.

### The A5 visit plan

| Path | Method | Operation |
|---|---|---|
| `/api/v1/requirements/{requirement_id}/visit-plan/` | `GET` | `m2_visit_plan_read` |
| `/api/v1/requirements/{requirement_id}/visit-plan/` | `POST` | `m2_visit_plan_choose` |
| `/api/v1/requirements/{requirement_id}/visit-plan/checkout/` | `POST` | `m2_visit_plan_checkout_create` |

One read serves both halves of the A5 flow. Before a plan exists it carries `available_tiers` — the
priced options for the review screen's chooser, and **an empty list is the honest answer** while the
owner has priced no tier. After one exists it carries the plan, its per-slot `shares` (each with
`amount_paise`, `vendor_payout_paise` and `platform_share_paise`) and the confirmed `visits` with
their scheduled times. Two endpoints would have let the chooser and the tracker disagree about which
plan the Customer has.

**Choosing charges nothing.** It bounds the invitation wave and snapshots the price the Customer was
shown, so a price loaded between choosing and the first vendor confirming cannot silently become
what they pay. Re-choosing is allowed until a vendor commits, and refused after
(`409 m2_requirement_transition_not_allowed`).

**The plan is charged once, at the first confirmed visit slot.** The checkout refuses with
`409 m2_visit_plan_not_chargeable` when no vendor holds a slot, when the plan is already paid for,
or when a reclassification credit covers it. The held slot hardens to `SCHEDULED` only on the
verified callback; if the Customer never pays, the hold lapses and **nothing was charged**.

### Candidate visit starts — the read the Partner slot picker depends on

| Path | Method | Operation |
|---|---|---|
| `/api/v1/partner/enquiries/{invitation_id}/visit-slots/` | `GET` | `m2_visit_slot_list` |
| `/api/v1/partner/enquiries/{invitation_id}/visit-slots/` | `POST` | `m2_visit_slot_confirm` |

`GET` returns `VisitSlotGrid` — `server_now`, `visit_duration_minutes`,
`availability_is_preliminary`, `timezone`, `days[{date, is_today, slots[{id, starts_at, ends_at,
is_available, unavailable_reason}]}]`. **The same shape as `POST /api/v1/booking/windows/` minus
`capacity`**, drawn from the same `carts.availability` snapshot and the same window loop, and
narrowed to the one invited vendor. `capacity` is dropped because on a single-vendor grid it is a
readout of that vendor's own diary depth.

Each `id` is a **signed token** bound to this invitation and this start, and it is the only thing
`POST` accepts — a vendor cannot book a time the grid never offered or a slot drawn for a
competitor. Tokens expire, so a picker left open must re-read rather than post a stale one. An
ineligible vendor gets a grid where every slot reads `NO_CAPACITY` rather than an error: that is the
truth and it is renderable.

`POST` **is A5 acceptance.** It takes the quote slot and the soft capacity hold, then a hard
reservation on the shared grid — so a visit and an A1 booking cannot double-book the same vendor, by
database constraint rather than by convention. `opens_plan_checkout: true` marks the confirmation
that opens the Customer's checkout; that visit reads `REQUESTED`, not `SCHEDULED`, until the payment
is verified. Refusals: `409 m2_visit_slot_unavailable` (gone, stale token, or a start in the past),
`409 m2_visit_plan_required`, `409 m2_capacity_unavailable`, `409 m2_invitation_slots_exhausted`,
`400 m2_lifecycle_not_supported`, `403 m2_kyc_required`.

### Visit arrival and no-show

| Path | Method | Operation |
|---|---|---|
| `/api/v1/site-visits/{site_visit_id}/arrival/` | `POST` | `m2_site_visit_arrival_confirm` |
| `/api/v1/site-visits/{site_visit_id}/no-show/` | `POST` | `m2_site_visit_no_show_report` |

Arrival uses the **non-OTP fallback as the default path**, not as a degraded one — the start OTP is
M3 activation — and `arrival_method` is stored so every historical arrival still says truthfully how
it was proved once OTP is switched on. Either party may confirm.

No-show: **you report the other party's absence, never your own.** A Customer reports `VENDOR`, a
vendor reports `CUSTOMER`; the reverse is refused. The two settle differently — a vendor no-show
costs the Customer nothing and the slot goes back to owing a free replacement visit; a customer
no-show still pays the vendor their visit payout, because they travelled, and only the platform
share is in question (`409 m2_policy_unavailable` while that owner decision is open).

`POST /site-visits/{id}/complete/` is unchanged on the wire and now dispatches internally: a plan
visit stamps `estimate_due_at`, the post-visit window an estimate must land inside.

### Reading, rejecting and re-validating quotes

| Path | Method | Operation |
|---|---|---|
| `/api/v1/requirements/{requirement_id}/quotes/` | `GET` | `m2_quote_list` |
| `/api/v1/requirements/{requirement_id}/quotes/{proposal_id}/reject/` | `POST` | `m2_quote_reject` |
| `/api/v1/requirements/{requirement_id}/quotes/{proposal_id}/revalidate/` | `POST` | `m2_quote_revalidate` |

`m2_quote_list` returns full quotes and estimates — scope, line items, stages, taxes, validity and
vendor identity — and **enforces entitlement rather than shortening the payload**: `403
m2_unlock_required` on A3, `409 m2_visit_plan_required` on A5. Contact details are absent at every
status; they are released by the engagement, not by the fee. `non_responsive_rejections_remaining`
is nullable, because the cap is an owner decision and a screen must not offer a replacement on a
rule that does not exist.

Rejection takes `reason` from `RejectionReasonEnum`. `NOT_CHOSEN` is bookkeeping. `NON_RESPONSIVE`
releases the vendor's slot and buys a replacement **at no extra charge** — a new quote slot on A3, a
free replacement visit on A5 — up to the configured cap (`409 m2_rejection_cap_reached`, or `409
m2_policy_unavailable` when the cap is unset).

Re-validation charges nothing and reuses the unlock or plan already paid for: **expiry must not be a
dead end that forces a second purchase.** The vendor answers by superseding; the expired revision
stays readable and stays unselectable, because only a vendor can state a price.

### Selection, reconfirmation and the engagement

| Path | Method | Operation |
|---|---|---|
| `/api/v1/requirements/{requirement_id}/selection/` | `GET` | `m2_selection_read` |
| `/api/v1/requirements/{requirement_id}/selection/` | `POST` | `m2_selection_create` |
| `/api/v1/selections/{selection_id}/reconfirm/` | `POST` | `m2_selection_reconfirm` |
| `/api/v1/selections/{selection_id}/decline/` | `POST` | `m2_selection_decline` |
| `/api/v1/engagements/{engagement_id}/` | `GET` | `m2_engagement_read` |
| `/api/v1/engagement-stages/{stage_id}/funding/` | `POST` | `m2_stage_funding_checkout_create` |

**Selection is not a booking.** It starts the vendor's reconfirmation clock (`reconfirm_by`), and the
engagement opens only when they commit. Multiple simultaneous selections are refused with `409
m2_selection_conflict` (retryable — the answer changes on its own).

Reconfirmation **re-checks everything**: the capability against this request's own area and start
date, the vendor's diary on the shared grid, and the quote's validity. `409
m2_reconfirmation_expired` also expires the selection in the same call, so the Customer is not left
waiting on a vendor who arrived a minute late.

If the vendor declines or the clock runs out, **the Customer's entitlement survives untouched** and
the next quote costs nothing more. The quote is marked `LAPSED`, never `REJECTED` — a rejection is
the Customer's refusal, and a vendor reading it against their own timeout would be told the wrong
story about their own standing.

`Engagement.commercial_mode` is the field the UI must read before it promises anything. `LEAD_ONLY`
(A3) means the Customer pays the vendor directly and Vsolve's protection is matching and
replacement — **not a protected booking**. `MANAGED_PAYMENT_REQUIRED` (A5) funds one stage at a
time, **at face value**: there is no stage credit, because the visit-plan money was spent on the
visits themselves and discounting a stage by it would pay for them twice out of the vendor's work.

### Eight §7 gaps closed in the same publish

1. **A Partner can read their own quotes back.** `GET /api/v1/proposals/` (`m2_proposal_list`), a
   cursor page scoped to the caller, with an optional `requirement` filter. Until now a vendor could
   submit a quote and reach it only by remembering its id, so withdraw, the six proposal states and
   the whole supersession trace ended when the tab closed.
2. **`quote_delivery_deadline_at`, `teaser_count` and `closure_reason` are now on `RequirementDraft`**
   as well as the list row, so `/requests/{id}` renders a countdown instead of a bare state.
3. **`service_name` on both requirement projections and on `EnquiryDetail`.** `My requests` was
   titling rows by formatting `category_slug`.
4. **`is_free` on `RequirementDraft`**, so the promise can be stated before the Send button rather
   than only on the submit response.
5. **`server_now` on `EnquiryDetail`** — the one read carrying a hard `responds_by`, previously
   counted down against a browser clock with no server reference beside it.
6. **`reason_code` on decline is a published vocabulary**: `InvitationDeclineReasonEnum`
   (`TOO_FAR`, `NO_CAPACITY`, `OUT_OF_SCOPE`, `BUDGET_TOO_LOW`, `UNCLEAR_SCOPE`, `OTHER`). It is
   constrained on the **serializer**, not the column: the same column also carries system reasons
   (`requirement_changed`, `non_responsive_quote`), so constraining the model would refuse the
   platform's own writes.
7. **`required_tax_basis` on `EnquiryDetail`.** Every quote on one requirement is forced onto the
   basis the first vendor used, and the second vendor could not see which.
8. **`ProposalStage` is a published shape** — `{title, deliverable, amount_paise, ends_on}` — on both
   `ProposalCreateRequest.stages` and every proposal read, replacing `unknown[]`. Reads are
   defensive (`label` accepted as a `title` alias) so a stage stored before this shape existed
   degrades to a blank title rather than a 500.

**`ProposalCreateRequest` also gains `site_visit_id`**, and this closed a defect rather than adding a
feature: `submit_proposal` has always taken one and no serializer published it, so **an A5 on-site
estimate could not be submitted over HTTP at all**. The A5 guard `409 m2_visit_not_completed` is
now reachable.

### New and renamed enums

Named on arrival, per the C1 rule that an unnamed choice set publishes positionally and its digits
move when an unrelated app adds a field with the same name: `QuoteUnlockStatusEnum`,
`VisitPlanStatusEnum`, `VisitPlanShareStatusEnum`, `ProposalSelectionStatusEnum`,
`EngagementStatusEnum`, `EngagementStageStatusEnum`, `EngagementCommercialModeEnum`,
`EngagementStageFundingStateEnum`, `VisitArrivalMethodEnum`, `InvitationDeclineReasonEnum`,
`VisitNoShowPartyEnum`.

`RejectionReasonEnum` is **pinned, not renamed**. Wave C2 added a second field over the same choice
set (`ProposalRejectRequest.reason`), and the generator resolved the collision positionally to
`Reason9ecEnum`. The override keeps the name published at 1.22.0 and gives both fields one
component.

**`ReasonEnum` is pinned for a sharper reason: without it, 1.24.0 silently renamed a published
component and broke an app that had not changed.** At 1.23.0 `assignments.DispatchCommandAudit.Reason`
was the only `reason` choice set in the schema, so it published as the bare `ReasonEnum` — which
`apps/admin/features/dispatch-recovery/model/commands.ts` imports by that name. Adding two more
`reason` fields made the generator disambiguate all three and rename it to
`DispatchCommandRequestReasonEnum`. It is now pinned to its original name. **Caught by
`pnpm typecheck` on regeneration**, which is the check that exists for exactly this.

### Two fields to know about when you regenerate

`RequirementSummary.service_name` and the four new `RequirementDraft` tracking fields are **required,
not optional**, so any hand-written fixture typed as those shapes needs them. Three existing fixtures
were corrected in the same change (`packages/query/src/m2-requirement.test.ts`,
`apps/customer/features/requirement/adapters/{draft,tracking}.test.ts`). `apps/partner` needs the same
treatment plus copy for the two new proposal states, `ACCEPTED` and `LAPSED` — that is Session B's
re-point, logged in `frontend-execution-plan.md` §7.

### Error codes reachable for the first time

`m2_unlock_not_available`, `m2_unlock_required`, `m2_visit_plan_required`,
`m2_visit_plan_not_chargeable`, `m2_visit_slot_unavailable`, `m2_visit_not_completed`,
`m2_rejection_cap_reached`, `m2_selection_conflict`, `m2_reconfirmation_expired`,
`m2_stage_not_funded`, and the two fail-closed codes this plan requires but §8 does not name:
`m2_access_price_unavailable` (no effective price is loaded — nothing can be sold) and
`m2_policy_unavailable` (a clock, cap or disposition rule was never decided). They are two codes
rather than one because the recoveries differ, and because an alert on the first means "we cannot
sell anything".

### Not in this publish

Contact disclosure and the callback flow are **deliberately absent**. Both need an owner decision,
and publishing a disclosure surface before that decision would be the product deciding it.

## 1.23.0 - M2 Wave C1 remainder: two schema corrections, a wage floor that can fire, and matching completeness

**Two corrections to declared shapes, four new paths, and several additive fields. No path was
removed and no operation changed its method or route.**

### The two list operations now declare the envelope they always sent

`m2_requirement_list` and `m2_partner_enquiry_list` declared `RequirementSummary[]` and
`EnquirySummary[]` and returned a DRF cursor-page envelope. **A client generated from the contract
threw on its first real request**, which is why both frontend columns carry hand-written narrowing
(`packages/query/src/m2-requirement.ts › readRequirementList`,
`apps/partner/features/enquiry/queries.ts › readEnquiryPage`). They now declare
`RequirementSummaryPage` and `EnquirySummaryPage` — `next`/`previous`/`results`, the shape
`BookingGroupPage` already established — so **the declared type finally matches what Django has
always put on the wire**. Those two compensating narrowings can be deleted.

Both also publish the `cursor` query parameter and refuse a malformed one with `cursor_invalid`,
through `common.pagination.StrictCursorPagination`. That closes a second gap: no cursor parameter
was published at all, so **a Partner with more than twenty enquiries saw a silently truncated inbox
with no way to page past it**.

### `POST /proposals/` can now return the refusal it documents

`m2_proposal_below_wage_floor` was documented and unreachable. The guard only ran when the caller
handed it a skill and a state code, and no HTTP caller did — **a below-floor A3 rate was accepted**.

Both inputs are now **derived from the requirement and never accepted from the caller**, so a vendor
cannot pick the classification with the lowest floor:

| Input | Source | Unmapped behaviour |
|---|---|---|
| Skill | `M2VariantConfiguration.wage_floor_skill` (new, nullable) | `409 m2_wage_floor_unavailable` |
| State | `ServiceArea.state_code` (new, blank) | `409 m2_wage_floor_unavailable` |

**This fails closed, and that is a live behaviour change**: until Operations maps a wage-floor skill
on the variant, sets a state code on the service area, and loads a `MinimumWageFloor` row for that
pair, every A3 quote is refused. Skipping the check silently is the defect being closed. A5
estimates are unaffected — an outcome price has no statutory daily floor.

`m2_wage_floor_unavailable` was previously documented under `400` on this operation; it has always
been a `409` in code, and the schema now says so.

### Accepting an enquiry consults the A1 booking grid

`m2_partner_enquiry_accept` gains `m2_capacity_unavailable` on its `409`. M2's own `CapacityHold`
and the M1 `assignments.Reservation` grid are two records of the same fact, and only the first was
read: **an agency could hold a Saturday A1 visit and accept a Saturday workforce enquiry**, with
neither record aware of the other. Both are now checked, at wave time and again at acceptance.

Acceptance and proposal submission also now pass the requirement's service area — and, for
acceptance, its start date — to `assert_capability_active`, so coverage and the vendor's own
published calendar are checked at the moment a slot is taken rather than only when the wave was
built.

### New paths

| Path | What it is |
|---|---|
| `POST /partner/capabilities/{id}/submit/` | The Partner's own submit and resubmit (`M2-BE-110`). `CHANGES_REQUIRED → UNDER_REVIEW` had no route, so a Partner who fixed exactly what was asked had no way to say so. Idempotent: already `UNDER_REVIEW` returns `200` unchanged. |
| `GET` / `PUT /partner/languages/` | The languages a vendor can work in (`M2-BE-301`). Matching excludes on a declaration that contradicts the requirement's language; **declaring nothing is never a mismatch**, so no existing Partner is dropped from a pool for never filling this in. |
| `PUT /partner/crew/{membership_id}/availability/` | A dated "this worker is off on the 14th". Exception-shaped, because the default for a day labourer is available and a weekly grid would demand a calendar nobody maintains. |
| `GET /partner/enquiries/{id}/attachments/` | The Customer's checked site photographs as short-lived signed links (`M2-BE-310`). |

### Attachment access expires with the invitation, and the snapshot does not copy attachments

`M2-BE-310`'s coupled decision, settled: **`RequirementSnapshot` freezes the answers and never the
attachments.** Access is resolved live from the invitation's state, so a vendor sees the
requirement's currently-`VERIFIED` files — a photograph that finished its malware scan after they
were invited becomes visible, and one that came back `INFECTED` never does. Freezing the list would
have shown a vendor a `PENDING` file that later turned out to be malware, or hidden a clean file
from the only person who needed it. Attachments cannot be added after `DRAFT` anyway, so the live
list can only gain scan verdicts on files the frozen answers already described.

Access holds while the invitation holds a quote slot and ends when it is declined, expired or
withdrawn; only the selected vendor keeps it. **Expiry is `has_access: false` on a `200`, not an
error** — the vendor still owns their enquiry record, and an empty list without that flag would read
as "the Customer attached nothing". No signed link is minted once access lapses, because a signed URL
is a bearer credential and hiding a button is not revocation.

### Additive fields

- `CapabilityOption.registration_questions` — the vendor-facing questions for a variant
  (`M2-BE-106`), from the **same versioned `M2VariantConfiguration`** the Customer's answers are
  validated against rather than a second question subsystem. Empty is the ordinary state.
- `CapabilityRequest.service_area_ids` and `.registration_answers`; `PartnerCapability.service_area_ids`
  and `.registration_answers`. An empty area set means "every area this Partner serves"; a non-empty
  one is an Operations narrowing and can only subtract from `PartnerServiceArea`, never add.
- `m2_partner_capability_request` gains `m2_business_type_invalid` on `400` for a failed registration
  answer set or an area the Partner does not serve.

### Ranking is no longer a stable sort on Partner id

`M2-BE-303`. Invitations are ordered on recorded signals: a vendor this Customer has engaged before,
then a coarse 5 km distance band, then least-recent invitation, then Partner id as the tie-break.
`MATCHING_POLICY_VERSION` is `2`, and the per-candidate signals are written into
`VendorInvitation.ranking_provenance` — which is **not published on any read**, because a vendor
must not learn their own ranking inputs. A Partner with no fresh location fix is scored at the
pool's *median* band, not last: sorting unknowns to the back would hand every enquiry to whoever
happens to run the technician app.

Two new exclusion reasons appear in provenance: `calendar_unavailable` and `travel_not_feasible`.

## 1.22.0 - M2 Wave C1: attachments, site visits, and the Partner registration surface

**Additive. 16 new paths, no existing operation changed. One new status value on an existing enum.**

Wave C0 opened the M2 door and left three rooms locked: a Customer could describe a job but not
attach a photograph of it, a paid site visit could be requested and never scheduled or closed, and
the entire Partner registration surface — every model migrated, every command tested since 10 August
— was unreachable over HTTP. This release is those three, plus the four background sweeps that were
selectors with nothing calling them.

### What is published

| Area | Paths |
|---|---|
| Attachments | `POST /requirements/{id}/attachments/uploads/`, `POST /requirements/{id}/attachments/`, `DELETE /requirements/{id}/attachments/{attachment_id}/` |
| Site visits | `POST /site-visits/{id}/schedule/`, `POST /site-visits/{id}/complete/` |
| Business identity | `GET` / `PUT /partner/business-profile/` |
| Capabilities | `GET /partner/capability-options/`, `GET` / `POST /partner/capabilities/`, `POST /partner/capabilities/{id}/withdraw/` |
| Insurance | `GET` / `PUT /partner/insurance/` |
| Progressive gates | `GET /partner/gates/` |
| Crew roster | `GET` / `POST /partner/crew/`, `PATCH /partner/crew/{membership_id}/`, `POST /partner/crew/{membership_id}/archive/` |
| Masked demand | `GET /partner/demand-preview/` |

### A rejection is now distinguishable from a withdrawal

**`PartnerCapability.Status` gains `REJECTED`.** Until now `_ALLOWED_TRANSITIONS` sent both
Operations' refusal and the Partner's own exit to `WITHDRAWN`, so the Partner app could not tell "we
said no" from "you closed this" and honestly said neither. `REJECTED` is Operations' refusal and is
reachable only from `UNDER_REVIEW` or `CHANGES_REQUIRED`; `WITHDRAWN` is the Partner's exit and
nothing else. Neither blocks a fresh request for the same variant — a terminal state that did would
be a permanent ban dressed as a status.

**This is a visible break for a client that switches on the status**, and deliberately so: an
unknown status should render as "we cannot describe this" and prompt an update, which is strictly
better than `WITHDRAWN` quietly meaning two things. The proposal preferred a computed
`last_transition.actor_kind` instead, and that option was rejected because
`PartnerCapabilityTransition.actor` is null both for a Partner's own action and for a system job — an
`actor_kind` derived from it would confidently mislabel the exact case the client needs right.
`last_transition` is published anyway, without `actor_kind`, because it dates the decision.

`review_notes` is now guaranteed non-empty for `CHANGES_REQUIRED` and `REJECTED`, by both a domain
guard and `partners_capability_review_state_needs_notes`. "We need a correction" without saying what
is the copy that sends somebody back to re-upload the document that was already right.

### Documents can expire, and absence of an expiry is not staleness

`PartnerDocument` gains a nullable `expires_on`, and the capability record publishes
`expired_document_kinds` and `documents_expiring_on`. Nullable is the answer rather than an omission:
a photograph of a government ID has no platform-tracked expiry and a police verification does, and a
non-null default would have been a policy guess about which kinds expire.

`assert_capability_active` now refuses when a document of a kind in
`PARTNER_REQUIRED_DOCUMENT_KINDS` has expired, reusing the existing `m2_capability_not_approved`
rather than inventing a code `07-state-machines-and-permissions.md` §8 does not list. **Nothing
changes for any existing Partner** — `expires_on` is null everywhere until somebody sets one.

### `INFECTED` is not `FAILED`

`RequirementAttachment.ProcessingStatus` gains `INFECTED`, which the frontend has modelled since
Wave B1 and the model lacked. A checksum mismatch is an upload going wrong and the recovery is "try
again"; malware is not, and the recovery is that the file is gone and no vendor ever saw it. One
status for both would have offered a retry button for the second case. `scan_failure_reason` is
published alongside so the Customer is told which.

Bytes never pass through Django. `POST .../attachments/uploads/` records what the client says it is
sending and returns a signed URL; `POST .../attachments/` streams the stored object back and refuses
anything whose size, media type or SHA-256 disagrees. Without the intent row, "verify the upload"
would mean "believe the client", and the client is the party whose file we are suspicious of.
Attachments are refused once the requirement leaves `DRAFT`: a photograph appearing after a vendor
quoted is a scope change arriving through the back door.

### The masked demand preview carries a preview id, not a requirement id

`GET /partner/demand-preview/` is sent to an account that has completed no KYC, and it applies the
teaser rules in the other direction: no customer name, phone, street address or exact budget, and
`area_label` is a locality. `id` is a keyed hash and is **not a `Requirement` primary key** — an
unapproved account holding real requirement ids is one lookup away from the record the moment any
endpoint accepts one, and "no endpoint accepts one today" is not a property that survives the next
endpoint. It is not even a UUID, so the path converters refuse it before a view runs.

Ineligible demand is returned with `is_eligible: false` and a hint rather than hidden. Hiding it
would make an empty screen the first thing most new Partners see; showing it as actionable would be
a lie. An empty list is a real answer and never a `404`.

### The crew roster publishes no global identity

`GET /partner/crew/` returns `membership_id` and never `crew_member_id`. Identity is global, and
handing the global id to one agency would let two agencies compare rosters and discover that a worker
is on both. `CrewMember` gains a four-digit `phone_suffix` and `phone_masked` publishes
`•••••• 4821` — the number itself is still never stored, so this is not a redaction of something we
hold but the whole of what exists, and four digits are what let a Partner tell two people called
Ramesh apart.

`POST /partner/crew/` answers **`201` for a new membership and `200` for a reinstated one**, so the
UI can say "we put Ramesh back on your roster" instead of silently succeeding on a name the Partner
thought was gone. `display_name` is read-only through the roster: one agency renaming a shared person
would rename them on every other roster.

### Gates explain themselves once, on the server

`GET /partner/gates/` publishes `KYC`, `PAYOUT_DETAILS` and `CREW_ROSTER` with the reason each is
asked for and the one action that clears it. The same strings arrive in the `403` from the refused
command, read from one table — two copies of that sentence drift the first time the rule changes.
The read is **advisory**: the commands enforce these at the moment they run, and a client treating it
as authoritative would block somebody whose KYC completed thirty seconds ago.

Four reads answer an account that holds the Partner role but has no `PartnerProfile` yet — a real
state lasting the thirty seconds between the two. `/partner/workspaces/`, `/partner/capabilities/`,
`/partner/crew/` and `/partner/gates/` all return empty rather than `404`, because a `404` on the
registration flow's own reads is a gate, and proposal 0013's first constraint is that no gate stands
before browsing demand.

### Site visits have two participants and both can move one

`POST /site-visits/{id}/schedule/` resolves by participation rather than by role: the vendor proposes
a slot they can travel in, the Customer confirms a time somebody will be on site. `complete/` is
Partner-only — completion is a report of what happened, and the party that travelled is the one who
can make it. A Customer who disagrees has the clarification timeline, not a competing completion.

### New error codes

| Code | Status | Retryable |
|---|---|---|
| `m2_business_type_invalid` | `400` | no |
| `m2_capability_already_requested` | `409` | no |
| `m2_attachment_invalid` | `400` | no |
| `m2_attachment_unavailable` | `503` | **yes** |

`m2_capability_transition_invalid`, which proposal 0013 proposed, is **not** published:
`CapabilityTransitionError` has emitted `m2_capability_transition_not_allowed` since 10 August, and
renaming a live code to match a proposal's guess at its name is a breaking change bought for nothing.

Three new named enums — `PartnerBusinessTypeEnum`, `ProgressiveGateEnum`, `GateNextActionEnum`.
`business_type` is the collision waiting to happen, being a name any future model will reuse.

### Behind the contract: four sweeps now have a schedule

Not an API change, and the largest correctness change in this release.
`expired_requirement_ids`, `sla_breached_requirement_ids`, `expired_invitation_ids` and
`expired_proposal_ids` existed as selectors with **no `CELERY_BEAT_SCHEDULE` entry**, so an
unanswered invitation wave stalled forever and a requirement whose needed-by date had passed was
never closed by anything. `apps/requirements/tasks.py` and five beat entries close that. Every sweep
is idempotent by state, and expiring an invitation invites its replacement inside the same
transaction and requirement lock — so a Celery re-drive cannot expire once and invite twice.

### Not in this release

The unlock checkout and state, the unlocked-quote read, selection, rejection and re-validation — all
of BE4, which has no domain layer to wrap yet. Attachment access still does not expire with a
non-selected vendor's invitation (`M2-BE-310`), and archiving a crew member does not refuse on a
future assignment (`M2-BE-522` has no stage model yet). Named here so their absence is documented
rather than discovered.

## 1.21.0 - M2 opens: the requirement, enquiry and proposal surface

**Additive. 17 new paths, no existing operation changed.**

The M2 domain layer had been built and tested for three phases — capabilities, requirements,
matching and proposals, 91 passing tests — behind no HTTP route at all. `apps/requirements` had
models, services and commands but no `views.py`, and `config/urls.py` did not include it. Every one
of the 108 M2 frontend tasks was capped at "built, not integrated" because of that one gap. This
release is the door on the room.

### What is published

| Area | Paths |
|---|---|
| Customer requirement | `POST/GET /requirements/`, `GET/PATCH /requirements/{id}/`, `POST /requirements/{id}/submit/`, `GET /requirements/duplicate-check/`, `GET /requirements/{id}/timeline/` |
| Quote teasers | `GET /requirements/{id}/quotes/teasers/` |
| Clarification | `POST /requirements/questions/{id}/answer/`, `POST /partner/enquiries/{id}/questions/` |
| Partner enquiries | `GET /partner/enquiries/`, `GET /partner/enquiries/{id}/`, `POST .../accept/`, `POST .../decline/`, `POST .../site-visits/` |
| Proposals | `POST /proposals/`, `GET /proposals/{id}/`, `POST /proposals/{id}/withdraw/` |
| Workspaces | `GET /partner/workspaces/` |

### The requirement is free, and the contract says so

Nothing in the requirement surface accepts a payment, quotes a price or implies one is coming.
`POST /requirements/{id}/submit/` answers `202` with `is_free: true` — read from the server that
enforces the rule rather than hardcoded in a screen, because a literal `true` in a component is a
promise that outlives the policy it describes. The unlock is a separate surface and arrives later.

### A teaser is not a quote

`GET /requirements/{id}/quotes/teasers/` is sent to a Customer who has paid nothing. Vendor name,
contact, scope, line items and the exact total are **absent from the response**, not merely
unrendered — a client cannot un-receive a payload, and cached identity survives a refund. The
serializer is an explicit field list rather than a `ModelSerializer` for exactly that reason: the
two are one `fields` edit apart, and only one of them fails safe.

The price *band* is what is published, plus `usable_quote_count` and `unlock_available`. The last
mirrors the server's own guard so the control can be disabled; the unlock command re-checks
independently, because a stale `true` is the state a duplicate purchase lives in.

### Workspaces authorise, they do not navigate

`GET /partner/workspaces/` returns `{workspace_key, commercial_mode, actions[]}`. No routes, no
labels, no icons — the backend authorises, the frontend owns presentation, and a key the client
does not recognise renders nothing rather than a generic tab. A Partner with no approved capability
receives `200 {"workspaces": []}`, never `403`: registered-but-not-yet-reviewed is a real and
common state and must not render as an error. Suspension is expressed by omitting a workspace or
reducing its `actions`, so navigation degrades in place instead of blanking mid-session.

`commercial_mode` is published rather than derived. ADR-0007 fixes A3 as `LEAD_ONLY` and A5 as
`MANAGED_PAYMENT_REQUIRED`, which makes inferring it from the key tempting and wrong: it is the
field that decides whether the UI promises Vsolve protection or tells a Partner to collect
directly, and a client that computes it keeps promising protection through a policy change.

### 404, not 403, wherever existence is private

Object-level authorization is per record. Another Customer's requirement answers `404` — a `403`
confirms there is a record there to find. The same holds for another Partner's enquiry or proposal.

### Progressive registration is enforced at the accept, not the browse

`POST /partner/enquiries/{id}/accept/` is where `m2_kyc_required` fires. A Partner browses masked
demand freely; proving identity is the price of taking a slot away from another vendor, not the
price of looking.

### Errors

The 29 `m2_*` codes now reach clients through the standard envelope with `code`, user-safe
`message`, `retryable` and a correlation id. `packages/api-client/src/errors.ts` already classifies
every one of them, so publishing changes no frontend code.

`m2_unlock_payment_pending` is settled as **`409`, retryable** — see proposal 0012's answered open
question. A `202` carrying an error body arrives at `openapi-fetch` as `data`, and the unlock screen
is the one place in M2 where reading a refusal as a success would show quotes nobody paid for.
`202` stays reserved for genuine acceptance and always carries a projection, never an error.

### Named enums

Eight M2 choice sets are named in `ENUM_NAME_OVERRIDES`, not only the two that collided on arrival.
An unnamed `status` is published as a positional `StatusD6aEnum` whose digits shift when an
unrelated app adds its own `status` — a silent rename of a component the frontend has imported.

### Not in this release

Attachment upload (`POST /requirements/{id}/attachments/`), the unlock checkout and state, the
unlocked-quote read, selection, rejection and re-validation. The attachment models exist but the
upload command does not; the unlock path is BE4 and has no domain layer yet. They are named here so
their absence is a documented gap rather than something a reader has to discover by 404.

## 1.18.0 - One start time per visit

**Breaking.** `POST /fulfilment-plan-sets/` replaces `preferred_start: datetime` with
`preferred_starts: [{group_key, starts_at}]`.

One time for the whole cart made "electrician on Monday, salon on Friday" inexpressible. The
planner derived every unit by cascading a single clock forward, so a Customer with two unrelated
services could only ask for them back-to-back on one day. Every group the server publishes must
now carry a start, and no group may carry two — a missing one is refused rather than defaulted,
because defaulting picks a time on the Customer's behalf for work they never scheduled.

### The grouping is published before the times

`POST /cart/scheduling-groups/` answers *how many* start times to pick, which the plan-set command
structurally cannot: it takes the times as input. The response is a projection over the grouping
the planner already computes from `ServiceCompatibilityRule`.

It deliberately **ignores Partner availability**. Merging asks two questions — "is this the kind of
work one Partner does in one visit?" and "is someone free at this exact time?" — and only the first
belongs to a slot picker. Including the second would split "Electrician" into two rows because
somebody called in sick, and merge them again an hour later, with nothing on screen to explain the
change. Staffing is still resolved at plan time, where a group no single Partner can cover falls
back to independent visits at the chosen start.

`scheduling_groups_changed` (409) is the refusal when the submitted keys are not the visits the
cart currently makes. Group keys are derived from membership, so editing the cart invalidates them
by construction. Not repaired: re-deriving and reassigning would move a visit to a slot nobody
agreed to.

### Cart suggestions

`POST /cart/suggestions/` returns catalog `ServiceCard`s for variants carrying an active
`SAME_PARTNER_SEQUENTIAL` rule against something already in the cart — the same rule the planner
uses to merge work into one unit, which is what entitles the cart to say "the same professional can
do this in the same visit". `PARALLEL_ALLOWED` is excluded: it means a *second* Partner, and
therefore a second visit and a second minimum-visit floor.

Empty stays empty. There is no popular-services fallback, because the heading is a claim about
compatibility and padding it would make that claim false.

## 1.17.0 - Cases, ledger, payouts and kill switches

18 new paths. `apps/cases`, `apps/payouts` and `apps/notifications` were domain layers behind no
door — the same shape B8 was in before 1.16.0 — and this publishes all three at once for the same
reason: an Operations console cannot be built against half a case lifecycle.

### Operations cases

`GET|POST /operations/cases/`, `GET /operations/cases/{id}/`, and `claim` / `escalate` /
`resolve` / `notes`. Cursor-paginated with `status`, `owner_team`, `kind` and `overdue` filters.

The detail projection publishes **`allowed_resolutions`** — the terminal results this case kind
may close on. That set is a domain rule that differs per kind, and a console carrying its own
copy would offer a button the server refuses the first time the two drift. Same reasoning as
`recovery_action` on Booking Groups: publish the decision, do not make the client infer it.

There is **one** case projection, not three. Unlike a Booking, a case has exactly one audience —
a case can quote a Customer's complaint verbatim and name a Partner in a safety report, so no
Customer-facing or Partner-facing shape exists to publish.

### Partner earnings

`GET /partner/earnings/`, `GET /partner/ledger/`, `GET /partner/payout-account/`. All three
resolve the Partner from the session and take no `partner_id` — the safest filter is the one a
caller cannot supply, which is the same reasoning that keeps `booking_group_id` off the Partner
booking projection.

The balance is **four numbers, not one**. "You have ₹4,200" is not true in any useful sense when
₹1,800 of it is held behind an open quality case, and a Partner planning their week needs to know
which part is actually coming. There is deliberately **no withdraw affordance**: M1 pays through
a reviewed batch, and a button implying otherwise would promise something the platform does not
do.

`PartnerLedgerEntry.calculation_snapshot` is published on purpose. A Partner is entitled to see
why they were paid what they were paid; hiding it turns every payment question into a support
ticket.

### Payout batches

`GET|POST /operations/payout-batches/`, detail, and `approve` / `pay` / `cancel`. Plus
`GET /operations/unpayable-partners/` and `POST /operations/ledger-adjustments/`.

**`approve` and `pay` require `HasRecentOperationsStepUp`** — a fresh OTP on the session.
Maker-checker already means two different people are involved; the step-up means neither of them
can be a stolen session on an unlocked laptop. Approving a payout run is the largest money-moving
action in the platform. `401 step_up_required` when the re-verification is missing or stale.

**`cancel` deliberately does not.** Cancelling only returns money to the pool, and making the
safe direction as heavy as the dangerous one trains people to leave bad batches sitting approved.

`unpayable-partners` exists so a Partner owed money with no verified account is *reported* rather
than silently skipped — a Partner left out of a run with no explanation is a support ticket
waiting to happen.

### Kill switches

`GET|POST /operations/kill-switches/` and `POST /operations/kill-switches/release/`.

Rows rather than settings: an environment variable needs a deploy, and the moment you need to
stop sending is the moment you cannot wait for a release. No step-up on either direction — a
control that is hard to reach during an incident is a control nobody uses. The reason is required
by a check constraint as well as the serializer, because an outage nobody can explain afterwards
is worse than the outage.

### Enum names

Fourteen new choice sets are named explicitly in `ENUM_NAME_OVERRIDES`. Left alone the generator
resolved `status` and `kind` collisions by hashing — `Status112Enum`, `Kind106Enum` — and those
reach the generated TypeScript client, where they mean nothing and change whenever an unrelated
model adds a choice. `status` and `kind` are the two most reused field names in this schema, so
every new one is named on arrival.

### Removed

`HasRecentFinanceStepUp` and `FINANCE_STEP_UP_TTL_SECONDS` are deleted. Refunds moved to the
Operations step-up, payouts use the same, and nothing held the finance role. The control that
mattered — a fresh OTP before money moves — is unchanged and now has one implementation instead
of two. `POST /auth/finance/step-up/` is untouched: it stamps `UserSession.stepped_up_at`, which
is the field both permissions always read.

## 1.16.0 - Booking fulfilment (B8) is published: the door on a room that was already built

26 new paths. `apps/fulfilment` has been a complete, tested domain layer since 1.15.1 with no
`views.py`, `urls.py` or `serializers.py` and no entry in `config/urls.py` — every command
reachable only from Python. This release publishes all of it at once.

### Why all at once

A fulfilment surface is a sequence, not a set. En route without arrived is not a smaller feature,
it is a client that strands a Partner halfway through a visit. Publishing one command per release
would have handed clients a contract they could not build a screen on, so the whole lifecycle
lands together: arrival, start OTP, work, evidence, amendment, abort, completion, dispute,
release and recovery.

### Three actor prefixes, three projections, one Booking

- `/bookings/{id}/…` — the Customer's visit.
- `/partner/bookings/{id}/…` — the same visit as work.
- `/operations/bookings/{id}/…` — both sides plus the audit trail.

They are separate URL families on purpose. The same `Booking` is reachable from all three, and
role-branching inside one view is one wrong `if` away from serving a Partner the Customer's
address. **`booking_group_id` and `order_id` appear only on the Operations projection** — G7
requires that a Partner cannot reach a sibling unit's scope or earnings, and the cheapest way to
guarantee that is to never publish the identifier that would let them ask.

The Customer projection names the Partner by `partner_display_name` and carries nothing else
about them: no id, no phone number, no earnings.

### The start OTP is deliberately split across two actors

`POST /bookings/{id}/start-otp/` is the **Customer's** — they receive the code.
`POST /partner/bookings/{id}/start-otp/verify/` is the **Partner's** — they type it in.

That split is the whole mechanism: the OTP proves the Partner is standing in front of the
Customer. A single endpoint, or a code published on the Partner's projection, would prove
nothing. The response carries `code_length`, never the code.

### Operations-assisted start now enforces the step-up it always described

`POST /operations/bookings/{id}/assisted-start/` is the audited channel-outage workaround for a
Customer who cannot receive an SMS. It requires `HasRecentOperationsStepUp` — a permission class
that already existed, already documented as gating exactly this, and had never been enforced
anywhere because until now there was no view to enforce it in. It is not a general-purpose OTP
bypass: it starts work without the Customer's code and says so in the audit trail. `401`
`step_up_required` when the re-verification is missing or stale.

### Post-payment group commands are new paths, not new meanings for old ones

`POST /booking-groups/{id}/cancel/` (`booking_group_cancel`) is **unchanged** and remains the
pre-payment command, still answering `409` `booking_group_conflict` for a `BOOKED` group. The
post-payment equivalents are:

- `POST /booking-groups/{id}/cancel-booked/` — runs the fee ladder per unit, skips finished
  units and names them, refuses the whole command if one unit is mid-work.
- `POST /booking-groups/{id}/reschedule/` — moves every visit by one offset. The Customer names
  a new start for the earliest visit and the rest shift with it, which preserves the planner's
  sequential ordering, parallel overlap and dependency gaps. Per-unit starts are deliberately
  not offered: they would let a client dissolve a server-authored grouping without any of the
  planning inputs that made it legal.
- `POST /booking-groups/{id}/address/` — group address change.

Two commands rather than one endpoint whose meaning depends on state: one collects nothing, the
other moves money.

### `FulfilmentUnit.booking_id` — without it, none of the above is reachable

One read-only nullable field on the Customer's `FulfilmentUnit` projection. No migration, no new
endpoint: `FulfilmentUnit.booking` is an existing reverse one-to-one that the projection simply
withheld.

Every Customer command in this release is keyed by `booking_id`, and `GET /booking-groups/{id}/`
is the only projection that lists a Customer's units — so without this a group detail could
describe three visits and offer no way to open any of them. That is precisely the break proposal
0011 fixed for payment, where `recovery_action` returned `PAYMENT_REQUIRED` while the group
published neither `checkout_id` nor `checkout_version` to act on it with. Publishing a command
and withholding its key is the same defect twice, so it is called out rather than slipped in.

Null before capture, deliberately: a unit still being matched has no Booking, and a fabricated id
would send a Customer to a `403` on a visit that does not exist.

### Conventions every state-changing operation follows

- **Required `Idempotency-Key`.** Same `execute_idempotent` helper proposal 0009 proved and
  1.15.0 reused. A replay answers with *current* truth and an `Idempotent-Replay: true` header,
  not the frozen body — every projection here carries `server_now` and live deadlines, and
  republishing a stored body would hand a device a stale clock.
- **Required `expected_version`.** Never defaulted. `409` `booking_version_conflict` carries
  `current_version` so the client refetches rather than retrying blindly.
- **`403` for both "not yours" and "does not exist".** Distinct codes would make these an
  existence oracle — a caller could enumerate Booking ids from the status alone. Same decision
  cart-item removal took in 1.13.0.
- **Evidence uploads never stream through Django.** Request a short-lived grant, PUT to the
  private bucket, finalize by object key with a client-computed `sha256` that Django recomputes
  from the bytes and compares. The same three-step shape FE-07 established for KYC.

### Enum names

Six choice sets are now explicitly named in `ENUM_NAME_OVERRIDES`: `ScopeAmendmentStatusEnum`,
`ScopeAmendmentLineKindEnum`, `WorkTaskKindEnum`, `WorkEvidenceKindEnum`, `WorkOutcomeEnum` and
`BookingStatusEnum`. Left alone the generator resolves `status`/`kind` collisions by hashing —
`Status7a2Enum`, `Kind0bfEnum` — and those names reach the generated TypeScript client, where
they mean nothing and change whenever an unrelated model adds a choice.

### Breaking: `DecisionEnum` is now `OperationsDocumentReviewDecisionEnum`

The Operations document-review decision was published as `DecisionEnum` only because nothing else
in the contract had a `decision` field. `CompletionResponse.decision` now does, and the generator
disambiguates both — so a component an existing consumer imports has been renamed.

Called out rather than absorbed, because a rename is a breaking change even when the values are
identical. The new name is the better one and is kept; the single consumer
(`apps/admin/features/partner-review/queries.ts`) is updated in the same commit. Any client
generated from an earlier contract must update the type reference. Values are unchanged:
`APPROVED` / `REJECTED`.

### Method fields publish real types

Nine `SerializerMethodField`s on the new projections are annotated with `@extend_schema_field`.
Unannotated they emit `{}`, which a generated TypeScript client renders as `unknown` — handing
every consumer the least useful type for the most useful data (`work_tasks`, `evidence`,
`active_amendment`, `completion`, `status_history`). A schema test now asserts they stay typed.

### Still not published

Partner ledger, payout and `OperationsCase` remain BE-10. A dispute sets `Booking.payout_hold`
and stops there; the Quality case the failure-outcomes table calls for does not exist yet.

## 1.15.1 - Booking fulfilment (B8): group outcome truth, no new surface

No schema change, no new path and no new operation id. B8 lands as domain commands only, and this
entry exists to record two things a client can observe anyway: one changed value on an existing
published field, and one capability that deliberately has no endpoint yet.

### `BookingGroup.status` can now settle on `CANCELLED` after booking

- The enum is unchanged — `CANCELLED` has always been a published value — but a **booked** group
  can now reach it. Previously a group whose every visit ended up cancelled derived `COMPLETED`,
  because the derivation only asked whether every Fulfilment Unit had finished, not whether any of
  them had actually delivered anything. A Customer who cancelled everything was shown a completed
  booking. That is exactly the hidden success state the quality rules forbid, and it is fixed.
- The rule now: a booked group settles once every unit is terminal, to `COMPLETED` if at least one
  unit was delivered (`COMPLETED`, `PARTIALLY_COMPLETED` or `DISPUTED`) and to `CANCELLED` if none
  were. One delivered visit is enough — a cancelled sibling does not erase the visit that happened,
  and an open dispute still lives underneath a settled group rather than holding it open.
- Clients that treat `COMPLETED` as "there is an invoice to show" were previously wrong for
  fully-cancelled groups and are now correct without changing.

### Group-wide post-payment cancellation exists, but not as an endpoint

- `POST /api/v1/booking-groups/{group_id}/cancel/` (`booking_group_cancel`) is **unchanged**: it
  still answers `409` `booking_group_conflict` with `reason: status_not_cancellable` for a group in
  `BOOKED`. It remains the pre-payment command it always was.
- The post-payment equivalent is implemented as the domain command
  `apps.fulfilment.cancellation.cancel_booked_group` and is not yet reachable over HTTP. The whole
  of B8 is service-layer at this release — start OTP, en route/arrived, completion, dispute and
  Partner release have no published paths either — so publishing one B8 command alone would be a
  contract clients could not build a fulfilment surface on. The API surface for B8 is tracked as an
  open gap in `Django_Next.js_Plan/M1/02-backend-tasks.md`; when it lands it lands as one release.
### Money and safety behaviour fixed before it could be published

Three defects found by the security review of this work, all fixed here rather than shipped
behind a future endpoint:

- **A refund is now raised per `PaymentAttempt`.** A Fulfilment Unit can hold allocations on two
  attempts — the checkout capture and an authorized scope amendment's revision payment. The
  refund split previously wrote one `Refund` against the first attempt with `RefundAllocation`
  rows spanning both, which either asks a provider to return more than that payment was worth or
  marks money returned that never moved. Cancellation and partial-work settlement now return a
  list of refunds, one per attempt, oldest attempt first.
- **A reschedule must name a future time.** Partner availability is evaluated by weekday and
  time of day, so a start one whole week in the past passed it. A backdated visit makes the
  lateness watchdog declare an on-time Partner late, and that flag never clears — it would have
  handed the Customer a permanent full-refund switch, usable even after the Partner arrived.
- **A mid-job Partner release is settled, not cancelled.** A Partner may release before the
  visit, on the way, on site or mid-job, and all four land in the same status. A Customer may
  walk away from the first three for a full refund; once work has started the visit settles line
  by line through the completion report instead, so a cancellation can never refund work that
  was actually performed.
- **Work evidence now checks who is uploading.** Minting a signed upload URL and recording
  evidence both verify the actor is the Booking's Customer or its Partner, and a recorded object
  key must belong to the Booking it is filed against. Evidence gates automatic completion, so
  neither could be left to a view that does not exist yet.

### Error codes reserved, not yet returned

B8's commands raise typed failures already, but no published endpoint can return them yet. They are
recorded here so the codes are fixed before a client ever sees one, not renamed underneath it:

- `booking_command_invalid` (`400`, `retryable: false`) — the command cannot apply to the Booking
  state it found: already en route, already cancelled, an amendment already answered, or a
  group-wide cancel that found one visit mid-work.
- `booking_version_conflict` (`409`, `retryable: true`, `details.current_version`) — the Booking
  changed since the caller read it.
- `partner_unavailable_for_window` (`409`), `outside_serviceable_area` (`409`), `otp_invalid`
  (`400`) and `step_up_required` (`401`) — reschedule, address change, start OTP and the
  Operations-assisted outage start respectively.
- A group-wide cancel refused for a mid-work visit names that visit in the message and changes
  nothing. It is never a partial application, so there is no "which units succeeded" shape to
  publish for a failure.

## 1.15.0 - Operations dispatch override and explainability

Additive and backward compatible. Closes the remaining BE-07 hardening gaps: revoke/release/
manual-recovery are now typed, idempotent, authorized commands rather than an internal-only status
value, and dispatch ordering is now explainable to Operations rather than opaque.

### Dispatch explanation (read)

- Added `GET /api/v1/operations/fulfilment-units/{unit_id}/dispatch-explanation/`
  (`operations_fulfilment_unit_dispatch_explanation`), scoped to `IsOperationsUser`. Returns
  `DispatchExplanation`: the unit's current `status`/`version`, the ranking `policy` and
  `policy_version` that ran, and one `DispatchAttempt` per candidate the unit has been offered to,
  each carrying the full `ranked`/`excluded` provenance (`RankedCandidate`, `ExcludedCandidate`)
  for that attempt.
- The pool is bounded to the Fulfilment Unit's service area and the document names every Partner
  considered and a closed-set reason for every one excluded
  (`application_not_approved` | `variant_not_offered` | `already_attempted` |
  `unavailable_at_start`). There is no business ranking published — `factors` names the one input
  (`tiebreak_partner_id`) that actually decided the order today, not a score no code computes.
- This endpoint discloses Partner ids that are never published to the Partner or Customer
  surfaces, so it is Operations-only; a Partner or Customer session receives `403`.

### Dispatch override commands (write)

- Added `POST /api/v1/operations/offers/{offer_id}/revoke/` (`operations_offer_revoke`) →
  `Offer`. Withdraws a live offer from a Partner and immediately hands the unit to the next
  eligible candidate.
- Added `POST /api/v1/operations/reservations/{reservation_id}/release/`
  (`operations_reservation_release`) → `DispatchReservation`. Frees a Partner's held slot. If the
  Booking Group is still `PAYMENT_PENDING`, releasing one unit's hold compensates the **whole**
  group to `REPLAN_REQUIRED` instead of producing a partial hold the Customer can no longer pay
  for as quoted; otherwise the unit returns to `MATCHING` and dispatch re-offers it.
- Added `POST /api/v1/operations/fulfilment-units/{unit_id}/recover/`
  (`operations_fulfilment_unit_recover`) → `FulfilmentUnitDispatch`. Runs the identical dispatch
  reconciliation Celery beat runs, under an actor, a version guard and a durable audit record,
  rather than a second divergent recovery path.
- All three require the `Idempotency-Key` header and a `DispatchCommandRequest` body of
  `expected_unit_version`, a closed-set `reason`, and an optional `note`. Replaying the identical
  request under the same key answers `200` with the **current** projection (live deadlines,
  `server_now`), not the frozen first response, and writes exactly one audit row regardless of
  how many times it is replayed.
- `note` is operator-authored free text; it is never echoed into any Partner- or Customer-facing
  projection.

### New error codes

- `dispatch_command_invalid` (`400`, `retryable: false`) — the command cannot apply to the
  dispatch state it found: the offer is no longer live, the reservation is already released, or
  the Booking Group has already reached a terminal state.
- `dispatch_version_conflict` (`409`, `retryable: true`, `details.current_version`) — the
  Fulfilment Unit changed since the caller read it. A refused command of this shape burns no
  idempotency key, so the same key can be retried once the console has refetched.

### Ranking provenance (persisted, not newly published as a standalone resource)

- `AssignmentAttempt` now records `ranking_snapshot` internally: the policy, the service-area pool
  considered, and a named reason for every Partner passed over. It is not merged into
  `PartnerOffer.partner_projection_snapshot` and is not published on any Partner or Customer
  surface — only through the Operations explanation endpoint above.

## 1.14.0 - Booking Group payment entry point

Additive and backward compatible. Implements proposal 0011. No new endpoint, no new command, no
migration — three read-only nullable fields on an existing projection.

### Booking Group (proposal 0011)

- `BookingGroup` now carries `checkout_id`, `checkout_version` and `order_id`. They appear on both
  `GET /api/v1/booking-groups/{group_id}/` and the `booking_group_list` page.
- This closes an unexecutable instruction. `recovery_action` has returned `PAYMENT_REQUIRED` since
  1.9.0, but `POST /api/v1/payment-attempts/` requires `checkout_id` and
  `expected_checkout_version`; the group published neither, and there is no
  `GET /api/v1/checkouts/{checkout_id}/` to resolve one. A Customer could therefore pay only from
  inside the browser tab that created the checkout. A reload, a second device or a notification
  link all reached a dead end, and the reservation expired holding capacity the Customer had
  already committed to.
- `checkout_version` is published alongside `checkout_id` on purpose. Sent back as
  `expected_checkout_version`, it is the guard that stops a payment being raised against a checkout
  that has moved. Publishing the id alone would force clients to guess a version and defeat it.
  A stale value still answers `409`, unchanged.
- `order_id` is `null` before capture and names the `Order` after it. `Order` is retrievable by id
  alone — there is no list and no filter — so without this pointer a Customer who had paid could
  not reach their own allocations, invoice or credit note. `GET /api/v1/orders/{order_id}/` remains
  the read and keeps its own ownership check; this field discloses only the identifier.
- All three are `null` when the relation is absent, matching `CheckoutSession.booking_group` and
  `Order.booking_group`, which are both nullable. Clients render no payment affordance on `null`
  rather than building one on a guessed id.
- Authorization is unchanged. `BookingGroupDetailView` already scopes to `customer=request.user`,
  and another Customer's group id still answers `404`. Both list and detail `select_related` the
  two reverse one-to-ones, so the fields cost no query per row.

## 1.13.0 - Cart removal, typed offer commands and bounded list cursors

This is the coherent WIP integration release for proposals 0007, 0008 and 0009. It has not been
consumed as an immutable published client pin; finishing the three contract gaps in one version
avoids an unnecessary 1.14.0 bump.

### Cart-item removal (proposal 0007)

- Added `POST /api/v1/cart/items/{item_id}/remove/` (`cart_items_remove`) with a required
  `CartItemRemoveRequest` body carrying `expected_cart_version` and `expected_item_version`, and a
  `200` response returning the complete updated `Cart`. Authorization is unchanged from the rest of
  the Cart surface: `cookieAuth` or an anonymous session cart.
- No `Idempotency-Key` is required or accepted. The optimistic-version pair is the replay
  protection — a repeat of an accepted removal can no longer match a live row, so a double
  submission cannot remove a second item. This is deliberately unlike checkout, which mints a new
  record and has no version to check against.
- `DELETE /api/v1/cart/items/{item_id}/` is retained for callers already sending a DELETE body and
  runs the identical domain command. Its request shape is still absent from this document, because
  the schema generator does not emit a `requestBody` for DELETE — that omission is the reason the
  POST sibling exists, and generated clients must use the POST.
- Added `cart_item_not_found` as a `409`. A removed, unknown or another Customer's item id all
  answer with it, identically, so the command cannot be used to discover whether an id exists in
  someone else's cart. It replaces the previous `400 validation_error` on the DELETE route; no
  published client called that path, since the request body it required was never publishable.
- `cart_version_conflict` details now carry `conflicting_field`, naming which expectation moved
  (`expected_cart_version` or `expected_item_version`). Both guards keep the same code because both
  recover by refetching the cart. This is an additive key on `add`, `update` and `remove`; existing
  `current_version` handling is unchanged.

### Partner offer commands (proposal 0009)

- `POST /api/v1/partner/offers/{offer_id}/{action}/` now requires `Idempotency-Key`. The key scopes
  to the authenticated Partner, offer id and action. Identical replay returns HTTP `200` with the
  offer's current authoritative projection and performs the transition once.
- `action` is the closed `OfferActionEnum`: `accept`, `decline`, `undo`, `commit`.
- Declared responses are `200` (`Offer`), plus `400`, `403`, `404` and `409` (`ApiError`).
- Reusing a key with a different command returns `409 idempotency_key_reused`. An unfinished
  command returns `409 idempotency_in_progress` (`retryable: true`).
- A genuine reservation race returns `409 offer_reservation_conflict` rather than an expiry-shaped
  refusal. A Partner cannot command another Partner's offer (`404`).

### Bounded list cursors (proposal 0008)

- `GET /api/v1/booking-groups/` and `GET /api/v1/partner/offers/` publish an optional `cursor` query
  parameter (`string`, `minLength: 1`), matching the Operations review-queue precedent.
- Omitting `cursor` returns the first page. An explicitly blank, whitespace-only, malformed or
  poison-position cursor returns `400 cursor_invalid` (`retryable: false`) in the standard error
  envelope. Clients should reset to page one.
- Page size remains server-bounded; clients cannot widen pages through unpublished parameters.

Migration note: regenerate clients at 1.13.0. Cart removal becomes callable through the generated
client for the first time. Offer commands require a stable Idempotency-Key per logical action.
Booking Group and Partner offer lists can traverse with typed `cursor` values parsed from `next`.

## 1.11.0 - Browser-readable server clock

- Added `server_now` to the Partner `Offer` projection and to the Partner offer page envelope.
  A Partner session that opens straight to the offer inbox previously touched no endpoint
  publishing a server instant, so the 45-second offer expiry and the 120-second undo window were
  the only deadlines in the product with no calibration source of their own. The page-level field
  covers an empty inbox, which carries no offer to read a timestamp from.
- No request shape, authorization rule, status code or money field changed. Every added field is
  read-only and server-authored.

Operational change published alongside this version, with no schema effect: `Date` is now named in
`Access-Control-Expose-Headers` for allowed credentialed origins, and production start-up fails if a
deployment removes it. `Date` is not CORS-safelisted, so browser clients previously read `null` from
`response.headers.get("date")` and every countdown silently fell back to the device clock. Clients
should keep the header as their primary calibration source — it refreshes on every response and
tracks drift — and treat `server_now` as the more precise reading where an endpoint publishes it.

Migration note: regenerate clients at 1.11.0. No existing call site requires changes.

## 1.10.0 - Booking Group payments, unit refunds and financial documents

- Added idempotent Customer payment-attempt creation after all required Fulfilment Units have live
  Partner holds, plus Customer-owned attempt and checkout-payment recovery projections.
- Added immutable Payment Allocations for every Fulfilment Unit line. Provider capture, unit refund,
  invoice and credit-note totals reconcile to the selected group quote in integer paise.
- Added raw-body signed Razorpay webhook ingestion using provider event IDs, monotonic payment-state
  reduction and explicit reconciliation for duplicate, out-of-order and browser-redirect-loss cases.
- Added Finance-step-up unit refund creation/reconciliation and Customer-authorized refund reads.
  Failed or ambiguous provider commands remain visible as financial exceptions instead of becoming
  false success states.
- Added Customer-authorized group Order, per-unit Booking, invoice and credit-note retrieval. Live
  collections remain fail-closed until Razorpay credentials, webhook secret and CA/legal approval are
  explicitly configured.

## 1.9.0 - Booking Group recovery and unit-scoped dispatch

- Added Customer-authorized, cursor-paginated Booking Group list/detail projections and a versioned,
  idempotent pre-booking cancellation command with explicit server recovery actions.
- Re-keyed assignment attempts, Partner offers and PostgreSQL range reservations to individual
  Fulfilment Units while retaining nullable legacy Checkout references during migration.
- Partner offer polling is bounded and unit-scoped; each offer exposes only that unit's service
  lines, window and duration and never exposes sibling units or Customer data.
- Booking Group dispatch starts from a transactional outbox event and is reconciled by Celery. Offer,
  undo, group-search and payment-hold deadlines progress without an open browser; partial holds are
  released when any all-or-nothing unit cannot be fulfilled.
- Added Operations manual-offer recovery at Fulfilment Unit scope.

## 1.8.0 - Reviewed compatibility-rule lifecycle

- Added Operations-only compatibility-rule list/detail and draft, independent activation,
  rejection and retirement commands.
- Compatibility responses publish canonical exact-variant pairs, immutable configuration versions,
  effective windows, lifecycle state, maker/checker references and non-secret review reasons.
- Activation fails closed for inactive variants, overlapping windows, self-review, unsupported
  conditions and ordering dependencies on parallel rules.

## 1.7.0 - Multi-item fulfilment planning and Booking Groups

- Replaced the singleton Cart integration target with an optimistic-versioned Cart containing up to
  five independently scoped items. Explicit add/update/remove commands preserve stable item identity;
  a stale cart version fails without applying a partial mutation.
- Added immutable, expiring fulfilment Plan Sets with server-authored sequential, coordinated-parallel,
  independent-visit or mixed alternatives. Each alternative partitions every active Cart Item exactly
  once and exposes visit/professional counts, unit windows, reasons and server-calculated Money.
- Added selected-plan quotes with immutable Quote Units and Lines. Minimum-visit pricing applies per
  unit, the platform fee is charged once per group and allocated deterministically in paise.
- Checkout confirmation now materializes one Booking Group and one Fulfilment Unit per selected Plan
  Unit under the `ALL_OR_NOTHING` policy. Historical invalidated/expired/consumed quotes remain readable.
- Added effective-dated exact-variant compatibility rules. Missing rules fail safely to separate visits;
  same-category membership never proves grouping, and parallel plans require distinct eligible capacity.

Migration note: Customer clients must move from singleton `PUT /cart/`, `/booking/windows/` and
`POST /quotes/` integration to `/cart/items/`, `/fulfilment-plan-sets/` and `/plan-quotes/`. The old
paths remain an expand-phase compatibility surface only. Generate clients from 1.7.0 and do not infer
grouping, schedules, Partner counts, prices or allocations in the frontend.

## 1.6.0 - A1 catalog, arrival windows and complete quotes

- Replaced legacy public duration-picker metadata with the A1 fulfilment archetype, current task
  lines and the effective minimum service subtotal. Displayed starting prices now include the
  minimum-visit floor.
- Added authenticated, server-authored Today/Scheduled arrival windows. Window IDs are signed,
  short-lived and bound to the current cart item and address; availability is explicitly marked as
  preliminary until checkout revalidation.
- Quote creation now accepts only an address and opaque window ID. Responses include server time,
  expiry, immutable task/minimum/platform-fee lines, tax included in the total, the arrival window
  and versioned cancellation-policy bands.
- Singleton-cart replacement now returns `409 cart_item_limit_reached` with safe existing-item
  context and requires an explicit `replace_existing` confirmation.
- Checkout creation now rejects expired quotes and revalidates address, service area, operating
  hours, duration and arrival-window timing before creating the checkout.

Migration note: Customer clients must fetch `POST /booking/windows/` before creating a quote and
must stop sending `requested_start`, price, duration or total fields. Handle cart replacement as an
explicit confirmation flow, refresh windows on `window_no_longer_available`, and refresh the quote
on `quote_expired`.

## 1.5.0 — Private Partner documents and Operations review queue

- Replaced client-supplied document object metadata with a two-step private upload contract:
  Django issues a server-owned random object key and short-lived Supabase upload grant, then accepts
  only an upload ID plus the current application version for finalization.
- Finalization now verifies authoritative byte count, content type and SHA-256 before publishing a
  document. Documents expose fail-closed scan state and cannot be revealed or reviewed until clean.
- Added the bounded, cursor-paginated Operations Partner-application queue and masked detail read,
  including status/assignment filters and optimistic-concurrency claim ownership.
- Added assigned-reviewer-only, short-lived document review access. Application reads, document
  reveals and self-review denials are audited; permanent storage paths are not exposed by detail.
- Added explicit retryable storage failures and stable invalid/expired/replayed upload behavior.

Migration note: Partner clients must first call `POST /partner/application/documents/uploads/`,
upload directly with the returned signed grant, and finalize with
`POST /partner/application/documents/`. Remove any client-authored `object_key` request. Operations
clients must claim an application before revealing or reviewing documents and must treat review URLs
as ephemeral secrets.

## 1.4.0 — Step-wise Partner onboarding

- Added authenticated applicant reference endpoints for accepting service areas, active canonical
  Partner skills and current required consent documents.
- Added explicit Partner-area intake control and skill descriptions without exposing capacity or
  ranking inputs.
- Changed Partner application `PATCH` into a genuine partial optimistic-concurrency command:
  omitted fields are preserved, supplied selection sets are validated together and the complete
  updated application is returned.
- Linked new consent receipts to canonical versioned HTTPS legal-document records. Submission now
  fails closed when required consent configuration is missing, withdrawn or superseded.

Migration note: Partner onboarding clients should replace catalog-derived skill labels and any
locally supplied area/consent identifiers with the three reference endpoints. Existing application
updates must continue sending `expected_version`; only initial draft creation omits it.

## 1.3.0 — Browser session security and role-aware Operations

- Added a typed JSON CSRF bootstrap token for credentialed browser clients while retaining HttpOnly,
  Secure production cookies and explicit origin allowlists.
- Added OTP `code_length` and machine-readable throttle wait details.
- Changed `GET /auth/session/` to an anonymous-safe session projection containing nullable `user`,
  `active_role` and `session_expires_at` fields.
- Added `active_role` to OTP verification responses and kept backend-authored error/role codes in
  lowercase `snake_case`.
- Added representative OTP/session/conflict examples and typed required `Idempotency-Key` headers to
  the Customer and Operations-assisted checkout commands.
- Made customer-safe API exception messages authoritative and added the stable `csrf_failed` recovery
  code.
- Operations APIs now require the session's active Operations role as well as an unrevoked grant;
  authorization decisions are audited and Partner application/document self-review is forbidden.
- Backend quality now fails on migration drift, invalid OpenAPI or Django-to-committed-schema drift.

Migration note: consumers of the old current-session response must read user fields from `user` and
treat `user: null` as the ordinary signed-out state. Browser clients must retain the CSRF response
token in memory and refresh it after login or a `csrf_failed` response.

## 1.2.0 — Partner onboarding, eligibility and presence

- Added Partner application create/update/read and optimistic-version submission endpoints.
- Added versioned KYC document upload metadata and Operations review/state-transition commands.
- Added normalized Partner skill, service and service-area eligibility.
- Added weekly schedules, date exceptions and Redis-first online/heartbeat/offline presence.
- Added `retryable` to the standard API error envelope.

## 1.1.0 — Catalog and locations

- Added public Category, Service list/detail and booking-configuration endpoints.
- Added effective-dated authoritative “starts at” pricing.
- Added authenticated Customer address list/create/read/update/archive endpoints.
- Added reverse-geocoding with normalized response and recoverable provider failure.
- Added serviceability checks for PIN, service variant, full duration and operating hours.

## 1.0.0 — Foundation

- Added liveness endpoint.
- Added database/cache readiness endpoint.
- Added stable request-correlation header.
- Added standard API error-envelope policy.
- Added CSRF bootstrap endpoint.
- Added OTP request and verification endpoints.
- Added current-session and logout endpoints.
- Documented revocable cookie-session authentication.
