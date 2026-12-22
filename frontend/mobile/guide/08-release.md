# Release checklist (both apps)

## Once per app

- [ ] App created in **App Store Connect** (bundle id from the README, primary language English,
      SKU = bundle id) and in **Play Console** (package name from the README).
- [ ] Firebase: Android app added for each package name → `google-services.json` uploaded as an
      EAS **file** environment variable `GOOGLE_SERVICES_JSON` (never committed);
      `app.config.ts` reads `process.env.GOOGLE_SERVICES_JSON`.
- [ ] FCM V1 service-account key uploaded: `eas credentials` → Android → Push Notifications.
- [ ] iOS push key: `eas credentials` → iOS → Push Notifications → let EAS generate it.
- [ ] Deep-link files deployed on the website (Phase 15/24) and verified.

## Store listing content (the owner approves the text)

| Item | Spec |
|---|---|
| App icon | 1024×1024 PNG, no transparency (from the owner's logo) |
| Android adaptive icon | foreground 1024×1024 on transparent + background colour `#ffffff` |
| Splash | logo centred on `#ffffff` |
| Screenshots | Android phone: min 2. iPhone 6.9" (1320×2868): min 3. Taken from the preview build with real staging data. |
| Short / full description | from the owner |
| Privacy policy URL | `${WEB_BASE_URL}/privacy` |
| Support URL / email | from the owner |
| Category | Customer: Lifestyle. Partner: Business. |

## Store forms

- **Apple App Privacy**: Contact info (phone, name, email), Location (precise, app
  functionality), User content (photos: app functionality), Identifiers (device id: app
  functionality), Purchases (history). No tracking.
- **Apple review notes**: a test phone number + OTP from the owner, for a Customer account and a
  Partner account with an approved application. State that payments use Razorpay for real-world
  services (not digital goods), so In-App Purchase does not apply.
- **Google Data safety**: the same data types; data encrypted in transit; users can request
  deletion (in-app + `${WEB_BASE_URL}/privacy`).
- **Google permissions declaration**: location is foreground only. No background location. No SMS
  permission.
- **Account deletion**: in-app path Partner: Me → Delete account. Customer: Profile → Privacy →
  Delete my account. Also give Google the web URL.
- **Content rating** questionnaire: no violence/UGC sharing; Partner may upload photos (not public).
- **Target audience**: 18+.

## Build and submit

```powershell
cd frontend\mobile\apps\partner
eas build --profile production --platform all --no-wait
eas submit --profile production --platform android --latest   # → Play internal testing track
eas submit --profile production --platform ios --latest       # → TestFlight
```

Promote Play internal → production and submit iOS for review only when the owner says so. Both
apps go live together.

### Partner app: the ring check (every release, about 10 minutes)

Before promoting a partner build, install it from the internal track on 2–3 real phones: one
budget Infinix, Tecno or Redmi, one Samsung, and one on Android 14 or later. Sign each in as a
partner, close the app, lock the phone and put it on silent. Then, on the server:

```bash
docker compose -f infra/compose.production.yaml --env-file infra/.env.production exec -T api \
  python manage.py send_ring_check --phone <that partner's number>
```

It sends one alert of each kind of job offer, 40 seconds apart: job, ride, parcel, visit offer,
enquiry, crew. **Every one must ring like a call** (alarm sound, full screen on the locked phone)
and name its kind. A single beep, or nothing, blocks the release. They are test alerts, not real
jobs: there are no Accept buttons, and a tap only opens the app.

The app rings for any push the server marks `ring` (`apps/mobile/onesignal_delivery.py`,
`_OFFER_PURPOSES`), so a new kind of offer is added there, not in the app.

## After release

- JS-only fix: `eas update --channel production --environment production --message "<what changed>"`.
  First run `eas env:list --environment production`: `eas update` ignores `env` in `eas.json`, so
  every `EXPO_PUBLIC_*` value must be in the EAS environment. Without the API address the app
  crashes on launch for everyone on that channel. Try it on `preview` first.
- Native change: bump `version` in `app.config.ts` → new production build → submit.
- Raise `MOBILE_*_MIN_VERSION` on the server only after the new version is live in both stores.
