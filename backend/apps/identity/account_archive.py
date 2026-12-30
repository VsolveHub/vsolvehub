"""Detach one account's records from a person who keeps the other account.

Tax and consumer law require bookings, payments and ledgers to be kept, but somebody who deletes
their Customer account and signs up again must start empty. So the deleted side's records move to
an anonymous, inactive "archive" user. The login, with its phone number, stays with the account
that survives.

Only ownership moves. Columns that record who *did* something (``actor``, ``reviewed_by`` and the
like) stay, because they are the audit trail.
"""

from __future__ import annotations

import uuid

from django.apps import apps
from django.contrib.auth.hashers import make_password

from apps.identity.models import AccountScope, User

#: Every column that makes a row part of somebody's Customer account.
#: `tests/identity/test_account_separation.py` fails when a new one is missing here.
CUSTOMER_OWNED: tuple[tuple[str, str], ...] = (
    ("assistant.AssistantSession", "customer"),
    ("carts.BookingGroup", "customer"),
    ("carts.Cart", "customer"),
    ("carts.CheckoutSession", "customer"),
    ("commerce.Booking", "customer"),
    ("commerce.Order", "customer"),
    ("listings.Application", "applicant"),
    ("listings.JobSeekerProfile", "user"),
    ("listings.ListingResumeUpload", "applicant"),
    ("listings.SavedJob", "user"),
    ("locations.Address", "customer"),
    ("loyalty.CoinGrant", "customer"),
    ("loyalty.CoinTransaction", "customer"),
    ("loyalty.CouponUse", "customer"),
    ("loyalty.CustomerCompletion", "customer"),
    ("loyalty.ReferralAttribution", "referee"),
    ("loyalty.ReferralAttribution", "referrer"),
    ("loyalty.ReferralCode", "user"),
    ("loyalty.ReferralReward", "recipient"),
    ("ratings.PlatformFeedback", "customer"),
    ("rental.DrivingLicence", "customer"),
    ("rental.LicencePhoto", "customer"),
    ("rental.RentalBooking", "customer"),
    ("requirements.CustomerRequirement", "customer"),
    ("requirements.Engagement", "customer"),
    ("rides.FareQuote", "rider"),
    ("rides.Ride", "rider"),
    ("shared_trips.SharedBooking", "rider"),
    ("stay.StayContactPass", "customer"),
    ("stay.StayContactUnlock", "customer"),
    ("stay.StayEnquiry", "customer"),
    ("stay.StayReservation", "customer"),
    ("stay.StayReview", "customer"),
    ("stay.StayReviewPhoto", "customer"),
    ("stay.StayVisit", "customer"),
    ("wallet.WalletAccount", "customer"),
)

#: The Partner side hangs off its profile, so moving the profile moves all of it. It also frees
#: the person to open a new Partner account later.
PARTNER_OWNED: tuple[tuple[str, str], ...] = (("partners.PartnerProfile", "user"),)


def _create_archive_user() -> User:
    archive_id = uuid.uuid4()
    # `bulk_create` on purpose: `User.save()` normalises the phone number, and the placeholder is
    # deliberately not one.
    User.objects.bulk_create(
        [
            User(
                id=archive_id,
                phone_number=f"erased-{archive_id.hex[:9]}",
                is_active=False,
                password=make_password(None),
            )
        ]
    )
    return User.objects.get(id=archive_id)


def move_to_archive(*, user: User, scope: AccountScope) -> User:
    """Move everything ``user`` holds in the ``scope`` account to a new anonymous user."""

    from apps.notifications.models import NotificationIntent  # noqa: PLC0415
    from apps.ratings.models import ServiceRating  # noqa: PLC0415
    from apps.shared_trips.erasure import move_people  # noqa: PLC0415

    archive = _create_archive_user()
    move_people(user, archive, as_rider=scope == AccountScope.CUSTOMER)
    owned = CUSTOMER_OWNED if scope == AccountScope.CUSTOMER else PARTNER_OWNED
    for label, field in owned:
        apps.get_model(label)._default_manager.filter(**{field: user}).update(**{field: archive})

    mine, theirs = (
        (ServiceRating.RaterRole.CUSTOMER, ServiceRating.RaterRole.PARTNER)
        if scope == AccountScope.CUSTOMER
        else (ServiceRating.RaterRole.PARTNER, ServiceRating.RaterRole.CUSTOMER)
    )
    ServiceRating.objects.filter(rater=user, rater_role=mine).update(rater=archive)
    ServiceRating.objects.filter(recipient=user, rater_role=theirs).update(recipient=archive)
    NotificationIntent.objects.filter(recipient=user, audience=scope.value).update(
        recipient=archive
    )
    return archive
