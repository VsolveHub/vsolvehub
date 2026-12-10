"""Transactional identity commands."""

import logging
import secrets
import uuid
from dataclasses import dataclass
from datetime import timedelta

from django.conf import settings
from django.contrib.auth import SESSION_KEY, login, logout
from django.contrib.auth.hashers import check_password, make_password
from django.core.cache import cache
from django.db import transaction
from django.db.models import Q
from django.http import HttpRequest
from django.utils import timezone

from apps.identity.accounts import open_customer_account, request_app
from apps.identity.delivery import OtpDeliveryError, get_otp_sender, mark_delivery_failed
from apps.identity.hashing import keyed_hash
from apps.identity.models import (
    AccessAuditEvent,
    AccountScope,
    CommunicationPreference,
    ConsentReceipt,
    CustomerProfile,
    Device,
    OtpChallenge,
    PrivacyRequest,
    Role,
    User,
    UserRole,
    UserSession,
)
from apps.identity.phone import normalize_phone_number

logger = logging.getLogger(__name__)


class OtpRateLimitError(RuntimeError):
    def __init__(self, retry_after_seconds: int) -> None:
        super().__init__("Too many OTP requests.")
        self.retry_after_seconds = retry_after_seconds


class OtpVerificationError(RuntimeError):
    """Generic error that does not reveal which OTP condition failed."""


class AccountBlockedError(OtpVerificationError):
    """The code was right, but Operations has blocked this account.

    A subclass of `OtpVerificationError` so a caller that does not know about blocking still
    refuses the sign-in (as an invalid code) rather than signing a blocked person in.
    """


class AccountBlockError(RuntimeError):
    """Operations asked for a block or unblock that is not allowed."""


class NoAccountForRoleError(RuntimeError):
    """Raised when an OTP is requested for a role the phone number does not hold.

    Only ever raised when the caller opted in with `intended_role` — e.g. the
    Partner app, where signing in requires an application to already exist.
    The Customer app never passes it, since self-service signup is the point.
    """


@dataclass(frozen=True)
class IssuedOtp:
    challenge: OtpChallenge
    development_code: str | None


def _increment_rate_counter(key: str, limit: int) -> None:
    window_seconds = settings.OTP_RATE_WINDOW_SECONDS
    try:
        count = 1 if cache.add(key, 1, timeout=window_seconds) else cache.incr(key)
    except Exception as exc:
        logger.exception("OTP rate limiter is unavailable.")
        raise OtpDeliveryError("OTP rate limiter is unavailable.") from exc

    if count > limit:
        raise OtpRateLimitError(window_seconds)


#: Audit action written each time the store-review number is given its fixed code.
REVIEW_SIGN_IN_CODE_ACTION = "identity.review_sign_in_code_issued"


def _review_code_for(canonical_phone: str) -> str | None:
    """The fixed store-review code when `canonical_phone` is the review number, else None.

    A Play or App Store reviewer cannot receive our SMS, so `OTP_REVIEW_PHONE_NUMBER` signs in
    with `OTP_REVIEW_CODE` instead. The code is written into the store's review notes and is not
    a secret, so it never applies to a staff or Operations account: such a number is sent a real
    code like anyone else.
    """

    review_phone = settings.OTP_REVIEW_PHONE_NUMBER
    review_code = settings.OTP_REVIEW_CODE
    if not review_phone or not review_code or canonical_phone != review_phone:
        return None
    if (
        User.objects.filter(phone_number=canonical_phone)
        .filter(Q(is_staff=True) | Q(is_superuser=True))
        .exists()
    ):
        return None
    if UserRole.objects.filter(
        user__phone_number=canonical_phone,
        role__code="operations",
        revoked_at__isnull=True,
    ).exists():
        return None
    return str(review_code)


def issue_login_otp(
    *,
    phone_number: str,
    request_ip: str,
    device_identifier: str = "",
    intended_role: str = "",
    allow_review_code: bool = False,
) -> IssuedOtp:
    """Issue a sign-in code for `phone_number` and send it by SMS.

    With `allow_review_code` (the sign-in screen only), the store-review number gets its fixed
    code and no SMS. Every other rule still applies to it: the rate limits, the resend cooldown,
    the role gate, the expiry and the wrong-attempt lock.
    """
    canonical_phone = normalize_phone_number(phone_number)
    phone_hash = keyed_hash(canonical_phone)
    ip_hash = keyed_hash(request_ip)
    device_hash = keyed_hash(device_identifier) if device_identifier else ""

    # Counted before the role check so probing phone numbers for a role costs the same
    # budget as requesting real codes for them — the check is not a free-standing oracle.
    _increment_rate_counter(
        f"otp:phone:{phone_hash}",
        settings.OTP_PHONE_RATE_LIMIT,
    )
    _increment_rate_counter(
        f"otp:ip:{ip_hash}",
        settings.OTP_IP_RATE_LIMIT,
    )

    if intended_role and not (
        UserRole.objects.filter(
            user__phone_number=canonical_phone,
            role__code=intended_role,
            revoked_at__isnull=True,
        ).exists()
    ):
        raise NoAccountForRoleError(intended_role)

    cooldown_key = f"otp:cooldown:{phone_hash}"
    try:
        cooldown_acquired = cache.add(
            cooldown_key,
            "1",
            timeout=settings.OTP_RESEND_COOLDOWN_SECONDS,
        )
    except Exception as exc:
        logger.exception("OTP rate limiter is unavailable.")
        raise OtpDeliveryError("OTP rate limiter is unavailable.") from exc
    if not cooldown_acquired:
        raise OtpRateLimitError(settings.OTP_RESEND_COOLDOWN_SECONDS)

    review_code = _review_code_for(canonical_phone) if allow_review_code else None
    if review_code is not None:
        code = review_code
    else:
        maximum_code = 10**settings.OTP_CODE_LENGTH
        code = f"{secrets.randbelow(maximum_code):0{settings.OTP_CODE_LENGTH}d}"
    now = timezone.now()
    challenge = OtpChallenge.objects.create(
        phone_number=canonical_phone,
        purpose=OtpChallenge.Purpose.LOGIN,
        code_hash=make_password(code),
        request_ip_hash=ip_hash,
        device_hash=device_hash,
        expires_at=now + timedelta(seconds=settings.OTP_TTL_SECONDS),
    )

    if review_code is not None:
        # Nothing is sent: the reviewer reads the code from the store's review notes. The row
        # is the record that this number was let in that way, and when.
        record_access_event(
            actor=None,
            subject_user=User.objects.filter(phone_number=canonical_phone).first(),
            action=REVIEW_SIGN_IN_CODE_ACTION,
            object_type="otp_challenge",
            object_id=challenge.id,
        )
    else:
        try:
            get_otp_sender().send(canonical_phone, code, OtpChallenge.Purpose.LOGIN)
        except OtpDeliveryError as exc:
            mark_delivery_failed(challenge, exc.__class__.__name__)
            raise

    challenge.delivery_status = OtpChallenge.DeliveryStatus.SENT
    challenge.delivered_at = now
    challenge.save(update_fields=("delivery_status", "delivered_at"))

    development_code = code if settings.OTP_DEVELOPMENT_CODE_ENABLED else None
    return IssuedOtp(challenge=challenge, development_code=development_code)


def _consume_login_challenge(*, challenge_id: uuid.UUID, canonical_phone: str, code: str) -> bool:
    """Consume the challenge if `code` is right for it. Call inside a transaction.

    A wrong code counts against the challenge; an unknown, unsent, used, expired or locked one
    is simply not accepted. The two are not told apart to the caller.
    """

    challenge = (
        OtpChallenge.objects.select_for_update()
        .filter(
            id=challenge_id,
            phone_number=canonical_phone,
            purpose=OtpChallenge.Purpose.LOGIN,
        )
        .first()
    )
    if (
        challenge is None
        or challenge.delivery_status != OtpChallenge.DeliveryStatus.SENT
        or challenge.is_consumed
        or challenge.is_expired
        or challenge.is_locked
    ):
        return False
    if not check_password(code, challenge.code_hash):
        challenge.failed_attempts += 1
        challenge.save(update_fields=("failed_attempts",))
        return False
    challenge.consumed_at = timezone.now()
    challenge.save(update_fields=("consumed_at",))
    return True


def issue_step_up_otp(*, user: User, request_ip: str) -> IssuedOtp:
    """A code for the signed-in person's own number, and no other.

    The number is never taken from the request: a step-up re-proves the person already signed
    in, so a code sent anywhere else proves nothing about them.
    """

    if not user.phone_number:
        raise OtpDeliveryError("The signed-in account has no phone number.")
    return issue_login_otp(phone_number=user.phone_number, request_ip=request_ip)


def verify_step_up_otp(*, user: User, challenge_id: uuid.UUID, code: str) -> None:
    """Check a step-up code against the signed-in person's own number.

    Unlike `verify_login_otp` it never provisions an account: a step-up is about a user who
    already exists, and a code for any other number must not create one as a side effect.
    """

    with transaction.atomic():
        accepted = _consume_login_challenge(
            challenge_id=challenge_id,
            canonical_phone=normalize_phone_number(user.phone_number),
            code=code,
        )
    if not accepted:
        raise OtpVerificationError("The code is invalid or expired.")
    if not user.is_active:
        raise AccountBlockedError("This account is blocked. Contact Vsolve support.")


def verify_login_otp(
    *,
    challenge_id: uuid.UUID,
    phone_number: str,
    code: str,
    referral_code: str = "",
    whatsapp_updates: bool | None = None,
    app: str | None = None,
) -> User:
    """Sign a person in with the code they were sent.

    `whatsapp_updates` is the switch on the sign-in screen. It is applied only to somebody who has
    never made a WhatsApp choice: signing in on a new phone, where the switch starts on, must not
    quietly undo an "off" the person chose earlier in their settings.
    """

    canonical_phone = normalize_phone_number(phone_number)
    verification_failed = False

    with transaction.atomic():
        if not _consume_login_challenge(
            challenge_id=challenge_id, canonical_phone=canonical_phone, code=code
        ):
            verification_failed = True
        else:
            blocked = User.objects.filter(phone_number=canonical_phone, is_active=False).exists()
            if blocked:
                raise AccountBlockedError("This account is blocked. Contact Vsolve support.")
            user, _user_created = provision_login_user(
                canonical_phone=canonical_phone,
                referral_code=referral_code,
                app=app,
            )
            if whatsapp_updates is not None and not has_whatsapp_choice(user):
                set_whatsapp_updates(user=user, enabled=whatsapp_updates, source="sign_in")
            return user

    if verification_failed:
        raise OtpVerificationError("The code is invalid or expired.")

    raise RuntimeError("OTP verification reached an impossible state.")


def provision_login_user(
    *,
    canonical_phone: str,
    referral_code: str = "",
    app: str | None = None,
) -> tuple[User, bool]:
    """Ensure the login for ``canonical_phone`` exists, with the account of the app signing in.

    The Partner app creates no Customer account; the Partner account itself is created when the
    application is started. Any other caller gets a Customer account, and the loyalty signup
    hook fires the first time one is created. Returns the user and whether the login is new.
    """
    user, user_created = User.objects.get_or_create(phone_number=canonical_phone)
    if app != AccountScope.PARTNER:
        open_customer_account(user, referral_code=referral_code)
    return user, user_created


def create_authenticated_session(
    *,
    request: HttpRequest,
    user: User,
    device_identifier: str = "",
    device_label: str = "",
) -> UserSession:
    # A signed-out visitor's cart is filed under their session key, and login() renews an
    # anonymous session's key. Read the key it had first, so the cart can follow it below.
    guest_session_key = None if SESSION_KEY in request.session else request.session.session_key
    login(request, user, backend="django.contrib.auth.backends.ModelBackend")
    request.session.save()
    session_key = request.session.session_key
    if not session_key:
        request.session.cycle_key()
        request.session.save()
        session_key = request.session.session_key
    if not session_key:
        raise RuntimeError("Django did not create a session key.")
    if guest_session_key:
        from apps.carts.services import carry_session_cart  # noqa: PLC0415

        carry_session_cart(from_session_key=guest_session_key, to_session_key=session_key)

    device = None
    if device_identifier:
        device, _created = Device.objects.update_or_create(
            user=user,
            fingerprint_hash=keyed_hash(device_identifier),
            defaults={
                "label": device_label[:100],
                "last_seen_at": timezone.now(),
                "revoked_at": None,
            },
        )

    app = request_app(request)
    granted = UserRole.objects.filter(user=user, revoked_at__isnull=True).order_by("role__code")
    active_role = None
    if app == AccountScope.PARTNER:
        active_role = granted.filter(role__code="partner").values_list("role", flat=True).first()
    if active_role is None:
        active_role = granted.values_list("role", flat=True).first()
    session, _ = UserSession.objects.update_or_create(
        session_key_hash=keyed_hash(session_key),
        defaults={
            "user": user,
            "device": device,
            "active_role_id": active_role,
            "expires_at": request.session.get_expiry_date(),
            "revoked_at": None,
            "uses_customer": app == AccountScope.CUSTOMER,
            "uses_partner": app == AccountScope.PARTNER,
            "customer_closes_at": None,
            "partner_closes_at": None,
        },
    )
    # Every sign-in path ends here, so this is the one place "signing in again before the
    # deletion date keeps the account" has to be true.
    from apps.identity.account_deletion import cancel_deletion_on_sign_in  # noqa: PLC0415

    cancel_deletion_on_sign_in(user, app)
    return session


def _kept_for_other_app(session: UserSession, app: str) -> bool:
    """``app``'s account is being deleted and the other app is still using this session."""

    if app == AccountScope.CUSTOMER:
        return bool(session.customer_closes_at and session.uses_partner)
    return bool(session.partner_closes_at and session.uses_customer)


@transaction.atomic
def revoke_current_session(request: HttpRequest) -> bool:
    """Sign this session out. Returns False when it had to be kept for the other app.

    After deleting one account the app signs itself out. If the browser session also serves the
    other account, it ends for the deleting app only.
    """

    session_key = request.session.session_key
    if session_key:
        current = UserSession.objects.filter(
            session_key_hash=keyed_hash(session_key),
            revoked_at__isnull=True,
        )
        app = request_app(request)
        session = current.first()
        if session is not None and app is not None and _kept_for_other_app(session, app):
            field = "customer_closes_at" if app == AccountScope.CUSTOMER else "partner_closes_at"
            current.update(**{field: timezone.now()})
            return False
        current.update(revoked_at=timezone.now())
    logout(request)
    return True


@transaction.atomic
def update_customer_profile(
    *,
    user: User,
    display_name: str | None = None,
    full_name: str | None = None,
    email: str | None = None,
) -> User:
    """Update customer-owned identity fields without changing sign-in identity."""
    locked_user = User.objects.select_for_update().get(pk=user.pk)
    profile, _created = CustomerProfile.objects.select_for_update().get_or_create(user=locked_user)
    changed_fields: list[str] = []

    if display_name is not None:
        profile.display_name = " ".join(display_name.split())
        profile.save(update_fields=("display_name", "updated_at"))
        changed_fields.append("display_name")

    user_fields: list[str] = []
    if full_name is not None:
        locked_user.full_name = " ".join(full_name.split())
        user_fields.append("full_name")
        changed_fields.append("full_name")
    if email is not None:
        locked_user.email = email.strip()
        user_fields.append("email")
        changed_fields.append("email")
    if user_fields:
        locked_user.save(update_fields=(*user_fields, "updated_at"))

    if changed_fields:
        record_access_event(
            actor=locked_user,
            subject_user=locked_user,
            action="identity.customer_profile_updated",
            object_type="customer_profile",
            object_id=profile.id,
            metadata={"fields": changed_fields},
        )
    return locked_user


@transaction.atomic
def switch_active_role(*, user: User, session_key: str, role_code: str) -> UserSession:
    """Switch one session to an already granted role; role grants are never implicit."""
    role = Role.objects.filter(code=role_code).first()
    if (
        role is None
        or not UserRole.objects.filter(
            user=user,
            role=role,
            revoked_at__isnull=True,
        ).exists()
    ):
        raise PermissionError("The requested role has not been granted.")
    session = UserSession.objects.select_for_update().get(
        user=user,
        session_key_hash=keyed_hash(session_key),
        revoked_at__isnull=True,
        expires_at__gt=timezone.now(),
    )
    session.active_role = role
    session.save(update_fields=("active_role",))
    record_access_event(
        actor=user,
        subject_user=user,
        action="identity.role_switched",
        object_type="role",
        object_id=role.id,
    )
    return session


@transaction.atomic
def grant_role(*, actor: User, user: User, role: Role) -> UserRole:
    """Grant a role with attribution; no actor may grant their own privilege."""
    if actor.pk == user.pk:
        raise PermissionError("Users cannot grant themselves a role.")
    grant, _created = UserRole.objects.get_or_create(
        user=user,
        role=role,
        revoked_at__isnull=True,
        defaults={"granted_by": actor},
    )
    record_access_event(
        actor=actor,
        subject_user=user,
        action="identity.role_granted",
        object_type="role",
        object_id=role.id,
    )
    return grant


def mark_session_step_up(*, user: User, session_key: str) -> UserSession:
    session = UserSession.objects.get(
        user=user,
        session_key_hash=keyed_hash(session_key),
        revoked_at__isnull=True,
        expires_at__gt=timezone.now(),
    )
    session.stepped_up_at = timezone.now()
    session.save(update_fields=("stepped_up_at",))
    record_access_event(actor=user, subject_user=user, action="identity.finance_step_up")
    return session


def record_consent(
    *, user: User, purpose: str, policy_version: str, source: str = "api"
) -> ConsentReceipt:
    receipt, _created = ConsentReceipt.objects.get_or_create(
        user=user,
        purpose=purpose,
        policy_version=policy_version,
        defaults={"source": source},
    )
    return receipt


def set_communication_preference(
    *,
    user: User,
    channel: str,
    purpose: str,
    is_enabled: bool,
    source: str = "settings",
) -> CommunicationPreference:
    """Save one channel/purpose switch. The WhatsApp opt-in also keeps its consent receipt."""

    if channel == CommunicationPreference.Channel.WHATSAPP and purpose == WHATSAPP_UPDATES_PURPOSE:
        return set_whatsapp_updates(user=user, enabled=is_enabled, source=source)
    preference, _created = CommunicationPreference.objects.update_or_create(
        user=user,
        channel=channel,
        purpose=purpose,
        defaults={"is_enabled": is_enabled},
    )
    return preference


#: The one switch that lets V Solve Hub message a person on WhatsApp, Customer and Partner alike.
#: `notifications.whatsapp` sends nothing to anyone without it enabled (WhatsApp's own policy).
WHATSAPP_UPDATES_PURPOSE = "whatsapp-updates"
#: The wording people agree to, as shown on the sign-in, checkout and settings screens: "Get
#: booking updates on WhatsApp from V Solve Hub". Bump it whenever those words change, so every
#: receipt says which words its person saw.
WHATSAPP_UPDATES_POLICY_VERSION = "whatsapp-updates-2026-12"
#: Where a WhatsApp choice was made. Kept on the consent receipt as the proof of how it was given.
WHATSAPP_CHOICE_SOURCES = ("sign_in", "checkout", "settings", "booking_page")


@transaction.atomic
def set_whatsapp_updates(*, user: User, enabled: bool, source: str) -> CommunicationPreference:
    """Turn WhatsApp updates on or off for this person, with the receipt that proves the choice.

    On records (or renews) a `ConsentReceipt` for the current wording, with where it was given.
    Off withdraws every open receipt for the purpose. Both are idempotent: saying the same thing
    twice changes nothing but the preference's `updated_at`.
    """

    if source not in WHATSAPP_CHOICE_SOURCES:
        raise ValueError(f"Unknown WhatsApp choice source {source!r}.")
    preference, _created = CommunicationPreference.objects.update_or_create(
        user=user,
        channel=CommunicationPreference.Channel.WHATSAPP,
        purpose=WHATSAPP_UPDATES_PURPOSE,
        defaults={"is_enabled": enabled},
    )
    now = timezone.now()
    if enabled:
        receipt, created = ConsentReceipt.objects.get_or_create(
            user=user,
            purpose=WHATSAPP_UPDATES_PURPOSE,
            policy_version=WHATSAPP_UPDATES_POLICY_VERSION,
            defaults={"source": source, "accepted_at": now},
        )
        if not created and receipt.withdrawn_at is not None:
            receipt.withdrawn_at = None
            receipt.accepted_at = now
            receipt.source = source
            receipt.save(update_fields=("withdrawn_at", "accepted_at", "source"))
    else:
        ConsentReceipt.objects.filter(
            user=user, purpose=WHATSAPP_UPDATES_PURPOSE, withdrawn_at__isnull=True
        ).update(withdrawn_at=now)
    return preference


def has_whatsapp_choice(user: User) -> bool:
    """Whether this person has ever said yes or no to WhatsApp updates."""

    return CommunicationPreference.objects.filter(
        user=user,
        channel=CommunicationPreference.Channel.WHATSAPP,
        purpose=WHATSAPP_UPDATES_PURPOSE,
    ).exists()


def create_privacy_request(
    *, user: User, kind: str, current_session_key: str | None = None, scope: str | None = None
) -> PrivacyRequest:
    if kind == PrivacyRequest.Kind.ERASURE:
        # A deletion is a lifecycle, not a row: it closes the account and schedules erasure.
        from apps.identity.account_deletion import request_account_deletion  # noqa: PLC0415

        return request_account_deletion(
            user=user, current_session_key=current_session_key, scope=scope
        )
    request = PrivacyRequest.objects.create(user=user, kind=kind)
    record_access_event(
        actor=user,
        subject_user=user,
        action="identity.privacy_request_created",
        object_type="privacy_request",
        object_id=request.id,
    )
    return request


def record_access_event(
    *,
    actor: User | None,
    subject_user: User | None,
    action: str,
    object_type: str = "",
    object_id: uuid.UUID | None = None,
    decision: str = AccessAuditEvent.Decision.ALLOWED,
    request_id: str = "",
    metadata: dict[str, object] | None = None,
) -> AccessAuditEvent:
    """Persist minimal, non-secret authorization evidence for sensitive actions."""
    return AccessAuditEvent.objects.create(
        actor=actor,
        subject_user=subject_user,
        action=action,
        object_type=object_type,
        object_id=object_id,
        decision=decision,
        request_id=request_id,
        metadata=metadata or {},
    )


#: The audit actions a block and an unblock write. The customer record reads the latest one.
ACCOUNT_BLOCKED_ACTION = "operations.account_blocked"
ACCOUNT_UNBLOCKED_ACTION = "operations.account_unblocked"


@transaction.atomic
def set_account_blocked(*, actor: User, user_id: uuid.UUID, blocked: bool, reason: str) -> User:
    """Block or unblock one person's account, from the Operations customer record.

    Blocking sets `is_active` off, which the session check and both sign-in paths refuse, and
    revokes every open session so the person is signed out everywhere at once. Staff accounts
    are refused: they are managed outside the console. Repeating the current state changes
    nothing and writes no second audit row.
    """
    if not reason.strip():
        raise AccountBlockError("Give a reason. It is kept in the account's history.")
    user = User.objects.select_for_update().filter(id=user_id).first()
    if user is None:
        raise User.DoesNotExist
    if user.id == actor.id:
        raise AccountBlockError("You cannot block or unblock your own account.")
    staff_roles = UserRole.objects.filter(
        user=user, revoked_at__isnull=True, role__code="operations"
    )
    if user.is_staff or user.is_superuser or staff_roles.exists():
        raise AccountBlockError("Staff accounts are not blocked from the console.")

    if user.is_active == (not blocked):
        return user
    user.is_active = not blocked
    user.save(update_fields=("is_active", "updated_at"))
    if blocked:
        UserSession.objects.filter(user=user, revoked_at__isnull=True).update(
            revoked_at=timezone.now()
        )
    record_access_event(
        actor=actor,
        subject_user=user,
        action=ACCOUNT_BLOCKED_ACTION if blocked else ACCOUNT_UNBLOCKED_ACTION,
        object_type="user",
        object_id=user.id,
        metadata={"reason": reason.strip()[:480]},
    )
    return user
