"""Account deletion: a closed account, a grace period, holds, then erasure.

## One account at a time

One phone number can hold a Customer account and a Partner account. A deletion names one of them
(``PrivacyRequest.scope``) and touches only that one: its sessions, holds, data and records. The
phone number, name and email are erased only with the last account.

## The lifecycle, and where it comes from

It follows the pattern the large platforms use (Uber: "restore your account by signing back in";
deletion keeps tax, legal and transaction records for years) and the DPDP Rules 2025 (Rule 8:
erasure pauses when the person signs in again). Google Play requires an in-app path and a web
page; both file the same request here.

1. **Request** (`request_account_deletion`). Refused while that account has open bookings or
   projects, because deleting somebody mid-job strands a Customer or a Partner. Otherwise an ERASURE
   `PrivacyRequest` is filed with ``scheduled_for`` = now + the grace period, that app's other
   sessions are signed out, the current one is cut to a few minutes so the app can show its
   confirmation and sign itself out, and a Partner deletion takes the Partner offline.
2. **Grace period.** Signing in to the same app cancels the request
   (`cancel_deletion_on_sign_in`, called from `create_authenticated_session`), and the person
   gets an in-app notice saying so. Signing in to the other app does not.
3. **Erasure** (`erase_account`), by the hourly sweep once ``scheduled_for`` passes, or by
   Operations ("Erase now", step-up). Refused while a hold stands: open work, or money owed
   either way. The sweep turns a refusal into ``IN_REVIEW`` with the hold in ``notes`` and checks
   again every run; a hold an operator placed by hand waits for that operator.

## What erasure removes, and what it keeps

Removed: name, phone number, email, profile photo, ID and KYC documents (the stored files too),
UPI ID and legal name, saved addresses (house-level detail; the city and a rounded position stay
on past bookings), devices, push subscriptions, sessions, sign-in codes and preferences. A
Partner is offboarded and their payout account retired. A Customer's job profile and resumes are
deleted, and `apps.identity.account_scrub` removes the personal details left on job applications,
rides, parcels, stays and assistant chats.

Kept, attached to an anonymised user (see `apps.identity.account_archive` when the other account
survives): bookings, payments, invoices, payouts and ledger entries, consent receipts and audit
events. Tax and consumer law require them. The public
deletion page states this, so it is a promise as well as a rule.

Crew rosters involve other people with their own rights and need a separate retention policy.
Rental, stay and job listings are withdrawn at erasure; transaction records are retained.
"""

from __future__ import annotations

import logging
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta
from functools import partial
from typing import Any, cast

from django.conf import settings
from django.contrib.auth.hashers import make_password
from django.db import transaction
from django.db.models import F, Q, Sum
from django.utils import timezone

from apps.identity.account_archive import move_to_archive
from apps.identity.account_scrub import coarse, scrub_customer_records
from apps.identity.accounts import existing_accounts, other_account
from apps.identity.hashing import keyed_hash
from apps.identity.models import (
    AccountScope,
    BlockedPartnerNumber,
    CommunicationPreference,
    CustomerProfile,
    Device,
    OtpChallenge,
    PrivacyRequest,
    User,
    UserRole,
    UserSession,
)
from apps.identity.services import record_access_event

logger = logging.getLogger(__name__)

#: How long the device that filed the request keeps its session: long enough to show "your
#: account is closed" and sign itself out, short enough that a device that never signs out is
#: closed anyway.
CURRENT_SESSION_GRACE = timedelta(minutes=10)

ERASED_PARTNER_NAME = "Deleted partner"

#: Hold kinds. Stable strings: Operations filters and the console copy key off them.
HOLD_OPEN_WORK = "open_work"
HOLD_MONEY_OWED = "money_owed"
HOLD_WALLET_BALANCE = "wallet_balance"
HOLD_ACCOUNT_UNSPECIFIED = "account_unspecified"

BOTH_ACCOUNTS = frozenset(AccountScope)

#: Audit actions, one per decision.
ACTION_REQUESTED = "identity.privacy_request_created"
ACTION_CANCELLED = "identity.account_deletion_cancelled"
ACTION_HELD = "identity.account_deletion_held"
ACTION_RELEASED = "identity.account_deletion_released"
ACTION_REJECTED = "identity.privacy_request_rejected"
ACTION_COMPLETED = "identity.privacy_request_completed"
ACTION_ERASED = "identity.account_erased"


class AccountDeletionRefusedError(RuntimeError):
    """The request cannot be filed yet. ``code`` is the stable API error code."""

    def __init__(self, *, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


class AccountDeletionStateError(RuntimeError):
    """The command does not apply to the request in its current status."""


@dataclass(frozen=True, slots=True)
class DeletionHold:
    """Something that must be settled before an account can be erased."""

    kind: str
    detail: str


class AccountDeletionHeldError(RuntimeError):
    def __init__(self, holds: list[DeletionHold]) -> None:
        super().__init__("; ".join(hold.detail for hold in holds))
        self.holds = holds


def grace_period() -> timedelta:
    return timedelta(days=int(settings.ACCOUNT_DELETION_GRACE_DAYS))


def _rupees(paise: int) -> str:
    from apps.commerce.documents.money import format_money  # noqa: PLC0415

    return format_money(paise)


# ---------------------------------------------------------------------------
# Holds
# ---------------------------------------------------------------------------


def _affected_accounts(scope: str, accounts: set[AccountScope]) -> frozenset[AccountScope]:
    """The sides a deletion reaches: just its own while the other account exists, else all."""

    if other_account(scope) in accounts:
        return frozenset({AccountScope(scope)})
    return BOTH_ACCOUNTS


def _resolve_scope(scope: str, accounts: set[AccountScope]) -> AccountScope:
    """The account a request without a named one means. Only safe when there is one."""

    if scope:
        return AccountScope(scope)
    return next(iter(accounts), AccountScope.CUSTOMER)


def _open_project_count(user: User, sides: frozenset[AccountScope]) -> int:
    """Workforce and project requests still going on.

    A finished job closes its request, so a warranty period does not count. A `DRAFT` was never
    sent to anyone. `RateCardBooking` is not counted: a confirmed one never changes again.
    """

    from apps.requirements.models import CustomerRequirement, Engagement  # noqa: PLC0415

    count = 0
    if AccountScope.CUSTOMER in sides:
        count += (
            CustomerRequirement.objects.filter(customer=user)
            .exclude(
                status__in=(
                    CustomerRequirement.Status.DRAFT,
                    *CustomerRequirement.CLOSED_STATUSES,
                )
            )
            .count()
        )
    if AccountScope.PARTNER in sides:
        # Some cancellations close the request and leave the engagement row behind, so a closed
        # request settles it.
        count += (
            Engagement.objects.filter(
                partner__user=user,
                status__in=(
                    Engagement.Status.PENDING_START,
                    Engagement.Status.ACTIVE,
                    Engagement.Status.COMPLETING,
                    Engagement.Status.DISPUTED,
                ),
            )
            .exclude(requirement__status__in=CustomerRequirement.CLOSED_STATUSES)
            .count()
        )
    return count


def _open_booking_count(user: User, sides: frozenset[AccountScope] = BOTH_ACCOUNTS) -> int:
    # Local imports: identity is the layer everything else builds on.
    from apps.commerce.models import Booking  # noqa: PLC0415
    from apps.fulfilment.services import TERMINAL_BOOKING_STATUSES  # noqa: PLC0415
    from apps.rental.models import RentalBooking  # noqa: PLC0415
    from apps.rides.models import OPEN_RIDE_STATES, Ride, RideState  # noqa: PLC0415
    from apps.shared_trips.erasure import open_count as open_shared_trips  # noqa: PLC0415
    from apps.stay.models import StayReservation, StayVisit  # noqa: PLC0415

    def involving(as_customer: str, as_partner: str) -> Q:
        condition = Q(pk__in=[])
        if AccountScope.CUSTOMER in sides:
            condition |= Q(**{as_customer: user})
        if AccountScope.PARTNER in sides:
            condition |= Q(**{as_partner: user})
        return condition

    return (
        _open_project_count(user, sides)
        + Booking.objects.filter(involving("customer", "partner__user"))
        .exclude(status__in=TERMINAL_BOOKING_STATUSES)
        .count()
        + RentalBooking.objects.filter(involving("customer", "asset__partner__user"))
        .exclude(status__in=(RentalBooking.Status.RETURNED, RentalBooking.Status.CANCELLED))
        .count()
        + StayReservation.objects.filter(involving("customer", "property__host__user"))
        .exclude(
            status__in=(
                StayReservation.Status.CHECKED_OUT,
                StayReservation.Status.CANCELLED,
                StayReservation.Status.NO_SHOW,
            )
        )
        .count()
        + StayVisit.objects.filter(
            involving("customer", "property__host__user"),
            status__in=(StayVisit.Status.REQUESTED, StayVisit.Status.ACCEPTED),
            visit_date__gte=timezone.localdate(),
        ).count()
        + Ride.objects.filter(
            involving("rider", "captain__user"),
            state__in=(*OPEN_RIDE_STATES, RideState.BOOKED),
        ).count()
        + open_shared_trips(
            user,
            as_rider=AccountScope.CUSTOMER in sides,
            as_driver=AccountScope.PARTNER in sides,
        )
    )


def deletion_holds(user: User, scope: str = "") -> list[DeletionHold]:
    """Everything that must be settled before this account can be erased. Empty means none."""

    from apps.partners.models import PartnerProfile  # noqa: PLC0415
    from apps.payouts.services import partner_balance_paise  # noqa: PLC0415
    from apps.rides.selectors import due_fees  # noqa: PLC0415
    from apps.wallet.models import WalletAccount  # noqa: PLC0415

    accounts = existing_accounts(user)
    if not scope and len(accounts) > 1:
        return [
            DeletionHold(
                kind=HOLD_ACCOUNT_UNSPECIFIED,
                detail=(
                    "This person has a Customer and a Partner account and the request does not "
                    "say which. Ask them, cancel this request and file it for that account."
                ),
            )
        ]
    sides = _affected_accounts(_resolve_scope(scope, accounts), accounts)

    holds: list[DeletionHold] = []
    open_bookings = _open_booking_count(user, sides)
    if open_bookings:
        holds.append(
            DeletionHold(
                kind=HOLD_OPEN_WORK,
                detail=(
                    f"{open_bookings} booking(s) or project(s) are still open. They must be "
                    "finished or cancelled first."
                ),
            )
        )

    partner = (
        PartnerProfile.objects.filter(user=user).first() if AccountScope.PARTNER in sides else None
    )
    if partner is not None:
        balance = partner_balance_paise(partner)
        owed = sum(
            balance[key]
            for key in (
                "pending_paise",
                "available_paise",
                "clearing_paise",
                "held_paise",
                "reserved_paise",
            )
        )
        if owed > 0:
            holds.append(
                DeletionHold(
                    kind=HOLD_MONEY_OWED,
                    detail=(
                        f"{_rupees(owed)} is still to be paid to this partner. Pay it out "
                        "before the bank account is retired."
                    ),
                )
            )
        elif owed < 0:
            holds.append(
                DeletionHold(
                    kind=HOLD_MONEY_OWED,
                    detail=f"This partner owes {_rupees(-owed)}. Settle or write it off first.",
                )
            )
        fees_due = due_fees().filter(partner=partner).aggregate(total=Sum("fee_paise"))["total"]
        if fees_due:
            holds.append(
                DeletionHold(
                    kind=HOLD_MONEY_OWED,
                    detail=(
                        f"This captain owes {_rupees(fees_due)} in daily fees. They must be paid "
                        "first."
                    ),
                )
            )

    wallet = (
        WalletAccount.objects.filter(customer=user).first()
        if AccountScope.CUSTOMER in sides
        else None
    )
    if wallet is not None and wallet.balance_paise > 0:
        holds.append(
            DeletionHold(
                kind=HOLD_WALLET_BALANCE,
                detail=(
                    f"{_rupees(wallet.balance_paise)} is left in the wallet. Refund or adjust "
                    "it to zero first."
                ),
            )
        )
    return holds


def _hold_note(holds: list[DeletionHold]) -> str:
    return ("On hold: " + " ".join(hold.detail for hold in holds))[:500]


# ---------------------------------------------------------------------------
# Request and cancel
# ---------------------------------------------------------------------------


def _open_erasures(user: User) -> list[PrivacyRequest]:
    return list(
        PrivacyRequest.objects.select_for_update().filter(
            user=user,
            kind=PrivacyRequest.Kind.ERASURE,
            status__in=PrivacyRequest.OPEN_STATUSES,
        )
    )


def _session_apps(session: UserSession) -> set[AccountScope]:
    """Which apps are using a session. Old app builds are told apart by their push device."""

    apps_in_use: set[AccountScope] = set()
    if session.uses_customer:
        apps_in_use.add(AccountScope.CUSTOMER)
    if session.uses_partner:
        apps_in_use.add(AccountScope.PARTNER)
    # `push_devices` is the reverse side of `PushDevice.session`, which type checkers cannot see.
    devices = cast(Any, session).push_devices.all()
    apps_in_use.update(AccountScope(device.app.upper()) for device in devices)
    return apps_in_use


def _close_sessions(
    *,
    user: User,
    scope: AccountScope,
    other_survives: bool,
    keep_session_key: str | None,
    now: datetime,
) -> None:
    """Sign that account out everywhere, except a short window for the device that asked.

    With no other account, that is every session. Otherwise only this app's sessions end; one
    shared with the other app stays alive and is signed out for this app alone.
    """

    keep_hash = keyed_hash(keep_session_key) if keep_session_key else None
    sessions = UserSession.objects.filter(user=user, revoked_at__isnull=True).prefetch_related(
        "push_devices"
    )
    for session in sessions:
        apps_in_use = _session_apps(session)
        if other_survives and scope not in apps_in_use:
            continue
        current = session.session_key_hash == keep_hash
        deadline = now + CURRENT_SESSION_GRACE if current else now
        row = UserSession.objects.filter(pk=session.pk)
        if other_survives and other_account(scope) in apps_in_use:
            if scope == AccountScope.CUSTOMER:
                row.update(uses_customer=False, customer_closes_at=deadline)
            else:
                row.update(uses_partner=False, partner_closes_at=deadline)
        elif current:
            row.filter(expires_at__gt=deadline).update(expires_at=deadline)
        else:
            row.update(revoked_at=now)


def _reopen_sessions(*, user: User, scope: str) -> None:
    """A cancelled deletion: shared sessions count as signed in to that app again."""

    sessions = UserSession.objects.filter(user=user)
    if scope != AccountScope.PARTNER:
        sessions.update(customer_closes_at=None)
    if scope != AccountScope.CUSTOMER:
        sessions.update(partner_closes_at=None)


def _take_partner_offline(*, user: User, now: datetime) -> None:
    from django.core.cache import cache  # noqa: PLC0415

    from apps.partners.models import (  # noqa: PLC0415
        PartnerOnlineSession,
        PartnerProfile,
        PartnerShift,
    )
    from apps.partners.selectors import presence_cache_key  # noqa: PLC0415
    from apps.rides.models import CaptainDutySession  # noqa: PLC0415

    partner = PartnerProfile.objects.filter(user=user).first()
    if partner is None:
        return
    PartnerOnlineSession.objects.filter(partner=partner, ended_at__isnull=True).update(
        ended_at=now, end_reason=PartnerOnlineSession.EndReason.OFFBOARDED
    )
    PartnerShift.objects.filter(partner=partner, ended_at__isnull=True).update(
        ended_at=now, end_reason=PartnerShift.EndReason.OFFBOARDED
    )
    CaptainDutySession.objects.filter(partner=partner, ended_at__isnull=True).update(
        ended_at=now, end_reason=CaptainDutySession.EndReason.OPERATIONS
    )
    transaction.on_commit(partial(_forget_captain_position, partner.id))
    try:
        cache.delete(presence_cache_key(partner.id))
    except Exception:
        # The ended session is the fact; the cache entry lapses on its own TTL.
        logger.warning("account_deletion_presence_cache_delete_failed", exc_info=True)


def _forget_captain_position(partner_id: uuid.UUID) -> None:
    from apps.rides.location import LocationStoreError, forget  # noqa: PLC0415

    try:
        forget(partner_id)
    except LocationStoreError:
        # Duty is closed in PostgreSQL; the ephemeral position also expires on its own.
        logger.warning("account_deletion_captain_cache_delete_failed", exc_info=True)


def request_account_deletion(
    *,
    user: User,
    current_session_key: str | None,
    scope: str | None = None,
    actor: User | None = None,
    reason: str = "",
) -> PrivacyRequest:
    """File (or return the already open) deletion request for one of ``user``'s accounts.

    ``scope`` may be left out only when the person has a single account. ``actor`` is the
    operator filing it on the person's behalf (support channel); ``None`` when the person filed
    it themselves. Repeating the call returns the open request unchanged.
    """

    with transaction.atomic():
        # One lock per person serialises two taps of the same button.
        User.objects.select_for_update().filter(pk=user.pk).first()
        accounts = existing_accounts(user)
        if not scope and len(accounts) > 1:
            raise AccountDeletionRefusedError(
                code="account_scope_required",
                message=(
                    "You have a Customer account and a Partner account. Update the app, or use "
                    "the website of the account you want to delete."
                ),
            )
        target = _resolve_scope(scope or "", accounts)
        if accounts and target not in accounts:
            raise AccountDeletionRefusedError(
                code="account_not_found",
                message=f"You do not have a {target.label} account to delete.",
            )

        open_requests = _open_erasures(user)
        for existing in open_requests:
            if existing.scope == target:
                return existing

        other_survives = other_account(target) in accounts
        sides = _affected_accounts(target, accounts)
        if _open_booking_count(user, sides):
            raise AccountDeletionRefusedError(
                code="account_deletion_open_work",
                message=(
                    "You have bookings or projects that are still open. Finish or cancel them "
                    "first, then delete your account. If you cannot cancel one, contact support."
                ),
            )

        now = timezone.now()
        # A request from before the accounts were separated is replaced by this precise one.
        for unscoped in (item for item in open_requests if not item.scope):
            unscoped.status = PrivacyRequest.Status.CANCELLED
            unscoped.cancelled_at = now
            unscoped.notes = "Replaced by a request that says which account to delete."
            unscoped.save(update_fields=("status", "cancelled_at", "notes"))

        privacy_request = PrivacyRequest.objects.create(
            user=user,
            kind=PrivacyRequest.Kind.ERASURE,
            scope=target,
            status=PrivacyRequest.Status.RECEIVED,
            requested_at=now,
            scheduled_for=now + grace_period(),
            handled_by=actor,
            notes=(f"Filed by Operations: {reason.strip()}"[:500] if actor else ""),
        )
        _close_sessions(
            user=user,
            scope=target,
            other_survives=other_survives,
            keep_session_key=current_session_key,
            now=now,
        )
        if AccountScope.PARTNER in sides:
            _take_partner_offline(user=user, now=now)
        record_access_event(
            actor=actor or user,
            subject_user=user,
            action=ACTION_REQUESTED,
            object_type="privacy_request",
            object_id=privacy_request.id,
            metadata={
                "kind": PrivacyRequest.Kind.ERASURE,
                "scope": target.value,
                "scheduled_for": privacy_request.scheduled_for.isoformat()
                if privacy_request.scheduled_for
                else "",
                "filed_by_operations": actor is not None,
            },
        )
        return privacy_request


def _notify_cancelled(user: User, privacy_request: PrivacyRequest) -> None:
    from apps.notifications.services import request_notification  # noqa: PLC0415
    from apps.partners.models import PartnerProfile  # noqa: PLC0415

    audience = privacy_request.scope or (
        "PARTNER" if PartnerProfile.objects.filter(user=user).exists() else "CUSTOMER"
    )
    try:
        request_notification(
            recipient_id=user.id,
            purpose="identity.account_deletion_cancelled",
            channel="IN_APP",
            audience=audience,
            template_code="account_deletion_cancelled",
            context={},
            idempotency_key=f"account-deletion-cancelled:{privacy_request.id}",
        )
    except Exception:
        # The cancellation is the fact that matters; the notice must not undo it.
        logger.exception(
            "account_deletion_cancel_notice_failed",
            extra={"privacy_request_id": str(privacy_request.id)},
        )


def cancel_deletion_on_sign_in(user: User, app: str | None = None) -> list[PrivacyRequest]:
    """Signing in before the deletion date keeps the account (DPDP Rule 8, Uber's model).

    Only the account of the app signed in to. ``app`` is None for old app builds, which cannot
    say; they keep everything, because data kept by mistake can still be deleted later.
    """

    with transaction.atomic():
        cancelled = [item for item in _open_erasures(user) if not app or item.scope in {"", app}]
        for privacy_request in cancelled:
            privacy_request.status = PrivacyRequest.Status.CANCELLED
            privacy_request.cancelled_at = timezone.now()
            privacy_request.notes = (
                "Cancelled: the person signed in again before the deletion date."
            )
            privacy_request.save(update_fields=("status", "cancelled_at", "notes"))
            _reopen_sessions(user=user, scope=privacy_request.scope)
            record_access_event(
                actor=user,
                subject_user=user,
                action=ACTION_CANCELLED,
                object_type="privacy_request",
                object_id=privacy_request.id,
                metadata={"by": "sign_in"},
            )
            transaction.on_commit(partial(_notify_cancelled, user, privacy_request))
        return cancelled


# ---------------------------------------------------------------------------
# Erasure
# ---------------------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class ErasureResult:
    privacy_request_id: uuid.UUID
    files_deleted: int
    partner_offboarded: bool


def _erased_phone(user: User) -> str:
    """Unique, never a dialable number, and inside the 16 characters the column allows."""

    return f"erased-{user.id.hex[:9]}"


def _erase_addresses(*, user: User, now: datetime) -> None:
    from apps.locations.models import Address  # noqa: PLC0415

    # Past bookings reference these rows (PROTECT), so they are scrubbed, not deleted.
    for address in Address.objects.filter(customer=user):
        Address.objects.filter(pk=address.pk).update(
            label="Deleted",
            line1="",
            line2="",
            landmark="",
            locality="",
            latitude=coarse(address.latitude),
            longitude=coarse(address.longitude),
            is_default=False,
            archived_at=address.archived_at or now,
            updated_at=now,
        )


def _erase_push(user: User) -> None:
    from apps.mobile.models import PushDevice  # noqa: PLC0415
    from apps.notifications.models import (  # noqa: PLC0415
        CustomerPushSubscription,
        PushNotificationPreference,
    )
    from apps.partners.models import PartnerPushSubscription  # noqa: PLC0415

    PushDevice.objects.filter(user=user).delete()
    CustomerPushSubscription.objects.filter(user=user).delete()
    PushNotificationPreference.objects.filter(user=user).delete()
    PartnerPushSubscription.objects.filter(user=user).delete()


def _erase_identity(*, user: User, now: datetime) -> None:
    from apps.shared_trips.erasure import remember_suspension  # noqa: PLC0415

    old_phone = user.phone_number
    remember_suspension(user)
    # `update()` on purpose: `User.save()` normalises the phone number, and the placeholder is
    # deliberately not one.
    User.objects.filter(pk=user.pk).update(
        phone_number=_erased_phone(user),
        full_name="",
        email="",
        is_active=False,
        password=make_password(None),
        updated_at=now,
    )
    CustomerProfile.objects.filter(user=user).update(display_name="", updated_at=now)
    UserSession.objects.filter(user=user, revoked_at__isnull=True).update(revoked_at=now)
    Device.objects.filter(user=user).update(label="", revoked_at=now)
    UserRole.objects.filter(user=user, revoked_at__isnull=True).update(revoked_at=now)
    OtpChallenge.objects.filter(phone_number=old_phone).delete()
    CommunicationPreference.objects.filter(user=user).delete()
    _erase_addresses(user=user, now=now)
    _erase_push(user)


def _revoke_role(*, user: User, code: str, now: datetime) -> None:
    UserRole.objects.filter(user=user, role__code=code, revoked_at__isnull=True).update(
        revoked_at=now
    )


def _erase_customer_account(*, user: User, now: datetime) -> None:
    """The Customer side only. The login, name and phone stay for the Partner account."""

    from apps.mobile.models import PushDevice  # noqa: PLC0415
    from apps.notifications.models import (  # noqa: PLC0415
        CustomerPushSubscription,
        PushNotificationPreference,
    )

    # Before the records move: the scrub finds addresses by their owner.
    _erase_addresses(user=user, now=now)
    PushDevice.objects.filter(user=user, app=PushDevice.App.CUSTOMER).delete()
    CustomerPushSubscription.objects.filter(user=user).delete()
    PushNotificationPreference.objects.filter(
        user=user, role=PushNotificationPreference.Role.CUSTOMER
    ).delete()
    CustomerProfile.objects.filter(user=user).delete()
    _revoke_role(user=user, code="customer", now=now)


def _erase_partner_login_data(*, user: User, now: datetime) -> None:
    """What the Partner side hangs on the login itself rather than on the partner profile."""

    from apps.mobile.models import PartnerJobAlertSetup, PushDevice  # noqa: PLC0415
    from apps.notifications.models import PushNotificationPreference  # noqa: PLC0415
    from apps.partners.models import PartnerPushSubscription  # noqa: PLC0415

    PushDevice.objects.filter(user=user, app=PushDevice.App.PARTNER).delete()
    PartnerJobAlertSetup.objects.filter(user=user).delete()
    PartnerPushSubscription.objects.filter(user=user).delete()
    PushNotificationPreference.objects.filter(
        user=user, role=PushNotificationPreference.Role.PARTNER
    ).delete()
    _revoke_role(user=user, code="partner", now=now)


def _partner_object_keys(partner: Any) -> list[str]:
    from apps.partners.models import PartnerDocument, PartnerDocumentUpload  # noqa: PLC0415

    keys = [partner.photo_object_key] if partner.photo_object_key else []
    keys += [
        key
        for key in PartnerDocument.objects.filter(application__partner=partner).values_list(
            "object_key", flat=True
        )
        if key
    ]
    keys += list(
        PartnerDocumentUpload.objects.filter(application__partner=partner).values_list(
            "object_key", flat=True
        )
    )
    return keys


def _offboard_application(*, partner: Any, actor: User) -> bool:
    from apps.partners.models import (  # noqa: PLC0415
        PartnerApplication,
        PartnerApplicationTransition,
    )

    application = PartnerApplication.objects.select_for_update().filter(partner=partner).first()
    if application is None or application.status == PartnerApplication.Status.OFFBOARDED:
        return False
    previous = application.status
    application.status = PartnerApplication.Status.OFFBOARDED
    application.version += 1
    application.save(update_fields=("status", "version", "updated_at"))
    PartnerApplicationTransition.objects.create(
        application=application,
        from_status=previous,
        to_status=PartnerApplication.Status.OFFBOARDED,
        actor=actor,
        reason_code="account_erased",
        reason="Account deleted at the partner's request.",
        application_version=application.version,
    )
    return True


def _erase_employer_data(partner: Any) -> None:
    """Blank what an employer gave: their email and home location, and their business's details.

    A proprietor's GSTIN contains their PAN, so it goes too. The public logo is deleted once the
    erasure commits, so a rolled-back erasure never leaves a row pointing at a missing file.
    """

    from apps.partners.models import EmployerProfile, PartnerBusinessProfile  # noqa: PLC0415

    EmployerProfile.objects.filter(partner=partner).update(email="", area="", city="", pin_code="")
    businesses = PartnerBusinessProfile.objects.filter(partner=partner)
    for business in businesses:
        if business.logo:
            transaction.on_commit(partial(business.logo.storage.delete, business.logo.name))
    businesses.update(
        trade_name="",
        address="",
        area="",
        pin_code="",
        website_url="",
        latitude=None,
        longitude=None,
        logo="",
        gstin="",
        gst_registered=False,
        gstin_verified_at=None,
        registered_state_code="",
        business_proof_type="",
    )


def _erase_partner(*, user: User, actor: User, now: datetime) -> tuple[list[str], bool]:
    """Scrub the Partner side. Returns the storage keys to delete and whether it offboarded."""

    from apps.listings.models import Listing  # noqa: PLC0415
    from apps.partners.models import (  # noqa: PLC0415
        PartnerAreaRequest,
        PartnerBusinessProfile,
        PartnerDocument,
        PartnerDocumentUpload,
        PartnerLocation,
        PartnerProfile,
    )
    from apps.payouts.models import PartnerPayoutAccount  # noqa: PLC0415
    from apps.rental.models import RentalAsset  # noqa: PLC0415
    from apps.rental.vehicles.listings import erase_partner_vehicles  # noqa: PLC0415
    from apps.rides.models import CaptainVehicle  # noqa: PLC0415
    from apps.shared_trips.erasure import erase_driver as erase_shared_driver  # noqa: PLC0415
    from apps.stay.models import Property  # noqa: PLC0415

    partner = PartnerProfile.objects.select_for_update().filter(user=user).first()
    if partner is None:
        return [], False

    keys = _partner_object_keys(partner)
    CaptainVehicle.objects.filter(partner=partner).delete()
    erase_shared_driver(partner)
    PartnerProfile.objects.filter(pk=partner.pk).update(
        display_name=ERASED_PARTNER_NAME,
        biography="",
        photo_object_key="",
        photo_status=PartnerProfile.PhotoStatus.NONE,
        photo_review_reason="",
        default_location_text="",
        updated_at=now,
    )
    PartnerDocument.objects.filter(application__partner=partner).update(object_key="")
    PartnerDocumentUpload.objects.filter(application__partner=partner).delete()
    PartnerAreaRequest.objects.filter(application__partner=partner).delete()
    PartnerBusinessProfile.objects.filter(partner=partner).update(legal_name="", upi_vpa="")
    _erase_employer_data(partner)
    PartnerLocation.objects.filter(partner=partner).delete()
    # The retired account keeps its last four digits and IFSC: past payouts reconcile against
    # them, and they are what the tax record of a payout names.
    PartnerPayoutAccount.objects.filter(
        partner=partner,
        status__in=(PartnerPayoutAccount.Status.PENDING, PartnerPayoutAccount.Status.VERIFIED),
    ).update(status=PartnerPayoutAccount.Status.REPLACED)
    PartnerPayoutAccount.objects.filter(partner=partner).update(holder_name="", name_at_bank="")
    RentalAsset.objects.filter(partner=partner).update(
        current_status=RentalAsset.Status.RETIRED, updated_at=now
    )
    erase_partner_vehicles(partner)
    Property.objects.filter(host=partner).update(
        listing_status=Property.ListingStatus.ARCHIVED, updated_at=now
    )
    Listing.objects.filter(poster=partner).update(
        status=Listing.Status.ARCHIVED, contact_phone="", contact_email="", updated_at=now
    )
    _take_partner_offline(user=user, now=now)
    offboarded = _offboard_application(partner=partner, actor=actor)
    return keys, offboarded


def _remember_blocked_partner(user: User) -> None:
    """Deleting the account must not undo a suspension: keep the number's hash."""

    from apps.partners.models import PartnerApplication  # noqa: PLC0415

    if PartnerApplication.objects.filter(
        partner__user=user,
        status__in=(
            PartnerApplication.Status.SUSPENDED,
            PartnerApplication.Status.DECLINED,
            PartnerApplication.Status.OFFBOARDED,
        ),
    ).exists():
        BlockedPartnerNumber.objects.get_or_create(phone_hash=keyed_hash(user.phone_number))


def _delete_stored_files(keys: list[str]) -> int:
    from apps.partners.storage import get_document_storage  # noqa: PLC0415

    storage = get_document_storage()
    for key in keys:
        # A failure raises and rolls the whole erasure back, so it is retried rather than
        # leaving a document in the bucket that the database no longer points at.
        storage.delete_object(object_key=key)
    return len(keys)


def _erase_job_seeker_data(user: User) -> int:
    """Delete the job profile and every resume the person uploaded. Returns the files deleted."""

    from apps.listings.models import JobSeekerProfile, ListingResumeUpload  # noqa: PLC0415

    profiles = JobSeekerProfile.objects.filter(user=user)
    uploads = ListingResumeUpload.objects.filter(applicant=user)
    files = [profile.resume_file for profile in profiles if profile.resume_file]
    files += [upload.stored_file for upload in uploads if upload.stored_file]
    for file in files:
        # As with documents: a failure rolls the erasure back, so it is retried.
        file.delete(save=False)
    profiles.delete()
    uploads.delete()
    return len(files)


def erase_account(*, privacy_request_id: uuid.UUID, actor: User | None) -> ErasureResult:
    """Erase the account behind an open deletion request. Refused while a hold stands.

    If the person's other account exists, only this one is erased and its records are detached
    from them. Otherwise the login goes too.
    """

    with transaction.atomic():
        privacy_request = (
            PrivacyRequest.objects.select_for_update()
            .select_related("user")
            .get(id=privacy_request_id)
        )
        if (
            privacy_request.kind != PrivacyRequest.Kind.ERASURE
            or privacy_request.status not in PrivacyRequest.OPEN_STATUSES
        ):
            raise AccountDeletionStateError("Only an open deletion request can be erased.")
        user = privacy_request.user
        # Two deletions of the same person must not both think the other account survives.
        User.objects.select_for_update().filter(pk=user.pk).first()
        holds = deletion_holds(user, privacy_request.scope)
        if (
            privacy_request.status == PrivacyRequest.Status.IN_REVIEW
            and privacy_request.handled_by is not None
        ):
            holds.append(
                DeletionHold(
                    kind="operations_hold",
                    detail="Operations must release the hold before erasure.",
                )
            )
        if holds:
            raise AccountDeletionHeldError(holds)

        now = timezone.now()
        accounts = existing_accounts(user)
        scope = _resolve_scope(privacy_request.scope, accounts)
        other_survives = other_account(scope) in accounts

        keys: list[str] = []
        offboarded = False
        if scope == AccountScope.PARTNER or not other_survives:
            _remember_blocked_partner(user)
            keys, offboarded = _erase_partner(user=user, actor=actor or user, now=now)
        files_deleted = _delete_stored_files(keys)
        # Before the records move: these are found by their owner.
        if scope == AccountScope.CUSTOMER or not other_survives:
            files_deleted += _erase_job_seeker_data(user)
            scrub_customer_records(user=user, now=now)

        if not other_survives:
            _erase_identity(user=user, now=now)
        else:
            _close_sessions(
                user=user, scope=scope, other_survives=True, keep_session_key=None, now=now
            )
            if scope == AccountScope.CUSTOMER:
                _erase_customer_account(user=user, now=now)
            else:
                _erase_partner_login_data(user=user, now=now)
            move_to_archive(user=user, scope=scope)

        privacy_request.scope = scope
        privacy_request.status = PrivacyRequest.Status.COMPLETED
        privacy_request.completed_at = now
        privacy_request.handled_by = actor
        privacy_request.notes = (
            f"{scope.label} account erased. Bookings, payments and payouts are kept, anonymised."
        )
        privacy_request.save(
            update_fields=("scope", "status", "completed_at", "handled_by", "notes")
        )
        record_access_event(
            actor=actor,
            subject_user=user,
            action=ACTION_ERASED,
            object_type="privacy_request",
            object_id=privacy_request.id,
            metadata={
                "scope": scope.value,
                "files_deleted": files_deleted,
                "partner_offboarded": offboarded,
                "login_erased": not other_survives,
            },
        )
        return ErasureResult(
            privacy_request_id=privacy_request.id,
            files_deleted=files_deleted,
            partner_offboarded=offboarded,
        )


def process_due_account_deletions(*, limit: int = 50) -> dict[str, int]:
    """The scheduled half: erase what is due, hold what cannot be erased yet.

    Picks up RECEIVED requests past their date, and IN_REVIEW requests the sweep itself put on
    hold (``handled_by`` empty), so a hold that clears is erased on a later run. A hold an
    operator placed is theirs to release.

    Requests never tried come first, then the one tried longest ago, so held requests cannot fill
    every run and starve one that is ready.
    """

    now = timezone.now()
    due = list(
        PrivacyRequest.objects.filter(kind=PrivacyRequest.Kind.ERASURE, scheduled_for__lte=now)
        .filter(
            Q(status=PrivacyRequest.Status.RECEIVED)
            | Q(status=PrivacyRequest.Status.IN_REVIEW, handled_by__isnull=True)
        )
        .order_by(F("hold_checked_at").asc(nulls_first=True), "scheduled_for")
        .values_list("id", flat=True)[:limit]
    )
    result = {"erased": 0, "held": 0, "failed": 0}
    for privacy_request_id in due:
        try:
            erase_account(privacy_request_id=privacy_request_id, actor=None)
            result["erased"] += 1
        except AccountDeletionHeldError as exc:
            _record_system_hold(privacy_request_id, exc.holds)
            result["held"] += 1
        except AccountDeletionStateError:
            continue
        except Exception:
            logger.exception(
                "account_erasure_failed", extra={"privacy_request_id": str(privacy_request_id)}
            )
            PrivacyRequest.objects.filter(id=privacy_request_id).update(
                hold_checked_at=timezone.now()
            )
            result["failed"] += 1
    return result


def _record_system_hold(privacy_request_id: uuid.UUID, holds: list[DeletionHold]) -> None:
    with transaction.atomic():
        privacy_request = PrivacyRequest.objects.select_for_update().get(id=privacy_request_id)
        # An operator may have cancelled or held it since the sweep picked it up.
        operator_hold = (
            privacy_request.status == PrivacyRequest.Status.IN_REVIEW
            and privacy_request.handled_by is not None
        )
        if privacy_request.status not in PrivacyRequest.OPEN_STATUSES or operator_hold:
            return
        note = _hold_note(holds)
        unchanged = (
            privacy_request.status == PrivacyRequest.Status.IN_REVIEW
            and privacy_request.notes == note
        )
        privacy_request.status = PrivacyRequest.Status.IN_REVIEW
        privacy_request.notes = note
        # The sweep's own hold, even on a request an operator filed or released: an operator
        # name here would mean "waiting for that operator" and it would never be retried.
        privacy_request.handled_by = None
        privacy_request.hold_checked_at = timezone.now()
        privacy_request.save(update_fields=("status", "notes", "handled_by", "hold_checked_at"))
        if unchanged:
            return
        record_access_event(
            actor=None,
            subject_user=privacy_request.user,
            action=ACTION_HELD,
            object_type="privacy_request",
            object_id=privacy_request.id,
            metadata={"holds": [hold.kind for hold in holds], "by": "sweep"},
        )


# ---------------------------------------------------------------------------
# Operations commands
# ---------------------------------------------------------------------------


def _locked(privacy_request_id: uuid.UUID) -> PrivacyRequest:
    return (
        PrivacyRequest.objects.select_for_update().select_related("user").get(id=privacy_request_id)
    )


def _require_reason(reason: str) -> str:
    cleaned = reason.strip()
    if not cleaned:
        raise AccountDeletionStateError("Give a reason. It is kept in the request's history.")
    return cleaned


def hold_deletion(*, privacy_request_id: uuid.UUID, actor: User, reason: str) -> PrivacyRequest:
    """Stop the clock on an open deletion (a dispute, a legal request). Stays until released."""

    cleaned = _require_reason(reason)
    with transaction.atomic():
        privacy_request = _locked(privacy_request_id)
        if (
            privacy_request.kind != PrivacyRequest.Kind.ERASURE
            or privacy_request.status not in PrivacyRequest.OPEN_STATUSES
        ):
            raise AccountDeletionStateError("Only an open deletion request can be put on hold.")
        privacy_request.status = PrivacyRequest.Status.IN_REVIEW
        privacy_request.handled_by = actor
        privacy_request.notes = f"On hold by Operations: {cleaned}"[:500]
        privacy_request.save(update_fields=("status", "handled_by", "notes"))
        record_access_event(
            actor=actor,
            subject_user=privacy_request.user,
            action=ACTION_HELD,
            object_type="privacy_request",
            object_id=privacy_request.id,
            metadata={"reason": cleaned[:480], "by": "operations"},
        )
        return privacy_request


def release_deletion(*, privacy_request_id: uuid.UUID, actor: User) -> PrivacyRequest:
    """Put a held deletion back on its schedule. Past its date, the next sweep erases it."""

    with transaction.atomic():
        privacy_request = _locked(privacy_request_id)
        if (
            privacy_request.kind != PrivacyRequest.Kind.ERASURE
            or privacy_request.status != PrivacyRequest.Status.IN_REVIEW
        ):
            raise AccountDeletionStateError("Only a deletion on hold can be released.")
        privacy_request.status = PrivacyRequest.Status.RECEIVED
        privacy_request.handled_by = actor
        privacy_request.notes = ""
        privacy_request.hold_checked_at = None
        if privacy_request.scheduled_for is None:
            privacy_request.scheduled_for = timezone.now()
        privacy_request.save(
            update_fields=("status", "handled_by", "notes", "scheduled_for", "hold_checked_at")
        )
        record_access_event(
            actor=actor,
            subject_user=privacy_request.user,
            action=ACTION_RELEASED,
            object_type="privacy_request",
            object_id=privacy_request.id,
        )
        return privacy_request


def cancel_deletion(*, privacy_request_id: uuid.UUID, actor: User, reason: str) -> PrivacyRequest:
    """The person asked support to keep their account."""

    cleaned = _require_reason(reason)
    with transaction.atomic():
        privacy_request = _locked(privacy_request_id)
        if (
            privacy_request.kind != PrivacyRequest.Kind.ERASURE
            or privacy_request.status not in PrivacyRequest.OPEN_STATUSES
        ):
            raise AccountDeletionStateError("Only an open deletion request can be cancelled.")
        privacy_request.status = PrivacyRequest.Status.CANCELLED
        privacy_request.cancelled_at = timezone.now()
        privacy_request.handled_by = actor
        privacy_request.notes = f"Cancelled by Operations: {cleaned}"[:500]
        privacy_request.save(update_fields=("status", "cancelled_at", "handled_by", "notes"))
        _reopen_sessions(user=privacy_request.user, scope=privacy_request.scope)
        record_access_event(
            actor=actor,
            subject_user=privacy_request.user,
            action=ACTION_CANCELLED,
            object_type="privacy_request",
            object_id=privacy_request.id,
            metadata={"by": "operations", "reason": cleaned[:480]},
        )
        return privacy_request


def reject_privacy_request(
    *, privacy_request_id: uuid.UUID, actor: User, reason: str
) -> PrivacyRequest:
    """Refuse a request, saying why (a legal obligation, an identity that could not be checked)."""

    cleaned = _require_reason(reason)
    with transaction.atomic():
        privacy_request = _locked(privacy_request_id)
        if privacy_request.status not in PrivacyRequest.OPEN_STATUSES:
            raise AccountDeletionStateError("Only an open request can be rejected.")
        privacy_request.status = PrivacyRequest.Status.REJECTED
        privacy_request.completed_at = timezone.now()
        privacy_request.handled_by = actor
        privacy_request.notes = f"Rejected: {cleaned}"[:500]
        privacy_request.save(update_fields=("status", "completed_at", "handled_by", "notes"))
        if privacy_request.kind == PrivacyRequest.Kind.ERASURE:
            _reopen_sessions(user=privacy_request.user, scope=privacy_request.scope)
        record_access_event(
            actor=actor,
            subject_user=privacy_request.user,
            action=ACTION_REJECTED,
            object_type="privacy_request",
            object_id=privacy_request.id,
            metadata={"reason": cleaned[:480]},
        )
        return privacy_request


def complete_access_request(
    *, privacy_request_id: uuid.UUID, actor: User, note: str
) -> PrivacyRequest:
    """Record that the person's copy of their data was sent. ACCESS requests only."""

    cleaned = _require_reason(note)
    with transaction.atomic():
        privacy_request = _locked(privacy_request_id)
        if (
            privacy_request.kind != PrivacyRequest.Kind.ACCESS
            or privacy_request.status not in PrivacyRequest.OPEN_STATUSES
        ):
            raise AccountDeletionStateError("Only an open data-copy request can be completed.")
        privacy_request.status = PrivacyRequest.Status.COMPLETED
        privacy_request.completed_at = timezone.now()
        privacy_request.handled_by = actor
        privacy_request.notes = cleaned[:500]
        privacy_request.save(update_fields=("status", "completed_at", "handled_by", "notes"))
        record_access_event(
            actor=actor,
            subject_user=privacy_request.user,
            action=ACTION_COMPLETED,
            object_type="privacy_request",
            object_id=privacy_request.id,
        )
        return privacy_request
