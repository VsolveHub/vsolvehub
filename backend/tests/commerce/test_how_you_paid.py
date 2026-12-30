"""'How you paid' on receipts and 'Where your refund went' on credit notes."""

import uuid
from datetime import timedelta
from types import SimpleNamespace
from typing import Any
from unittest.mock import MagicMock

import pytest
from django.utils import timezone

from apps.commerce.documents import render_pdf
from apps.commerce.documents.sources import (
    access_receipt_spec,
    how_you_paid_lines,
    order_invoice_spec,
    refund_destination_lines,
)
from apps.commerce.models import PaymentAttempt, Refund, TaxDocument
from apps.commerce.services.payment_summary import payment_summary
from apps.identity.models import User
from apps.loyalty.models import Coupon, CouponUse
from apps.requirements import selectors

pytestmark = pytest.mark.django_db


def _attempt(**funding: int) -> PaymentAttempt:
    return PaymentAttempt.objects.create(
        checkout=None,
        purpose=PaymentAttempt.Purpose.M2_BOOKING_FEE,
        idempotency_key=str(uuid.uuid4()),
        provider="fake",
        amount_paise=57_613,
        currency="INR",
        status=PaymentAttempt.Status.CAPTURED,
        captured_at=timezone.now(),
        **funding,
    )


def _with_coupon(attempt: PaymentAttempt) -> None:
    customer = User.objects.create_user(phone_number="+919876500111")
    now = timezone.now()
    coupon = Coupon.objects.create(
        code="FLAT50",
        title="50 off",
        customer_line="50 off",
        discount_type=Coupon.DiscountType.FLAT,
        flat_paise=5_000,
        starts_at=now - timedelta(days=1),
        ends_at=now + timedelta(days=1),
        created_by=customer,
    )
    CouponUse.objects.create(
        coupon=coupon,
        customer=customer,
        payment_attempt=attempt,
        booking_type="CREW",
        payment_kind="BOOKING_FEE",
        base_paise=49_900,
        discount_paise=5_000,
        rule_snapshot={"code": "FLAT50"},
    )


def _refund(attempt: PaymentAttempt, **shares: Any) -> Refund:
    return Refund.objects.create(
        payment_attempt=attempt, amount_paise=57_613, reason_code="test", **shares
    )


def _a2() -> PaymentAttempt:
    attempt = _attempt(coupon_discount_paise=5_000, coins_burned=1_000, coin_discount_paise=10_000)
    _with_coupon(attempt)
    return attempt


def _lines(attempt: PaymentAttempt) -> Any:
    return how_you_paid_lines(payment_summary(attempt.id))


def test_a2_the_example_from_the_brief() -> None:
    lines = _lines(_a2())

    assert [(line.label, line.amount) for line in lines] == [
        ("Coupon FLAT50", "\u20b950.00"),
        ("V Coins (1,000)", "\u20b9100.00"),
        ("Paid online", "\u20b9426.13"),
    ]


def test_the_code_is_the_one_the_customer_used() -> None:
    attempt = _a2()
    Coupon.objects.update(code="RENAMED")

    assert _lines(attempt)[0].label == "Coupon FLAT50"


def test_a_wallet_payment_shows_the_wallet() -> None:
    lines = _lines(_attempt(wallet_reserved_paise=7_613))

    assert [line.label for line in lines] == ["Wallet", "Paid online"]


def test_a_payment_that_was_all_online_has_no_section() -> None:
    assert _lines(_attempt()) == ()
    assert how_you_paid_lines(payment_summary(None)) == ()


def test_money_that_was_never_taken_is_not_how_you_paid() -> None:
    attempt = _attempt(wallet_reserved_paise=7_613)
    PaymentAttempt.objects.update(status=PaymentAttempt.Status.EXPIRED, captured_at=None)

    assert _lines(attempt) == ()


def test_a_refund_shows_every_place_it_went() -> None:
    refund = _refund(
        _attempt(),
        gateway_refund_paise=30_000,
        wallet_credit_paise=12_613,
        coupon_share_paise=5_000,
        coin_share_paise=10_000,
        coins_returned=1_000,
    )

    lines = refund_destination_lines(str(refund.id))

    assert [line.label for line in lines] == [
        "Refunded online",
        "Refunded to wallet",
        "V Coins returned",
        "Coupon",
        "Money refunded",
    ]
    assert lines[2].amount == "1,000 coins"
    assert lines[-1].amount == "\u20b9426.13"


def test_an_ordinary_refund_has_no_section() -> None:
    assert refund_destination_lines(str(_refund(_attempt()).id)) == ()
    assert refund_destination_lines(None) == ()


def _document(kind: str, attempt: PaymentAttempt, snapshot: dict[str, Any]) -> Any:
    now = timezone.now()
    line = SimpleNamespace(
        label="Door Repair", quantity=1, code="", total_paise=57_613, tax_paise=0, snapshot={}
    )
    return SimpleNamespace(
        kind=kind,
        payment_attempt_id=attempt.id,
        tax_snapshot=snapshot,
        total_paise=57_613,
        issued_at=now,
        created_at=now,
        is_test=False,
        lines=SimpleNamespace(all=lambda: [line]),
        order=SimpleNamespace(id=uuid.uuid4(), customer=SimpleNamespace(display_name="Asha")),
    )


def test_the_invoice_says_how_it_was_paid() -> None:
    spec = order_invoice_spec(_document(TaxDocument.Kind.INVOICE, _a2(), {}))

    assert spec.payment_heading == "How you paid"
    assert [line.label for line in spec.payment_lines[-2:]] == ["Paid online", "Total paid"]
    # The bill is not what was paid once a coupon has paid part of it.
    assert spec.total_label != "Total paid"
    assert render_pdf(spec).startswith(b"%PDF")


def test_the_credit_note_says_where_the_refund_went() -> None:
    attempt = _a2()
    refund = _refund(
        attempt, gateway_refund_paise=42_613, coupon_share_paise=5_000, coin_share_paise=10_000
    )

    spec = order_invoice_spec(
        _document(TaxDocument.Kind.CREDIT_NOTE, attempt, {"refund_id": str(refund.id)})
    )

    assert spec.payment_heading == "Where your refund went"
    assert spec.payment_lines[0].label == "Refunded online"


def test_an_access_receipt_says_how_it_was_paid() -> None:
    spec = access_receipt_spec(
        number="M2A-1",
        purpose="Booking your crew",
        amount_paise=57_613,
        paid_at=timezone.now(),
        buyer_name="Asha",
        payment_attempt_id=_a2().id,
    )

    assert spec.payment_lines[0].label == "Coupon FLAT50"
    assert (spec.total_label, spec.total_amount) == ("Bill total", "\u20b9576.13")
    paid = spec.payment_lines[-1]
    assert (paid.label, paid.amount) == ("Paid to V Solve Hub", "\u20b9526.13")


def test_how_you_paid_is_looked_up_only_for_the_receipts_own_customer(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The Partner can download the same receipt, so the lookup must be scoped to the Customer."""
    model = MagicMock()
    monkeypatch.setitem(selectors.RECEIPT_MODELS, "A3_BOOKING_FEE", model)
    viewer = User.objects.create_user(phone_number="+919876500222")
    requirement_id = uuid.uuid4()

    selectors.receipt_payment_shown_to(viewer, requirement_id, {"kind": "A3_BOOKING_FEE"})

    model.objects.filter.assert_called_once_with(
        requirement_id=requirement_id, requirement__customer=viewer
    )
