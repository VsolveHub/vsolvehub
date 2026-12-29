"""Ring a partner's phone once for every kind of job offer: the check before a partner release.

Run it against two or three real phones (one budget Infinix, Redmi or Tecno, and one Samsung) with
the partner app closed and the phone on silent:

    python manage.py send_ring_check --phone 9876543210

Every alert must ring like a call, on silent, full screen on a locked phone, and name its kind.
Each push carries exactly the ring keys a real offer of that kind carries
(`onesignal_delivery.ring_data`), but no real offer: there are no Accept buttons, and a tap only
opens the app.
"""

import time
import uuid
from typing import Any

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError, CommandParser

from apps.identity.phone import InvalidPhoneNumberError, normalize_phone_number
from apps.mobile.onesignal_delivery import RING_LABELS, ring_data
from apps.notifications import onesignal

#: Not a real purpose, so no screen claims the tap and the app opens on its home.
RING_CHECK_PURPOSE = "partner.ring_check"

#: How long each check rings. Shorter than the default gap, so two never ring at once.
RING_SECONDS = 30


class Command(BaseCommand):
    help = "Ring a partner's phone once for each kind of job offer (the release check)."

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument(
            "--phone", required=True, help="The partner's phone number, as they sign in with it."
        )
        parser.add_argument(
            "--gap",
            type=int,
            default=40,
            help="Seconds between alerts, so each one can be checked on its own (default 40).",
        )

    def handle(self, *_args: Any, **options: Any) -> None:
        try:
            phone = normalize_phone_number(str(options["phone"]))
        except InvalidPhoneNumberError as exc:
            raise CommandError(str(exc)) from exc
        user = get_user_model().objects.filter(phone_number=phone).first()
        if user is None:
            raise CommandError("No account signs in with that phone number.")
        app_id, rest_key = onesignal.app_credentials("PARTNER")
        if not app_id or not rest_key:
            raise CommandError("The partner OneSignal app is not configured.")

        kinds = list(RING_LABELS.items())
        for number, (purpose, label) in enumerate(kinds, start=1):
            result = onesignal.send_push_to_external_ids(
                external_ids=[str(user.pk)],
                heading=f"{label} (release check)",
                body="Did this ring like a call? This is a test, not a real job.",
                data={
                    "purpose": RING_CHECK_PURPOSE,
                    # A real id's shape: the phone reports a ring by it, and the server ignores
                    # an id that is not one of the partner's offers.
                    "offer_id": str(uuid.uuid4()),
                    **ring_data(purpose, ring_seconds=RING_SECONDS, answerable=False),
                },
                app_id=app_id,
                rest_api_key=rest_key,
                ttl=RING_SECONDS,
                priority=10,
                android_channel_id=settings.ONESIGNAL_PARTNER_OFFER_CHANNEL_ID or None,
                android_visibility=1,
                ios_sound=onesignal.PARTNER_OFFER_IOS_SOUND,
            )
            outcome = "sent" if result.get("success") else f"NOT SENT {result.get('errors')}"
            self.stdout.write(f"{number}/{len(kinds)} {label}: {outcome}")
            if number < len(kinds) and options["gap"] > 0:
                time.sleep(options["gap"])
        self.stdout.write("Done. Each one should have rung like a call, even on silent.")
