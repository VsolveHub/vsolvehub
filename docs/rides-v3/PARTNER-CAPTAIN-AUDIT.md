# Pick up & Drop V3, Partner side: what the captain has today

- Date: 28 December 2026
- Branch: `rides/v3-ui`
- Scope: **the captain's Rides and Parcel screens in the Partner app** (Android only: captains are
  Android only in V1). The customer side is `DECISIONS.md`. Rental and Outstation trips reach the
  captain through the same screens, so they are listed too.
- Purpose: the list of screens and states to draw as preview screens. **Every feature below is
  already built and tested.** What is missing is the look. No server change is assumed.
- No captain screen exists in any of the `Pickup-Drop-*.html` previews today.

## 1. How a captain uses the app

1. Applies in the Partner app on the **Rides captain** track: About you → Documents (ID, address
   proof, driving licence, RC, insurance) → **Your vehicle** → Agree & send. Operations approves.
2. Once approved, on Android, the app's tabs become **Home · Rides · Wallet · Alerts · Me**
   (`RIDES_TAP_FIRST_NAV`), and Home is the captain's Home.
3. Buys a **pass** in Wallet (Razorpay), needed to go on duty.
4. **Go on duty** (a one-time setup the first time: location, precise location, notifications,
   battery).
5. A **ride request** rings full screen with a countdown → Accept or Decline.
6. The **trip screen** walks the job step by step, to payment and rating the rider.
7. **Rides** lists past trips with earnings; **Wallet** shows earnings, the pass and its history.

## 2. Screens to preview, with every state

Each state below exists in the code today. "Data" is what the server sends for it: the preview's
numbers are layout only, as on the customer side (V5).

### 2.1 Captain Home (`/rides`, `captain-home.tsx`)

Data: approval, on duty, duty started at, why duty is blocked, vehicle (type, registration, make
and model, colour), active pass (plan, ends at), queued pass, takes parcels, last duty end reason;
today's earnings (earned, rides, cash collected); the current ride.

States:

| # | State | Shown today |
|---|---|---|
| H1 | Off duty, ready | "You're off duty", **Go on duty** |
| H2 | Off duty, blocked | One line per reason, button off: suspended · application not approved · vehicle missing · **pass required** ("Buy a pass in Wallet to go on duty.") |
| H3 | Duty ended by the server | "You went off duty: we lost your location for 2 minutes." |
| H4 | Starting duty | Button busy; failure line under it |
| H5 | Location pop-up declined | "Turn on your phone's location to go on duty." |
| H6 | On duty, waiting for requests | "You're on duty", **Go off duty** |
| H7 | On duty, phone location off | Red card "Location is off" + **Turn on location** |
| H8 | On a job | Navy "Your ride" / "Your parcel" card: step ("Go to the pickup", "At the pickup", "In trip", "Collect the payment", "Take it back to the pickup"), booked pickup time, pickup, drop (or "Pickup only · 4 h" for a rental), rider and fare, **Open ride**, **Call rider** (not for a parcel). "Finish your ride before going off duty." replaces Go off duty |
| H9 | Notifications off | "Ride alerts won't ring when the app is closed…" |
| H10 | Job alerts need setup | The shared job-alerts banner (warning or red) with a fix button |
| H11 | Always | **Today** card (earned, rides), **Pass** card (plan and end time, or "No active pass", next pass), **Vehicle** card, **Battery help** link |
| H12 | Bike and Auto captains | **Take parcel orders** switch ("Get Pick up & Drop requests as well as rides.") |
| H13 | Loading · failed | Spinner · "We couldn't load your captain details" + Try again |

### 2.2 Going on duty the first time (`/rides/duty-setup`, `duty-setup-screen.tsx`)

One step at a time, full page: **How VSolve uses your location** (the Play Store disclosure) →
**Allow location** → **Location is off for VSolve** (denied: Open settings) → **Turn on precise
location** → Android's notification pop-up → the **Battery help** sheet ("Done, go on duty") →
"Going on duty…" → or **You're not on duty yet** with the reason, Try again, Back.

### 2.3 Battery help sheet (`battery-help.tsx`)

"Keep VSolve running" · "So ride requests reach you, even with the screen off." · numbered steps
for the phone's maker · **Open battery settings** · Done.

### 2.4 Ride request, full screen (`/rides/offer/[id]`, `ride-offer-screen.tsx`)

Data: kind (ride, parcel, rental, outstation), vehicle type, fare, pickup (address, map point),
drop (address, map point, none for a rental), pickup distance, trip distance and minutes, booked
pickup time, rental hours, round trip and return time, parcel meet points (curb or door) and where
the fare is collected, offered at, expires at. **No route line, no rider name or rating.**

States: a **ride** · a **parcel** ("Pick up & Drop" badge, "Collect at pickup / drop", "Meet at
curb / door" under each end) · a **rental** ("Pickup only · 4 h / 40 km") · an **outstation** one
way or round trip, and a **booked** trip ("… · Sun 5:45 AM") · the draining bar and "18 s" ·
**Accept** (busy) and **Decline** ("Declining…") · loading · "This ride request has ended." ·
accept failed (the server's reason) · the check failed (Try again, Back). The phone rings while it
is open; the notification's own Accept and Decline buttons land here too.

### 2.5 Ride trip (`/rides/trip`, `trip-screen.tsx`): rides, rentals, outstation

One page: a map (or a big step icon when
the build has no maps), then a bottom sheet with the step's panel, the route card, the action row
(**Navigate · Call {name} · SOS**) and the one main button.

Data: state, pickup and drop (with map points), **the route line** (`route_polyline`, not drawn
today), fare, waiting charge, final fare, fare lines, payment status, times (assigned, arrived,
started, completed), booked pickup time, rental usage (hours and km used of the package), rider
first name and phone, emergency number, the captain's rating of this rider.

| Step | Shown today |
|---|---|
| To the pickup | "Go to the pickup", "Pick up {name}" or "Pickup at {time}", fare chip, map of the pickup, **I've arrived**, **Cancel ride** → "Why are you cancelling?" (Rider not reachable · Vehicle problem · Pickup too far · Other) |
| Start code | "Ask for the start code", "{name} has a 4-digit code in their app.", one 4-digit field, **Start trip**, "That code is wrong. 2 tries left.", Cancel ride |
| In trip | "Drop the rider" (or "On the rental" + "1 h 20 m of 4 h · 32 of 40 km"), map of the drop, **End trip** → phone pop-up "End the trip?" |
| Collect | "Collect the payment", "From {name}", the total large, the fare lines (or "Fare ₹120 + waiting ₹10", or "Cash or UPI to you"), **Payment received** |
| Rate | "How was {name}?", "Trip complete", 5 stars, **Submit**, **Skip** |
| SOS | Phone pop-up "Send SOS?" → "SOS sent" with **Call {emergency number}** |
| No ride | "You don't have a ride right now." + Back to Home |

### 2.6 Parcel trip (`parcel-trip-screen.tsx`)

The same page, with each end as a card: the person's name, building, unit or floor, meet at curb or
door, instructions for the captain, and a **Call** button.

| Step | Shown today |
|---|---|
| To the pickup | "Go to the pickup", "Pick up from {sender}", **I've arrived** |
| Pickup code | "Ask for the pickup code", **Pick up the parcel**, **Can't take this item** (pop-up, ends the job as item not allowed) |
| Sender pays | "Collect the payment" from {sender}: **Payment received**, **Not paid** (pop-up: Operations follows it up), **Collect later** |
| To the drop | "Take it to the drop", "Deliver to {receiver}", **I've arrived at the drop** |
| Receiver pays | "Collect before you hand over" from {receiver}, **Payment received** |
| Hand over | PIN on: "Ask for the delivery PIN" + 4-digit field + **Deliver**. PIN off: "Hand over the parcel" + **Delivered** (pop-up). **Receiver not available (in 4:32)**, counting down on the server's time, then **Take it back** (pop-up) |
| Returning | "Take it back to the pickup", "Return it to {sender}", the return fare, pickup code, **Parcel returned** |
| Collect at the pickup | The fare and/or the return trip, with Not paid |
| Done | "Parcel delivered" / "Parcel returned" / "Job finished", "Not paid. Operations will follow it up." when unpaid, **Back to Home** |

### 2.7 Rides, the trip list (`/rides/history`, `ride-history.tsx`)

Data per trip: kind, state, vehicle, pickup and drop addresses, fare and final fare, **earned**,
payment status, created and completed times, booked pickup time, rental hours, round trip, rider's
first name, **the rating the rider gave**, the route line. Totals: today and this week (earned,
trips). Parcels never show the people's contacts here (parcel brief D20).

Today: two total tiles, then a card per trip (small route sketch, "Pick up & Drop" label, state in
its own words: At pickup, In trip, Completed, Cancelled, No captain, Returning, Delivered,
Returned), earned, addresses, rider and ★. Empty: "No trips yet". **The cards do not open
anything: there is no trip details page.**

### 2.8 Wallet (`/rides/wallet`, `captain-wallet.tsx`)

**Earnings** with **Today · This week**: earned, rides, cash collected. **Your pass**: plan and end,
or "No active pass. You need one to go on duty.", and the queued pass. **Buy a pass**: each plan
(name, price or Free, hours, trip limit) with Buy; "You can buy your next pass when this one
ends."; "No passes are on sale right now."; Razorpay results ("Your pass is active. You can go on duty.",
"Payment sent. Your pass turns on as soon as Razorpay confirms it.", "still being prepared"). **Pass history**: each pass with its dates, price and status (Waiting for payment, Starts when your current pass ends, Active, Ended,
Cancelled); "No passes yet."

### 2.9 Your vehicle (application step, `/rides/vehicle`, `vehicle-screen.tsx`)

Vehicle type, 8 choices with a hint each (Bike, Auto, Cab, EV Cab "An electric car.", Premium,
SUV "6 or more seats.", Innova "Innova, Innova Crysta or Innova Hycross only.", Tempo Traveller
"12 or more seats."), Registration number ("As on your RC."), Make and model, Colour; Save and
continue; after the application is sent it is read only: "Your vehicle can't be changed while
your application is being reviewed."

### 2.10 Shared Partner screens a captain also sees

The tab bar, the top bar (logo, account, Sign Out), the Alerts panel, Me, and the application
steps About you, Documents and Agree & send. These are the Partner app's own screens, shared with
every other kind of Partner (the onboarding ones follow `partner-onboarding` decisions: web and
mobile identical). **They are outside this audit unless you want them in the new look.**

## 3. What the new look should fix (found in the code)

| # | Today | Why it matters |
|---|---|---|
| G1 | Captain screens use hard-coded colours (`#00112e`, `#f87000`, `#c25600`, `#22c55e`…) | The app's colour rules (`ui-guard`) already fail on these screens. The new look should use the theme. |
| G2 | SOS, End trip, Can't take this item, Not paid, Delivered and Take it back use the **phone's own pop-up** | The customer side moved to the app's own dialogs and sheets (V18). |
| G3 | The trip map shows **one pin** (where to go next) | The server sends the route line; the customer map draws the route, the pickup ring and the drop square (V12). |
| G4 | Start code, pickup code and delivery PIN are **one plain field** | The customer shows codes as separate digit boxes (V21). The captain's entry could match. |
| G5 | Rides history cards **open nothing**; there is no trip details page | The server has no captain trip-detail call: a details page could only show what the list already has (no fare lines). |
| G6 | History state words differ from the customer's ("Completed" vs "Trip complete") | V22 set the customer's words. |
| G7 | Home is a stack of plain cards, no map, no sense of "on duty" | The duty start time is sent but not shown ("On duty · 2 h 14 m"); today's cash collected is only in Wallet. |
| G8 | The ride request has no map | Pickup and drop map points are sent (no route line), so a two-pin map is possible. |
| G9 | Rating the rider: plain stars, "Submit" / "Skip" | The customer's sheet names the stars (Very poor … Excellent) (V19). |
| G10 | Text sizes are fixed; places wrap to many lines | The customer side follows the screen (V24) and keeps places on one line (V25). |
| G11 | The top bar's **Sign Out** signs out on one tap, next to the account button | Found in the device check on 23 December; reverted at your request, not fixed. |

## 4. Not available from the server today (do not draw unless the server is changed)

- The captain's photo or their average rating.
- The rider's rating, or the rider's photo, on a request or a trip.
- A route line on the ride request (only the two points).
- Free waiting minutes on the trip (only the waiting charge, once the trip ends). A waiting
  timer can only count up from "arrived".
- Earnings by day, a chart, incentives, bonuses or tips (no tips, Rides v2 D11).
- A trip details call for the captain (see G5).
- Chat with the rider (calls only), demand zones or heat maps.
- A captain app on iPhone.

## 5. Decisions for you before the previews

1. **Scope:** only the captain's Rides and Parcel screens (2.1 to 2.9), or also the shared Partner
   screens in 2.10?
2. **Captain Home:** keep the cards, or a map-first Home with a large duty switch (the data above
   supports either)?
3. **Trip details page** for a past trip (G5): with only the list's data, or not at all?
4. **Phone pop-ups → app dialogs** (G2): yes for all six?
5. **Code entry as digit boxes** (G4)?
6. **Header Sign Out** (G11): keep, or move it to Me only?
7. **Rental and Outstation trips** on the captain's side: in this phase (they share the ride trip
   screen), or later like the customer side (V4)?
