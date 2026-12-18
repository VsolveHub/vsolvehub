"""Acceptance coverage for Stays purchase documents beyond subscriptions."""

from datetime import date, timedelta
from unittest.mock import patch

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.commerce.models import PaymentAttempt
from apps.commerce.services.base import allocate_document_number
from apps.identity.models import User
from apps.partners.models import PartnerBusinessProfile
from apps.stay.documents import issue_stay_invoice, stay_document_pdf
from apps.stay.models import (
    StayContactPass,
    StayContactPlan,
    StayDocument,
    StayMonetizationSettings,
    StaySubscription,
    StaySubscriptionPlan,
)
from apps.stay.monetisation import (
    complete_contact_plan_payment,
    complete_featured_slot_payment,
    start_contact_plan_purchase,
    start_featured_slot_purchase,
)
from apps.stay.services import complete_stay_subscription_payment, start_stay_subscription_purchase
from tests.stay.test_stay_pricing import _client, _live

pytestmark = pytest.mark.django_db


def _package(world, key="package-1"):
    StayMonetizationSettings.objects.filter(pk=1).update(free_contacts=0)
    customer = User.objects.create(phone_number="+919955552001", full_name="Package Buyer")
    purchase = start_contact_plan_purchase(
        customer=customer,
        plan=StayContactPlan.objects.get(code="value"),
        prop=_live(world),
        idempotency_key=key,
    )
    complete_contact_plan_payment(payment_attempt_id=purchase.payment_attempt_id)
    PaymentAttempt.objects.filter(pk=purchase.payment_attempt_id).update(captured_at=timezone.now())
    purchase.refresh_from_db()
    return customer, purchase


def _subscription(world, key="gstin-sub"):
    sub = start_stay_subscription_purchase(
        host=world["host"],
        plan=StaySubscriptionPlan.objects.get(code="starter"),
        idempotency_key=key,
        period="MONTHLY",
    )
    complete_stay_subscription_payment(payment_attempt_id=sub.payment_attempt_id)
    return sub


def test_contact_package_capture_issues_one_invoice_even_when_replayed(world):
    customer, purchase = _package(world)
    complete_contact_plan_payment(payment_attempt_id=purchase.payment_attempt_id)

    invoices = StayDocument.objects.filter(payment_attempt=purchase.payment_attempt)
    assert invoices.count() == 1
    invoice = invoices.get()
    assert invoice.kind == "INVOICE"
    assert invoice.buyer_id == customer.id
    assert invoice.partner_id is None
    assert invoice.buyer_gstin == ""
    assert (invoice.taxable_paise, invoice.total_paise) == (19900, 19900 + 3582)
    assert invoice.cgst_paise + invoice.sgst_paise == 3582


def test_featured_slot_capture_issues_one_invoice_even_when_replayed(world):
    _live(world)
    slot = start_featured_slot_purchase(host=world["host"], idempotency_key="f-doc", days=7)
    complete_featured_slot_payment(payment_attempt_id=slot.payment_attempt_id)
    complete_featured_slot_payment(payment_attempt_id=slot.payment_attempt_id)

    invoice = StayDocument.objects.get(payment_attempt=slot.payment_attempt)
    assert invoice.partner_id == world["host"].id
    assert invoice.item_label == "Featured listing"
    # A 7-day slot is the weekly price, ₹39.
    assert (invoice.taxable_paise, invoice.cgst_paise + invoice.sgst_paise) == (3900, 702)
    assert invoice.total_paise == slot.payment_attempt.amount_paise


def test_customer_history_lists_only_own_packages_and_documents(world):
    customer, purchase = _package(world)
    other = User.objects.create(phone_number="+919955552002", full_name="Someone Else")
    mine = _client(customer, "customer")
    theirs = _client(other, "customer")

    rows = mine.get("/api/v1/me/stays/contact-packages").json()
    assert [row["id"] for row in rows] == [str(purchase.id)]
    assert rows[0]["contacts_left"] == purchase.credits_total - purchase.credits_used
    assert rows[0]["is_usable"] is True
    assert len(rows[0]["documents"]) == 1
    assert theirs.get("/api/v1/me/stays/contact-packages").json() == []
    document_id = rows[0]["documents"][0]["id"]
    assert mine.get(f"/api/v1/me/stays/documents/{document_id}/pdf").status_code == 200
    assert theirs.get(f"/api/v1/me/stays/documents/{document_id}/pdf").status_code == 404


def test_expired_package_shows_no_usable_contacts(world):
    customer, purchase = _package(world, "expired-package")
    StayContactPass.objects.filter(pk=purchase.pk).update(
        ends_at=timezone.now() - timedelta(days=1)
    )
    row = _client(customer, "customer").get("/api/v1/me/stays/contact-packages").json()[0]
    assert row["contacts_left"] == 0
    assert row["is_usable"] is False
    assert row["expires_at"] is not None


def test_another_host_cannot_download_a_partner_document(world):
    sub = _subscription(world)
    document = StayDocument.objects.get(payment_attempt=sub.payment_attempt, kind="INVOICE")
    other = User.objects.create(phone_number="+919955552003", full_name="Other Host")
    client = _client(other, "partner")
    assert client.get(f"/api/v1/partner/stays/documents/{document.id}/pdf").status_code in (
        403,
        404,
    )
    assert APIClient().get(f"/api/v1/partner/stays/documents/{document.id}/pdf").status_code in (
        401,
        403,
    )


def test_only_a_verified_gstin_is_printed_on_the_host_invoice(world):
    profile = PartnerBusinessProfile.objects.create(
        partner=world["host"], gst_registered=True, gstin="36AAMCV1641F1ZB"
    )
    unverified = issue_stay_invoice(_subscription(world, "unverified"))
    assert unverified.buyer_gstin == ""

    profile.gstin_verified_at = timezone.now()
    profile.registered_state_code = "36"
    profile.save(update_fields=("gstin_verified_at", "registered_state_code"))
    verified = issue_stay_invoice(_subscription(world, "verified"))
    assert verified.buyer_gstin == "36AAMCV1641F1ZB"

    profile.gstin = "36ZZZZZ9999Z1Z1"
    profile.save(update_fields=("gstin",))
    verified.refresh_from_db()
    assert verified.buyer_gstin == "36AAMCV1641F1ZB"


@pytest.mark.parametrize(
    ("issuer_gstin", "live", "title", "draft"),
    [
        ("36AAMCV1641F1ZB", True, "Tax invoice", False),
        ("", True, "Payment receipt", False),
        ("36AAMCV1641F1ZB", False, "Tax invoice", True),
    ],
)
def test_title_and_draft_follow_issuer_gstin_and_live_collections(  # noqa: PLR0917
    world, settings, issuer_gstin, live, title, draft
):
    settings.DOCUMENT_ISSUER_GSTIN = issuer_gstin
    settings.PAYMENT_LIVE_COLLECTIONS_APPROVED = live
    document = issue_stay_invoice(_subscription(world, f"title-{issuer_gstin}-{live}"))
    assert document.is_test is draft

    with patch("apps.stay.documents.render_pdf", return_value=b"%PDF") as render:
        stay_document_pdf(document)
    spec = render.call_args.args[0]
    assert spec.title == title
    assert spec.is_draft is draft


def test_numbering_restarts_each_financial_year_without_gaps():
    first = allocate_document_number(
        kind="INVOICE", series_prefix="STY", issued_on=date(2027, 3, 31)
    )
    second = allocate_document_number(
        kind="INVOICE", series_prefix="STY", issued_on=date(2027, 3, 31)
    )
    new_year = allocate_document_number(
        kind="INVOICE", series_prefix="STY", issued_on=date(2027, 4, 1)
    )
    assert first == ("STY-2026-27", 1)
    assert second == ("STY-2026-27", 2)
    assert new_year == ("STY-2027-28", 1)


def test_refunded_stays_invoice_reconciles_with_the_money_dashboard(world):
    from apps.commerce.models import Refund  # noqa: PLC0415
    from apps.stay.documents import issue_stay_credit_note  # noqa: PLC0415
    from tests.commerce.test_ops_money import _get  # noqa: PLC0415

    sub = _subscription(world, "reconcile")
    PaymentAttempt.objects.filter(pk=sub.payment_attempt_id).update(captured_at=timezone.now())
    StaySubscription.objects.filter(pk=sub.pk).update(status="ACTIVE")
    invoice = issue_stay_invoice(sub)
    refund = Refund.objects.create(
        payment_attempt=sub.payment_attempt,
        amount_paise=invoice.total_paise // 2,
        status="SUCCEEDED",
        reason_code="test",
    )
    note = issue_stay_credit_note(refund)
    totals = {row["key"]: row["value"] for row in _get("/api/v1/ops/stays/money").json()["totals"]}
    gst_kept = invoice.cgst_paise + invoice.sgst_paise - note.cgst_paise - note.sgst_paise
    assert totals["gst"] == gst_kept


def test_weekly_featured_slot_paid_through_the_gateway_is_billed_once(world):
    from apps.commerce.providers import ProviderPayment  # noqa: PLC0415
    from apps.commerce.services import (  # noqa: PLC0415
        apply_provider_payment,
        create_provider_order,
    )

    _live(world)
    slot = start_featured_slot_purchase(host=world["host"], idempotency_key="f-gw", days=7)
    attempt = create_provider_order(attempt_id=slot.payment_attempt_id)
    # ₹39 a week plus 18% GST.
    assert attempt.amount_paise == 3900 + 702
    paid = ProviderPayment(
        provider_payment_id="pay_slot",
        provider_order_id=attempt.provider_order_id,
        amount_paise=attempt.gateway_amount_paise,
        currency=attempt.currency,
        status="captured",
    )
    apply_provider_payment(provider_code=attempt.provider, payment=paid)
    apply_provider_payment(provider_code=attempt.provider, payment=paid)

    slot.refresh_from_db()
    attempt.refresh_from_db()
    assert attempt.status == PaymentAttempt.Status.CAPTURED
    assert slot.status == "ACTIVE"
    assert slot.ends_at is not None
    assert (slot.ends_at - slot.starts_at).days == 7
    assert StayDocument.objects.filter(payment_attempt=attempt).count() == 1
