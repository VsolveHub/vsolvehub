"""Paid plans bought through Apple inside the iPhone apps.

App Review guideline 3.1.1 allows no other way to sell these four on an iPhone: a stay owner's
plan, a featured listing, a job-post plan and a customer's owner-contact plan. Everything else
(services, rentals, visits) is a real-world purchase and stays with Razorpay.

The order of events:

1. `start_purchase` creates the same purchase row and `PaymentAttempt` a Razorpay purchase gets,
   with ``provider="apple"``. The attempt's id is the *app account token* the app hands Apple.
2. Apple charges the user and returns a transaction signed by Apple, carrying that token.
3. The app posts it here, and Apple posts it too. `apply_signed_transaction` checks the signature
   and that the product paid for is the one the attempt is for, then runs the ordinary
   after-capture step. Whichever arrives first wins; the other changes nothing.
4. A refund is Apple's decision. Its notification ends what was bought.

Nothing the phone says is trusted: the product, price, buyer and refund all come from the signed
transaction and our own rows.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime
from functools import lru_cache
from pathlib import Path
from typing import Any
from uuid import UUID

from appstoreserverlibrary.models.Environment import Environment
from appstoreserverlibrary.models.JWSTransactionDecodedPayload import JWSTransactionDecodedPayload
from appstoreserverlibrary.models.NotificationTypeV2 import NotificationTypeV2
from appstoreserverlibrary.models.ResponseBodyV2DecodedPayload import ResponseBodyV2DecodedPayload
from appstoreserverlibrary.models.RevocationType import RevocationType
from appstoreserverlibrary.signed_data_verifier import (
    SignedDataVerifier,
    VerificationException,
    VerificationStatus,
)
from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.commerce.exceptions import (
    AppStorePurchaseRefusedError,
    AppStoreUnavailableError,
)
from apps.commerce.models import (
    AppStoreTransaction,
    FinancialException,
    PaymentAttempt,
    Refund,
)
from apps.commerce.providers import (
    APPLE_PROVIDER,
    APPLE_PROVIDER_CODES,
    APPLE_SANDBOX_PROVIDER,
    ProviderRefund,
)
from apps.commerce.services import _apply_refund_provider_result, _open_exception
from apps.commerce.services.capture import run_after_capture

CUSTOMER_APP = "customer"
PARTNER_APP = "partner"
APPS = (CUSTOMER_APP, PARTNER_APP)

HOST_PLAN = "HOST_PLAN"
FEATURED_SLOT = "FEATURED_SLOT"
JOB_PLAN = "JOB_PLAN"
CONTACT_PLAN = "CONTACT_PLAN"

#: Apple reports a price in thousandths of the currency unit; we keep hundredths.
_MILLIUNITS_PER_PAISA = 10
#: Apple reports a prorated refund in thousandths of a percent.
_FULL_REVOCATION = 100_000
_CERTIFICATE = Path(__file__).parent / "certs" / "AppleRootCA-G3.cer"


@dataclass(frozen=True)
class StoreProduct:
    """One thing sold in the App Store.

    The product id is worked out from the plan, so a plan and its App Store product can never be
    linked wrongly and there is no second list to keep up to date. The price on the phone is
    Apple's own; a product that does not exist in App Store Connect yet is simply not offered.
    """

    product_id: str
    app: str
    kind: str
    name: str
    #: What the same purchase costs elsewhere, with GST. The price to pick in App Store Connect.
    price_paise: int
    plan_id: UUID | None = None
    period: str = ""
    days: int | None = None

    @property
    def store_type(self) -> str:
        """The product type to choose in App Store Connect."""
        if self.kind in (HOST_PLAN, JOB_PLAN):
            return "Non-Renewing Subscription"
        return "Consumable"


def _host_plan_id(plan_id: UUID, period: str) -> str:
    return f"com.vsolvehub.partner.hostplan.{plan_id.hex}.{period.lower()}"


def _featured_id(days: int) -> str:
    return f"com.vsolvehub.partner.featured.{days}days"


def _job_plan_id(plan_id: UUID) -> str:
    return f"com.vsolvehub.partner.jobplan.{plan_id.hex}"


def _contact_plan_id(plan_id: UUID) -> str:
    return f"com.vsolvehub.customer.contacts.{plan_id.hex}"


def _partner_products() -> list[StoreProduct]:
    from apps.listings.models import VendorSubscriptionPlan  # noqa: PLC0415 - import cycle
    from apps.stay.models import StaySubscription, StaySubscriptionPlan  # noqa: PLC0415
    from apps.stay.monetisation import featured_options, gst_breakup  # noqa: PLC0415
    from apps.stay.services import plan_period_price  # noqa: PLC0415

    products = []
    for plan in StaySubscriptionPlan.objects.filter(is_active=True).order_by("price_paise"):
        for period in (
            StaySubscription.Period.MONTHLY,
            StaySubscription.Period.QUARTERLY,
            StaySubscription.Period.ANNUAL,
        ):
            found = plan_period_price(plan, period)
            if found is None or found[0] <= 0:
                continue
            products.append(
                StoreProduct(
                    product_id=_host_plan_id(plan.id, period),
                    app=PARTNER_APP,
                    kind=HOST_PLAN,
                    name=f"{plan.name} ({period.label})",
                    price_paise=gst_breakup(found[0])["total_paise"],
                    plan_id=plan.id,
                    period=str(period),
                )
            )
    products.extend(
        StoreProduct(
            product_id=_featured_id(option["days"]),
            app=PARTNER_APP,
            kind=FEATURED_SLOT,
            name=f"Featured listing, {option['days']} days",
            price_paise=option["total_paise"],
            days=option["days"],
        )
        for option in featured_options()
        if option["total_paise"] > 0
    )
    products.extend(
        StoreProduct(
            product_id=_job_plan_id(plan.id),
            app=PARTNER_APP,
            kind=JOB_PLAN,
            name=plan.name,
            price_paise=plan.price_paise,
            plan_id=plan.id,
        )
        for plan in VendorSubscriptionPlan.objects.filter(
            is_active=True, price_paise__gt=0
        ).order_by("code")
    )
    return products


def _customer_products() -> list[StoreProduct]:
    from apps.stay.models import StayContactPlan  # noqa: PLC0415 - import cycle
    from apps.stay.monetisation import gst_breakup  # noqa: PLC0415

    return [
        StoreProduct(
            product_id=_contact_plan_id(plan.id),
            app=CUSTOMER_APP,
            kind=CONTACT_PLAN,
            name=plan.name,
            price_paise=gst_breakup(plan.price_paise)["total_paise"],
            plan_id=plan.id,
        )
        for plan in StayContactPlan.objects.filter(is_active=True, price_paise__gt=0).order_by(
            "price_paise"
        )
    ]


def store_products(app: str) -> list[StoreProduct]:
    return _customer_products() if app == CUSTOMER_APP else _partner_products()


def _app_id(app: str) -> int:
    return int(getattr(settings, f"APP_STORE_{app.upper()}_APP_ID") or 0)


def _bundle_id(app: str) -> str:
    return str(getattr(settings, f"APP_STORE_{app.upper()}_BUNDLE_ID"))


def purchases_enabled(app: str) -> bool:
    """On only once the switch is on and the app's App Store number is known."""
    return bool(settings.APP_STORE_PURCHASES_ENABLED and _app_id(app))


# ---------------------------------------------------------------------------------------------
# Starting
# ---------------------------------------------------------------------------------------------


@transaction.atomic
def start_purchase(
    *, user: Any, product_id: str, idempotency_key: str, property_id: UUID | None = None
) -> PaymentAttempt:
    """Record what is about to be bought. The attempt's id goes to Apple as the account token."""
    product = next(
        (
            item
            for app in APPS
            if purchases_enabled(app)
            for item in store_products(app)
            if item.product_id == product_id
        ),
        None,
    )
    if product is None:
        raise AppStoreUnavailableError
    if product.kind == CONTACT_PLAN:
        return _start_contact_plan(user, product, property_id, idempotency_key)

    from apps.partners.models import PartnerProfile  # noqa: PLC0415 - import cycle

    partner = PartnerProfile.objects.filter(user=user).first()
    if partner is None:
        raise PermissionError("A partner account is required.")
    purchase: Any
    if product.kind == JOB_PLAN:
        from apps.listings.models import VendorSubscriptionPlan  # noqa: PLC0415
        from apps.listings.services import start_subscription_purchase  # noqa: PLC0415

        purchase = start_subscription_purchase(
            poster=partner,
            plan=VendorSubscriptionPlan.objects.get(pk=str(product.plan_id)),
            idempotency_key=idempotency_key,
            provider=APPLE_PROVIDER,
        )
    elif product.kind == HOST_PLAN:
        from apps.stay.models import StaySubscriptionPlan  # noqa: PLC0415
        from apps.stay.services import start_stay_subscription_purchase  # noqa: PLC0415

        purchase = start_stay_subscription_purchase(
            host=partner,
            plan=StaySubscriptionPlan.objects.get(pk=str(product.plan_id)),
            idempotency_key=idempotency_key,
            period=product.period,
            provider=APPLE_PROVIDER,
        )
    else:
        from apps.stay.monetisation import start_featured_slot_purchase  # noqa: PLC0415

        purchase = start_featured_slot_purchase(
            host=partner,
            idempotency_key=idempotency_key,
            days=product.days,
            provider=APPLE_PROVIDER,
        )
    return _attempt_of(purchase)


def _start_contact_plan(
    user: Any, product: StoreProduct, property_id: UUID | None, idempotency_key: str
) -> PaymentAttempt:
    from apps.stay.models import Property, StayContactPlan  # noqa: PLC0415 - import cycle
    from apps.stay.monetisation import start_contact_plan_purchase  # noqa: PLC0415

    prop = Property.objects.filter(id=property_id).first() if property_id else None
    if prop is None:
        raise AppStorePurchaseRefusedError(
            "Open the property you want to contact, then choose a plan."
        )
    return _attempt_of(
        start_contact_plan_purchase(
            customer=user,
            plan=StayContactPlan.objects.get(pk=str(product.plan_id)),
            prop=prop,
            idempotency_key=idempotency_key,
            provider=APPLE_PROVIDER,
        )
    )


def _attempt_of(purchase: Any) -> PaymentAttempt:
    attempt = purchase.payment_attempt
    if not isinstance(attempt, PaymentAttempt):  # pragma: no cover - every purchase has one
        raise AppStoreUnavailableError
    return attempt


# ---------------------------------------------------------------------------------------------
# Checking Apple's signature
# ---------------------------------------------------------------------------------------------


@lru_cache(maxsize=8)
def _verifier(
    environment: Environment, bundle_id: str, app_id: int, online: bool
) -> SignedDataVerifier:
    return SignedDataVerifier(
        [_CERTIFICATE.read_bytes()], online, environment, bundle_id, app_id or None
    )


def _verified(app: str, method: str, signed: str) -> Any:
    """Decode something Apple signed for this app. Production first, then Apple's sandbox."""
    failure: VerificationException | None = None
    for environment in (Environment.PRODUCTION, Environment.SANDBOX):
        verifier = _verifier(
            environment, _bundle_id(app), _app_id(app), settings.APP_STORE_ONLINE_CHECKS
        )
        try:
            return getattr(verifier, method)(signed)
        except VerificationException as exc:
            failure = exc
            if exc.status != VerificationStatus.INVALID_ENVIRONMENT:
                break
    if failure and failure.status == VerificationStatus.RETRYABLE_VERIFICATION_FAILURE:
        raise AppStoreUnavailableError from failure
    raise AppStorePurchaseRefusedError("Apple did not confirm this purchase.") from failure


def verify_transaction(*, app: str, signed: str) -> JWSTransactionDecodedPayload:
    decoded = _verified(app, "verify_and_decode_transaction", signed)
    if not isinstance(decoded, JWSTransactionDecodedPayload) or not decoded.transactionId:
        raise AppStorePurchaseRefusedError("Apple did not confirm this purchase.")
    return decoded


def verify_notification(*, app: str, signed: str) -> ResponseBodyV2DecodedPayload:
    decoded = _verified(app, "verify_and_decode_notification", signed)
    if not isinstance(decoded, ResponseBodyV2DecodedPayload):  # pragma: no cover - typing only
        raise AppStorePurchaseRefusedError("Apple did not confirm this message.")
    return decoded


# ---------------------------------------------------------------------------------------------
# Applying a transaction
# ---------------------------------------------------------------------------------------------


def _purchase_row(attempt: PaymentAttempt) -> Any:
    """The plan, slot or pass this attempt pays for."""
    from apps.listings.models import VendorSubscription  # noqa: PLC0415 - import cycle
    from apps.stay.models import (  # noqa: PLC0415
        StayContactPass,
        StayFeaturedSlot,
        StaySubscription,
    )

    model: Any = {
        PaymentAttempt.Purpose.A9_STAY_SUBSCRIPTION: StaySubscription,
        PaymentAttempt.Purpose.A9_STAY_FEATURED_SLOT: StayFeaturedSlot,
        PaymentAttempt.Purpose.A9_STAY_CONTACT_PLAN: StayContactPass,
        PaymentAttempt.Purpose.A10_VENDOR_SUBSCRIPTION: VendorSubscription,
    }[PaymentAttempt.Purpose(attempt.purpose)]
    return model.objects.get(payment_attempt=attempt)


def _expected(attempt: PaymentAttempt, purchase: Any) -> tuple[str, str, Any]:
    """(app, product id, buyer) this attempt was started for."""
    if attempt.purpose == PaymentAttempt.Purpose.A9_STAY_CONTACT_PLAN:
        return CUSTOMER_APP, _contact_plan_id(purchase.plan_id), purchase.customer
    if attempt.purpose == PaymentAttempt.Purpose.A9_STAY_SUBSCRIPTION:
        return PARTNER_APP, _host_plan_id(purchase.plan_id, purchase.period), purchase.host.user
    if attempt.purpose == PaymentAttempt.Purpose.A9_STAY_FEATURED_SLOT:
        return PARTNER_APP, _featured_id(purchase.days), purchase.host.user
    return PARTNER_APP, _job_plan_id(purchase.plan_id), purchase.poster.user


def _sandbox_allowed(user: Any) -> bool:
    """Sandbox purchases are free, so only named test accounts may use them.

    App Review tests the live app in Apple's sandbox, signed in as the review number, so
    refusing the sandbox outright would fail the review.
    """
    if settings.APP_STORE_SANDBOX_OPEN:
        return True
    allowed = {settings.OTP_REVIEW_PHONE_NUMBER, *settings.APP_STORE_SANDBOX_PHONE_NUMBERS} - {""}
    return str(user.phone_number or "") in allowed


def _when(milliseconds: int | None) -> datetime | None:
    return datetime.fromtimestamp(milliseconds / 1000, tz=UTC) if milliseconds else None


@transaction.atomic
def apply_transaction(*, app: str, payload: JWSTransactionDecodedPayload) -> PaymentAttempt:
    """Give the buyer what a verified Apple transaction paid for. Safe to run again."""
    attempt = (
        PaymentAttempt.objects.select_for_update()
        .filter(pk=payload.appAccountToken, provider__in=APPLE_PROVIDER_CODES)
        .first()
        if payload.appAccountToken
        else None
    )
    if attempt is None:
        raise AppStorePurchaseRefusedError("This purchase does not belong to an account here.")
    if payload.revocationDate:
        _apply_refund(attempt=attempt, payload=payload)
        return attempt
    transaction_id = str(payload.transactionId)
    if attempt.captured_at is not None:
        if attempt.provider_payment_id != transaction_id:
            # One token, two charges. The app never does this; if it happens a person decides.
            _open_exception(
                kind=FinancialException.Kind.RECONCILIATION_MISMATCH,
                code="apple_second_charge",
                attempt=attempt,
                context={"transaction_id": transaction_id},
            )
        return attempt
    if attempt.status != PaymentAttempt.Status.CREATED:
        # Refunded before it was ever delivered: an old copy of the receipt must not revive it.
        raise AppStorePurchaseRefusedError("This purchase was refunded.")
    purchase = _purchase_row(attempt)
    expected_app, expected_product, buyer = _expected(attempt, purchase)
    if (app, payload.productId) != (expected_app, expected_product):
        # Paid for one thing, asking for another: a cheap product must never unlock a dear one.
        raise AppStorePurchaseRefusedError("This purchase is for a different plan.")
    sandbox = payload.environment != Environment.PRODUCTION
    if sandbox and not _sandbox_allowed(buyer):
        raise AppStorePurchaseRefusedError("Test purchases are not allowed on this account.")

    AppStoreTransaction.objects.create(
        payment_attempt=attempt,
        transaction_id=transaction_id,
        product_id=expected_product,
        environment=str(payload.rawEnvironment or ""),
        storefront=str(payload.storefront or ""),
        currency=str(payload.currency or ""),
        price_milliunits=payload.price,
        purchased_at=_when(payload.purchaseDate) or timezone.now(),
    )
    attempt.provider = APPLE_SANDBOX_PROVIDER if sandbox else APPLE_PROVIDER
    attempt.provider_payment_id = transaction_id
    charged = (payload.price or 0) // _MILLIUNITS_PER_PAISA
    if payload.currency == attempt.currency and charged > 0:
        # What Apple actually charged. Sold in another currency, the rupee price stays and the
        # real figure is on the transaction row.
        attempt.amount_paise = charged
    attempt.status = PaymentAttempt.Status.CAPTURED
    attempt.captured_at = timezone.now()
    attempt.version += 1
    attempt.save(
        update_fields=(
            "provider",
            "provider_payment_id",
            "amount_paise",
            "status",
            "captured_at",
            "version",
            "updated_at",
        )
    )
    if hasattr(purchase, "gst_paise"):
        # Apple is the seller on the receipt and charges the tax, so none of it is GST we billed.
        purchase.base_paise = attempt.amount_paise
        purchase.gst_paise = 0
        purchase.save(update_fields=("base_paise", "gst_paise", "updated_at"))
    run_after_capture(attempt=attempt)
    return attempt


def _apply_refund(*, attempt: PaymentAttempt, payload: JWSTransactionDecodedPayload) -> None:
    """Apple gave the money back: record it once and end what was bought."""
    transaction_id = str(payload.transactionId)
    if attempt.captured_at is None:
        # Refunded before we ever delivered it. Close it so it can never be delivered later.
        attempt.status = PaymentAttempt.Status.FAILED
        attempt.failure_code = "apple_refunded"
        attempt.version += 1
        attempt.save(update_fields=("status", "failure_code", "version", "updated_at"))
        return
    if attempt.provider_payment_id != transaction_id:
        return
    key = f"apple:{transaction_id}"
    if attempt.refunds.filter(idempotency_key=key).exists():
        return
    AppStoreTransaction.objects.filter(payment_attempt=attempt).update(
        revoked_at=_when(payload.revocationDate)
    )
    amount = attempt.amount_paise
    if payload.revocationType == RevocationType.REFUND_PRORATED and payload.revocationPercentage:
        amount = max(1, amount * payload.revocationPercentage // _FULL_REVOCATION)
    refund = Refund.objects.create(
        payment_attempt=attempt,
        amount_paise=amount,
        gateway_refund_paise=amount,
        currency=attempt.currency,
        reason_code="apple_refund",
        idempotency_key=key,
    )
    _apply_refund_provider_result(
        ProviderRefund(
            provider_refund_id=key,
            provider_payment_id=transaction_id,
            amount_paise=amount,
            currency=attempt.currency,
            status="processed",
        ),
        refund_id=refund.id,
    )
    attempt.refresh_from_db()
    if attempt.purpose == PaymentAttempt.Purpose.A10_VENDOR_SUBSCRIPTION:
        from apps.listings.services import end_refunded_subscription  # noqa: PLC0415

        end_refunded_subscription(payment_attempt_id=attempt.id)
        return
    from apps.stay.monetisation import end_refunded_purchase  # noqa: PLC0415 - import cycle

    end_refunded_purchase(payment_attempt_id=attempt.id)


def apply_signed_transaction(*, app: str, signed: str) -> PaymentAttempt:
    return apply_transaction(app=app, payload=verify_transaction(app=app, signed=signed))


def apply_notification(*, app: str, signed: str) -> bool:
    """Act on a message from Apple. True when it changed or confirmed a purchase."""
    message = verify_notification(app=app, signed=signed)
    if message.notificationType not in (
        NotificationTypeV2.ONE_TIME_CHARGE,
        NotificationTypeV2.REFUND,
        NotificationTypeV2.REVOKE,
        NotificationTypeV2.REFUND_REVERSED,
    ):
        return False
    if message.data is None or not message.data.signedTransactionInfo:
        return False
    payload = verify_transaction(app=app, signed=message.data.signedTransactionInfo)
    if message.notificationType == NotificationTypeV2.REFUND_REVERSED:
        attempt = PaymentAttempt.objects.filter(
            pk=str(payload.appAccountToken or UUID(int=0)), provider__in=APPLE_PROVIDER_CODES
        ).first()
        if attempt is None:
            return False
        # Apple took the refund back. The plan has already ended, so a person puts it right.
        _open_exception(
            kind=FinancialException.Kind.RECONCILIATION_MISMATCH,
            code="apple_refund_reversed",
            attempt=attempt,
            context={"transaction_id": str(payload.transactionId)},
        )
        return True
    try:
        apply_transaction(app=app, payload=payload)
    except AppStorePurchaseRefusedError:
        # Signed by Apple but not something we deliver. Asking Apple to resend changes nothing.
        return False
    return True
