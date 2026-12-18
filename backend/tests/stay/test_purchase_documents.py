import pytest
from django.db import transaction
from rest_framework.test import APIClient

from apps.commerce.models import Refund
from apps.stay.documents import issue_stay_credit_note, issue_stay_invoice
from apps.stay.models import StayDocument, StaySubscriptionPlan
from apps.stay.services import complete_stay_subscription_payment, start_stay_subscription_purchase
from tests.stay.test_stay_pricing import _client

pytestmark = pytest.mark.django_db


def _purchase(world, key):
    sub = start_stay_subscription_purchase(
        host=world["host"],
        plan=StaySubscriptionPlan.objects.get(code="starter"),
        idempotency_key=key,
        period="MONTHLY",
    )
    complete_stay_subscription_payment(payment_attempt_id=sub.payment_attempt_id)
    sub.refresh_from_db()
    return sub


def test_invoice_replay_and_refund_totals(world):
    sub = _purchase(world, "documents")
    invoice = issue_stay_invoice(sub)
    assert issue_stay_invoice(sub).id == invoice.id
    half = invoice.total_paise // 2
    refunds = [
        Refund.objects.create(
            payment_attempt=sub.payment_attempt,
            amount_paise=amount,
            status="SUCCEEDED",
            reason_code="test",
        )
        for amount in (half, invoice.total_paise - half)
    ]
    notes = [issue_stay_credit_note(refund) for refund in refunds]
    assert issue_stay_credit_note(refunds[0]).id == notes[0].id
    assert sum(note.total_paise for note in notes) == invoice.total_paise
    assert sum(note.cgst_paise for note in notes) == invoice.cgst_paise
    assert sum(note.sgst_paise for note in notes) == invoice.sgst_paise
    assert sum(note.taxable_paise for note in notes) == invoice.taxable_paise


def test_rolled_back_invoice_does_not_consume_number(world):
    sub = _purchase(world, "first-document")
    first = issue_stay_invoice(sub)
    with pytest.raises(RuntimeError), transaction.atomic():
        next_sub = _purchase(world, "rollback-document")
        issue_stay_invoice(next_sub)
        raise RuntimeError("Rollback the capture")
    next_sub = _purchase(world, "next-document")
    second = issue_stay_invoice(next_sub)
    assert int(second.number.rsplit("-", 1)[1]) == int(first.number.rsplit("-", 1)[1]) + 1


def test_only_buyer_downloads_document(world):
    sub = _purchase(world, "private-document")
    document = StayDocument.objects.get(payment_attempt=sub.payment_attempt, kind="INVOICE")
    url = f"/api/v1/partner/stays/documents/{document.id}/pdf"
    owner = _client(world["host"].user, "partner")
    assert owner.get(url).status_code == 200
    stranger = APIClient()
    assert stranger.get(url).status_code in (401, 403)
    from apps.identity.models import User  # noqa: PLC0415

    other = User.objects.create(phone_number="+919988771234", full_name="Other buyer")
    other_client = _client(other, "customer")
    assert other_client.get(f"/api/v1/me/stays/documents/{document.id}/pdf").status_code == 404
