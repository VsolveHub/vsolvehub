# Partner registration and job allocation: launch steps

API 1.143.0. This runbook covers the backend, the partner website and the partner app. Nothing
here has been run against staging or production yet.

## What changes for partners

- **Coverage.** A partner gives one starting point and a travel distance of 5, 10, 15 or 20 km.
  Scheduled, quote, visit and crew work is matched from the customer's address to that saved
  base. Instant work is matched to a fresh phone location within 6 km and the partner's own
  distance.
- **Scheduled jobs.** These are assigned automatically during saved hours, but only after the
  partner ticks the agreement. The server records time, version and hashed IP and device. A
  partner who is instant only, paused or not agreed gets no scheduled jobs. Approval never
  creates hours. Reinstating a suspended partner does not ask for the agreement; scheduled jobs
  stay off for them until they tick it in Your hours.
- **Instant jobs.** An open online session and a fresh, accurate location are required; weekly
  hours do not matter. Each offer lasts 30 seconds and the search lasts up to 3 minutes. Two
  missed offers in a row end the session. An offer whose alert failed to send is not counted,
  and neither is one in an area Operations paused (it is revoked and the search stops). Going
  offline hands live offers to the next partner at once.

## Before deploying

1. Review these production environment values. They were not inspected for this change; the
   defaults in `backend/config/settings/base.py` apply when a value is unset.

   | Variable | Default | Needed for |
   |---|---|---|
   | `GEOCODING_PROVIDER` | must be `google` in production | PIN check and nearby areas |
   | `MOBILE_PUSH_PROVIDER` | must be `onesignal` or `expo` | offer alerts, 2-hour background presence (OneSignal only) |
   | `PARTNER_MAX_CONSECUTIVE_MISSED_OFFERS` | 2 | auto-offline |
   | `PARTNER_PRESENCE_BACKGROUND_TTL_SECONDS` | 7200 | background presence |
   | `PARTNER_LOCATION_MAX_ACCURACY_METERS` | 500 | location accuracy |
   | `PARTNER_LOCATION_STALE_SECONDS` | 1800 | location freshness |
   | `FEATURE_PUSH_GATED_INSTANT` | false | push delivery gate only, not eligibility |

2. Confirm the active service areas have their PIN links (`ServiceAreaPostalCode`). Nearby
   areas are derived from them.

## Deploy order

1. **Backend.** Deploy, then run `python manage.py migrate`. Partners migrations `0037` and
   `0038` only add columns and constraints, and change no existing data.
2. **Restart the API, the Celery worker and Celery beat**, so they all load the new dispatch
   timing together.
3. **Partner website.** Deploy `frontend/apps/partner`. The generated API client is already
   committed at 1.143.0.
4. **Partner app.** The changes are JavaScript only, with no new native modules. Ship them by
   update or by build, whichever the release plan says.

## The partner who joined before distances

Run this on the server with that partner's phone, starting point, PIN, distance and usual hours.
It previews by default and saves nothing.

```
python manage.py set_partner_work_base --partner-phone +91XXXXXXXXXX \
    --latitude 17.XXXXXX --longitude 78.XXXXXX --pin 5000XX --radius-km 10 \
    --days 0,1,2,3,4,5 --starts 09:00 --ends 18:00
```

Check the Before and After blocks. Then run the same command again with `--apply`. Add
`--instant-only` instead of the hours if they want instant jobs only.

The command uses the same rules as the app. It keeps days off and special dates. It aborts if
any live reservation would change. It never records the scheduled agreement. Until the partner
ticks it in **Your hours**, they receive instant jobs but no automatic scheduled jobs. Their
existing confirmed booking is not changed.

## After deploying

- On a test partner, choose scheduled jobs. The agreement starts unticked, and Continue waits
  for it. Review then shows it as agreed.
- Pause scheduled jobs, then resume them. Switch to instant only, then back.
- Go online on an Android phone, then lock it for about 25 minutes. A nearby instant booking
  should still reach the partner: since API 1.144.0 the app keeps reporting its location with the
  screen off, through the same foreground service Rides uses, without background-location
  permission. The full device checklist is in `partner-background-location.md`.
- Let one offer lapse. The next partner should be offered the job within about 31 seconds.
