# Pick up & Drop V3: the new look for Rides and Parcel. Owner decisions

- Date: 22 December 2026
- Branch: `rides/v3-ui`
- Design: `Pickup-Drop-Premium-V3.html` (the owner's approved preview, kept outside the repository)
- Scope: **how Rides and Parcel look in the Customer app.** The server, its prices, states and
  rules do not change. Rental and Outstation keep their current screens until their own phase.

These are owner decisions. They override the earlier briefs where they disagree (named below).
Do not change them back without the owner.

## Decisions

| # | Decision | Overrides |
|---|---|---|
| V1 | **Four top tabs on the Pick up & Drop home: Rides, Parcel, Outstation, Rental**, in that order, with the preview's artwork and a sliding orange underline. They replace the tile page that listed Ride, Parcel, Rental and Outstation. | — |
| V2 | **Parcel is a tab beside Rides.** | Parcel brief: "Pick up & Drop never has tabs" (`ride-tabs.ts`). |
| V3 | **The tabs follow availability.** A tab shows only where the server's `GET /rides/availability/` lists that service for the pickup. While the place is not known yet (no location, still loading, an error), all four show and the next screen says "isn't available here". The underline is as wide as one tab, so it fits 2, 3 or 4 tabs. With one tab there is no tab bar. With none, the "Pick up & Drop isn't available here yet" page shows, with **Change pickup**. | — |
| V4 | **Rental and Outstation keep today's screens (option A).** Their tabs show the current Rental and Outstation booking screen under the new tab bar, without its own Ride · Rental · Outstation chips. They get the new look in their own phase. | — |
| V5 | **Every value comes from the server, as today:** fares, ETAs, distances, codes, PINs, waiting charges, fare lines, parcel limits, prohibited items, captain details. The preview's sample numbers are layout only. | — |
| V6 | **Book for later** works as today: Rides (the preview's Later sheet), Rental and Outstation. Never Parcel. | — |
| V7 | **Tolls line:** "Tolls, parking and airport entry are paid by you." The preview's "paid separately" is replaced. | — |
| V8 | **Rides history:** a pinned **Active** card on top while a trip is going, then two tabs, **Upcoming** and **Past**. A booked trip moves from Upcoming to Active when its captain search starts. | Taxi and Rides v2 briefs (two lists, the trip going sat in Past). |
| V9 | **The app's own bottom bar** (Home, Services, Chat, Bookings, Profile) shows on the Pick up & Drop home and Rides history, as in the preview. **Bookings** keeps opening Activity; the history button in the Pick up & Drop header opens Rides history. | — |
| V10 | **Artwork** is cut from the preview's one picture into `assets/rides/` (PNG with a clear background, the banner as JPEG) until the owner supplies the originals. No captain photo is bundled: the captain's photo is the server's or none. | — |
| V11 | **Not built from the preview:** in-app chat with the captain, the email support fallback (support stays WhatsApp), the Preview controls. The header bell opens the app's existing notifications; Chat is the app's existing assistant. | — |
| V12 | **The real map stays** (`react-native-maps`, the shared map style). Only its route line, markers, legend and buttons follow the preview. | — |
| V13 | **JavaScript only.** No new native package: the Customer app reaches riders by update. | — |
| V14 | **Long text wraps** (the app's rule, `ui-guard.mjs` `line-limit`), where the preview cuts it with "…". | — |
| V15 | **One search screen.** Rides, Parcel, Rental and Outstation share `WhereToScreen`, so its new look (field card, map pin with **Confirm location**, Use current location, Swap locations, a **Continue** that stays on screen but is off until the trip is complete) also reaches the Rental and Outstation search. Their own parts (packages, one way / round trip, return time) keep working as today. "Choose a different drop location." shows when the drop is the pickup, as in the preview; the server's own checks are unchanged. | Refines V4 for the search screen. |
| V16 | **One choose-ride screen.** Rental and Outstation prices use the same `ChooseRideScreen`, so they get the new rows and Book button too; their own lines (package, extra km, fixed price, km a day) stay as today. Rows show only what the server sends (time, distance, fare, parcel limits): the preview's seat lines ("4 seats · AC") are not shown, as the quote has no such field (V5). The Tempo Traveller keeps its drawn icon until it has a picture (V10). | Refines V4 for the choose-ride screen. |
| V17 | **The Later sheet** follows the preview: "When do you need a ride?", Now · Later, day cards (Today, then the weekday and date), a **Pickup time** field and "Set pickup · Sun 29 · 5:45 AM" (or "Ride now"). The field opens a list of times in the app, not the phone's own picker (V13). Changing day keeps the same clock time when that day has it. The line under the field is written from the server's `book_ahead` ("Available every 15 minutes, from 1 hour to 7 days ahead."), and today's "We assign your captain 1 hour before. Free to cancel until then." stays. Outstation's leave time uses the same sheet; its return time is titled **Return** and has no Now. | — |
| V18 | **The live ride** follows the preview: the map on top, a rounded sheet with the headline and status line, the booked vehicle and fare while searching, the captain card (photo or initial, rating, vehicle, plate and car on the right, **Call** under it while the server sends the number), the codes, and the trip card. Under the sheet: **Share trip** (not for a parcel, which shares each code), **Cancel ride** / **Cancel parcel** while cancelling is allowed, and **SOS**. Cancel opens "Why are you cancelling?" with the server's reasons and **Keep booking**; it does not say "You won't be charged" (the server decides any fee). SOS asks and reports in the app's own dialog and sheet, not the phone's popup, and still offers the server's emergency number. The header reads **Your ride** or **Track parcel**. Once the trip has started and cancelling is over, **Get help** takes the place of Cancel: it opens the app's existing support chat (`talkToUsUrl`, the same one trip details uses) with only the ride reference, never an address. There is no in-app chat (V11). The codes are their own step. | Amended in step 6: the first version said there was no Get help, but the app's support link already existed. |
| V19 | **The finished trip** follows the preview: a round icon (the tick plays unless animations are off), the headline and line from the server's state, the captain card, the trip card, and **Done**. After a ride or parcel with a captain, one sheet opens: for a ride, the navy "Pay {name} by cash or UPI" card with the final fare and a **Fare breakdown** that opens the server's lines (a parcel has no payment card, as its payer and payment point were settled on the live screen); then "How was your ride/delivery with {name}?", five stars named Very poor to Excellent, **Submit rating** (off until a star is chosen) and **Skip for now**. After submitting, the same sheet says "Thanks for your feedback" and **Done** closes it. **Skip for now** and **Done** keep the rider on the summary, which offers **Rate captain** until they rate; a rated trip shows a **Your rating** card. Under **Done**: **View trip details** (to the trip's own page), or for a booked trip **Cancel scheduled ride** and **View upcoming rides**. No captain: **Try again** and **Done**. A parcel refused for its contents offers **Review package guidelines**, listed by the server for that pickup (V5). | — |

## Booked trips: the search line

The server sends `search_starts_at` and `pickup_at` for a booked trip, not an attempt number or
the next retry time. While a booked trip searches, the screen says it is still looking and that the
rider can cancel; it shows no "Search 2 · retrying in 45 s" counter.
