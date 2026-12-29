"""Plans bought through Apple: signature checks, delivery, replays, refunds and the sandbox rule.

Transactions are signed with a test certificate chain shaped like Apple's, so the real verifier
runs. Only the trusted root is swapped.
"""

import base64
import time
import uuid
from datetime import UTC, datetime, timedelta
from io import StringIO
from typing import Any

import jwt
import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID, ObjectIdentifier
from django.core.management import call_command
from django.utils import timezone

from apps.commerce import app_store
from apps.commerce.models import AppStoreTransaction, FinancialException, PaymentAttempt, Refund
from apps.commerce.services import reconcile_payment_attempt, request_standalone_refund
from apps.commerce.tasks import reconcile_payments
from apps.listings.models import VendorSubscription, VendorSubscriptionPlan
from apps.stay.models import (
    StayContactPass,
    StayContactPlan,
    StayDocument,
    StayFeaturedSlot,
    StaySubscription,
    StaySubscriptionPlan,
)
from apps.stay.monetisation import contact_balance, expire_monetisation, unlock_state
from apps.stay.services import start_stay_subscription_purchase
from tests.listings.test_a10_flow import a10_variant, poster  # noqa: F401 - fixtures
from tests.stay.conftest import world  # noqa: F401 - fixture
from tests.stay.test_contact_unlock import _client, _elsewhere, _guest, _live

pytestmark = [pytest.mark.django_db]

CUSTOMER_APP_ID = 111
PARTNER_APP_ID = 222


def _certificate(name: str, key: Any, issuer: Any, issuer_key: Any, *, ca: bool, oid: str | None):
    subject = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, name)])
    now = datetime.now(UTC)
    builder = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(issuer.subject if issuer else subject)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(days=1))
        .not_valid_after(now + timedelta(days=30))
        .add_extension(x509.BasicConstraints(ca=ca, path_length=None), critical=True)
        .add_extension(
            x509.KeyUsage(not ca, False, False, False, False, ca, ca, False, False), critical=True
        )
        .add_extension(x509.SubjectKeyIdentifier.from_public_key(key.public_key()), critical=False)
        .add_extension(
            x509.AuthorityKeyIdentifier.from_issuer_public_key(issuer_key.public_key()),
            critical=False,
        )
    )
    if oid:
        builder = builder.add_extension(
            x509.UnrecognizedExtension(ObjectIdentifier(oid), b"\x05\x00"), critical=False
        )
    return builder.sign(issuer_key, hashes.SHA256())


class Apple:
    """Signs the way the App Store does."""

    def __init__(self) -> None:
        root_key, middle_key, self.key = (ec.generate_private_key(ec.SECP256R1()) for _ in "123")
        root = _certificate("Root", root_key, None, root_key, ca=True, oid=None)
        middle = _certificate(
            "Middle", middle_key, root, root_key, ca=True, oid="1.2.840.113635.100.6.2.1"
        )
        leaf = _certificate(
            "Leaf", self.key, middle, middle_key, ca=False, oid="1.2.840.113635.100.6.11.1"
        )
        chain = [c.public_bytes(serialization.Encoding.DER) for c in (leaf, middle, root)]
        self.root = chain[2]
        self.x5c = [base64.b64encode(der).decode() for der in chain]

    def sign(self, payload: dict[str, Any]) -> str:
        return jwt.encode(
            {"signedDate": int(time.time() * 1000), **payload},
            self.key,
            algorithm="ES256",
            headers={"x5c": self.x5c},
        )

    def transaction(self, attempt_id: Any, product_id: str, **changes: Any) -> str:
        app = "customer" if ".customer." in product_id else "partner"
        return self.sign(
            {
                "transactionId": "2000000001",
                "bundleId": f"com.vsolvehub.{app}",
                "productId": product_id,
                "appAccountToken": str(attempt_id),
                "purchaseDate": int(time.time() * 1000),
                "environment": "Production",
                "storefront": "IND",
                "currency": "INR",
                "price": 119000,
                "quantity": 1,
                **changes,
            }
        )

    def notification(self, kind: str, signed: str, app: str, app_id: int) -> str:
        return self.sign(
            {
                "notificationType": kind,
                "notificationUUID": str(uuid.uuid4()),
                "data": {
                    "bundleId": f"com.vsolvehub.{app}",
                    "appAppleId": app_id,
                    "environment": "Production",
                    "signedTransactionInfo": signed,
                },
            }
        )


@pytest.fixture
def apple(settings, monkeypatch, tmp_path):
    signer = Apple()
    root = tmp_path / "root.cer"
    root.write_bytes(signer.root)
    monkeypatch.setattr(app_store, "_CERTIFICATE", root)
    app_store._verifier.cache_clear()
    settings.APP_STORE_PURCHASES_ENABLED = True
    settings.APP_STORE_CUSTOMER_APP_ID = CUSTOMER_APP_ID
    settings.APP_STORE_PARTNER_APP_ID = PARTNER_APP_ID
    settings.APP_STORE_ONLINE_CHECKS = False
    settings.APP_STORE_SANDBOX_PHONE_NUMBERS = []
    settings.APP_STORE_SANDBOX_OPEN = False
    settings.OTP_REVIEW_PHONE_NUMBER = ""
    yield signer
    app_store._verifier.cache_clear()


def _contact_plan() -> StayContactPlan:
    return StayContactPlan.objects.filter(is_active=True, credits__gt=1).order_by("price_paise")[0]


def _start(client, product_id: str, **extra: Any) -> str:
    response = client.post(
        "/api/v1/app-store/purchases", {"product_id": product_id, **extra}, format="json"
    )
    assert response.status_code == 201, response.content
    return response.json()["payment_attempt_id"]


def _deliver(client, signed: str, app: str = "customer"):
    return client.post(
        "/api/v1/app-store/transactions",
        {"app": app, "signed_transaction": signed},
        format="json",
    )


def _buy_contacts(world, apple, guest, **changes: Any):  # noqa: F811
    prop = _live(world)
    product = app_store._contact_plan_id(_contact_plan().id)
    client = _client(guest)
    attempt_id = _start(client, product, property_id=str(prop.id))
    signed = apple.transaction(attempt_id, product, **changes)
    return client, prop, attempt_id, signed


def _host_plan() -> StaySubscriptionPlan:
    return StaySubscriptionPlan.objects.filter(is_active=True, price_paise__gt=0).order_by(
        "price_paise"
    )[0]


def _buy_host_plan(host, apple, transaction_id: str) -> StaySubscription:
    plan = _host_plan()
    product = app_store._host_plan_id(plan.id, "MONTHLY")
    attempt = app_store.start_purchase(user=host.user, product_id=product, idempotency_key="")
    app_store.apply_signed_transaction(
        app="partner",
        signed=apple.transaction(attempt.id, product, transactionId=transaction_id),
    )
    return StaySubscription.objects.get(payment_attempt=attempt)


def test_the_real_apple_root_certificate_is_bundled():
    certificate = x509.load_der_x509_certificate(app_store._CERTIFICATE.read_bytes())
    assert certificate.fingerprint(hashes.SHA256()).hex() == (
        "63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179"
    )


@pytest.mark.usefixtures("world")
def test_nothing_is_sold_until_switched_on(settings):
    settings.APP_STORE_PURCHASES_ENABLED = False
    client = _client(_guest())
    listed = client.get("/api/v1/app-store/products?app=customer")
    assert listed.json() == {"enabled": False, "products": []}
    product = app_store._contact_plan_id(_contact_plan().id)
    refused = client.post("/api/v1/app-store/purchases", {"product_id": product}, format="json")
    assert refused.status_code == 503
    assert not PaymentAttempt.objects.exists()


@pytest.mark.usefixtures("world", "apple")
def test_every_product_id_is_one_apple_accepts():
    ids = [p.product_id for app in app_store.APPS for p in app_store.store_products(app)]
    assert len(ids) == len(set(ids)) > 3
    for product_id in ids:
        assert len(product_id) <= 100
        assert product_id.replace(".", "").replace("_", "").isalnum()


def test_a_contact_plan_unlocks_the_owner_and_its_credits_never_run_out(
    world,  # noqa: F811
    apple,
):
    guest = _guest()
    client, prop, attempt_id, signed = _buy_contacts(world, apple, guest)
    assert unlock_state(guest, prop)["is_unlocked"] is False

    response = _deliver(client, signed)

    assert response.status_code == 200, response.content
    assert response.json() == {"payment_attempt_id": attempt_id, "delivered": True}
    assert unlock_state(guest, prop)["is_unlocked"] is True
    attempt = PaymentAttempt.objects.get(id=attempt_id)
    assert (attempt.provider, attempt.status) == ("apple", "CAPTURED")
    assert attempt.amount_paise == 11900
    contact_pass = StayContactPass.objects.get(payment_attempt=attempt)
    assert contact_pass.ends_at is None
    assert (contact_pass.base_paise, contact_pass.gst_paise) == (11900, 0)
    assert not StayDocument.objects.exists(), "Apple sends the receipt, so we send none"

    expire_monetisation()
    balance = contact_balance(guest)
    assert balance["plan_credits_remaining"] == _contact_plan().credits - 1
    assert balance["plan_ends_at"] is None


def test_the_same_transaction_twice_delivers_once(world, apple):  # noqa: F811
    guest = _guest()
    client, _prop, attempt_id, signed = _buy_contacts(world, apple, guest)
    assert _deliver(client, signed).status_code == 200
    note = apple.notification("ONE_TIME_CHARGE", signed, "customer", CUSTOMER_APP_ID)
    again = _client(None).post(
        "/api/v1/app-store/notifications/customer", {"signedPayload": note}, format="json"
    )
    assert again.json() == {"handled": True}
    assert _deliver(client, signed).json()["delivered"] is True
    assert AppStoreTransaction.objects.count() == 1
    assert StayContactPass.objects.get(payment_attempt_id=attempt_id).credits_used == 1


def test_apples_own_message_delivers_when_the_app_never_reports_back(world, apple):  # noqa: F811
    guest = _guest()
    _, prop, _attempt, signed = _buy_contacts(world, apple, guest)
    note = apple.notification("ONE_TIME_CHARGE", signed, "customer", CUSTOMER_APP_ID)
    _client(None).post(
        "/api/v1/app-store/notifications/customer", {"signedPayload": note}, format="json"
    )
    assert unlock_state(guest, prop)["is_unlocked"] is True


def test_a_forged_transaction_is_refused(world, apple):  # noqa: F811
    guest = _guest()
    client, prop, attempt_id, signed = _buy_contacts(world, apple, guest)
    product = app_store._contact_plan_id(_contact_plan().id)
    header, _body, signature = signed.split(".")
    other_body = apple.transaction(attempt_id, product, price=1).split(".")[1]
    for forged in (
        Apple().transaction(attempt_id, product),
        f"{header}.{other_body}.{signature}",
        "not-a-transaction",
    ):
        assert _deliver(client, forged).status_code == 409
    assert unlock_state(guest, prop)["is_unlocked"] is False


def test_a_cheap_product_cannot_unlock_a_dear_one(world, apple):  # noqa: F811
    host = world["host"]
    product = app_store._host_plan_id(_host_plan().id, "MONTHLY")
    attempt = app_store.start_purchase(user=host.user, product_id=product, idempotency_key="")
    cheap = apple.transaction(attempt.id, app_store._featured_id(7))
    assert _deliver(_client(host.user), cheap, "partner").status_code == 409
    attempt.refresh_from_db()
    assert attempt.captured_at is None


def test_a_sandbox_purchase_works_only_for_named_test_accounts(
    world,  # noqa: F811
    apple,
    settings,
):
    guest = _guest()
    client, prop, attempt_id, signed = _buy_contacts(world, apple, guest, environment="Sandbox")
    assert _deliver(client, signed).status_code == 409
    assert unlock_state(guest, prop)["is_unlocked"] is False

    settings.OTP_REVIEW_PHONE_NUMBER = str(guest.phone_number)
    assert _deliver(client, signed).status_code == 200
    assert PaymentAttempt.objects.get(id=attempt_id).provider == "apple_sandbox"


def test_an_apple_refund_ends_the_credits(world, apple):  # noqa: F811
    guest = _guest()
    client, _prop, attempt_id, signed = _buy_contacts(world, apple, guest)
    _deliver(client, signed)
    product = app_store._contact_plan_id(_contact_plan().id)
    revoked = apple.transaction(
        attempt_id, product, revocationDate=int(time.time() * 1000), revocationReason=0
    )
    note = apple.notification("REFUND", revoked, "customer", CUSTOMER_APP_ID)
    for _ in range(2):
        done = _client(None).post(
            "/api/v1/app-store/notifications/customer", {"signedPayload": note}, format="json"
        )
        assert done.json() == {"handled": True}
    refund = Refund.objects.get()
    assert (refund.status, refund.amount_paise) == ("SUCCEEDED", 11900)
    assert PaymentAttempt.objects.get(id=attempt_id).status == "REFUNDED"
    assert contact_balance(guest)["plan_credits_remaining"] == 0
    # The receipt from before the refund does not bring it back.
    assert _deliver(client, signed).json()["delivered"] is False
    assert contact_balance(guest)["plan_credits_remaining"] == 0


def test_a_refund_before_delivery_blocks_the_old_receipt(world, apple):  # noqa: F811
    guest = _guest()
    client, prop, attempt_id, signed = _buy_contacts(world, apple, guest)
    product = app_store._contact_plan_id(_contact_plan().id)
    revoked = apple.transaction(attempt_id, product, revocationDate=int(time.time() * 1000))
    assert _deliver(client, revoked).json()["delivered"] is False
    assert _deliver(client, signed).status_code == 409
    assert unlock_state(guest, prop)["is_unlocked"] is False


def _refund(apple, sub: StaySubscription, transaction_id: str) -> None:
    app_store.apply_signed_transaction(
        app="partner",
        signed=apple.transaction(
            sub.payment_attempt_id,
            app_store._host_plan_id(sub.plan_id, "MONTHLY"),
            transactionId=transaction_id,
            revocationDate=int(time.time() * 1000),
        ),
    )


def test_a_host_plan_starts_and_a_refund_ends_it(world, apple):  # noqa: F811
    sub = _buy_host_plan(world["host"], apple, "1")
    assert sub.status == "ACTIVE"
    _refund(apple, sub, "1")
    sub.refresh_from_db()
    assert sub.status == "EXPIRED"


@pytest.mark.parametrize("refund_first", [True, False])
def test_refunding_one_of_two_plans_keeps_the_days_of_the_other(
    world,  # noqa: F811
    apple,
    refund_first,
):
    host = world["host"]
    first = _buy_host_plan(host, apple, "1")
    second = _buy_host_plan(host, apple, "2")
    one_plan = timezone.now() + timedelta(days=_host_plan().duration_days)
    assert second.ends_at > one_plan + timedelta(days=5)

    _refund(apple, first if refund_first else second, "1" if refund_first else "2")

    second.refresh_from_db()
    assert second.status == "ACTIVE"
    assert abs(second.ends_at - one_plan) < timedelta(minutes=5)


def test_a_featured_slot_is_sold_too(world, apple):  # noqa: F811
    host = world["host"]
    _live(world)
    products = {p.kind: p for p in app_store.store_products("partner")}
    slot_product = products[app_store.FEATURED_SLOT]
    attempt = app_store.start_purchase(
        user=host.user, product_id=slot_product.product_id, idempotency_key=""
    )
    app_store.apply_signed_transaction(
        app="partner", signed=apple.transaction(attempt.id, slot_product.product_id)
    )
    slot = StayFeaturedSlot.objects.get(payment_attempt=attempt)
    assert slot.status == "ACTIVE"
    assert slot.ends_at - slot.starts_at == timedelta(days=slot_product.days)


@pytest.mark.usefixtures("apple")
def test_an_unfinished_apple_purchase_never_blocks_a_razorpay_one(world):  # noqa: F811
    host = world["host"]
    plan = _host_plan()
    product = app_store._host_plan_id(plan.id, "MONTHLY")
    left = app_store.start_purchase(user=host.user, product_id=product, idempotency_key="")
    sub = start_stay_subscription_purchase(host=host, plan=plan, idempotency_key="web")
    assert sub.payment_attempt_id != left.id
    assert sub.payment_attempt.provider == "fake"


def test_the_provider_sweeps_and_our_refunds_leave_apple_alone(world, apple):  # noqa: F811
    guest = _guest()
    client, _prop, attempt_id, signed = _buy_contacts(world, apple, guest)
    assert reconcile_payments() == 0
    assert reconcile_payment_attempt(attempt_id=uuid.UUID(attempt_id)).status == "CREATED"
    _deliver(client, signed)
    with pytest.raises(ValueError, match="only Apple can refund"):
        request_standalone_refund(
            payment_attempt_id=uuid.UUID(attempt_id),
            amount_paise=100,
            reason_code="test",
            idempotency_key="test",
        )


def test_a_reversed_refund_and_a_second_charge_go_to_a_person(world, apple):  # noqa: F811
    guest = _guest()
    client, _prop, attempt_id, signed = _buy_contacts(world, apple, guest)
    _deliver(client, signed)
    product = app_store._contact_plan_id(_contact_plan().id)
    _deliver(client, apple.transaction(attempt_id, product, transactionId="999"))
    note = apple.notification("REFUND_REVERSED", signed, "customer", CUSTOMER_APP_ID)
    _client(None).post(
        "/api/v1/app-store/notifications/customer", {"signedPayload": note}, format="json"
    )
    codes = set(FinancialException.objects.values_list("code", flat=True))
    assert codes == {"apple_second_charge", "apple_refund_reversed"}


@pytest.mark.usefixtures("apple")
def test_a_contact_plan_needs_a_property(world):  # noqa: F811
    _elsewhere(world, "Another place")
    product = app_store._contact_plan_id(_contact_plan().id)
    refused = _client(_guest()).post(
        "/api/v1/app-store/purchases", {"product_id": product}, format="json"
    )
    assert refused.status_code == 409


def test_a_job_plan_is_sold_too_and_a_refund_ends_it(db, poster, apple):  # noqa: F811, ARG001
    plan = VendorSubscriptionPlan.objects.create(
        code="apple-starter", name="Starter", price_paise=99900, duration_days=30
    )
    product = app_store._job_plan_id(plan.id)
    attempt = app_store.start_purchase(user=poster.user, product_id=product, idempotency_key="")
    app_store.apply_signed_transaction(app="partner", signed=apple.transaction(attempt.id, product))
    sub = VendorSubscription.objects.get(payment_attempt=attempt)
    assert sub.status == "ACTIVE"
    app_store.apply_signed_transaction(
        app="partner",
        signed=apple.transaction(attempt.id, product, revocationDate=int(time.time() * 1000)),
    )
    sub.refresh_from_db()
    assert sub.status == "EXPIRED"


@pytest.mark.django_db
def test_the_setup_command_lists_every_product_with_its_apple_type():
    out = StringIO()
    call_command("app_store_products", stdout=out)
    text = out.getvalue()
    assert "com.vsolvehub.partner.featured." in text
    for app in ("customer", "partner"):
        assert f"{app.title()} app" in text
        for product in app_store.store_products(app):
            assert product.product_id in text
