"""Operations > Wallets: what the platform holds, who holds it, and which payments are stuck.

Before this, the console showed one total and a count of every wallet ever opened, so a customer
whose money was stuck could only be found by opening their record.
"""

import io
import zipfile
from datetime import timedelta
from http import HTTPStatus

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.commerce.models import FinancialException, PaymentAttempt
from apps.commerce.providers import ProviderPayment
from apps.commerce.services import apply_provider_payment, create_provider_order
from apps.commerce.tasks import expire_abandoned_payment_attempts
from apps.identity.models import Role, User, UserRole
from apps.identity.services import provision_login_user
from apps.wallet.models import WalletAccount, WalletTransaction
from apps.wallet.services import (
    adjust_wallet,
    credit_wallet,
    get_or_create_wallet,
    initiate_wallet_top_up,
    reserve_wallet,
)
from tests.helpers import force_role_client

pytestmark = pytest.mark.django_db

WALLETS_URL = "/api/v1/operations/wallets/"
Kind = WalletTransaction.Kind


def _customer(phone: str, name: str) -> User:
    user, _created = provision_login_user(canonical_phone=phone)
    user.full_name = name
    user.save(update_fields=("full_name",))
    return user


@pytest.fixture
def operations_user() -> User:
    user = User.objects.create_user(phone_number="+919900000001", full_name="Ops Person")
    role, _created = Role.objects.get_or_create(code="operations", defaults={"name": "Operations"})
    UserRole.objects.create(user=user, role=role)
    return user


@pytest.fixture
def ops(operations_user: User) -> APIClient:
    return force_role_client(user=operations_user, role_code="operations")


@pytest.fixture
def asha(operations_user: User) -> User:
    """₹500 added, ₹50 refunded, ₹30 referral, ₹20 goodwill, ₹200 spent and ₹100 on hold."""
    user = _customer("+919812345601", "Asha Reddy")
    wallet = get_or_create_wallet(user)
    credit_wallet(wallet=wallet, amount_paise=50000, kind=Kind.TOP_UP)
    credit_wallet(wallet=wallet, amount_paise=5000, kind=Kind.REFUND_CREDIT)
    credit_wallet(wallet=wallet, amount_paise=3000, kind=Kind.REFERRAL_CREDIT)
    adjust_wallet(
        user=user,
        amount_paise=2000,
        reason="Late visit",
        idempotency_key="goodwill",
        actor=operations_user,
    )
    spent = reserve_wallet(wallet=wallet, amount_paise=20000)
    spent.status = WalletTransaction.Status.CAPTURED
    spent.save(update_fields=("status",))
    reserve_wallet(wallet=wallet, amount_paise=10000)
    return user


def _top_up(user: User, key: str) -> PaymentAttempt:
    attempt = initiate_wallet_top_up(user=user, amount_paise=10000, idempotency_key=key)
    return create_provider_order(attempt_id=attempt.id)


def _phones(client: APIClient, **params: str) -> list[str]:
    response = client.get(WALLETS_URL, params)
    assert response.status_code == HTTPStatus.OK
    return [row["phone_number"] for row in response.json()["results"]]


def test_the_columns_of_a_wallet_add_up(ops: APIClient, asha: User) -> None:
    row = ops.get(WALLETS_URL, {"q": "98123 45601"}).json()["results"][0]

    assert row["customer_id"] == str(asha.id)
    assert row["added_paise"] == 50000
    assert row["refunded_paise"] == 5000
    assert row["other_credits_paise"] == 5000
    assert row["spent_paise"] == 20000
    assert row["on_hold_paise"] == 10000
    assert row["available_paise"] == 30000
    assert (
        row["added_paise"] + row["refunded_paise"] + row["other_credits_paise"] - row["spent_paise"]
        == row["available_paise"] + row["on_hold_paise"]
    )


def test_the_summary_counts_funded_customers_not_opened_wallets(ops: APIClient, asha: User) -> None:
    get_or_create_wallet(_customer("+919812345602", "Ravi Kumar"))
    _top_up(asha, "still-paying")

    summary = ops.get(f"{WALLETS_URL}summary/").json()

    assert summary["total_paise"] == 40000
    assert summary["funded_customers"] == 1
    assert summary["added_this_month_paise"] == 50000
    assert summary["spent_this_month_paise"] == 20000
    assert summary["on_hold_paise"] == 10000
    # A customer who is still paying is pending, not a problem, and not money held.
    assert summary["pending_payments"] == 1
    assert summary["pending_paise"] == 10000
    assert summary["attention_payments"] == 0


@pytest.mark.xfail(
    strict=True,
    reason=(
        "Known gap in main's payment flow: an expired wallet top-up keeps its pending wallet "
        "record, so it is listed as pending as well as failed. Kept visible until it is fixed."
    ),
)
def test_filters_separate_pending_failed_and_stuck(ops: APIClient, asha: User) -> None:
    pending = _customer("+919812345602", "Pending Person")
    _top_up(pending, "pending")
    stuck = _customer("+919812345603", "Stuck Person")
    _top_up(stuck, "stuck")
    WalletTransaction.objects.filter(wallet__customer=stuck).update(
        created_at=timezone.now() - timedelta(hours=2)
    )
    failed = _customer("+919812345604", "Failed Person")
    attempt = _top_up(failed, "failed")
    past = timezone.now() - timedelta(minutes=1)
    PaymentAttempt.objects.filter(id=attempt.id).update(
        created_at=past - timedelta(hours=1), expires_at=past
    )
    expire_abandoned_payment_attempts()

    assert _phones(ops, state="positive") == [asha.phone_number]
    assert _phones(ops, state="on_hold") == [asha.phone_number]
    assert set(_phones(ops, state="pending")) == {pending.phone_number, stuck.phone_number}
    assert _phones(ops, state="failed") == [failed.phone_number]
    assert _phones(ops, state="attention") == [stuck.phone_number]
    assert asha.phone_number not in _phones(ops, state="zero")
    assert _phones(ops, state="all")[0] == asha.phone_number
    assert ops.get(WALLETS_URL, {"state": "nonsense"}).status_code == HTTPStatus.BAD_REQUEST


def test_a_top_up_in_dispute_needs_attention_until_it_is_resolved(ops: APIClient) -> None:
    user = _customer("+919812345602", "Disputed Person")
    attempt = _top_up(user, "mismatch")
    exception = FinancialException.objects.create(
        kind=FinancialException.Kind.AMOUNT_MISMATCH,
        code="provider_payment_amount_mismatch",
        payment_attempt=attempt,
    )
    assert _phones(ops, state="attention") == [user.phone_number]

    exception.status = FinancialException.Status.RESOLVED
    exception.save(update_fields=("status",))
    assert _phones(ops, state="attention") == []


def test_every_wallet_is_listed_once_when_many_share_a_balance(ops: APIClient) -> None:
    users = User.objects.bulk_create(
        [User(phone_number=f"+91970000{number:04d}") for number in range(1120)]
    )
    WalletAccount.objects.bulk_create([WalletAccount(customer=user) for user in users])

    seen: list[str] = []
    url: str | None = WALLETS_URL
    for _page in range(30):
        if url is None:
            break
        body = ops.get(url).json()
        seen += [row["customer_id"] for row in body["results"]]
        url = body["next"]

    assert url is None
    assert len(seen) == len(set(seen)) == len(users)


def test_the_export_follows_the_filters_and_writes_rupees_as_numbers(
    ops: APIClient, asha: User
) -> None:
    get_or_create_wallet(_customer("+919812345602", "Ravi Kumar"))

    response = ops.get(f"{WALLETS_URL}export.xlsx", {"state": "positive"})

    assert response.status_code == HTTPStatus.OK
    with zipfile.ZipFile(io.BytesIO(response.content)) as archive:
        sheet = archive.read("xl/worksheets/sheet1.xml").decode()
    assert "Asha Reddy" in sheet
    assert "Ravi Kumar" not in sheet
    assert "<v>300.00</v>" in sheet
    assert "30000" not in sheet
    assert str(asha.id) in sheet


def test_history_says_why_a_top_up_failed_and_who_adjusted(ops: APIClient, asha: User) -> None:
    attempt = _top_up(asha, "declined")
    apply_provider_payment(
        provider_code="fake",
        payment=ProviderPayment(
            provider_payment_id="pay_declined",
            provider_order_id=attempt.provider_order_id,
            amount_paise=attempt.gateway_amount_paise,
            currency="INR",
            status="failed",
            failure_reason="This business accepts Indian cards only.",
        ),
    )

    rows = ops.get(f"/api/v1/operations/customers/{asha.id}/wallet/").json()["results"]

    top_up = next(row for row in rows if row["payment_reference"] == "pay_declined")
    assert top_up["failure_reason"] == "This business accepts Indian cards only."
    assert top_up["needs_attention"] is False
    adjustment = next(row for row in rows if row["kind"] == Kind.ADJUSTMENT)
    assert adjustment["adjusted_by"] == "Ops Person"
    assert adjustment["notes"] == "Late visit"


def test_customers_cannot_read_wallets(asha: User) -> None:
    client = force_role_client(user=asha, role_code="customer")

    for url in (WALLETS_URL, f"{WALLETS_URL}summary/", f"{WALLETS_URL}export.xlsx"):
        assert client.get(url).status_code == HTTPStatus.FORBIDDEN
