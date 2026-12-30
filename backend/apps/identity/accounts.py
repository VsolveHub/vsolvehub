"""Customer and Partner are two accounts behind one login.

``User`` is the phone number somebody signs in with. This module answers which accounts that
person holds, which app a request came from, and whether a session may still be used by that app.
Deleting one account is `apps.identity.account_deletion`.
"""

from __future__ import annotations

import uuid
from typing import Any

from django.utils import timezone

from apps.identity.hashing import keyed_hash
from apps.identity.models import (
    AccountScope,
    BlockedPartnerNumber,
    CustomerProfile,
    PrivacyRequest,
    Role,
    User,
    UserRole,
    UserSession,
)

#: Sent by every Customer and Partner app, web and native. Operations sends nothing.
APP_HEADER = "X-Vsolve-App"


def request_app(request: Any) -> AccountScope | None:
    """The account the calling app belongs to, or None (Operations, or an old app build)."""

    value = str(request.headers.get(APP_HEADER, "")).strip().upper()
    return AccountScope(value) if value in AccountScope.values else None


def other_account(scope: str) -> AccountScope:
    return AccountScope.PARTNER if scope == AccountScope.CUSTOMER else AccountScope.CUSTOMER


def _has_customer_activity(user: User) -> bool:
    """Anything that only the Customer side of the product creates."""

    # Local imports: identity is the layer everything else builds on.
    from apps.carts.models import Cart  # noqa: PLC0415
    from apps.commerce.models import Booking  # noqa: PLC0415
    from apps.listings.models import Application, JobSeekerProfile  # noqa: PLC0415
    from apps.locations.models import Address  # noqa: PLC0415
    from apps.mobile.models import PushDevice  # noqa: PLC0415
    from apps.notifications.models import CustomerPushSubscription  # noqa: PLC0415
    from apps.rental.models import RentalBooking  # noqa: PLC0415
    from apps.requirements.models import CustomerRequirement  # noqa: PLC0415
    from apps.rides.models import Ride  # noqa: PLC0415
    from apps.shared_trips.models import SharedBooking  # noqa: PLC0415
    from apps.stay.models import StayEnquiry, StayReservation, StayVisit  # noqa: PLC0415
    from apps.wallet.models import WalletAccount  # noqa: PLC0415

    return any(
        queryset.exists()
        for queryset in (
            Booking.objects.filter(customer=user),
            Address.objects.filter(customer=user),
            Cart.objects.filter(customer=user),
            WalletAccount.objects.filter(customer=user),
            CustomerRequirement.objects.filter(customer=user),
            RentalBooking.objects.filter(customer=user),
            StayReservation.objects.filter(customer=user),
            StayEnquiry.objects.filter(customer=user),
            StayVisit.objects.filter(customer=user),
            Ride.objects.filter(rider=user),
            SharedBooking.objects.filter(rider=user),
            JobSeekerProfile.objects.filter(user=user),
            Application.objects.filter(applicant=user),
            CustomerPushSubscription.objects.filter(user=user),
            PushDevice.objects.filter(user=user, app=PushDevice.App.CUSTOMER),
        )
    )


def has_partner_account(user: User) -> bool:
    from apps.partners.models import PartnerProfile  # noqa: PLC0415

    return PartnerProfile.objects.filter(user=user).exists()


def has_customer_account(user: User) -> bool:
    """Whether this person has a Customer account.

    A customer profile is enough. Before the accounts were separated every sign-in made one,
    Partner app included, and nothing recorded which app it came from. Keeping an empty account
    is harmless; treating a used one as unused would let deleting the Partner account erase the
    login with it.
    """

    return CustomerProfile.objects.filter(user=user).exists() or _has_customer_activity(user)


def existing_accounts(user: User) -> set[AccountScope]:
    accounts: set[AccountScope] = set()
    if has_customer_account(user):
        accounts.add(AccountScope.CUSTOMER)
    if has_partner_account(user):
        accounts.add(AccountScope.PARTNER)
    return accounts


def open_customer_account(user: User, *, referral_code: str = "") -> None:
    """Make sure the Customer account exists, rewarding the signup the first time it is made."""

    now = timezone.now()
    profile, created = CustomerProfile.objects.get_or_create(user=user, defaults={"opened_at": now})
    if not created and profile.opened_at is None:
        CustomerProfile.objects.filter(pk=profile.pk).update(opened_at=now)
    role, _ = Role.objects.get_or_create(
        code="customer",
        defaults={"name": "Customer", "is_system": True},
    )
    UserRole.objects.get_or_create(user=user, role=role, revoked_at__isnull=True)
    if not created:
        return
    # Deleting the Customer account and coming back is not a second signup.
    if PrivacyRequest.objects.filter(
        user=user,
        kind=PrivacyRequest.Kind.ERASURE,
        scope=AccountScope.CUSTOMER,
        status=PrivacyRequest.Status.COMPLETED,
    ).exists():
        return
    # Referral codes are accepted only here, when the account is first made, and signup coin
    # campaigns fire exactly once.
    from apps.loyalty.services.signup import on_customer_signup  # noqa: PLC0415

    on_customer_signup(user=user, referral_code=referral_code)


def partner_signup_blocked(user: User) -> bool:
    return BlockedPartnerNumber.objects.filter(phone_hash=keyed_hash(user.phone_number)).exists()


def _is_deleting_or_deleted(user: User, scope: AccountScope) -> bool:
    erasures = PrivacyRequest.objects.filter(
        user=user, kind=PrivacyRequest.Kind.ERASURE, scope=scope
    )
    if erasures.filter(status__in=PrivacyRequest.OPEN_STATUSES).exists():
        return True
    return erasures.filter(
        status=PrivacyRequest.Status.COMPLETED
    ).exists() and scope not in existing_accounts(user)


def session_allows_app(*, session_id: uuid.UUID, user: User, app: AccountScope) -> bool:
    """Whether this session still counts as signed in for ``app``; records its first use.

    False means the app should treat the person as signed out: that account is being deleted, or
    has been. Signing in to that app again is what restores it (or opens a new one).
    """

    session = UserSession.objects.only(
        "id", "uses_customer", "uses_partner", "customer_closes_at", "partner_closes_at"
    ).get(pk=session_id)
    customer = app == AccountScope.CUSTOMER
    closes_at = session.customer_closes_at if customer else session.partner_closes_at
    if closes_at is not None:
        return closes_at > timezone.now()
    if session.uses_customer if customer else session.uses_partner:
        return True
    if _is_deleting_or_deleted(user, app):
        return False
    if customer:
        open_customer_account(user)
        UserSession.objects.filter(pk=session.pk).update(uses_customer=True)
    else:
        UserSession.objects.filter(pk=session.pk).update(uses_partner=True)
    return True
