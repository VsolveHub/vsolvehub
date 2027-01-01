"""Settings shared by every Vsolve Hub backend environment."""

from pathlib import Path

import environ
from corsheaders.defaults import default_headers

from config.settings.guards import (
    WITHDRAWAL_FEE_UNSET,
    guard_payout_account_cooling,
    guard_payout_clearing,
    guard_payout_minimum,
    guard_withdrawal_limits,
)

BASE_DIR = Path(__file__).resolve().parents[2]

env = environ.Env(
    DJANGO_DEBUG=(bool, False),
    API_DOCS_ENABLED=(bool, False),
    SECURE_HSTS_SECONDS=(int, 0),
)

SECRET_KEY = env("DJANGO_SECRET_KEY", default="unsafe-development-only")
DEBUG = env.bool("DJANGO_DEBUG")
ALLOWED_HOSTS = env.list("DJANGO_ALLOWED_HOSTS", default=["localhost", "127.0.0.1"])
CSRF_TRUSTED_ORIGINS = env.list("DJANGO_CSRF_TRUSTED_ORIGINS", default=[])
CORS_ALLOWED_ORIGINS = env.list("CORS_ALLOWED_ORIGINS", default=[])
CORS_ALLOW_CREDENTIALS = True
CORS_ALLOW_HEADERS = (*default_headers, "idempotency-key", "x-assistant-token", "x-vsolve-app")
# A browser hides every response header outside the CORS safelist from JavaScript,
# and `Date` is not on that safelist.  Shared countdown calibration reads it on every
# response, so leaving it unexposed makes each offer, undo, hold and OTP deadline
# measure against the device clock with no error state to reveal it.
CORS_EXPOSE_HEADERS = env.list("CORS_EXPOSE_HEADERS", default=["Date"])
CORS_URLS_REGEX = r"^/api/.*$"

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "corsheaders",
    "django_filters",
    "drf_spectacular",
    "rest_framework",
    "apps.health",
    "apps.legal",
    "apps.foundation",
    "apps.identity",
    "apps.carts",
    "apps.assignments",
    "apps.commerce",
    "apps.fulfilment",
    "apps.cases",
    "apps.payouts",
    "apps.notifications",
    "apps.catalog",
    "apps.pricing",
    "apps.locations",
    "apps.partners",
    "apps.requirements",
    "apps.ratings",
    "apps.listings",
    "apps.rental",
    "apps.stay",
    "apps.wallet",
    "apps.loyalty",
    "apps.ops_reports",
    "apps.mobile",
    "apps.stories",
    "apps.rides",
    "apps.shared_trips",
    "apps.assistant",
]

MIDDLEWARE = [
    "common.observability.middleware.RequestIdMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    # Ahead of SessionMiddleware so its response hook runs afterwards and can
    # re-issue the sign-out Set-Cookie with the Secure flag Django's own
    # delete omits. See apps.identity.middleware.
    "apps.identity.middleware.ClearAuthCookiesMiddleware",
    "apps.mobile.middleware.BearerAwareSessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

_TEMPLATE_DIRS: list[Path] = []

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": _TEMPLATE_DIRS,
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

DATABASES = {
    "default": env.db(
        "DATABASE_URL",
        default="postgresql://vsolve:vsolve-local-only@127.0.0.1:15432/vsolve",
    ),
}
DATABASES["default"]["CONN_MAX_AGE"] = 60
DATABASES["default"]["CONN_HEALTH_CHECKS"] = True

CACHES = {
    "default": {
        "BACKEND": "django_redis.cache.RedisCache",
        "LOCATION": env("REDIS_URL", default="redis://127.0.0.1:56379/0"),
        "OPTIONS": {
            "CLIENT_CLASS": "django_redis.client.DefaultClient",
            "SOCKET_CONNECT_TIMEOUT": 2,
            "SOCKET_TIMEOUT": 2,
        },
    },
}

AUTH_PASSWORD_VALIDATORS = [
    {
        "NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.MinimumLengthValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.CommonPasswordValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.NumericPasswordValidator",
    },
]

LANGUAGE_CODE = "en-in"
TIME_ZONE = "Asia/Kolkata"
USE_I18N = True
USE_TZ = True

STATIC_URL = "/static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
MEDIA_URL = "/media/"
MEDIA_ROOT = BASE_DIR / "media"

# --- Cloudflare R2 --------------------------------------------------------------------------------
# Every stored file lives in R2 once these are set. Two buckets:
# - public:  photos guests see (stays, rentals, reviews), served from R2_PUBLIC_BASE_URL unsigned.
# - private: résumés and every private document (KYC, crew IDs, job evidence, attachments), only
#            ever reached through short-lived signed links. The document "buckets" named further
#            down become folders inside it.
# Unset (local development, tests), files stay on this machine's disk exactly as before.
R2_ACCOUNT_ID = env("R2_ACCOUNT_ID", default="")
R2_ACCESS_KEY_ID = env("R2_ACCESS_KEY_ID", default="")
R2_SECRET_ACCESS_KEY = env("R2_SECRET_ACCESS_KEY", default="")
R2_PUBLIC_BUCKET = env("R2_PUBLIC_BUCKET", default="")
R2_PUBLIC_BASE_URL = env("R2_PUBLIC_BASE_URL", default="").rstrip("/")
R2_PRIVATE_BUCKET = env("R2_PRIVATE_BUCKET", default="")
R2_ENDPOINT_URL = f"https://{R2_ACCOUNT_ID}.r2.cloudflarestorage.com" if R2_ACCOUNT_ID else ""
R2_CREDENTIALS_CONFIGURED = bool(R2_ACCOUNT_ID and R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY)
R2_PUBLIC_ENABLED = R2_CREDENTIALS_CONFIGURED and bool(R2_PUBLIC_BUCKET and R2_PUBLIC_BASE_URL)
R2_PRIVATE_ENABLED = R2_CREDENTIALS_CONFIGURED and bool(R2_PRIVATE_BUCKET)
#: How long a signed link to a private file stays valid.
R2_PRIVATE_URL_TTL_SECONDS = env.int("R2_PRIVATE_URL_TTL_SECONDS", default=300)

_R2_CONNECTION = {
    "access_key": R2_ACCESS_KEY_ID,
    "secret_key": R2_SECRET_ACCESS_KEY,
    "endpoint_url": R2_ENDPOINT_URL,
    "region_name": "auto",
    "signature_version": "s3v4",
    # Never overwrite: every upload gets a fresh random name, and a clash must not replace a photo.
    "file_overwrite": False,
    "default_acl": None,
}
STORAGES = {
    "default": (
        {
            "BACKEND": "storages.backends.s3.S3Storage",
            "OPTIONS": {
                **_R2_CONNECTION,
                "bucket_name": R2_PUBLIC_BUCKET,
                "custom_domain": R2_PUBLIC_BASE_URL.split("://", 1)[-1],
                "url_protocol": "https:",
                "querystring_auth": False,
            },
        }
        if R2_PUBLIC_ENABLED
        else {"BACKEND": "django.core.files.storage.FileSystemStorage"}
    ),
    "private": (
        {
            "BACKEND": "storages.backends.s3.S3Storage",
            "OPTIONS": {
                **_R2_CONNECTION,
                "bucket_name": R2_PRIVATE_BUCKET,
                "location": "files",
                "querystring_auth": True,
                "querystring_expire": R2_PRIVATE_URL_TTL_SECONDS,
            },
        }
        if R2_PRIVATE_ENABLED
        else {
            "BACKEND": "django.core.files.storage.FileSystemStorage",
            "OPTIONS": {"location": BASE_DIR / "private-media", "base_url": "/private-media/"},
        }
    ),
    "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
}

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
AUTH_USER_MODEL = "identity.User"

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "apps.identity.authentication.RevocableSessionAuthentication",
    ],
    "DEFAULT_PERMISSION_CLASSES": [
        "rest_framework.permissions.IsAuthenticated",
    ],
    "DEFAULT_FILTER_BACKENDS": [
        "django_filters.rest_framework.DjangoFilterBackend",
    ],
    "DEFAULT_RENDERER_CLASSES": [
        "rest_framework.renderers.JSONRenderer",
    ],
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    "EXCEPTION_HANDLER": "common.errors.handler.api_exception_handler",
    "NON_FIELD_ERRORS_KEY": "non_field_errors",
    "DEFAULT_THROTTLE_RATES": {
        # The public Contact form opens an Operations case per message. A person writes a few;
        # a script writes hundreds. Keyed per IP, since most senders are signed out.
        "contact_message": "5/hour",
        # The public booking status link (`carts.tracking`), keyed per IP. Far above anyone
        # refreshing their own booking; far below what guessing a 50-bit code would need.
        "booking_status_link": "60/min",
        # "Yes, I will wait" from the status link: one tap per visit, so a tight limit.
        "booking_status_answer": "10/min",
        "geocoding": "30/min",
        # `GET /api/v1/search/`, keyed per IP. A person typing or speaking a query runs a handful
        # a minute; the app debounces. The cost is one in-memory pass over the catalogue.
        "search": "60/min",
        "partner_coverage_preview": "60/min",
        # The Partner's own "Add PIN code" (`partners.views.area_pins`): a few taps a session;
        # an add may ask the geocoder, so a script cannot run up Google charges.
        "partner_area_pins": "30/min",
        # The pay box (`commerce.views.PaymentPreviewView`), keyed per customer. Far above anyone
        # flipping switches on a pay screen; low enough that coupon codes cannot be guessed.
        "payment_preview": "30/min",
        # Place suggestions while typing (billed per request); signed-in riders only.
        "places": "90/min",
        # One details call per pick, so far below typing; a script cannot run up Google charges.
        "place_details": "20/min",
        "serviceability": "60/min",
        # M2 abuse controls (`M2-BE-803`), enforced by `common.throttling.ScopedWriteThrottle`
        # and keyed per authenticated user.
        #
        # Every rate below is a **ceiling on abuse, not a pacing limit**: each is set well above
        # what the fastest honest use of the screen behind it can produce, so a real Customer or
        # vendor never meets one, and a script does. Setting them near honest use would produce a
        # steady drip of 429s on the busiest legitimate accounts, which is how a rate limit gets
        # turned off in production.
        #
        # These are operational limits, not commercial policy, so they are code and not
        # `M2VariantConfiguration` — nothing here is an owner decision and nothing fails closed on
        # them being absent (a scope with no rate is simply not enforced by DRF).
        #
        # Registration: a vendor requesting capabilities and submitting applications. Low, because
        # the honest act happens a handful of times in an onboarding session and the abusive one
        # enumerates variants.
        "m2_partner_registration": "20/hour",
        # Uploads: one presign plus one finalize per file, and `MAXIMUM_ATTACHMENTS_PER_REQUIREMENT`
        # is 12. Sixty an hour covers several requirements' worth of retried photographs on a bad
        # connection and stops a loop that mints signed URLs.
        "m2_attachment_upload": "60/hour",
        # Clarification: the per-thread cap in `proposals.ask_question` is the real control (a rate
        # cannot express "three unanswered"). This is the second layer, against a script writing to
        # many threads at once.
        "m2_clarification": "60/hour",
        # Money: every checkout creation, on every product. Deliberately the tightest scope here.
        # A Customer taps pay once and retries a handful of times when a bank is slow; nothing
        # honest needs thirty in an hour, and a payment-creation loop is both a cost and a way to
        # fill the provider's books with orphaned orders.
        "m2_money": "30/hour",
        # A vendor answering enquiries, offers and proposals. Generous: a busy lead on a good day
        # genuinely answers a great many offers, and throttling that would cost real supply.
        "m2_partner_response": "300/hour",
        # Marking notifications read. Generous because it is one write per notice opened and a
        # busy day legitimately produces a lot of them; the polled feed and badge reads are
        # exempt through `ThrottledWriteMixin`, which is what keeps this scope affordable.
        "m2_notification_read": "300/hour",
        # A Customer acting on quotes: selection, rejection, revalidation. The non-responsive
        # rejection path is here, and it is the one worth naming — it reopens a quote slot each
        # time, so a loop on it churns real vendors' invitations.
        "m2_quote_action": "120/hour",
        # Each submission creates a RazorpayX contact and fund account and restarts cooling.
        "payout_account": "10/hour",
        # Two photos and one submit per try, so this is about twenty tries.
        "driving_licence": "60/hour",
        # Six photos, a record and a code for each handover, with room to retake them.
        "vehicle_handover": "240/hour",
        # Withdraw taps. The daily limit is the real rule; this only stops a loop hammering it.
        "payout_withdrawal": "20/hour",
        # Rides price checks: each costs a Geocoding call and up to two Routes calls.
        "rides_quotes": "20/min",
        # Shared trips: planning a journey costs up to seven Routes calls.
        "shared_trip_plan": "20/min",
        "shared_trip_message": "60/min",
        # AI booking assistant. Every message is a paid model call, and these routes are open to
        # signed-out visitors, so they are keyed per user when signed in and per IP otherwise.
        # A real booking conversation is 10 to 20 messages; nobody honest starts 20 chats an hour.
        "assistant_conversation": "20/hour",
        "assistant_message": "120/hour",
    },
}

# M1 operational limits.  These are server-authoritative and deliberately
# separate from editable commercial configuration such as tax and platform fee.
M1_PARTNER_SEARCH_TIMEOUT_SECONDS = 180
# The payment window for rentals, stays and other one-off payments.
M1_PAYMENT_WINDOW_SECONDS = 300
# How long an unpaid wallet top-up stays open. Longer than a booking because it holds nobody's time
# or stock; long enough to finish a slow bank page or retry a declined card.
WALLET_TOP_UP_WINDOW_SECONDS = 1800
# How long a professional found for a home-visit booking is held for the Customer to pay (owner
# decision 2026-11-29: 10 minutes; 5 left too many found professionals released unpaid). The
# checkout and its payment follow this hold, so they expire with it. Tunable per environment.
M1_BOOKING_HOLD_SECONDS = env.int("M1_BOOKING_HOLD_SECONDS", default=600)
M1_TODAY_LEAD_TIME_MINUTES = 120
M1_SCHEDULED_MAX_DAYS = 7
M1_ARRIVAL_WINDOW_MINUTES = 60
# Duration-aware arrival windows (spec §4). A 60-minute grid offered for every
# service promises a 40-minute switch repair the same vagueness as a 3-hour deep
# clean. Three tiers rather than a continuous function of duration, so a 41- and a
# 44-minute job never render visibly different grids for a difference nobody asked
# about. Widths are the grid step as well as the window, so slots stay contiguous.
# 45: at or under three quarters of an hour the visit is short enough that half an
# hour of arrival vagueness is already most of the job — offer a tighter promise.
M1_ARRIVAL_WINDOW_SHORT_THRESHOLD_MINUTES = 45
# 120: past two hours the visit dominates the day, and a one-hour promise the
# partner cannot honour after a long preceding job is worse than an honest two.
M1_ARRIVAL_WINDOW_LONG_THRESHOLD_MINUTES = 120
M1_ARRIVAL_WINDOW_SHORT_MINUTES = 30
# The standard tier is today's flat M1_ARRIVAL_WINDOW_MINUTES, kept identical so
# the ordinary catalog's grid is unchanged by the tiering.
M1_ARRIVAL_WINDOW_STANDARD_MINUTES = 60
M1_ARRIVAL_WINDOW_LONG_MINUTES = 120
M1_WINDOW_TOKEN_TTL_SECONDS = 15 * 60
# Partner offer event stream (contracts/proposals/partner-offer-events.md).
# 2: the offer clock is M1_PARTNER_OFFER_TIMEOUT_SECONDS (45), so a two-second
# poll costs a partner at most 4% of their window — small next to the seconds a
# human takes to read the card, and cheap enough to hold open.
M1_OFFER_STREAM_POLL_SECONDS = 2
# 300: every open stream occupies one WSGI worker thread for its whole life, so
# the connection is capped rather than held forever and `EventSource` reconnects
# on its own. Five minutes bounds a leaked connection's cost without making
# reconnects frequent enough to matter.
M1_OFFER_STREAM_MAX_SECONDS = 300
# 30: an offer created between the client's list fetch and its stream connecting
# belongs to neither, so a connection replays this far back. Clients de-duplicate
# on `offer_id`; the contract document says so.
M1_OFFER_STREAM_REPLAY_SECONDS = 30
M1_QUOTE_TTL_SECONDS = 15 * 60
M1_PARTNER_OFFER_TIMEOUT_SECONDS = 45
M1_INSTANT_OFFER_TIMEOUT_SECONDS = 30
M1_INSTANT_RADII_KM = (2, 4, 6)
M1_PARTNER_SEARCH_CANDIDATE_LIMIT = 3
M1_PARTNER_UNDO_TIMEOUT_SECONDS = 120
M1_CART_ITEM_LIMIT = env.int("M1_CART_ITEM_LIMIT", default=50)
M1_FULFILMENT_UNIT_LIMIT = env.int("M1_FULFILMENT_UNIT_LIMIT", default=20)
M1_CONCURRENT_PARTNER_LIMIT = 2
M1_SEQUENTIAL_UNIT_MAX_MINUTES = 240
M1_FULFILMENT_PLAN_LIMIT = 3
M1_FULFILMENT_PLAN_TTL_SECONDS = 15 * 60
# Dynamic reachability (spec 2026-08-07-work-based-slot-booking-design.md §7)
# replaces the flat M1_TODAY_LEAD_TIME_MINUTES for slots where a partner has a
# usable location fix. M1_TODAY_LEAD_TIME_MINUTES stays as the fallback ceiling
# for an area with nobody reachably located.
M1_COMMIT_WINDOW_MINUTES = 15
M1_DEFAULT_TRAVEL_MINUTES = 30
# Reservations occupy the visit plus this gap, so a Partner is never offered two
# jobs back to back with no travel time between them (spec §5, D7).
M1_TURNAROUND_MINUTES = 20

# M1 booking-fulfilment clocks (05-initial-configuration.md).
M1_LATE_ARRIVAL_GRACE_MINUTES = 15
M1_CUSTOMER_WAIT_MINUTES = 10
M1_CUSTOMER_CONTACT_ATTEMPT_MINUTES = (0, 5)
M1_START_OTP_TTL_SECONDS = 5 * 60
M1_START_OTP_MAX_ATTEMPTS = 5
# Server-clock gates on a booked visit (`apps.fulfilment.gates`), all measured from
# `Booking.scheduled_start`. 120: the exact address, pin and Customer contact reach the
# assigned Partner two hours out — the M2 visit contact rung uses the same horizon — so a
# Partner with days of lead time holds neither a door to knock on nor a number to call.
M1_ADDRESS_UNLOCK_MINUTES = env.int("M1_ADDRESS_UNLOCK_MINUTES", default=120)
# 60: "On the way" opens an hour out; earlier than that a Partner is not travelling to
# this job, and an early en-route tells the Customer something untrue.
M1_EN_ROUTE_OPENS_MINUTES = env.int("M1_EN_ROUTE_OPENS_MINUTES", default=60)
# 30: "Arrived" opens half an hour before the start. Arrival drives the start code and
# the after-arrival cancellation band, so it must not be claimable from across town.
M1_ARRIVAL_OPENS_MINUTES = env.int("M1_ARRIVAL_OPENS_MINUTES", default=30)

# The visit clock (`apps.fulfilment.visit_clock`). Owner-approved on 30 November 2026: a booked
# visit nobody started is cancelled as a partner no-show with a full refund at the end of its
# day. Owner, 9 December 2026: only 5 missed visits **in a row** (none shown up to in between,
# inside the window) pause the partner from instant and same-day offers, for 2 days, and send
# them to Operations for review (`partners.standing.visit_no_show_consequence`).
#: A no-show is settled no sooner than this long after the visit was declared late, so a visit
#: booked late in the evening still gets a real wait before the end of its day closes it.
M1_NO_SHOW_MIN_HOURS_AFTER_LATE = env.int("M1_NO_SHOW_MIN_HOURS_AFTER_LATE", default=2)
M1_NO_SHOW_WINDOW_DAYS = env.int("M1_NO_SHOW_WINDOW_DAYS", default=30)
M1_NO_SHOW_PAUSE_AT = env.int("M1_NO_SHOW_PAUSE_AT", default=5)
M1_NO_SHOW_PAUSE_DAYS = env.int("M1_NO_SHOW_PAUSE_DAYS", default=2)
M1_NO_SHOW_REVIEW_AT = env.int("M1_NO_SHOW_REVIEW_AT", default=5)
#: A visit arrived at or started this long ago with no completion report goes to Operations.
#: Never closed automatically: work may have been done and money may be owed.
M1_VISIT_STUCK_AFTER_HOURS = env.int("M1_VISIT_STUCK_AFTER_HOURS", default=6)
#: The local hour from which a partner is asked to confirm tomorrow's visits.
M1_CONFIRM_TOMORROW_LOCAL_HOUR = env.int("M1_CONFIRM_TOMORROW_LOCAL_HOUR", default=19)
#: A visit still unconfirmed this many hours before it starts goes to Operations to call the
#: partner (`sweep_unacknowledged_assignments`).
M1_UNCONFIRMED_VISIT_FLAG_HOURS = env.int("M1_UNCONFIRMED_VISIT_FLAG_HOURS", default=3)
# Running late and asking for more time (`apps.fulfilment.more_time`). Owner-approved on
# 1 December 2026: a late partner is never simply locked out — the Customer decides whether to
# wait, and the end-of-day no-show stays the backstop.
#: How much later than the promised arrival the partner may say they will come, in one ask.
M1_MORE_TIME_MAX_MINUTES = env.int("M1_MORE_TIME_MAX_MINUTES", default=60)
#: The choices the partner is offered, in minutes, up to the maximum above.
M1_MORE_TIME_STEP_MINUTES = env.int("M1_MORE_TIME_STEP_MINUTES", default=15)
#: After an agreed new time, "On my way" and "Arrived" stay open this much longer.
M1_MORE_TIME_GRACE_MINUTES = env.int("M1_MORE_TIME_GRACE_MINUTES", default=15)
#: How long the Customer has to answer "they can reach by 11:15, will you wait?".
M1_MORE_TIME_REPLY_MINUTES = env.int("M1_MORE_TIME_REPLY_MINUTES", default=15)
#: How many times a partner may ask for more time on one visit.
M1_MORE_TIME_MAX_ASKS = env.int("M1_MORE_TIME_MAX_ASKS", default=2)
#: A partner who hands a job back too late for a replacement search: the Customer picks a new
#: time or a refund for this long, then is refunded in full automatically.
M1_CANT_COME_CHOICE_HOURS = env.int("M1_CANT_COME_CHOICE_HOURS", default=2)
#: A partner not "On my way" this long before an advance visit gets a firm reminder; at the start
#: time Operations is asked to call them and the Customer is told we are checking.
M1_SET_OFF_REMINDER_MINUTES = env.int("M1_SET_OFF_REMINDER_MINUTES", default=15)
# 30: arrival (and en route) stay open until the scheduled end plus this grace, so a
# late Partner can still arrive and finish rather than strand a paid visit.
M1_ARRIVAL_CLOSE_GRACE_MINUTES = env.int("M1_ARRIVAL_CLOSE_GRACE_MINUTES", default=30)
# 60: what "nearing deadline" means on the Operations home screen. An hour is the point a case
# stops being something to schedule and starts being something to pick up now.
M1_CASE_DUE_SOON_MINUTES = 60
M1_COMPLETION_RESPONSE_HOURS = 24
M1_QUALITY_DISPUTE_WINDOW_HOURS = 72
M1_SCOPE_AMENDMENT_RESPONSE_MINUTES = 30
# The earliest a Customer may move a visit to. Mirrors the fee ladder's two-hour boundary below,
# which the frozen configuration already treats as "too close to the visit to change for free".
# A guard that only required a *future* time let a Customer 24h out drop the visit to twenty
# minutes away, make the Partner unreachably late, and waive their own cancellation fee.
M1_RESCHEDULE_MIN_NOTICE_MINUTES = 120
# 4: how long before the visit a Customer may still move it, free of charge.
#
# Deliberately its own number rather than "whatever the free cancellation band is". Reschedule
# used to piggyback on the fee ladder's 24-hour boundary, which made a visit fourteen hours out
# unmovable — and pushed a Customer who only wanted a different time into cancelling and paying
# a fee to rebook the same work. The two decisions are not the same: cancelling releases the
# Partner and loses the job, while rescheduling keeps both and only re-times them, so it can be
# allowed far closer to the visit than a fee-free cancellation can.
#
# Four hours, not less, because a reschedule is a re-booking: the original Partner is preferred
# but a new one may have to be found, and inside four hours there is not enough of the working
# day left to find anybody. Past this point the honest answer is to cancel under the fee ladder.
M1_RESCHEDULE_FREE_NOTICE_HOURS = 4
# Post-payment Partner recovery. 60: the search stops this long before the visit, so a Customer
# who is going to be refunded finds out with an hour to make other plans rather than at the door.
M1_REPLACEMENT_DEADLINE_MINUTES = env.int("M1_REPLACEMENT_DEADLINE_MINUTES", default=60)
# 180: inside three hours of the visit the search cycles candidates faster, because a silent
# Partner is the expensive case — three of them at the full 45-second offer clock burns most of
# the remaining time. Eligibility is never relaxed; a Partner who does not offer the variant
# still cannot do the job. Only the clock moves.
M1_REPLACEMENT_URGENT_MINUTES = env.int("M1_REPLACEMENT_URGENT_MINUTES", default=180)
# 30: two thirds of M1_PARTNER_OFFER_TIMEOUT_SECONDS. Still long enough for a Partner with the
# app open to read the job and answer, short enough that three candidates fit in 90 seconds.
M1_REPLACEMENT_URGENT_OFFER_TTL_SECONDS = env.int(
    "M1_REPLACEMENT_URGENT_OFFER_TTL_SECONDS", default=30
)
M1_CANCELLATION_BAND_MORE_THAN_24H = "more-than-24-hours"
M1_CANCELLATION_BAND_24_TO_2H = "24-to-2-hours"
M1_CANCELLATION_BAND_LESS_THAN_2H = "less-than-2-hours"
M1_CANCELLATION_BAND_VERIFIED_ARRIVAL = "verified-arrival"
#: GST inside the crew booking fee (Rs 50 per worker per day), in basis points. Worked out once on
#: the whole fee, so Rs 600 carries Rs 91.53 and not four times Rs 22.88.
BOOKING_FEE_GST_BASIS_POINTS = 1_800

SPECTACULAR_SETTINGS = {
    "TITLE": "Vsolve Hub API",
    "DESCRIPTION": "Authoritative API for Vsolve Hub customer, partner and operations clients.",
    "VERSION": "1.182.0",
    "SERVE_INCLUDE_SCHEMA": False,
    "SCHEMA_PATH_PREFIX": r"/api/v1",
    "COMPONENT_SPLIT_REQUEST": True,
    "SORT_OPERATIONS": True,
    "POSTPROCESSING_HOOKS": [
        "drf_spectacular.hooks.postprocess_schema_enums",
        "common.schema.publish_parameter_enum_components",
    ],
    # Every choice set that shares a field name with another must be named here.
    # Left to itself the generator resolves a collision by hashing — `Status7a2Enum`,
    # `Kind0bfEnum` — and those names reach the published contract and the generated
    # TypeScript client, where they mean nothing to a reader and change whenever an
    # unrelated model adds a choice.
    "ENUM_NAME_OVERRIDES": {
        "CommercialAmountBasisEnum": "apps.requirements.models.CommercialPolicy.AmountBasis",
        "CommercialPolicyTaxBasisEnum": "apps.requirements.models.CommercialPolicy.TaxBasis",
        "CommercialSupplierOfRecordEnum": (
            "apps.requirements.models.CommercialPolicy.SupplierOfRecord"
        ),
        # Where a Customer's refund is, per visit (1.164.0). Not the `Refund` row's own status.
        "RefundStateEnum": "apps.commerce.services.refund_summary.RefundState",
        "PartnerApplicationStatusEnum": "apps.partners.models.PartnerApplication.Status",
        "PartnerAreaPinOutcomeEnum": "apps.partners.services.area_pins.AreaPinOutcome",
        # Shared by the Operations queue row and the Partner's own work requests (1.138.0); pinned
        # so the second use does not rename it to a positional `Status…Enum`.
        "OperationsCapabilityStatusEnum": "apps.partners.models.PartnerCapability.Status",
        "WorkKindEnum": "apps.partners.capabilities.WORK_KIND_CHOICES",
        "PartnerImportModeEnum": "apps.partners.serializers.directory.PARTNER_IMPORT_MODES",
        "PartnerImportRowStatusEnum": (
            "apps.partners.serializers.directory.PARTNER_IMPORT_ROW_STATUSES"
        ),
        "RevisionRequestStatusEnum": "apps.requirements.models.RevisionRequest.Status",
        "RevisionRequestReasonCodeEnum": "apps.requirements.models.RevisionRequest.ReasonCode",
        "PartnerDocumentKindEnum": "apps.partners.models.PartnerDocument.Kind",
        # Named when the Partner directory added a second serializer over `PartnerDocument`.
        # Two `status` fields on one model made the generator disambiguate both, renaming
        # `PartnerDocumentStatusEnum` to a positional `StatusD12Enum` and breaking the partner
        # app's documents step — the same silent-rename trap as `CompletionResponseDecisionEnum`
        # below.
        "PartnerDocumentStatusEnum": "apps.partners.models.PartnerDocument.Status",
        # Crew identity documents, added with the crew-verification surface. `kind` and `status`
        # each already existed on several models, so without these the generator emits positional
        # `Kind461Enum` / `StatusD62Enum` — names that shift the next time any unrelated model
        # gains a `kind`, silently renaming a component both frontends import.
        "CrewDocumentKindEnum": "apps.partners.models.CrewDocument.Kind",
        "CrewDocumentStatusEnum": "apps.partners.models.CrewDocument.Status",
        # The platform-feedback chip vocabulary. `code` is a common field name, so without this
        # the generator emits a positional `CodeF25Enum` that shifts whenever any unrelated model
        # gains a `code` choice set — silently renaming a component both frontends import.
        "PlatformFeedbackTagEnum": "apps.ratings.models.PlatformFeedback.Tag",
        # Who answers the booking chat. `mode` already names other choice sets, so without this
        # the generator emits a positional `Mode...Enum` that both frontends would import.
        "AssistantModeEnum": "apps.assistant.modes.AssistantMode",
        # Web push subscriptions (customer and partner share this set). The mobile app's
        # `PushDevice.platform` is a second `platform` choice set; without this the web one is
        # renamed to a hashed `Platform798Enum`.
        "PlatformEnum": "apps.notifications.models.CustomerPushSubscription.Platform",
        "QuoteLineKindEnum": "apps.carts.models.QuoteLine.Kind",
        "PrivacyRequestKindEnum": "apps.identity.models.PrivacyRequest.Kind",
        # Pinned when the Operations privacy queue (1.102.0) reused this choice set under another
        # `status` field, which would otherwise rename it to a positional `Status…Enum`.
        "PrivacyStatusEnum": "apps.identity.models.PrivacyRequest.Status",
        "ScopeAmendmentStatusEnum": "apps.fulfilment.models.ScopeAmendment.Status",
        "ScopeAmendmentLineKindEnum": "apps.fulfilment.models.ScopeAmendmentLine.Kind",
        "WorkTaskKindEnum": "apps.fulfilment.models.WorkTask.Kind",
        "WorkEvidenceKindEnum": "apps.fulfilment.models.WorkEvidence.Kind",
        "WorkOutcomeEnum": "apps.fulfilment.models.WorkOutcome.Outcome",
        # Running late (1.123.0): `status` is the most reused field name, so named on arrival.
        "MoreTimeRequestStatusEnum": "apps.fulfilment.models.MoreTimeRequest.Status",
        "MoreTimeAskedByEnum": "apps.fulfilment.models.MoreTimeRequest.AskedBy",
        "MoreTimeAnsweredViaEnum": "apps.fulfilment.models.MoreTimeRequest.AnsweredVia",
        "MoreTimeBlockEnum": "apps.fulfilment.models.MoreTimeBlock",
        "BookingStatusEnum": "apps.commerce.models.Booking.Status",
        "ModeEnum": "apps.carts.models.ServiceCompatibilityRule.Mode",
        # Pinned when the host's enquiry view (with the guest's contact) became a second
        # serializer over `StayEnquiry`; without it the enum was renamed to a positional name.
        "StayEnquiryStatusEnum": "apps.stay.models.StayEnquiry.Status",
        # Named so the *existing* `DecisionEnum` keeps its name. Adding a second `decision`
        # field made the generator disambiguate both, silently renaming a component the admin
        # app already imported — a published rename is a breaking change, and a new model is
        # not a reason to inflict one on an existing consumer.
        "CompletionResponseDecisionEnum": "apps.fulfilment.models.CompletionResponse.Decision",
        # B9/B10 choice sets. Same reasoning as above — `status` and `kind` are the two most
        # reused field names in the schema, so every new one has to be named on arrival.
        "OperationsCaseKindEnum": "apps.cases.models.OperationsCase.Kind",
        "OperationsCaseStatusEnum": "apps.cases.models.OperationsCase.Status",
        "OperationsCaseSeverityEnum": "apps.cases.models.OperationsCase.Severity",
        "OperationsCaseTeamEnum": "apps.cases.models.OperationsCase.Team",
        "OperationsCaseEventKindEnum": "apps.cases.models.OperationsCaseEvent.Kind",
        "LedgerEntryKindEnum": "apps.payouts.models.PartnerLedgerEntry.Kind",
        "LedgerEntryStatusEnum": "apps.payouts.models.PartnerLedgerEntry.Status",
        "PayoutAccountStatusEnum": "apps.payouts.models.PartnerPayoutAccount.Status",
        "PayoutBatchStatusEnum": "apps.payouts.models.PayoutBatch.Status",
        "PayoutBatchItemStatusEnum": "apps.payouts.models.PayoutBatchItem.Status",
        # Partner withdrawals (1.85.0). `kind`, `status` and `reason` are all reused field names,
        # so each new choice set is named here rather than left to a positional hash.
        "PayoutBatchKindEnum": "apps.payouts.models.PayoutBatch.Kind",
        "PayoutBatchApprovalBasisEnum": "apps.payouts.models.PayoutBatch.ApprovalBasis",
        "PayoutAuditEventTypeEnum": "apps.payouts.models.PayoutAuditEvent.EventType",
        "PartnerLedgerSourceTypeEnum": "apps.payouts.ledger_sources.SOURCE_TYPES",
        "PayoutAuditActorRoleEnum": "apps.payouts.models.PayoutAuditEvent.ActorRole",
        "PartnerWithdrawalStatusEnum": "apps.payouts.serializers.WITHDRAWAL_STATUSES",
        "WithdrawalRefusalReasonEnum": "apps.payouts.services.WITHDRAWAL_REFUSAL_REASONS",
        "WithdrawalReviewReasonEnum": "apps.payouts.services.WITHDRAWAL_REVIEW_REASONS",
        "KillSwitchScopeEnum": "apps.notifications.models.KillSwitch.Scope",
        "NotificationChannelEnum": "apps.notifications.models.NotificationIntent.Channel",
        "NotificationIntentStatusEnum": "apps.notifications.models.NotificationIntent.Status",
        "NotificationDeliveryStatusEnum": "apps.notifications.models.NotificationDelivery.Status",
        # M2. Same reasoning again: `status` is the most reused field name in the schema, and an
        # unnamed choice set is published as a positional `StatusD6aEnum` whose digits move the
        # next time an unrelated app adds a `status`. Naming all four now — not only the two that
        # collided today — keeps a future M2 serializer from renaming a component the frontend
        # has already imported.
        "RequirementStatusEnum": "apps.requirements.models.CustomerRequirement.Status",
        "VendorInvitationStatusEnum": "apps.requirements.models.VendorInvitation.Status",
        "ProposalStatusEnum": "apps.requirements.models.Proposal.Status",
        "ProposalUsabilityEnum": "apps.requirements.models.Proposal.Usability",
        "ProposalTaxBasisEnum": "apps.requirements.models.Proposal.TaxBasis",
        "SiteVisitStatusEnum": "apps.requirements.models.SiteVisit.Status",
        "RequirementAttachmentKindEnum": "apps.requirements.models.RequirementAttachment.Kind",
        "RequirementScanStatusEnum": (
            "apps.requirements.models.RequirementAttachment.ProcessingStatus"
        ),
        # M2 Wave C1, the proposal 0013 registration surface. `business_type` is the collision
        # waiting to happen — it is a name any future customer- or vendor-side model will reuse —
        # and `gate` / `next_action` are named for the same reason the eight above are: an unnamed
        # choice set is published positionally, and the digits move when an unrelated app adds a
        # field with the same name.
        "PartnerBusinessTypeEnum": "apps.partners.models.PartnerBusinessProfile.BusinessType",
        "ProgressiveGateEnum": "apps.partners.gates.ProgressiveGate",
        "GateNextActionEnum": "apps.partners.gates.GateNextAction",
        # M2 Wave C2 — the access, selection and engagement choice sets.
        #
        # `RejectionReasonEnum` is pinned rather than renamed: it was published at 1.22.0 from
        # `Proposal.rejection_reason`, and Wave C2 added a *second* field over the same choice set
        # (`ProposalRejectRequest.reason`). Without this entry the generator resolved the collision
        # positionally to `Reason9ecEnum` — a component whose digits move the next time an
        # unrelated `reason` field appears. Naming it keeps the published name and gives both
        # fields one component.
        "RejectionReasonEnum": "apps.requirements.models.Proposal.RejectionReason",
        # And the one that had to be pinned to stop C2 *renaming* a published component. At 1.23.0
        # `DispatchCommandAudit.Reason` was the only `reason` choice set in the schema, so it
        # published as the bare `ReasonEnum` — which is what
        # `apps/admin/features/dispatch-recovery/model/commands.ts` imports. Adding two more
        # `reason` fields in Wave C2 made the generator disambiguate *all three*, silently renaming
        # it to `DispatchCommandRequestReasonEnum` and breaking an app that had not changed. Caught
        # by `pnpm typecheck` on regeneration; fixed here rather than in the client, because the
        # rename was the defect.
        "ReasonEnum": "apps.assignments.models.DispatchCommandAudit.Reason",
        # The six new status sets. They resolve to these names today because no other model shares
        # the class name, which is exactly the property that stops being true later — the C1 note
        # above is about this and it applies unchanged.
        "QuoteUnlockStatusEnum": "apps.requirements.models.QuoteUnlock.Status",
        "VisitPlanStatusEnum": "apps.requirements.models.VisitPlan.Status",
        "VisitPlanShareStatusEnum": "apps.requirements.models.VisitPlanShare.Status",
        "ProposalSelectionStatusEnum": "apps.requirements.models.ProposalSelection.Status",
        "EngagementStatusEnum": "apps.requirements.models.Engagement.Status",
        "EngagementStageStatusEnum": "apps.requirements.models.EngagementStage.Status",
        # Four sets whose *field* names are the collision risk rather than their model names:
        # `commercial_mode`, `funding_state`, `arrival_method` and `party` are all short, generic
        # and certain to be reused. Named on arrival rather than after a rename breaks a client.
        "EngagementCommercialModeEnum": "apps.requirements.models.Engagement.CommercialMode",
        "EngagementStageFundingStateEnum": (
            "apps.requirements.models.EngagementStage.FundingState"
        ),
        "VisitArrivalMethodEnum": "apps.requirements.models.SiteVisit.ArrivalMethod",
        # The two vocabularies that live in the serializer layer on purpose. The decline reasons
        # are published only on the surface a vendor types into — the same database column also
        # carries system reasons, so constraining the model would refuse the platform's own
        # writes — and the no-show party is a request-shape choice with no column behind it.
        "InvitationDeclineReasonEnum": ("apps.requirements.serializers.INVITATION_DECLINE_REASONS"),
        "VisitNoShowPartyEnum": "apps.requirements.serializers.VISIT_NO_SHOW_PARTIES",
        # M2 Wave C3 — the engagement stage spine and the M2 amendment surface.
        #
        # **`ProcessingStatusEnum` is pinned to stop C3 renaming a published component**, which is
        # the `ReasonEnum` lesson from 1.24.0 arriving a second time.
        # `WorkEvidence.ProcessingStatus`
        # was the only `processing_status` choice set in the schema, so it published as the bare
        # `ProcessingStatusEnum`; adding a second `processing_status` field made the generator
        # disambiguate both and rename it to `WorkEvidenceProcessingStatusEnum` — a break for an
        # M1 client that had not changed. `StageEvidence.ProcessingStatus` is an alias of
        # `RequirementAttachment.ProcessingStatus` rather than a copy for the same reason, which is
        # why `ScanStatusEnum` needs no entry here: there is still exactly one such choice set.
        "ProcessingStatusEnum": "apps.fulfilment.models.WorkEvidence.ProcessingStatus",
        # The four genuinely new choice sets. `kind`, `reason_code` and `outcome` are all names
        # another app will reuse, so they are named on arrival rather than after a rename breaks a
        # client — the standing rule since the C1 note above.
        "StageEvidenceKindEnum": "apps.requirements.models.StageEvidence.Kind",
        "EngagementAmendmentKindEnum": "apps.requirements.models.EngagementAmendment.Kind",
        "StageDisputeReasonEnum": "apps.requirements.serializers.STAGE_DISPUTE_REASONS",
        "StageDisputeOutcomeEnum": "apps.requirements.serializers.STAGE_DISPUTE_OUTCOMES",
        # M2 Wave C3.5 — the material line, the no-show vocabulary and the question direction.
        #
        # `kind` is now the most contested field name in the schema — eleven choice sets share it —
        # so a twelfth goes in this table on arrival rather than after a rename breaks a client.
        # The other two are serializer-layer vocabularies, published for the same reason
        # `InvitationDeclineReasonEnum` is: the model column also carries the platform's own writes
        # and constraining it would refuse them.
        "EngagementStageKindEnum": "apps.requirements.models.EngagementStage.Kind",
        "VisitNoShowReasonEnum": "apps.requirements.serializers.VISIT_NO_SHOW_REASONS",
        "QuestionAskerRoleEnum": "apps.requirements.selectors.QUESTION_ASKER_ROLES",
        # M2 Wave C2R — the rate-card A3 front door (revision 4).
        #
        # Two more `status` sets and two more `reason_code` ones. `status` is the most reused field
        # name in the schema and `reason_code` is now second, so both go in on arrival: an unnamed
        # set publishes positionally and its digits move the next time an unrelated app adds a
        # field with the same name, which is the failure the 1.24.0 `ReasonEnum` note records.
        #
        # The crew no-show **party** deliberately has no entry: it is the same two-value choice set
        # as `VISIT_NO_SHOW_PARTIES`, so the generator resolves both to the already-published
        # `VisitNoShowPartyEnum` and gives the two surfaces one component. Naming a second one here
        # would split it and rename nothing usefully.
        "BookingFeeStatusEnum": "apps.requirements.models.BookingFee.Status",
        "RateCardBookingStatusEnum": "apps.requirements.models.RateCardBooking.Status",
        "CrewOfferDeclineReasonCodeEnum": (
            "apps.requirements.serializers.CREW_OFFER_DECLINE_REASONS"
        ),
        "CrewNoShowReasonCodeEnum": "apps.requirements.serializers.CREW_NO_SHOW_REASONS",
        # M2 Wave C4 — the A3 shift-day.
        #
        # Three more `status` sets, and `status` is still the most contested field name in the
        # schema, so all three are named on arrival rather than after a positional rename breaks a
        # client. The rest are named because their field names — `severity`, `decision`,
        # `response`, `kind`, `shortfall_choice` — are exactly the short generic ones the 1.24.0
        # `ReasonEnum` incident was about.
        "ShiftAttendanceStatusEnum": "apps.requirements.models.ShiftAttendance.Status",
        "DaySettlementStatusEnum": "apps.requirements.models.DaySettlement.Status",
        "SafetyIncidentStatusEnum": "apps.requirements.models.SafetyIncident.Status",
        "SafetyIncidentSeverityEnum": "apps.requirements.serializers.SAFETY_INCIDENT_SEVERITIES",
        "SafetyIncidentReporterRoleEnum": ("apps.requirements.models.SafetyIncident.ReporterRole"),
        "SafetyIncidentDecisionEnum": "apps.requirements.serializers.SAFETY_INCIDENT_DECISIONS",
        "AttendanceResponseEnum": "apps.requirements.serializers.ATTENDANCE_RESPONSES",
        "ShortfallChoiceEnum": "apps.requirements.serializers.SHORTFALL_CHOICES",
        "ShiftExtraKindEnum": "apps.requirements.serializers.SHIFT_EXTRA_KINDS",
        # M2 Wave C5 — the A5 project.
        #
        # Two more `status` sets and one more `kind`, which are the two most contested field names
        # in the schema, so all three are named on arrival rather than after a positional rename
        # breaks a client — the standing rule since the 1.24.0 `ReasonEnum` incident.
        #
        # Nothing is needed for the A5 milestone read even though it publishes `status`, `kind`
        # and `funding_state`: those are `ChoiceField`s over `EngagementStage`'s own choice sets,
        # which are already pinned above, so the generator resolves all three to the components
        # published since 1.24.0 and the project surface reuses them rather than splitting them.
        "ProjectDelayClaimStatusEnum": "apps.requirements.models.ProjectDelayClaim.Status",
        "ProjectTransferStatusEnum": "apps.requirements.models.ProjectTransfer.Status",
        "ProjectDeliverableKindEnum": "apps.requirements.models.ProjectDeliverable.Kind",
        # Stays/rentals and listings moderation status choice sets
        "ModerationStatusEnum": "apps.stay.models.Property.ModerationStatus",
        "ListingModerationStatusEnum": "apps.listings.models.Listing.ModerationStatus",
        # Shared trips and private outstation trips (1.174.0). `status`, `kind`, `side` and `stage`
        # are reused everywhere, so every new set is named, and the two older sets that would have
        # been renamed by them keep the names they were published under.
        "SideEnum": "apps.rental.vehicles.models.LicencePhoto.Side",
        "StageEnum": "apps.carts.tracking.VisitStage.ALL",
        "SharedRideStatusEnum": "apps.shared_trips.models.RideStatus",
        "SharedBookingStatusEnum": "apps.shared_trips.models.BookingStatus",
        "SharedSideEnum": "apps.shared_trips.models.BookingSide",
        "SharedStopUseEnum": "apps.shared_trips.models.StopUse",
        "SharedLuggageEnum": "apps.shared_trips.models.SharedPassenger.Luggage",
        "SharedProblemKindEnum": "apps.shared_trips.models.SharedReport.Kind",
        "SharedReportStatusEnum": "apps.shared_trips.models.SharedReport.Status",
        "SharedDisputeStatusEnum": "apps.shared_trips.models.DisputeStatus",
        "SharedRefundWindowEnum": "apps.shared_trips.rules.RefundWindow",
        "SharedRefundStepEnum": "apps.shared_trips.serializers.REFUND_STEPS",
        "SharedDriverCancelReasonEnum": "apps.shared_trips.serializers.DRIVER_CANCEL_REASONS",
        "OpsSharedRefundStateEnum": "apps.shared_trips.ops_serializers.REFUND_STATES",
        "DrivingPaperStatusEnum": "apps.partners.driving_papers.PAPER_STATES",
        "RoundTripStageEnum": "apps.rides.models.RoundTripStage",
        "RoundTripStepEnum": "apps.rides.engine.ROUND_TRIP_STEPS",
        # A7 rental delivery. The booking status set gained AWAITING_TRANSPORT_QUOTE, which
        # changes its hash name (it was `StatusD8aEnum`, unreferenced by name in the apps), so
        # it is named here once and for good, with the three new choice sets beside it.
        # Pinned so the new `RentalAssetDetail` component doesn't push it to a hash name.
        "RentalAssetModerationStatusEnum": "apps.rental.models.RentalAsset.ModerationStatus",
        "RentalBookingStatusEnum": "apps.rental.models.RentalBooking.Status",
        "RentalBookingModeEnum": "apps.rental.models.RentalBooking.Mode",
        "RentalTransportStatusEnum": "apps.rental.models.RentalTransportRequest.Status",
        "RentalTransportTripEnum": "apps.rental.models.RentalTransportRequest.Trip",
        # Self-drive vehicles.
        "SelfDriveVehicleKindEnum": "apps.rental.vehicles.kinds.VehicleKind",
        "SelfDriveVehicleFuelEnum": "apps.rental.vehicles.models.RentalVehicle.Fuel",
        "SelfDriveVehicleGearboxEnum": "apps.rental.vehicles.models.RentalVehicle.Gearbox",
        "SelfDrivePaperKindEnum": "apps.rental.vehicles.models.VehiclePaper.Kind",
        "DrivingLicenceClassEnum": "apps.rental.vehicles.models.LicenceClass",
        "DrivingLicenceStateEnum": "apps.rental.vehicles.licences.LICENCE_STATES",
        "VehicleRentalEndedByEnum": "apps.rental.vehicles.booking_serializers.ENDINGS",
        "AngleEnum": "apps.rental.vehicles.listings.ANGLES",
        "VehicleHandoverStepEnum": "apps.rental.vehicles.handover.STEPS",
        "VehicleReturnStepEnum": "apps.rental.vehicles.returns.STEPS",
        "VehicleRefundStateEnum": "apps.rental.vehicles.returns.REFUND_STATES",
        "VehicleChargeClaimKindEnum": "apps.rental.vehicles.returns.CLAIM_KINDS",
        "VehicleDisputeReasonEnum": "apps.rental.vehicles.returns.CUSTOMER_REASONS",
        "VehicleCaseKindEnum": "apps.rental.vehicles.models.RentalIncident.Kind",
        "VehicleCaseStatusEnum": "apps.rental.vehicles.models.RentalIncident.Status",
        "VehicleCaseResolutionEnum": "apps.rental.vehicles.models.RentalIncident.Resolution",
        "VehicleReportKindEnum": "apps.rental.vehicles.road.CUSTOMER_KINDS",
        "VehicleExtensionStatusEnum": "apps.rental.vehicles.models.RentalExtension.Status",
        "VehicleFineKindEnum": "apps.rental.vehicles.models.RentalFine.Kind",
        "VehicleFineStatusEnum": "apps.rental.vehicles.models.RentalFine.Status",
        "VehicleHandoverItemEnum": "apps.rental.vehicles.handover.ITEMS",
        "ConditionAnswerEnum": "apps.rental.vehicles.models.ConditionRecord.Answer",
        "ConditionPhotoTakenByEnum": "apps.rental.vehicles.models.ConditionPhoto.TakenBy",
    },
}
API_DOCS_ENABLED = env.bool("API_DOCS_ENABLED")

SESSION_COOKIE_NAME = "vsolve_session"
SESSION_COOKIE_AGE = 60 * 60 * 24 * 30

# Per-host sessions, deliberately.
#
# The three apps are deployed on separate hosts — vsolvehub.com,
# partner.vsolvehub.com and consolve.vsolvehub.com. Leaving the cookie domain
# unset means the browser scopes each session cookie to the exact host that set
# it, so signing in to the Customer site grants nothing on the Operations
# console and vice versa.
#
# The alternative — `.vsolvehub.com` — would give one sign-in across all three,
# and would also mean a stolen Customer session cookie is a valid credential
# against the console that approves payouts. Convenience for a handful of staff
# is not worth widening the blast radius of every Customer session on the
# platform. Staff sign in to the console separately, which takes one OTP.
#
# `None` is Django's default; it is named here so that a future change is a
# deliberate edit to a documented line rather than an env var somebody adds
# without reading this.
SESSION_COOKIE_DOMAIN = env("SESSION_COOKIE_DOMAIN", default=None) or None
CSRF_COOKIE_DOMAIN = env("CSRF_COOKIE_DOMAIN", default=None) or None
SESSION_SAVE_EVERY_REQUEST = False

OTP_CODE_LENGTH = 6
#: The in-person job codes the Customer reads out to the Partner at the door: the start code
#: (`fulfilment.otp`), the visit arrival code and the project completion code. Separate from
#: `OTP_CODE_LENGTH` on purpose. A sign-in code can be guessed by anyone on the internet, so it
#: stays six digits; a job code works only for the one Partner assigned to that job, only once
#: they have arrived, for a few minutes and a handful of tries (1 in 2,000 per code at four
#: digits and five tries). Four digits is what a person can read out and type without mistakes.
JOB_CODE_LENGTH = 4
OTP_TTL_SECONDS = 5 * 60
OTP_RESEND_COOLDOWN_SECONDS = 60
OTP_RATE_WINDOW_SECONDS = 10 * 60
OTP_PHONE_RATE_LIMIT = 5
OTP_IP_RATE_LIMIT = 20
OTP_PROVIDER = env("OTP_PROVIDER", default="unconfigured")
#: Reverse proxies in front of Django whose `X-Forwarded-For` is trusted (`common.http.client_ip`).
#: 0 here: a developer machine has none, and a forged header must not dodge the OTP limits.
TRUSTED_PROXY_COUNT = env.int("TRUSTED_PROXY_COUNT", default=0)
OTP_DEVELOPMENT_CODE_ENABLED = env.bool("OTP_DEVELOPMENT_CODE_ENABLED", default=False)
#: The store-review sign-in (`apps.identity.services`): one E.164 number that signs in with a
#: fixed code and is never sent an SMS, so a Google Play or App Store reviewer can get past the
#: login screen. Both set or both empty; production checks them (`guard_review_sign_in`). The
#: code is written into the store's review notes, so it is not a secret and never unlocks a
#: staff or Operations account.
OTP_REVIEW_PHONE_NUMBER = env("OTP_REVIEW_PHONE_NUMBER", default="")
OTP_REVIEW_CODE = env("OTP_REVIEW_CODE", default="")
OPERATIONS_STEP_UP_TTL_SECONDS = env.int("OPERATIONS_STEP_UP_TTL_SECONDS", default=10 * 60)
# Account deletion (apps.identity.account_deletion): how long a closed account waits before it is
# erased. Signing in again inside it keeps the account. 30 days is the common platform window and
# what the public deletion pages promise; change both together.
ACCOUNT_DELETION_GRACE_DAYS = env.int("ACCOUNT_DELETION_GRACE_DAYS", default=30)

PAYMENT_PROVIDER = env("PAYMENT_PROVIDER", default="unconfigured")
PAYMENT_WEBHOOK_SECRET = env("PAYMENT_WEBHOOK_SECRET", default="")
RAZORPAY_API_BASE_URL = env("RAZORPAY_API_BASE_URL", default="https://api.razorpay.com/v1")
RAZORPAY_KEY_ID = env("RAZORPAY_KEY_ID", default="")
RAZORPAY_KEY_SECRET = env("RAZORPAY_KEY_SECRET", default="")
PAYMENT_PROVIDER_CONNECT_TIMEOUT_SECONDS = env.float(
    "PAYMENT_PROVIDER_CONNECT_TIMEOUT_SECONDS", default=3.0
)
PAYMENT_PROVIDER_READ_TIMEOUT_SECONDS = env.float(
    "PAYMENT_PROVIDER_READ_TIMEOUT_SECONDS", default=10.0
)
PAYMENT_LEGAL_ENTITY_CODE = env("PAYMENT_LEGAL_ENTITY_CODE", default="vsolve")
PAYMENT_LIVE_COLLECTIONS_APPROVED = env.bool("PAYMENT_LIVE_COLLECTIONS_APPROVED", default=False)

# Who issues customer documents (receipts, credit notes). Empty means "not registered yet", never a
# placeholder: an unset address is left off the page, and without a GSTIN a booking document is a
# **payment receipt** that claims no tax. Setting DOCUMENT_ISSUER_GSTIN after GST registration turns
# the same document into a tax invoice carrying the number. Set the legal name and registered
# address exactly as on the registration certificate. The registered address is set only here, in
# the server environment: the website and the published legal documents print the area, not the
# building number (owner, 2026-12-14).
DOCUMENT_ISSUER_NAME = env("DOCUMENT_ISSUER_NAME", default="V SOLVE HUB PRIVATE LIMITED")
DOCUMENT_ISSUER_ADDRESS = env("DOCUMENT_ISSUER_ADDRESS", default="")
DOCUMENT_ISSUER_GSTIN = env("DOCUMENT_ISSUER_GSTIN", default="")
# The support line the website and apps publish (`frontend/apps/customer/lib/support.ts`); the PDF
# printed a different number until 2026-11-29. Keep the two the same.
DOCUMENT_ISSUER_CONTACT = env(
    "DOCUMENT_ISSUER_CONTACT",
    default="support@vsolvehub.com · +91 879 056 4634 · www.vsolvehub.com",
)

# Outbound payouts. Separate credentials from collections on purpose: the key that can move
# money *out* is the more dangerous of the two, and sharing one secret between them means a
# read-only integration cannot be granted without also granting payout rights.
PAYOUT_PROVIDER = env("PAYOUT_PROVIDER", default="unconfigured")
RAZORPAYX_API_BASE_URL = env("RAZORPAYX_API_BASE_URL", default="https://api.razorpay.com/v1")
RAZORPAYX_KEY_ID = env("RAZORPAYX_KEY_ID", default="")
RAZORPAYX_KEY_SECRET = env("RAZORPAYX_KEY_SECRET", default="")
RAZORPAYX_ACCOUNT_NUMBER = env("RAZORPAYX_ACCOUNT_NUMBER", default="")
RAZORPAYX_WEBHOOK_SECRET = env("RAZORPAYX_WEBHOOK_SECRET", default="")
# Cashfree Payouts (`PAYOUT_PROVIDER=cashfree`). The client secret also signs its webhooks, so
# there is no separate webhook secret. The public key is Cashfree's 2FA key (PEM), needed only
# when the server's outbound IP is not whitelisted in the Cashfree dashboard.
CASHFREE_PAYOUT_API_BASE_URL = env(
    "CASHFREE_PAYOUT_API_BASE_URL", default="https://sandbox.cashfree.com/payout"
)
CASHFREE_PAYOUT_API_VERSION = env("CASHFREE_PAYOUT_API_VERSION", default="2024-01-01")
CASHFREE_PAYOUT_CLIENT_ID = env("CASHFREE_PAYOUT_CLIENT_ID", default="")
CASHFREE_PAYOUT_CLIENT_SECRET = env("CASHFREE_PAYOUT_CLIENT_SECRET", default="")
CASHFREE_PAYOUT_PUBLIC_KEY = env("CASHFREE_PAYOUT_PUBLIC_KEY", default="").replace("\\n", "\n")
# Cashfree Bank Account Verification (Secure ID), run on every account a Partner adds when
# `PAYOUT_PROVIDER=cashfree`. Its own keys from the Secure ID dashboard, not the Payouts ones;
# without them adding a bank account is refused rather than left unchecked. A penny-drop waits
# on the bank over IMPS, so its read timeout is longer than a payout call's.
CASHFREE_VERIFICATION_API_BASE_URL = env(
    "CASHFREE_VERIFICATION_API_BASE_URL", default="https://sandbox.cashfree.com/verification"
)
CASHFREE_VERIFICATION_CLIENT_ID = env("CASHFREE_VERIFICATION_CLIENT_ID", default="")
CASHFREE_VERIFICATION_CLIENT_SECRET = env("CASHFREE_VERIFICATION_CLIENT_SECRET", default="")
CASHFREE_VERIFICATION_PUBLIC_KEY = env("CASHFREE_VERIFICATION_PUBLIC_KEY", default="").replace(
    "\\n", "\n"
)
CASHFREE_VERIFICATION_READ_TIMEOUT_SECONDS = env.float(
    "CASHFREE_VERIFICATION_READ_TIMEOUT_SECONDS", default=30.0
)
# Credentials are not activation. A deployment that merely *has* keys has not decided to start
# paying people, and a wrong payout — unlike a wrong capture — cannot be refunded. The name is
# older than test mode: RazorpayX test keys need it on too, and move only dummy money.
PAYOUTS_LIVE_ENABLED = env.bool("PAYOUTS_LIVE_ENABLED", default=False)
PAYOUTS_ALLOW_FAKE_PROVIDER = env.bool("PAYOUTS_ALLOW_FAKE_PROVIDER", default=False)
# How long a new or changed payout account waits before money can leave through it: the
# account-takeover control. Production refuses less than 24 hours; a test-mode run may set 0.
PAYOUT_ACCOUNT_COOLING_HOURS = env.int("PAYOUT_ACCOUNT_COOLING_HOURS", default=24)
guard_payout_account_cooling(PAYOUT_ACCOUNT_COOLING_HOURS, minimum_hours=0)
# How long a visit's earning waits after settlement before it can be paid: the Customer's quality
# dispute window, so a dispute always freezes money before any of it leaves. Production refuses
# less than that window; a test-mode run may set 0.
PAYOUT_CLEARING_HOURS = env.int("PAYOUT_CLEARING_HOURS", default=M1_QUALITY_DISPUTE_WINDOW_HOURS)
guard_payout_clearing(PAYOUT_CLEARING_HOURS, minimum_hours=0)
# The smallest transfer a payout run sends. A Partner owed less carries it to the next run rather
# than being sent a payout that costs more in fees than it pays. RazorpayX's own floor is ₹1.
PAYOUT_MINIMUM_PAISE = env.int("PAYOUT_MINIMUM_PAISE", default=100)
guard_payout_minimum(PAYOUT_MINIMUM_PAISE)
# Income Tax section 194-O. Once a Partner's gross through us in a financial year (April to March)
# passes the threshold, the earning that passes it and every later one that year carries a TDS
# line of this share of its gross: 0.1%, or 5% when no PAN is on file. Basis points; paise.
# Switched off until the owner turns it on (owner decision, 15 December 2026): while it is off no
# TDS line is written, and the settings below are not read.
PAYOUT_TDS_194O_ENABLED = env.bool("PAYOUT_TDS_194O_ENABLED", default=False)
PAYOUT_TDS_194O_THRESHOLD_PAISE = env.int("PAYOUT_TDS_194O_THRESHOLD_PAISE", default=50_000_000)
PAYOUT_TDS_194O_RATE_BASIS_POINTS = env.int("PAYOUT_TDS_194O_RATE_BASIS_POINTS", default=10)
PAYOUT_TDS_194O_NO_PAN_RATE_BASIS_POINTS = env.int(
    "PAYOUT_TDS_194O_NO_PAN_RATE_BASIS_POINTS", default=500
)
# A payout whose submission got no clear answer, and that RazorpayX still has no record of this
# long afterwards, was never received: its money goes back to the Partner's balance. Before then
# it is only looked up, never re-sent.
PAYOUT_AMBIGUOUS_RELEASE_HOURS = 24
# A payout claimed for sending (`SUBMITTING`) that has not recorded an answer this long afterwards
# is one whose process died mid-call. Reconciliation looks it up by reference, like an ambiguous
# one, and never sends it again.
PAYOUT_SUBMITTING_STALE_MINUTES = 10

# Partner instant withdrawals (Phase 2). Off until Operations decides to open them, and then best
# started with a low maximum. Full available balance only; one in progress at a time.
PAYOUT_WITHDRAW_ENABLED = env.bool("PAYOUT_WITHDRAW_ENABLED", default=False)
PAYOUT_WITHDRAWAL_MIN_PAISE = env.int("PAYOUT_WITHDRAWAL_MIN_PAISE", default=10_000)
PAYOUT_WITHDRAWAL_MAX_PAISE = env.int("PAYOUT_WITHDRAWAL_MAX_PAISE", default=2_500_000)
PAYOUT_WITHDRAWALS_PER_DAY = env.int("PAYOUT_WITHDRAWALS_PER_DAY", default=2)
# VSolveHub pays for this many withdrawals a week (Monday to Sunday, India time); the Partner pays
# PAYOUT_EXTRA_WITHDRAWAL_FEE_PAISE for each one after that. Unset (-1), extra withdrawals are
# refused rather than charged a price nobody chose.
PAYOUT_FREE_WITHDRAWALS_PER_WEEK = env.int("PAYOUT_FREE_WITHDRAWALS_PER_WEEK", default=1)
PAYOUT_EXTRA_WITHDRAWAL_FEE_PAISE = env.int(
    "PAYOUT_EXTRA_WITHDRAWAL_FEE_PAISE", default=WITHDRAWAL_FEE_UNSET
)
guard_withdrawal_limits(
    minimum_paise=PAYOUT_WITHDRAWAL_MIN_PAISE,
    maximum_paise=PAYOUT_WITHDRAWAL_MAX_PAISE,
    fee_paise=PAYOUT_EXTRA_WITHDRAWAL_FEE_PAISE,
)

# Outbound message transport for SMS, WhatsApp and voice. MSG91 sends only when MSG91_AUTH_KEY
# is set. An empty key refuses rather than reporting a send that never left.
MESSAGE_TRANSPORT = env("MESSAGE_TRANSPORT", default="unconfigured")
NOTIFICATIONS_ALLOW_FAKE_TRANSPORT = env.bool("NOTIFICATIONS_ALLOW_FAKE_TRANSPORT", default=False)
# Present only after the client sends the MSG91 account. Empty means send refuses.
MSG91_AUTH_KEY = env("MSG91_AUTH_KEY", default="")
MSG91_SENDER_ID = env("MSG91_SENDER_ID", default="")
MSG91_OTP_TEMPLATE_ID = env("MSG91_OTP_TEMPLATE_ID", default="")
#: The visit start code's own DLT template. Unset, the start code is shown in the app only: it is
#: never sent in the login template's wording.
MSG91_START_OTP_TEMPLATE_ID = env("MSG91_START_OTP_TEMPLATE_ID", default="")
MSG91_API_BASE_URL = env("MSG91_API_BASE_URL", default="https://control.msg91.com/api/v5")
#: Notification SMS (`notifications.channel_plan`). Off by default, like WhatsApp below. On, a
#: routed notice is sent through `MESSAGE_TRANSPORT`, which must then be `msg91` in production.
SMS_NOTIFICATIONS_ENABLED = env.bool("SMS_NOTIFICATIONS_ENABLED", default=False)
#: Each DLT-registered MSG91 template, keyed by our template code, as JSON:
#: {"customer_visit_en_route": "6650f0c2d6fc05...", ...}. A routed SMS whose code has no id here
#: is recorded as skipped (`no_provider_template`) rather than sent with the wrong text.
MSG91_TEMPLATE_IDS = env.json("MSG91_TEMPLATE_IDS", default={})

# Mobile apps (frontend/mobile). Push is fail-closed like MESSAGE_TRANSPORT.
# "onesignal": the apps are OneSignal subscribers like the web, so every push (job offers
# included) reaches phones through OneSignal and the Expo path is off. "expo": the old path,
# job offers only, kept for app builds made before OneSignal.
MOBILE_PUSH_PROVIDER = env("MOBILE_PUSH_PROVIDER", default="unconfigured")
MOBILE_PUSH_ALLOW_FAKE = env.bool("MOBILE_PUSH_ALLOW_FAKE", default=False)
EXPO_ACCESS_TOKEN = env("EXPO_ACCESS_TOKEN", default="")
EXPO_PUSH_TIMEOUT_SECONDS = env.int("EXPO_PUSH_TIMEOUT_SECONDS", default=10)
MOBILE_PARTNER_MIN_VERSION = env("MOBILE_PARTNER_MIN_VERSION", default="1.0.0")
MOBILE_CUSTOMER_MIN_VERSION = env("MOBILE_CUSTOMER_MIN_VERSION", default="1.0.0")
MOBILE_PARTNER_LATEST_VERSION = env("MOBILE_PARTNER_LATEST_VERSION", default="1.0.0")
MOBILE_CUSTOMER_LATEST_VERSION = env("MOBILE_CUSTOMER_LATEST_VERSION", default="1.0.0")
MOBILE_PARTNER_ANDROID_STORE_URL = env("MOBILE_PARTNER_ANDROID_STORE_URL", default="")
MOBILE_PARTNER_IOS_STORE_URL = env("MOBILE_PARTNER_IOS_STORE_URL", default="")
MOBILE_CUSTOMER_ANDROID_STORE_URL = env("MOBILE_CUSTOMER_ANDROID_STORE_URL", default="")
MOBILE_CUSTOMER_IOS_STORE_URL = env("MOBILE_CUSTOMER_IOS_STORE_URL", default="")

GEOCODING_PROVIDER = env("GEOCODING_PROVIDER", default="unconfigured")
# Server-only Google key, restricted to the Geocoding API and the servers' IPs. The browser key the
# frontends use for the map is a different key and never reaches Django.
GOOGLE_MAPS_SERVER_KEY = env("GOOGLE_MAPS_SERVER_KEY", default="")
GEOCODING_TIMEOUT_SECONDS = env.float("GEOCODING_TIMEOUT_SECONDS", default=3.0)
GEOCODING_CACHE_SECONDS = env.int("GEOCODING_CACHE_SECONDS", default=60 * 60 * 24 * 7)
# Place suggestions are kept only briefly (Google's terms do not allow long storage of them).
PLACES_AUTOCOMPLETE_CACHE_SECONDS = env.int("PLACES_AUTOCOMPLETE_CACHE_SECONDS", default=600)
# 60: the Partner app re-asks for the road route as the Partner moves; a minute per rounded
# origin keeps a still Partner, or a re-rendering screen, at one Routes API call a minute.
ROUTING_CACHE_SECONDS = env.int("ROUTING_CACHE_SECONDS", default=60)

# VSolve Rides. Routing provider (ADR-0004): "google", "fake" (laptops and tests only; refused
# without DEBUG) or "unconfigured", which refuses every call.
RIDES_ROUTING_PROVIDER = env("RIDES_ROUTING_PROVIDER", default="unconfigured")
# A fare quote can be booked for this long, once.
RIDES_QUOTE_TTL_SECONDS = env.int("RIDES_QUOTE_TTL_SECONDS", default=300)
# Live captain positions ("who is near?"). Ephemeral; PostgreSQL stays the truth for duty.
RIDES_REDIS_URL = env(
    "RIDES_REDIS_URL", default=env("REDIS_URL", default="redis://127.0.0.1:56379/0")
)
# Dispatch (brief §5.6): one search radius per round, nearest captains first.
RIDES_DISPATCH_RADII_M = [
    int(radius) for radius in env.list("RIDES_DISPATCH_RADII_M", default=["2000", "4000", "6000"])
]
RIDES_OFFERS_PER_ROUND = env.int("RIDES_OFFERS_PER_ROUND", default=3)
RIDES_OFFER_SECONDS = env.int("RIDES_OFFER_SECONDS", default=45)
# The start OTP is HMAC(secret, ride id). No default on purpose: without it a ride cannot start.
RIDES_OTP_SECRET = env("RIDES_OTP_SECRET", default="")
# "Arrived" is accepted only this close to the pickup, from a fresh ping (see below).
RIDES_ARRIVAL_RADIUS_M = env.int("RIDES_ARRIVAL_RADIUS_M", default=200)
# Shown on every live ride and after an SOS.
RIDES_EMERGENCY_NUMBER = env("RIDES_EMERGENCY_NUMBER", default="112")
# A captain's GPS ping older than this is refused, and too old to prove "arrived".
RIDES_PING_MAX_AGE_SECONDS = env.int("RIDES_PING_MAX_AGE_SECONDS", default=30)
# Matching ignores positions less accurate than this (brief §5.6).
RIDES_MATCHING_MAX_ACCURACY_M = env.int("RIDES_MATCHING_MAX_ACCURACY_M", default=100)
# A pass purchase still waiting for payment blocks another one for this long (Revision 2).
RIDES_PASS_PURCHASE_WINDOW_MINUTES = env.int("RIDES_PASS_PURCHASE_WINDOW_MINUTES", default=30)
# Finished days still checked for a captain's daily fee, so a task that was down catches up.
RIDES_FEE_LOOKBACK_DAYS = env.int("RIDES_FEE_LOOKBACK_DAYS", default=7)
# Pick up & Drop (docs/parcel/README.md D4, D23): the value cap shown to customers (₹5,000) and the
# prohibited-items list, as labels.
RIDES_PARCEL_VALUE_CAP_PAISE = 500000
RIDES_PARCEL_PROHIBITED_ITEMS = [
    "Weapons and ammunition",
    "Fireworks and explosives",
    "Gas cylinders, fuel and other flammable or hazardous chemicals",
    "Drugs and narcotics",
    "Alcohol",
    "Cash, currency, cheques and securities",
    "Gold, silver, jewellery and precious stones",
    "Live animals",
    "Anything illegal",
]
# Taxi (docs/taxi/README.md D6, D7): a booked trip starts searching this long before pickup,
# searches again after each empty round, and gives up this long before pickup.
RIDES_BOOKED_LEAD_MINUTES = env.int("RIDES_BOOKED_LEAD_MINUTES", default=60)
RIDES_BOOKED_RETRY_SECONDS = env.int("RIDES_BOOKED_RETRY_SECONDS", default=180)
RIDES_BOOKED_SEARCH_UNTIL_MINUTES = env.int("RIDES_BOOKED_SEARCH_UNTIL_MINUTES", default=15)
# How far ahead a trip may be booked, in what steps, and how many booked trips a rider may hold.
RIDES_BOOK_AHEAD_MAX_DAYS = env.int("RIDES_BOOK_AHEAD_MAX_DAYS", default=7)
RIDES_BOOK_AHEAD_STEP_MINUTES = env.int("RIDES_BOOK_AHEAD_STEP_MINUTES", default=15)
RIDES_MAX_BOOKED_PER_RIDER = env.int("RIDES_MAX_BOOKED_PER_RIDER", default=3)
# Rental packages (D10): hours on offer and the km each hour includes. A check constraint on
# rides also lists the hours (`apps.rides.models.RENTAL_HOURS`), so change both together.
RIDES_RENTAL_HOURS = [2, 4, 8]
RIDES_RENTAL_KM_PER_HOUR = env.int("RIDES_RENTAL_KM_PER_HOUR", default=10)
# Outstation (D12, D14): the shortest trip by road, and the longest round trip in days.
RIDES_OUTSTATION_MIN_KM = env.int("RIDES_OUTSTATION_MIN_KM", default=40)
RIDES_OUTSTATION_MAX_TRIP_DAYS = env.int("RIDES_OUTSTATION_MAX_TRIP_DAYS", default=7)
# Stops a rider may add on the way of a private outstation trip.
RIDES_OUTSTATION_MAX_STOPS = env.int("RIDES_OUTSTATION_MAX_STOPS", default=5)
# Ask Google what the tolls on an outstation route usually come to. Off by default: Google bills
# such calls at a higher rate. Off means the app says tolls are extra and shows no amount.
RIDES_TOLL_ESTIMATES = env.bool("RIDES_TOLL_ESTIMATES", default=False)
# Rental km from the GPS track (D11) skip points less accurate than this.
RIDES_TRACK_MAX_ACCURACY_M = env.int("RIDES_TRACK_MAX_ACCURACY_M", default=50)
# "Recent" on Where to: how many drop places, found among how many of the latest rides.
RIDES_RECENT_PLACES_LIMIT = env.int("RIDES_RECENT_PLACES_LIMIT", default=5)
RIDES_RECENT_PLACES_SCAN = env.int("RIDES_RECENT_PLACES_SCAN", default=50)
# Who Rides (rides, Pick up & Drop, Rental, Outstation) is open to: "off", "testers" (only the
# phone numbers in RIDES_TESTER_PHONES, comma separated) or "everyone" (the launch). Closed by
# default; Operations always sees the Rides console. See apps.rides.access.
RIDES_ACCESS = env("RIDES_ACCESS", default="off")
RIDES_TESTER_PHONES = env.list("RIDES_TESTER_PHONES", default=[])
# Outstation shared rides (car owners sharing spare seats), on top of RIDES_ACCESS. Off until a
# transport lawyer has confirmed private car owners may take paying passengers. While off, no ride
# can be posted, found or booked; trips already booked carry on. See apps.shared_trips.access.
SHARED_TRIPS_ENABLED = env.bool("SHARED_TRIPS_ENABLED", default=False)
# A ride matches a search when it picks up and drops off this close to the places searched for.
SHARED_TRIPS_MATCH_RADIUS_KM = env.int("SHARED_TRIPS_MATCH_RADIUS_KM", default=30)
SHARED_TRIPS_MIN_KM = env.int("SHARED_TRIPS_MIN_KM", default=40)
SHARED_TRIPS_MAX_STOPS = env.int("SHARED_TRIPS_MAX_STOPS", default=5)
# Seats can be reserved until this long before the car is due at the pickup.
SHARED_TRIPS_MIN_NOTICE_MINUTES = env.int("SHARED_TRIPS_MIN_NOTICE_MINUTES", default=15)
# "Go to pickup" opens this long before departure.
SHARED_TRIPS_START_WINDOW_MINUTES = env.int("SHARED_TRIPS_START_WINDOW_MINUTES", default=60)
# "Arrived" is accepted only this close to the meeting point; the distance is kept for disputes.
SHARED_TRIPS_ARRIVAL_RADIUS_M = env.int("SHARED_TRIPS_ARRIVAL_RADIUS_M", default=500)
# A ride whose driver never set off is closed, and refunded, this long after departure.
SHARED_TRIPS_NOT_STARTED_MINUTES = env.int("SHARED_TRIPS_NOT_STARTED_MINUTES", default=60)
# A trip the driver forgot to finish is closed this long after its planned end.
SHARED_TRIPS_STALE_HOURS = env.int("SHARED_TRIPS_STALE_HOURS", default=12)
# How long after a trip a passenger may dispute a charge. The driver's money clears when it ends.
SHARED_TRIPS_DISPUTE_HOURS = env.int("SHARED_TRIPS_DISPUTE_HOURS", default=24)
# Passengers' ID photos: their own bucket, deleted with the account.
RIDER_ID_BUCKET = env("RIDER_ID_BUCKET", default="rider-ids")
# The same switch for self-drive rentals (cars, bikes and scooters): "off", "testers" (only
# SELF_DRIVE_TESTER_PHONES) or "everyone". It stops new listings and bookings only; a rental that
# has started never depends on it. See apps.rental.vehicles.access.
SELF_DRIVE_ACCESS = env("SELF_DRIVE_ACCESS", default="off")
SELF_DRIVE_TESTER_PHONES = env.list("SELF_DRIVE_TESTER_PHONES", default=[])
GEOCODING_CACHE_COORDINATE_PRECISION = env.int(
    "GEOCODING_CACHE_COORDINATE_PRECISION",
    default=5,
)

PARTNER_REQUIRED_DOCUMENT_KINDS = ("GOVERNMENT_ID",)
# A licence, car paper or permit this close to its last day is shown as "expires soon".
DRIVING_PAPER_WARNING_DAYS = env.int("DRIVING_PAPER_WARNING_DAYS", default=14)
# "r2" (Cloudflare, uses R2_PRIVATE_BUCKET above), "supabase", or "unconfigured".
DOCUMENT_STORAGE_PROVIDER = env("DOCUMENT_STORAGE_PROVIDER", default="unconfigured")
# Malware scanning of uploaded Partner documents; see `apps.partners.scanning`. `unconfigured`
# leaves every document PENDING (fail closed); `development` marks everything clean and is refused
# in production; `none` is the owner's explicit choice to accept production uploads unscanned.
DOCUMENT_SCAN_PROVIDER = env("DOCUMENT_SCAN_PROVIDER", default="unconfigured")
# Where the Partner site publishes its terms (`/terms`) and privacy notice (`/privacy`). The
# release publishes those as the agreements every applicant accepts. Empty outside production,
# where placeholder agreements at a `.test` host are used instead.
PARTNER_LEGAL_BASE_URL = env("PARTNER_LEGAL_BASE_URL", default="")
# The Customer site's origin. Referral share links are built on it (`/signup?ref=CODE`) each time
# they are read, so a local stack shares localhost links and production its real domain.
# Defaults to localhost only in local settings; production refuses to start without https.
CUSTOMER_SITE_URL = env("CUSTOMER_SITE_URL", default="")
SUPABASE_STORAGE_URL = env("SUPABASE_STORAGE_URL", default="")
SUPABASE_SERVICE_ROLE_KEY = env("SUPABASE_SERVICE_ROLE_KEY", default="")
PARTNER_DOCUMENT_BUCKET = env("PARTNER_DOCUMENT_BUCKET", default="partner-kyc")
DOCUMENT_STORAGE_CONNECT_TIMEOUT_SECONDS = env.float(
    "DOCUMENT_STORAGE_CONNECT_TIMEOUT_SECONDS",
    default=3.0,
)
DOCUMENT_STORAGE_READ_TIMEOUT_SECONDS = env.float(
    "DOCUMENT_STORAGE_READ_TIMEOUT_SECONDS",
    default=15.0,
)
PARTNER_DOCUMENT_REVIEW_URL_TTL_SECONDS = env.int(
    "PARTNER_DOCUMENT_REVIEW_URL_TTL_SECONDS",
    default=300,
)
PARTNER_DOCUMENT_ORPHAN_RETENTION_HOURS = env.int(
    "PARTNER_DOCUMENT_ORPHAN_RETENTION_HOURS",
    default=24,
)
# A crew member's identity evidence. Its own bucket, not `partner-kyc`: these are documents about
# a *worker*, retained on a different basis from the agency's own KYC, and a shared bucket makes
# "delete everything we hold about this person" a prefix scan across two subjects.
CREW_DOCUMENT_BUCKET = env("CREW_DOCUMENT_BUCKET", default="crew-identity")
# What a crew member must have approved before Operations verification stamps itself. Government
# identity only, by default and deliberately: address proof and police verification are real
# document kinds a Partner may upload and a reviewer may approve, but requiring them would empty
# every roster the day this ships. Widening this is an owner decision with a migration plan, not a
# default.
CREW_REQUIRED_DOCUMENT_KINDS = ("GOVERNMENT_ID",)
# Generous for a phone camera photographing an ID card, small enough that a review queue is not a
# gallery of twenty-megabyte originals. Half the partner-KYC ceiling, which admits multi-page PDFs
# this never needs.
MAX_CREW_DOCUMENT_SIZE_BYTES = 10 * 1024 * 1024
# Registration, insurance, pollution and permit papers of self-drive rental vehicles.
VEHICLE_PAPER_BUCKET = env("VEHICLE_PAPER_BUCKET", default="vehicle-papers")
MAX_VEHICLE_PAPER_SIZE_BYTES = 10 * 1024 * 1024
# Customers' driving licences for self-drive rentals. Its own bucket: identity papers of customers,
# deleted with the customer's account.
DRIVING_LICENCE_BUCKET = env("DRIVING_LICENCE_BUCKET", default="driving-licences")
MAX_DRIVING_LICENCE_PHOTO_BYTES = 10 * 1024 * 1024
# Photos of a rented vehicle at the handover and return. Both sides see them through signed links.
VEHICLE_CONDITION_BUCKET = env("VEHICLE_CONDITION_BUCKET", default="vehicle-conditions")
MAX_VEHICLE_CONDITION_PHOTO_BYTES = 10 * 1024 * 1024
FULFILMENT_EVIDENCE_BUCKET = env("FULFILMENT_EVIDENCE_BUCKET", default="fulfilment-evidence")
# M2 adds a bucket, not a storage adapter. `apps.foundation.storage` is one signed-upload boundary
# shared by every app that needs one; a second implementation here is the duplication
# `02-backend-tasks.md` §"Reuse before building" names against `M2-BE-202`.
REQUIREMENT_ATTACHMENT_BUCKET = env(
    "REQUIREMENT_ATTACHMENT_BUCKET",
    default="requirement-attachments",
)
# Short: an attachment view URL is handed to a vendor whose invitation may expire while they hold
# it. Five minutes means a leaked link is worthless long before `M2-BE-310` has to revoke anything.
REQUIREMENT_ATTACHMENT_ACCESS_URL_TTL_SECONDS = env.int(
    "REQUIREMENT_ATTACHMENT_ACCESS_URL_TTL_SECONDS",
    default=300,
)
# How long a signed A5 visit-slot token stays redeemable. Fifteen minutes, matching the A1 arrival
# window token: a slot picker that is left open for an hour is showing a diary that has moved, and
# the token expiring is what forces a refresh rather than a booking against a stale grid. This is
# a token lifetime, not a business policy — no owner decision is blocked on it.
M2_VISIT_SLOT_TOKEN_TTL_SECONDS = env.int("M2_VISIT_SLOT_TOKEN_TTL_SECONDS", default=900)
# How long the *first* vendor's visit slot is held while the Customer completes the plan checkout.
# The hold is a `TENTATIVE` reservation, so when it lapses the slot simply returns to the grid and
# nothing was charged — which is the whole point of charging at the first confirmed slot rather
# than at request time. Same duration as the M1 payment window, for the same reason: it is how
# long a person reasonably takes to finish paying.
M2_VISIT_PLAN_HOLD_SECONDS = env.int("M2_VISIT_PLAN_HOLD_SECONDS", default=1800)
PARTNER_PRESENCE_TTL_SECONDS = env.int("PARTNER_PRESENCE_TTL_SECONDS", default=90)
# 7200: a Partner whose phone OneSignal can reach stays online with the app closed, because the
# offer rings the phone. Every heartbeat renews it, including the location reports the Android
# app sends in the background, so this is an inactivity limit, not a session length: two hours
# with no heartbeat at all ends it, and so does missing `PARTNER_MAX_CONSECUTIVE_MISSED_OFFERS`
# offers in a row; either way the Partner is told.
PARTNER_PRESENCE_BACKGROUND_TTL_SECONDS = env.int(
    "PARTNER_PRESENCE_BACKGROUND_TTL_SECONDS", default=7200
)
PARTNER_MAX_CONSECUTIVE_MISSED_OFFERS = env.int("PARTNER_MAX_CONSECUTIVE_MISSED_OFFERS", default=2)
PARTNER_PRESENCE_DB_TOUCH_SECONDS = env.int(
    "PARTNER_PRESENCE_DB_TOUCH_SECONDS",
    default=300,
)
PARTNER_LOCATION_MAX_ACCURACY_METERS = env.int(
    "PARTNER_LOCATION_MAX_ACCURACY_METERS",
    default=500,
)
PARTNER_LOCATION_STALE_SECONDS = env.int(
    "PARTNER_LOCATION_STALE_SECONDS",
    default=30 * 60,
)
# A phone online in the background reports roughly every ten minutes. When its newest fix is this
# old, the Partner gets one "Refresh your location" notice, before the fix turns stale above.
PARTNER_LOCATION_REMINDER_SECONDS = env.int(
    "PARTNER_LOCATION_REMINDER_SECONDS",
    default=20 * 60,
)

# Wave: the A5 arrival code.
#
# Longer than M1's five-minute start OTP (`M1_START_OTP_TTL_SECONDS`) and deliberately so. That
# code is sent when a Partner is already at the door; this one is shown to a Customer against a
# booked *window* — a visit scheduled for "2 to 3pm" is a code that has to survive somebody
# arriving at ten past. Two hours covers a window plus the lateness a real site produces, and
# still expires the same day.
M2_VISIT_ARRIVAL_CODE_TTL_SECONDS = env.int(
    "M2_VISIT_ARRIVAL_CODE_TTL_SECONDS", default=2 * 60 * 60
)
# Same budget as every other OTP here. Five wrong entries is a vendor who has misread the digits,
# not one who is guessing at a six-digit space.
M2_VISIT_ARRIVAL_CODE_MAX_ATTEMPTS = env.int("M2_VISIT_ARRIVAL_CODE_MAX_ATTEMPTS", default=5)

# Customer-held consent used when a Partner closes a custom project. The plaintext display copy
# is cache-only; the database keeps only an expiring password hash.
M2_PROJECT_COMPLETION_CODE_TTL_SECONDS = env.int(
    "M2_PROJECT_COMPLETION_CODE_TTL_SECONDS", default=30 * 60
)
M2_PROJECT_COMPLETION_CODE_MAX_ATTEMPTS = env.int(
    "M2_PROJECT_COMPLETION_CODE_MAX_ATTEMPTS", default=5
)

CELERY_BROKER_URL = env("CELERY_BROKER_URL", default="redis://127.0.0.1:56379/1")
CELERY_RESULT_BACKEND = env("CELERY_RESULT_BACKEND", default="redis://127.0.0.1:56379/2")
CELERY_TASK_SERIALIZER = "json"
CELERY_RESULT_SERIALIZER = "json"
CELERY_ACCEPT_CONTENT = ["json"]
CELERY_TIMEZONE = TIME_ZONE
CELERY_TASK_TRACK_STARTED = True
CELERY_TASK_ACKS_LATE = True
CELERY_TASK_REJECT_ON_WORKER_LOST = True
CELERY_BROKER_CONNECTION_RETRY_ON_STARTUP = True
CELERY_WORKER_PREFETCH_MULTIPLIER = 1
CELERY_TASK_TIME_LIMIT = env.int("CELERY_TASK_TIME_LIMIT_SECONDS", default=60)
CELERY_TASK_SOFT_TIME_LIMIT = env.int("CELERY_TASK_SOFT_TIME_LIMIT_SECONDS", default=45)

# `OutboxEvent.available_at` is a visibility deadline, not a creation stamp. A worker that claims
# an event pushes the deadline out by the lease; a worker that dies without publishing lets the
# deadline lapse, and the recovery sweep re-drives the event. The lease must exceed
# CELERY_TASK_TIME_LIMIT, otherwise the sweep re-queues work that is still legitimately running.
# Wave C7: how many rows of each M2 product one `reconcile_m2_money` tick checks.
#
# The sweep used to read every settled row of every product on every hourly tick, so its cost grew
# with the lifetime size of the books rather than with what had changed. It now walks a keyset
# cursor per product and wraps at the end. 500 x 4 products x 24 ticks is 48,000 rows a day, which
# laps a book of any plausible M2 size several times over while keeping one tick bounded.
#
# Raising this does not make the check more correct — only faster to complete a lap. It reads only,
# so a row not reached this tick is a mismatch reported an hour later, never one that is missed.
M2_RECONCILIATION_BATCH_SIZE = env.int("M2_RECONCILIATION_BATCH_SIZE", default=500)

# Wave C7 (`M2-BE-805`): retention.
#
# **The financial schedule is deliberately unset, and `0` means "the hold never lapses".** It is a
# legal question, not an engineering one — `apps.identity.retention` records the same gap for
# verified KYC and refuses to guess it too — and a default here would decide how long this business
# keeps its books, on the day a Customer asks for their data to be removed. Fail-closed for a
# retention schedule means *keeping* the record, so the unset value holds rather than releases.
M2_FINANCIAL_RECORD_RETENTION_DAYS = env.int("M2_FINANCIAL_RECORD_RETENTION_DAYS", default=0)
# How long a **closed** request's attachment bytes are kept. Measured from close rather than from
# upload, because a vendor reads them for as long as the request is live and a request can
# legitimately stay open for weeks. Ninety days is an operational storage judgement and not an
# owner decision: nothing commercial turns on it and no money moves on it. `0` disables the sweep.
#
# The safety is not the number. `retention.purge_expired_attachments` skips any request under a
# financial hold, which is what stops this from destroying the photographs in an open dispute.
M2_ATTACHMENT_RETENTION_DAYS = env.int("M2_ATTACHMENT_RETENTION_DAYS", default=90)

# Wave C7 (`M2-BE-808`): how long a piece of asynchronous work may sit before
# `apps.requirements.watchdog` counts it as stuck. Operational judgements about this deployment's
# queue and provider, deliberately **not** `M2VariantConfiguration` columns — nothing here is an
# owner decision, no money moves on any of them, and none fails closed. They report.
#
# Every one is set to comfortably more than the sweep that is supposed to handle the work: the
# watchdog's job is to notice that a recovery did not happen, so a threshold at or below the
# recovery's own cadence would report normal latency as an incident and teach everyone to ignore it.
#
# Outbox: the recovery beat runs every 30 seconds, so ten minutes overdue means roughly twenty
# ticks did not happen.
M2_STUCK_OUTBOX_SECONDS = env.int("M2_STUCK_OUTBOX_SECONDS", default=600)
# Payments: `reconcile-payments` runs every 30 seconds and a booking hold
# (`M1_BOOKING_HOLD_SECONDS`) is 600. An attempt unresolved after an hour is not a slow bank.
M2_STUCK_PAYMENT_SECONDS = env.int("M2_STUCK_PAYMENT_SECONDS", default=60 * 60)
# Refunds: a real bank refund genuinely takes days, so this is deliberately far looser than the
# rest. Six hours matches `reconciliation.refunds_awaiting_provider`'s own default cutoff, which is
# the queue an operator already works from.
M2_STUCK_REFUND_SECONDS = env.int("M2_STUCK_REFUND_SECONDS", default=6 * 60 * 60)
# The cascade: an *instant* product. Thirty minutes still looking for a crew is not slow, it is
# broken — the Customer has been watching a holding state that promised minutes.
M2_STUCK_CASCADE_SECONDS = env.int("M2_STUCK_CASCADE_SECONDS", default=30 * 60)
# Notifications: an intent only reaches `FAILED` once its whole retry budget is spent, so this is
# a grace period on top of a process that has already given up.
M2_STUCK_NOTIFICATION_SECONDS = env.int("M2_STUCK_NOTIFICATION_SECONDS", default=30 * 60)

OUTBOX_LEASE_SECONDS = env.int("OUTBOX_LEASE_SECONDS", default=120)
OUTBOX_MAX_ATTEMPTS = env.int("OUTBOX_MAX_ATTEMPTS", default=10)
OUTBOX_RETRY_BACKOFF_SECONDS = env.int("OUTBOX_RETRY_BACKOFF_SECONDS", default=30)
OUTBOX_RETRY_BACKOFF_MAX_SECONDS = env.int("OUTBOX_RETRY_BACKOFF_MAX_SECONDS", default=900)
OUTBOX_RECOVERY_BATCH_SIZE = env.int("OUTBOX_RECOVERY_BATCH_SIZE", default=200)

CELERY_BEAT_SCHEDULE = {
    # Search log rows are kept 90 days (`SEARCH_LOG_RETENTION_DAYS` in `apps/catalog/tasks.py`).
    "catalog-purge-search-logs": {
        "task": "apps.catalog.tasks.purge_old_search_logs",
        "schedule": 86400.0,
    },
    "recover-outbox-events": {
        "task": "apps.foundation.tasks.recover_outbox_events",
        "schedule": 30.0,
    },
    "reconcile-booking-group-dispatch": {
        "task": "apps.assignments.tasks.reconcile_booking_group_dispatch",
        "schedule": 10.0,
    },
    "stays-process-monetisation": {
        "task": "apps.stay.tasks.process_stay_monetisation",
        "schedule": 3600.0,
    },
    "stays-expire-stale-enquiries": {
        "task": "apps.stay.tasks.expire_stale_stay_enquiries",
        "schedule": 3600.0,
    },
    "stays-expire-stale-visits": {
        "task": "apps.stay.tasks.expire_stale_stay_visits",
        "schedule": 3600.0,
    },
    "stays-process-bookings": {
        "task": "apps.stay.tasks.process_stay_bookings",
        "schedule": 3600.0,
    },
    "rides-expire-captain-passes": {
        "task": "apps.rides.tasks.expire_captain_passes",
        "schedule": 60.0,
    },
    "rides-settle-daily-fees": {
        "task": "apps.rides.tasks.settle_captain_daily_fees",
        "schedule": 60.0,
    },
    "rides-sweep-captain-locations": {
        "task": "apps.rides.tasks.sweep_captain_locations",
        "schedule": 60.0,
    },
    "rides-redrive-dispatch": {
        "task": "apps.rides.tasks.redrive_dispatch",
        "schedule": 30.0,
    },
    "rides-start-booked-rides": {
        "task": "apps.rides.tasks.start_booked_rides",
        "schedule": 60.0,
    },
    "shared-trips-time-limits": {
        "task": "apps.shared_trips.tasks.close_due_bookings",
        "schedule": 30.0,
    },
    "shared-trips-close-rides": {
        "task": "apps.shared_trips.tasks.close_old_rides",
        "schedule": 300.0,
    },
    "shared-trips-delete-id-photos": {
        "task": "apps.shared_trips.tasks.delete_id_photos",
        "schedule": 60.0 * 60,
    },
    # Weekly approved-partner counts per area, for the 12-week coverage trend. Re-running within a
    # week only refreshes that week's row.
    "snapshot-partner-coverage": {
        "task": "apps.partners.tasks.snapshot_partner_coverage",
        "schedule": 6.0 * 60 * 60,
    },
    "cleanup-partner-document-uploads": {
        "task": "apps.partners.tasks.cleanup_partner_document_uploads",
        "schedule": 60.0 * 60,
    },
    "sweep-late-bookings": {
        "task": "apps.fulfilment.tasks.sweep_late_bookings",
        "schedule": 60.0,
    },
    # The visit clock (`apps.fulfilment.visit_clock`).
    "sweep-partner-no-shows": {
        "task": "apps.fulfilment.tasks.sweep_partner_no_shows",
        "schedule": 5.0 * 60,
    },
    "sweep-stuck-visits": {
        "task": "apps.fulfilment.tasks.sweep_stuck_visits",
        "schedule": 15.0 * 60,
    },
    "ask-partners-to-confirm-tomorrow": {
        "task": "apps.fulfilment.tasks.ask_partners_to_confirm_tomorrow",
        "schedule": 15.0 * 60,
    },
    "sweep-unacknowledged-assignments": {
        "task": "apps.fulfilment.tasks.sweep_unacknowledged_assignments",
        "schedule": 15.0 * 60,
    },
    "sweep-bookings-awaiting-replacement": {
        "task": "apps.fulfilment.tasks.sweep_bookings_awaiting_replacement",
        # 60s. The release itself starts the search through the outbox; this only catches the
        # cases nothing else will — an offer that expired, and a Partner who never answered.
        "schedule": 60.0,
    },
    "sweep-completion-auto-finalize": {
        "task": "apps.fulfilment.tasks.sweep_completion_auto_finalize",
        "schedule": 300.0,
    },
    # Running late (`apps.fulfilment.more_time`): an unanswered "will you wait?" closes after
    # M1_MORE_TIME_REPLY_MINUTES, so the sweep runs every minute.
    "expire-more-time-requests": {
        "task": "apps.fulfilment.tasks.expire_more_time_requests",
        "schedule": 60.0,
    },
    "nudge-partners-not-on-the-way": {
        "task": "apps.fulfilment.tasks.nudge_partners_not_on_the_way",
        "schedule": 120.0,
    },
    "sweep-visit-time-to-leave-reminders": {
        "task": "apps.fulfilment.tasks.sweep_visit_time_to_leave_reminders",
        # 120s: the reminder fires when "On my way" opens, an hour out; two minutes late is
        # still a reminder, and the idempotency key makes every later pass a no-op.
        "schedule": 120.0,
    },
    "reconcile-partner-presence-sessions": {
        "task": "apps.partners.tasks.reconcile_partner_presence_sessions",
        "schedule": 60.0,
    },
    "remind-partners-to-refresh-location": {
        "task": "apps.partners.tasks.remind_partners_to_refresh_location",
        "schedule": 120.0,
    },
    "reconcile-partner-shifts": {
        "task": "apps.partners.tasks.reconcile_partner_shifts",
        "schedule": 300.0,
    },
    "reconcile-expired-dispatch-offers": {
        "task": "apps.assignments.tasks.reconcile_expired_dispatch_offers",
        "schedule": 30.0,
    },
    "reconcile-stuck-dispatch-offers": {
        "task": "apps.assignments.tasks.reconcile_stuck_dispatch_offers_task",
        "schedule": env.float("RECONCILE_STUCK_DISPATCH_OFFERS_INTERVAL_SECONDS", default=300.0),
    },
    "reconcile-onesignal-push-deliveries": {
        "task": "apps.notifications.tasks.reconcile_onesignal_push_delivery_status_task",
        "schedule": env.float(
            "RECONCILE_ONESIGNAL_PUSH_DELIVERIES_INTERVAL_SECONDS", default=900.0
        ),
    },
    "reconcile-stale-push-subscriptions": {
        "task": "apps.notifications.tasks.reconcile_stale_push_subscriptions",
        "schedule": env.float(
            "RECONCILE_STALE_PUSH_SUBSCRIPTIONS_INTERVAL_SECONDS", default=3600.0
        ),
    },
    "reconcile-payments": {
        "task": "apps.commerce.tasks.reconcile_payments",
        "schedule": 30.0,
    },
    "reconcile-refunds": {
        "task": "apps.commerce.tasks.reconcile_refunds",
        "schedule": 60.0,
    },
    "expire-abandoned-payment-attempts": {
        "task": "apps.commerce.tasks.expire_abandoned_payment_attempts",
        "schedule": 60.0,
    },
    "expire-loyalty-coins": {
        "task": "apps.loyalty.tasks.expire_due_coins",
        "schedule": 60.0 * 15,
    },
    "release-loyalty-rewards": {
        # Pays booking coins and referral rewards once their waiting period is over.
        "task": "apps.loyalty.tasks.release_due_loyalty_rewards",
        "schedule": 60.0 * 15,
    },
    "resume-payout-submissions": {
        "task": "apps.payouts.tasks.resume_payout_submissions",
        # Five minutes. Re-queues a transfer whose send job was lost between being approved and
        # being sent. Never re-sends: a transfer already claimed for sending is left to
        # reconciliation, which only looks it up.
        "schedule": 60.0 * 5,
    },
    "reconcile-payouts": {
        "task": "apps.payouts.tasks.reconcile_payouts",
        # Hourly. Ambiguous payouts are never re-submitted — this only *reads* the provider
        # and settles an item once it is definite, so a slow cadence costs nothing.
        "schedule": 60.0 * 60,
    },
    "identity-account-deletions": {
        "task": "apps.identity.tasks.process_due_account_deletions",
        # Hourly. A deletion is due on a date, not a minute; holds are re-checked each run.
        "schedule": 60.0 * 60,
    },
    "identity-retention-sweep": {
        "task": "apps.identity.tasks.run_retention_sweep",
        # Daily. Deleting expired OTP challenges, sessions and audit events is not urgent;
        # doing it in the middle of a booking peak would be.
        "schedule": 60.0 * 60 * 24,
    },
    # M2. Until 12 August these four selectors existed with no schedule behind them, which meant
    # an unanswered invitation wave stalled forever and a requirement whose needed-by date had
    # passed was never closed by anything. The cadences below are deliberately different: two of
    # these sweeps only close records, and two of them invite real vendors.
    "sweep-expired-requirements": {
        "task": "apps.requirements.tasks.sweep_expired_requirements",
        # 15 minutes. `service_by` is a date, so the worst case is a requirement staying open a
        # quarter-hour into a day on which its quotes were already worthless.
        "schedule": 60.0 * 15,
    },
    "sweep-sla-breached-requirements": {
        "task": "apps.requirements.tasks.sweep_sla_breached_requirements",
        # 5 minutes. This one tells a Customer we missed a promise we made them, and a promise
        # broken quietly for an hour is worse than the breach.
        "schedule": 60.0 * 5,
    },
    "sweep-expired-invitations": {
        "task": "apps.requirements.tasks.sweep_expired_invitations",
        # 2 minutes. Expiring an invitation releases a quote slot and invites a replacement, so
        # this is the sweep the delivery SLA actually depends on.
        "schedule": 60.0 * 2,
    },
    "sweep-underfilled-quote-waves": {
        "task": "apps.requirements.tasks.sweep_underfilled_quote_waves",
        # 2 minutes, like the expiry sweep it complements. This is the safety net under the
        # inline refills: it catches slots freed by paths with no refill of their own, and it
        # re-reaches vendors who became eligible only after the opening wave went out.
        "schedule": 60.0 * 2,
    },
    "sweep-searching-visit-shares": {
        "task": "apps.requirements.tasks.sweep_searching_visit_shares",
        # 2 minutes. A SEARCHING share with no live offer is a Customer watching a spinner; each
        # tick re-dispatches to newly free Partners or settles honestly once the visit is too
        # close to staff.
        "schedule": 60.0 * 2,
    },
    "sweep-expired-proposals": {
        "task": "apps.requirements.tasks.sweep_expired_proposals",
        # 5 minutes. A quote past its validity must stop being selectable before a Customer pays
        # to unlock it.
        "schedule": 60.0 * 5,
    },
    "sweep-orphaned-attachment-uploads": {
        "task": "apps.requirements.tasks.sweep_orphaned_attachment_uploads",
        # Hourly, like its Partner-document twin. An abandoned upload intent costs storage and
        # nothing else.
        "schedule": 60.0 * 60,
    },
    # M2 Wave C2 — the visit plan and the selection clock. Cadences follow the same rule as the
    # four above: the sweeps that hand a resource back run often, and the ones that only settle
    # money run at the pace the money actually moves.
    "sweep-expired-visit-holds": {
        "task": "apps.requirements.tasks.sweep_expired_visit_holds",
        # 2 minutes, like the invitation sweep and for the same reason: this one returns a
        # vendor's time to the shared availability grid, and every minute it waits is a slot the
        # vendor cannot be offered for an A1 job either.
        "schedule": 60.0 * 2,
    },
    "sweep-expired-selections": {
        "task": "apps.requirements.tasks.sweep_expired_selections",
        # 5 minutes. A silent vendor otherwise freezes a requirement in `SELECTED`, and the
        # Customer's entitlement is intact the moment this runs.
        "schedule": 60.0 * 5,
    },
    "sweep-unfilled-visit-shares": {
        "task": "apps.requirements.tasks.sweep_unfilled_visit_shares",
        # 15 minutes. The refund is owed from the instant the fill SLA passes; a quarter-hour of
        # latency on a bank refund that takes days to land is not the slow part.
        "schedule": 60.0 * 15,
    },
    "sweep-missed-estimate-windows": {
        "task": "apps.requirements.tasks.sweep_missed_estimate_windows",
        # 15 minutes, same reasoning.
        "schedule": 60.0 * 15,
    },
    "sweep-visit-payout-holds": {
        "task": "apps.requirements.tasks.sweep_visit_payout_holds",
        # Hourly, matching `reconcile-payouts`. A vendor who finishes onboarding waits at most an
        # hour for money that was already theirs, and the payout batch itself runs no faster.
        "schedule": 60.0 * 60,
    },
    # M2 Wave C3 — the engagement stage spine. Same cadence rule as the ten entries above: a sweep
    # that *decides something on a party's behalf* runs often enough that the decision lands near
    # the deadline it was promised against, and a sweep that only moves already-earned money runs
    # at the pace money actually moves.
    "sweep-stage-reviews": {
        "task": "apps.requirements.tasks.sweep_stage_reviews",
        # 15 minutes. This one turns a Customer's silence into an approval and a vendor's payout,
        # so the promise is "shortly after the window closes" rather than "within the hour" — but
        # it is not the two-minute class either, because nothing is held hostage while it waits.
        "schedule": 60.0 * 15,
    },
    "sweep-stage-payout-holds": {
        "task": "apps.requirements.tasks.sweep_stage_payout_holds",
        # Hourly, matching `sweep-visit-payout-holds` and `reconcile-payouts` for the same reason:
        # the money is already earned and the payout batch itself runs no faster.
        "schedule": 60.0 * 60,
    },
    "sweep-orphaned-stage-evidence-uploads": {
        "task": "apps.requirements.tasks.sweep_orphaned_stage_evidence_uploads",
        # Hourly, like its two upload-intent twins. An abandoned intent costs storage and nothing
        # else.
        "schedule": 60.0 * 60,
    },
    # M2 Wave C2R — the rate-card crew cascade (revision 4). These run on the **M1 dispatch
    # cadence**, not the M2 business-hours one, and that is the whole difference: a crew offer
    # times out in minutes of wall time, so a two-minute tick is the slow end of what it needs
    # rather than the fast end.
    "sweep-expired-crew-offers": {
        "task": "apps.requirements.tasks.sweep_expired_crew_offers",
        # 60 seconds. This is the sweep the instant promise depends on: every second an expired
        # offer sits unswept is a second the Customer is watching a holding state that has already
        # failed, and the recovery is a wider wave rather than a longer wait.
        "schedule": 60.0,
    },
    "sweep-expired-offer-holds": {
        "task": "apps.requirements.tasks.sweep_expired_offer_holds",
        # 60 seconds. It hands a lead's dates back after a Customer who never paid, and those
        # dates are also capacity the A1 grid and the next crew offer both want.
        "schedule": 60.0,
    },
    "sweep-stalled-rate-card-bookings": {
        "task": "apps.requirements.tasks.sweep_stalled_rate_card_bookings",
        # 2 minutes. A watchdog on a watchdog: everything ordinary advances the cascade inline, so
        # this only ever catches a booking the ordinary paths left behind.
        "schedule": 60.0 * 2,
    },
    "sweep-unearned-booking-fees": {
        "task": "apps.requirements.tasks.sweep_unearned_booking_fees",
        # 15 minutes, matching `sweep-unfilled-visit-shares`. The refund is owed from the instant
        # the requirement closes, and a quarter-hour is not the slow part of a bank refund.
        "schedule": 60.0 * 15,
    },
    "sweep-travel-compensation-holds": {
        "task": "apps.requirements.tasks.sweep_travel_compensation_holds",
        # Hourly, matching every other payout-hold sweep and `reconcile-payouts`.
        "schedule": 60.0 * 60,
    },
    "sweep-unproven-day-settlements": {
        "task": "apps.requirements.tasks.sweep_unproven_day_settlements",
        # Hourly. The rows it raises are already a day old by definition, so the tick rate decides
        # nothing except how long after that an operator hears — and the event is keyed per
        # settlement, so a frequent tick raises each evening exactly once.
        "schedule": 60.0 * 60,
    },
    "sweep-rate-card-decline-alarm": {
        "task": "apps.requirements.tasks.sweep_rate_card_decline_alarm",
        # 15 minutes. ADR-0009 makes this load-bearing — a stale rate kills the instant product
        # quietly — and the notification is keyed per card per day, so a frequent tick pages once
        # and then stops rather than repeating itself.
        "schedule": 60.0 * 15,
    },
    # M2 Wave C5 — the A5 project's own clocks. Two of these expire an **unanswered request**
    # rather than granting it, which is why neither is urgent: nothing is held hostage while they
    # wait, because the agreement in force is the one that stands until somebody says otherwise.
    "sweep-delay-claims": {
        "task": "apps.requirements.tasks.sweep_delay_claims",
        # 15 minutes, matching `sweep-stage-reviews`. Both turn a Customer's silence into an
        # outcome near the deadline it was promised against — but this one turns it into a
        # refusal, so the cost of a late tick is a vendor waiting rather than a schedule moving.
        "schedule": 60.0 * 15,
    },
    "sweep-project-transfers": {
        "task": "apps.requirements.tasks.sweep_project_transfers",
        # 15 minutes. A lapsed proposal hands a replacement vendor's diary back, which is the same
        # kind of debt `sweep-expired-offer-holds` settles, at the pace a project moves rather
        # than the pace a crew offer does.
        "schedule": 60.0 * 15,
    },
    "sweep-warranty-windows": {
        "task": "apps.requirements.tasks.sweep_warranty_windows",
        # Hourly, matching every other payout-hold sweep and `reconcile-payouts`. The retention is
        # already earned and merely held; a warranty period is measured in months, so the tick
        # rate decides nothing except how long after midnight the vendor sees it.
        "schedule": 60.0 * 60,
    },
    # M2 Wave C6 — recovery. Neither of these decides money, which is why neither is urgent: one
    # escalates a silence to a person and the other opens exceptions for a person to read.
    "sweep-lapsed-cancellation-confirmations": {
        "task": "apps.requirements.tasks.sweep_lapsed_cancellation_confirmations",
        # 15 minutes, matching `sweep-delay-claims`. Both turn one party's silence into an outcome
        # near the deadline it was promised against — and this one turns it into "a human decides",
        # so the cost of a late tick is a case opening a quarter-hour later, never money moving.
        "schedule": 60.0 * 15,
    },
    # M2 Wave C7 — retention (`M2-BE-805`) and the watchdog on the watchdogs (`M2-BE-808`).
    "purge-expired-m2-attachments": {
        "task": "apps.requirements.tasks.purge_expired_attachments",
        # Daily, matching `identity-retention-sweep` and for the same reason: deleting storage
        # nobody is reading is not urgent, and doing it in the middle of a booking peak would be.
        "schedule": 60.0 * 60 * 24,
    },
    "report-stuck-async-work": {
        "task": "apps.requirements.tasks.report_stuck_async_work",
        # 5 minutes. It reads counts and writes nothing, so it is cheap; and it is the series an
        # alert on "the beat itself has stopped" is written against, which only works if the series
        # is dense enough that a gap is obvious within minutes rather than within an hour.
        "schedule": 60.0 * 5,
    },
    "reconcile-m2-money": {
        "task": "apps.requirements.tasks.reconcile_m2_money",
        # Hourly, matching `reconcile-payouts`. The least urgent sweep on this list: a mismatch that
        # has existed for an hour has existed for an hour whether or not anybody looked, and the
        # exception it opens is deduplicated per row so a frequent tick would only re-read the same
        # books.
        #
        # It used to also be the most expensive, reading **every** settled M2 money row every tick.
        # Wave C7 gave it a per-product keyset cursor bounded by `M2_RECONCILIATION_BATCH_SIZE`, so
        # a tick is now bounded and the whole book is covered over a few laps instead.
        "schedule": 60.0 * 60,
    },
    # A10 Career/Jobs — listing and vendor-subscription expiry. Same family as offer/reservation
    # sweeps; 15 minutes is enough because a listing's `expires_at` is a day-scale clock.
    "sweep-expired-listings": {
        "task": "apps.listings.tasks.expire_published_listings",
        "schedule": 60.0 * 15,
    },
    "sweep-expired-subscriptions": {
        "task": "apps.listings.tasks.expire_vendor_subscriptions",
        "schedule": 60.0 * 15,
    },
    # Mobile push notifications
    "sweep-pending-push-intents": {
        "task": "apps.mobile.tasks.sweep_pending_push_intents",
        "schedule": 30.0,
    },
    "check-push-receipts": {
        "task": "apps.mobile.tasks.check_push_receipts",
        "schedule": 900.0,
    },
    # A7 rental delivery. A quote has a 24-hour answer window, so 5 minutes late is close enough;
    # an expired request only lets go of dates nobody has paid for.
    "expire-rental-transport-requests": {
        "task": "apps.rental.tasks.expire_rental_transport_requests",
        "schedule": 60.0 * 5,
    },
    # Items not returned after their last day. Each reminder is sent once per booking, so the
    # hourly sweep only decides how soon after midnight the first one goes out.
    "send-rental-overdue-reminders": {
        "task": "apps.rental.tasks.send_rental_overdue_reminders",
        "schedule": 60.0 * 60,
    },
    # Vehicle papers about to run out, and files of unfinished uploads. Each notice is sent once;
    # an expired vehicle is hidden by its date, not by this job.
    "look-after-vehicle-papers": {
        "task": "apps.rental.tasks.look_after_vehicle_papers",
        "schedule": 60.0 * 60 * 6,
    },
    # The handover of a vehicle opens an hour before its start time. Each side is told once, so
    # this only decides how many minutes after the hour the notice goes out. Self-drive only.
    "remind-vehicle-handovers": {
        "task": "apps.rental.tasks.remind_vehicle_handovers",
        "schedule": 60.0 * 5,
    },
    # A returned vehicle whose inspection time passed gets its deposit back, and an unanswered
    # charge goes to Operations. Self-drive only.
    "look-after-vehicle-returns": {
        "task": "apps.rental.tasks.look_after_vehicle_returns",
        "schedule": 60.0 * 5,
    },
}

SESSION_COOKIE_HTTPONLY = True
CSRF_COOKIE_HTTPONLY = True
# `Lax` everywhere it can be, which is everywhere the app and the API share a site.
#
# It is configurable for one case and it is worth naming, because getting it wrong looks like a
# bug in the login rather than a cookie policy: when the two are served from *different* hosts —
# a developer tunnelling the frontend and the backend separately to test on a phone — the API call
# is cross-site, and a `Lax` cookie is simply not sent. The session appears to work and then every
# authenticated read comes back 403.
#
# `None` is the only value that fixes it, and browsers reject `SameSite=None` without `Secure`, so
# the two move together. Never set this in production: the deployed apps are same-site, and
# `SameSite=None` there would hand back the CSRF protection this pairing exists to provide.
SESSION_COOKIE_SAMESITE = env("SESSION_COOKIE_SAMESITE", default="Lax")
CSRF_COOKIE_SAMESITE = env("CSRF_COOKIE_SAMESITE", default="Lax")
X_FRAME_OPTIONS = "DENY"
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "strict-origin-when-cross-origin"

LOG_LEVEL = env("LOG_LEVEL", default="INFO")
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {
        "json": {
            "()": "common.observability.logging.JsonFormatter",
        },
    },
    "handlers": {
        "console": {
            "class": "logging.StreamHandler",
            "formatter": "json",
        },
    },
    "root": {
        "handlers": ["console"],
        "level": LOG_LEVEL,
    },
    "loggers": {
        "django.server": {
            "handlers": ["console"],
            "level": LOG_LEVEL,
            "propagate": False,
        },
    },
}

# OneSignal Push & Instant Dispatch settings
# One OneSignal app per audience, each shared by its website and mobile app. No shared
# ONESIGNAL_APP_ID / ONESIGNAL_REST_API_KEY and no fallback between them (owner, 2026-11-04).
ONESIGNAL_PARTNER_APP_ID = env("ONESIGNAL_PARTNER_APP_ID", default="")
ONESIGNAL_PARTNER_REST_API_KEY = env("ONESIGNAL_PARTNER_REST_API_KEY", default="")
ONESIGNAL_CUSTOMER_APP_ID = env("ONESIGNAL_CUSTOMER_APP_ID", default="")
ONESIGNAL_CUSTOMER_REST_API_KEY = env("ONESIGNAL_CUSTOMER_REST_API_KEY", default="")
ONESIGNAL_ENV = env("ONESIGNAL_ENV", default="local")
ONESIGNAL_API_URL = env("ONESIGNAL_API_URL", default="https://api.onesignal.com/notifications")
#: The partner OneSignal app's "Job offers" Android channel (Settings -> Push -> Android
#: Notification Channels): high importance and the booking_alert sound. Blank: OneSignal's default.
ONESIGNAL_PARTNER_OFFER_CHANNEL_ID = env("ONESIGNAL_PARTNER_OFFER_CHANNEL_ID", default="")
DISPATCH_OFFER_EXPIRY_SECONDS = env.int("DISPATCH_OFFER_EXPIRY_SECONDS", default=60)
PARTNER_PORTAL_BASE_URL = env("PARTNER_PORTAL_BASE_URL", default="http://localhost:3001")

# Shift-Based, Push-Gated Instant Availability feature flags & thresholds
FEATURE_PUSH_GATED_INSTANT = env.bool("FEATURE_PUSH_GATED_INSTANT", default=False)
PARTNER_SHIFT_DEFAULT_DURATION_HOURS = env.int("PARTNER_SHIFT_DEFAULT_DURATION_HOURS", default=8)
PARTNER_SHIFT_MAX_IDLE_MINUTES = env.int("PARTNER_SHIFT_MAX_IDLE_MINUTES", default=30)
PARTNER_LOCATION_MAX_AGE_MINUTES = env.int("PARTNER_LOCATION_MAX_AGE_MINUTES", default=30)
MAX_DISPATCH_ATTEMPTS = env.int("MAX_DISPATCH_ATTEMPTS", default=5)
MAX_CONSECUTIVE_MISSED_OFFERS = env.int("MAX_CONSECUTIVE_MISSED_OFFERS", default=3)
PUSH_SUBSCRIPTION_FRESHNESS_DAYS = env.int("PUSH_SUBSCRIPTION_FRESHNESS_DAYS", default=30)

# WhatsApp notifications through Meta's WhatsApp Cloud API, directly (`notifications.whatsapp`).
# Off by default. Only people who opted in receive anything; `notifications.channel_plan` says
# which notices go, and `notifications.channel_router` holds every gate.
WHATSAPP_ENABLED = env.bool("WHATSAPP_ENABLED", default=False)
WHATSAPP_ACCESS_TOKEN = env("WHATSAPP_ACCESS_TOKEN", default="")
WHATSAPP_PHONE_NUMBER_ID = env("WHATSAPP_PHONE_NUMBER_ID", default="")
#: The WhatsApp Business Account the number belongs to. Only `manage.py whatsapp_templates`
#: needs it (templates live on the account, not the number); sending works without it.
WHATSAPP_BUSINESS_ACCOUNT_ID = env("WHATSAPP_BUSINESS_ACCOUNT_ID", default="")
WHATSAPP_GRAPH_API_BASE_URL = env(
    "WHATSAPP_GRAPH_API_BASE_URL", default="https://graph.facebook.com"
)
WHATSAPP_GRAPH_API_VERSION = env("WHATSAPP_GRAPH_API_VERSION", default="v23.0")
#: The language the templates were approved in: "en" for English, "en_US" for English (US).
WHATSAPP_TEMPLATE_LANGUAGE = env("WHATSAPP_TEMPLATE_LANGUAGE", default="en")
#: Send the "Track booking" / "Open job" link button on the booking templates that have one
#: (`channel_plan.LinkButton`). Turn on only once those templates are approved on Meta WITH the
#: button (`manage.py whatsapp_templates submit --update --only ...`): Meta refuses a message that
#: fills a button its approved template does not have.
WHATSAPP_LINK_BUTTONS_ENABLED = env.bool("WHATSAPP_LINK_BUTTONS_ENABLED", default=False)
WHATSAPP_CONNECT_TIMEOUT_SECONDS = env.float("WHATSAPP_CONNECT_TIMEOUT_SECONDS", default=5.0)
WHATSAPP_READ_TIMEOUT_SECONDS = env.float("WHATSAPP_READ_TIMEOUT_SECONDS", default=10.0)
#: Status webhook (`notifications.whatsapp_webhook`). The verify token is any string you choose
#: and type into the Meta app's webhook settings; the app secret signs every callback.
WHATSAPP_WEBHOOK_VERIFY_TOKEN = env("WHATSAPP_WEBHOOK_VERIFY_TOKEN", default="")
WHATSAPP_APP_SECRET = env("WHATSAPP_APP_SECRET", default="")

# Booking chat (`apps.assistant`, ADR 0013). The chat is always on; this one switch picks who
# answers. True: the AI agent (Gemini, paid per token). False or unset: the guided chat
# (`apps.assistant.guided`), which answers from fixed steps and buttons, calls no model and costs
# nothing per message. Switched on but without a key and model, the guided chat answers and an
# error is logged: no customer text ever goes to a provider nobody configured (ADR 0004).
AI_ASSISTANT_ENABLED = env.bool("AI_ASSISTANT_ENABLED", default=False)
ASSISTANT_PRIMARY_PROVIDER = env("ASSISTANT_PRIMARY_PROVIDER", default="gemini")
ASSISTANT_FALLBACK_PROVIDER = env("ASSISTANT_FALLBACK_PROVIDER", default="")
GEMINI_API_KEY = env("GEMINI_API_KEY", default="")
GEMINI_MODEL = env("GEMINI_MODEL", default="")
GEMINI_API_BASE_URL = env(
    "GEMINI_API_BASE_URL", default="https://generativelanguage.googleapis.com/v1beta"
)
OPENAI_API_KEY = env("OPENAI_API_KEY", default="")

# Live stays remain closed until host settlement, commission and accommodation GST are ready.
# The separate sandbox switch exercises the booking journey using test credentials only.
# The legacy paid flag is retained for compatibility; it cannot bypass the sandbox guard.
STAY_PAID_RESERVATIONS_ENABLED = env.bool("STAY_PAID_RESERVATIONS_ENABLED", default=False)
STAY_ENQUIRY_ONLY_LAUNCH = True
STAY_SANDBOX_RESERVATIONS_ENABLED = env.bool("STAY_SANDBOX_RESERVATIONS_ENABLED", default=False)
# Only automated-test settings opt in to the deterministic provider.
STAY_ALLOW_FAKE_PAYMENTS = False
OPENAI_MODEL = env("OPENAI_MODEL", default="")
OPENAI_API_BASE_URL = env("OPENAI_API_BASE_URL", default="https://api.openai.com/v1")
ASSISTANT_LLM_CONNECT_TIMEOUT_SECONDS = env.float(
    "ASSISTANT_LLM_CONNECT_TIMEOUT_SECONDS", default=5.0
)
ASSISTANT_LLM_READ_TIMEOUT_SECONDS = env.float("ASSISTANT_LLM_READ_TIMEOUT_SECONDS", default=15.0)
ASSISTANT_MAX_OUTPUT_TOKENS = env.int("ASSISTANT_MAX_OUTPUT_TOKENS", default=1024)
#: Model calls per Customer message. A full booking step is usually one or two.
ASSISTANT_MAX_TOOL_ROUNDS = env.int("ASSISTANT_MAX_TOOL_ROUNDS", default=6)
#: No new model call starts after this. With the read timeout above, a turn ends inside ~45
#: seconds: under a reverse proxy's usual 60-second read timeout. The widget's own deadline is 55.
ASSISTANT_TURN_DEADLINE_SECONDS = env.int("ASSISTANT_TURN_DEADLINE_SECONDS", default=30)
ASSISTANT_TURN_LEASE_SECONDS = env.int("ASSISTANT_TURN_LEASE_SECONDS", default=90)
ASSISTANT_HISTORY_MESSAGES = env.int("ASSISTANT_HISTORY_MESSAGES", default=40)
ASSISTANT_MAX_MESSAGE_CHARS = env.int("ASSISTANT_MAX_MESSAGE_CHARS", default=1000)
ASSISTANT_MAX_USER_MESSAGES_PER_SESSION = env.int(
    "ASSISTANT_MAX_USER_MESSAGES_PER_SESSION", default=60
)
#: A spend ceiling across every conversation, counted over the last 24 hours.
ASSISTANT_DAILY_USER_MESSAGE_CAP = env.int("ASSISTANT_DAILY_USER_MESSAGE_CAP", default=5000)
