# Background location for online service partners (Android)

API 1.144.0. The Partner app keeps an online home-service partner's location fresh while the
phone is locked or another app is open, so nearby instant jobs keep reaching them. It reuses the
location foreground service Rides already has (`features/location/tracking.ts`): one service, one
notification, with Rides duty and Services presence as two separate users of it.

## What the partner sees

- One tap: **Go Online** (orange) or **Go Offline**. No hours, shifts or timers.
- While online, Android shows a notification: "VSolveHub Partner / You're online and available
  for instant jobs." It is the sign that the phone is reporting.
- The availability panel says plainly what is wrong when instant jobs cannot reach them: location
  access, location switched off, no internet, an old location, a day off, a pause, two missed
  offers, or a session that ended.
- If their location stops arriving for 20 minutes, they get one notice: "Refresh your location /
  Open VSolveHub to continue receiving nearby jobs." One per incident, never while updates arrive.

## Rules that did not change

| Rule | Value | Setting |
|---|---|---|
| Live location for instant dispatch | no older than 30 minutes, no worse than 500 m | `PARTNER_LOCATION_STALE_SECONDS`, `PARTNER_LOCATION_MAX_ACCURACY_METERS` |
| Saved base address for instant jobs | never used in place of a live location | — |
| Search bands and timing | 2 / 4 / 6 km, 30-second offers, 180-second search | unchanged |
| Rides duty | 5-second high-accuracy pings, its own session | unchanged |
| Scheduled jobs and working hours | unaffected by going online or offline | unchanged |

The two-hour value (`PARTNER_PRESENCE_BACKGROUND_TTL_SECONDS`) is now only an **inactivity
limit**: a phone that keeps reporting stays online; one that has not reported for two hours is
taken offline and told. Do not raise the 30-minute location limit to match it.

## How often the phone reports

| | Services online | Rides on duty |
|---|---|---|
| Reading | low power (about 100 m), every 5 minutes | high accuracy, every 5 seconds |
| Sent to the server | a heartbeat about every 10 minutes, sooner after moving 1 km | every reading |
| Reading worse than 500 m | heartbeat without a location (session kept, location not freshened) | — |
| Both at once | not possible today (one track per partner); the faster settings would win | |

Each reading carries the time it was taken (`captured_at`, in server time). The server ignores a
reading older than one it already has, older than 30 minutes, or from a clock running more than a
minute ahead, so a delayed or repeated report never makes an old location look fresh.

## Deploying

1. **Backend first.** No migration. The request field `captured_at` is optional, so older apps
   and the website keep working unchanged.
2. **Restart the API, the Celery worker and Celery beat.** Beat gains
   `remind-partners-to-refresh-location` (every 120 seconds).
3. **Settings.** One new, optional value:

   | Variable | Default | Meaning |
   |---|---|---|
   | `PARTNER_LOCATION_REMINDER_SECONDS` | 1200 | quiet time before "Refresh your location"; keep it below `PARTNER_LOCATION_STALE_SECONDS` |

   Background presence needs `MOBILE_PUSH_PROVIDER=onesignal`: only a partner whose phone a push
   can reach is kept online in the background. Others keep the 90-second presence and the app
   does not start background reporting for them.
4. **The app: an OTA update, not a new build**, if the installed 1.4.0 build is the Rides build.
   The change is JavaScript only and adds no permission or native module. Partner 1.4.0 already
   contains the location foreground service (`app.config.ts`: `isAndroidForegroundServiceEnabled`,
   added in `c7ed03e2` for Rides). Before publishing, confirm the 1.4.0 build on Play was made
   from a commit that includes `c7ed03e2`. If it was not, this needs a new build. Publish as
   `frontend/mobile/guide/10-commands.md` describes: `eas update` ignores `env` in `eas.json`,
   so every `EXPO_PUBLIC_*` value must be in the EAS environment, including
   `EXPO_PUBLIC_MAPS_ENABLED=true`.
5. **Play Console, before the OTA goes out.** Google has not reviewed this use, so do not assume
   approval:
   - **Foreground service permissions** (`FOREGROUND_SERVICE_LOCATION`): extend the existing
     Rides declaration to cover online home-service partners receiving nearby instant jobs, and
     add a video showing Go Online, the notification, and Go Offline stopping it.
   - **No background-location declaration.** The app never requests
     `ACCESS_BACKGROUND_LOCATION` (it stays in `blockedPermissions`); the service is started by
     the partner's tap while the app is open, which Android counts as while-in-use location.
   - **Data safety:** check that precise location, collected for app functionality, is declared.
   - If Google refuses, do not publish the OTA; the server side is harmless without it.

## Check on a real Android phone

Static checks cannot prove any of this. Use a phone signed in as an approved test partner, with
notifications allowed.

1. Go Online. The panel turns green only after the server confirms; the notification appears.
2. Lock the phone for 25 minutes. Book a nearby instant job from another account: the offer rings.
3. Open Google Maps or another heavy app for 15 minutes, then book again: the offer still rings.
4. Turn on aeroplane mode for 25 minutes: one "Refresh your location" notice, not repeated.
   Turn it off: the next heartbeat freshens the location; no further notice.
5. Switch location off in quick settings: the panel says "Turn on your phone's location".
6. Deny location in Settings, return to the app: "Allow location access to receive jobs".
7. Go Offline: the panel says "You're offline" and the notification disappears at once.
8. Go Online, then sign out: the notification disappears; the partner is offline on the server.
9. Go Online, then sign in on a second phone and Go Online there: the first phone's notification
   goes within about 10 minutes and its panel says "Go online to receive jobs again".
10. Let two offers lapse: "You're offline after two missed offers"; the notification goes.
11. Swipe the app away from recents: note whether the notification stays (it should on most
    phones). Force stop it in Settings: reporting stops; reopening the app resumes it.
12. Reboot while online: reporting stays stopped until the app is opened (Android does not
    restart it). The partner is reminded, then taken offline after two hours of silence.
13. A Rides captain: go on duty, lock the phone, take a trip end to end. Pings every 5 seconds,
    fares and timing exactly as before.
14. Battery: leave the phone online and locked for an hour and note the drain.

## What Android cannot promise

- A phone maker's battery saver (Xiaomi, Oppo, Vivo, Realme and others) can stop the service.
  The partner is reminded after 20 minutes and stops getting instant jobs after 30.
- Low-power readings come from Wi-Fi and mobile towers. Where those cannot place the phone within
  500 m (few Wi-Fi networks, outside towns), the reading is not counted, the partner is reminded,
  and instant jobs stop after 30 minutes. Check the accuracy in the field (checklist step 2) before
  launch in a new area.
- After a force stop or a reboot nothing restarts the service until the app is opened.
- The app cannot change the service's settings from the background. If Rides duty ended while
  Services was still online, the 5-second settings would stay until the app is next opened.
  This cannot happen today, because a partner is on one track only.
- If the server takes a partner offline (missed offers, another phone), the phone finds out at its
  next heartbeat, up to about 10 minutes later. The server stops offering jobs at once.
- If sign-out happens with no signal, the server ends the session after two hours of silence; the
  location stops counting for instant jobs after 30 minutes.
- Reminder text from the server is English only, like the other partner notices.

## Privacy

Coordinates are never written to logs, analytics or error reports, on the phone or the server.
Stored locations are rounded to about 100 m (three decimals), as before.
