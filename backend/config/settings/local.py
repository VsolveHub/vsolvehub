"""Local development settings."""

import socket
from pathlib import Path
from urllib.parse import urlparse

import environ

_backend_dir = Path(__file__).resolve().parents[2]
environ.Env.read_env(_backend_dir / ".env", overwrite=False)

from config.settings.base import *  # noqa: E402
from config.settings.guards import (  # noqa: E402
    guard_cashfree_sandbox,
    guard_cashfree_verification_sandbox,
    guard_razorpayx_test_keys,
)

# Base settings keep connections open for 60s (CONN_MAX_AGE), which is fine in
# production behind a pooler. Locally, three Next.js apps SSR-fanning catalog
# reads in parallel can exhaust Postgres's connection limit — close after each
# request instead.
DATABASES["default"]["CONN_MAX_AGE"] = 0

DEBUG = env.bool("DJANGO_DEBUG", default=True)
API_DOCS_ENABLED = env.bool("API_DOCS_ENABLED", default=True)
OTP_PROVIDER = env("OTP_PROVIDER", default="development")
OTP_DEVELOPMENT_CODE_ENABLED = env.bool("OTP_DEVELOPMENT_CODE_ENABLED", default=True)
GEOCODING_PROVIDER = env("GEOCODING_PROVIDER", default="google")
CUSTOMER_SITE_URL = env("CUSTOMER_SITE_URL", default="http://localhost:3000")
DOCUMENT_SCAN_PROVIDER = env("DOCUMENT_SCAN_PROVIDER", default="development")
RIDES_ACCESS = env("RIDES_ACCESS", default="everyone")
SELF_DRIVE_ACCESS = env("SELF_DRIVE_ACCESS", default="everyone")
DOCUMENT_STORAGE_PROVIDER = env("DOCUMENT_STORAGE_PROVIDER", default="development")

# ngrok tunnels for Razorpay (and similar) webhooks hit Django with a public Host
# header. Leading-dot entries are subdomain wildcards (Django ALLOWED_HOSTS).
ALLOWED_HOSTS = list(
    dict.fromkeys(
        [
            *ALLOWED_HOSTS,
            ".ngrok-free.dev",
            ".ngrok-free.app",
            ".ngrok.io",
            ".ngrok.app",
        ]
    )
)

# Customer payments go through Razorpay test mode locally (rzp_test_ keys in .env), the same
# Checkout as staging; there is no hand-capture shortcut. Payouts still default to the fake so a
# payout run settles without RazorpayX credentials; `PAYOUTS_ALLOW_FAKE_PROVIDER` is what
# `get_payout_provider` checks before letting it run outside `DEBUG`. Production refuses both fakes.
PAYMENT_PROVIDER = env("PAYMENT_PROVIDER", default="razorpay")
STAY_SANDBOX_RESERVATIONS_ENABLED = env.bool("STAY_SANDBOX_RESERVATIONS_ENABLED", default=True)
PAYOUT_PROVIDER = env("PAYOUT_PROVIDER", default="fake")
PAYOUTS_ALLOW_FAKE_PROVIDER = env.bool("PAYOUTS_ALLOW_FAKE_PROVIDER", default=True)
# Trying RazorpayX locally means test-mode keys. A live key here would pay real bank accounts.
guard_razorpayx_test_keys(RAZORPAYX_KEY_ID)
guard_cashfree_sandbox(CASHFREE_PAYOUT_API_BASE_URL)
guard_cashfree_verification_sandbox(CASHFREE_VERIFICATION_API_BASE_URL)

REST_FRAMEWORK["DEFAULT_RENDERER_CLASSES"] = [
    *REST_FRAMEWORK["DEFAULT_RENDERER_CLASSES"],
    "rest_framework.renderers.BrowsableAPIRenderer",
]

# Off by default, because local development is plain HTTP and a `Secure` cookie would never be
# stored at all. They exist as switches for the tunnelled-phone case: a cross-site session needs
# `SameSite=None`, browsers refuse `None` without `Secure`, and a tunnel is HTTPS anyway. Set all
# four together or none of them — see the note on `SESSION_COOKIE_SAMESITE` in base settings.
SESSION_COOKIE_SECURE = env.bool("SESSION_COOKIE_SECURE", default=False)
CSRF_COOKIE_SECURE = env.bool("CSRF_COOKIE_SECURE", default=False)

EMAIL_BACKEND = "django.core.mail.backends.console.EmailBackend"


def _local_dev_hosts() -> list[str]:
    """Expo Go uses the development machine's LAN address as the API host."""
    hosts = ["localhost", "127.0.0.1"]
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
            probe.connect(("8.8.8.8", 80))
            hosts.append(probe.getsockname()[0])
    except OSError:
        pass
    return hosts


def _local_dev_frontend_origins(hosts: list[str]) -> list[str]:
    """Allow the local Next and Expo web origins for credentialed requests."""
    ports = (3000, 3001, 3002, 8081, 8082)
    origins = [f"http://{host}:{port}" for host in hosts for port in ports]
    origins.extend(
        [
            "https://*.ngrok-free.dev",
            "https://*.ngrok-free.app",
            "https://*.ngrok.io",
            "https://*.ngrok.app",
        ]
    )
    return origins


_dev_hosts = _local_dev_hosts()
_dev_origins = _local_dev_frontend_origins(_dev_hosts)
ALLOWED_HOSTS = list(dict.fromkeys([*ALLOWED_HOSTS, *_dev_hosts]))
CSRF_TRUSTED_ORIGINS = list(dict.fromkeys([*CSRF_TRUSTED_ORIGINS, *_dev_origins]))
CORS_ALLOWED_ORIGINS = list(dict.fromkeys([*CORS_ALLOWED_ORIGINS, *_dev_origins]))

MESSAGE_TRANSPORT = env("MESSAGE_TRANSPORT", default="fake")
NOTIFICATIONS_ALLOW_FAKE_TRANSPORT = env.bool("NOTIFICATIONS_ALLOW_FAKE_TRANSPORT", default=True)


def _redis_is_available() -> bool:
    redis_url = env("REDIS_URL", default="redis://127.0.0.1:56379/0")
    try:
        parsed = urlparse(redis_url)
        host = parsed.hostname or "127.0.0.1"
        port = parsed.port or 56379
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        sock.settimeout(0.3)
        sock.connect((host, port))
        sock.close()
        return True
    except (OSError, ValueError):
        return False


if not _redis_is_available():
    CACHES = {
        "default": {
            "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
            "LOCATION": "vsolve-local-fallback",
        }
    }
