"""The Stays "Money" tab: host subscription plans, and guest payments kept apart.

Stays earn from hosts' subscription plans. A guest's reservation payment is the host's money
(the stay itself), so it is shown on its own line and never counted as platform revenue.
"""

from typing import Any

from django.db import models
from django.utils import timezone

from apps.commerce.models import PaymentAttempt
from apps.commerce.money_metrics import money_metrics
from apps.commerce.ops_money import (
    Period,
    annotated,
    counts,
    money_views,
    payment_figures,
    plan_rows,
    refunded_paise,
    summary,
    total,
)
from apps.commerce.services.payment_summary import payment_summaries
from apps.pricing.tax import gst_kept_after_refund_paise
from apps.stay.models import (
    Property,
    StayContactPass,
    StayDocument,
    StayFeaturedSlot,
    StaySubscription,
    StaySubscriptionPlan,
)

MODEL = (
    "Owners pay a subscription plan and may buy featured listings; customers buy contact "
    "packages to unlock owners. Rent and deposits are paid to the owner directly."
)


def _captured(rows: models.QuerySet[Any], period: Period) -> dict[str, int]:
    """Paid in the period: what was charged, what was refunded, and the GST in the charge."""
    rows = rows.filter(period.filter("payment_attempt__captured_at")).annotate(
        refunded=refunded_paise("payment_attempt")
    )
    charged = refunded = gst = 0
    for row in rows.select_related("payment_attempt"):
        charged += int(row.payment_attempt.amount_paise)
        refunded += int(annotated(row, "refunded"))
        gst += gst_kept_after_refund_paise(
            int(row.payment_attempt.amount_paise),
            int(annotated(row, "refunded")),
            int(row.gst_paise),
        )
    return {"charged": charged, "refunded": refunded, "gst": gst, "count": rows.count()}


ACTIVE = (StaySubscription.Status.ACTIVE, StaySubscription.Status.GRACE)


def _paid_subscriptions(period: Period) -> models.QuerySet[StaySubscription]:
    return StaySubscription.objects.filter(period.filter("payment_attempt__captured_at"))


def stay_money_summary(period: Period) -> dict[str, Any]:
    plans = plan_rows(
        StaySubscriptionPlan.objects.order_by("price_paise", "id"),
        StaySubscription.objects.all(),
        period,
        partner_field="host",
        active_statuses=ACTIVE,
        gst_field="gst_paise",
    )
    purchases = sum(row["purchases"] for row in plans)
    subs = _captured(StaySubscription.objects.all(), period)
    unlocks = _captured(StayContactPass.objects.filter(plan__isnull=False), period)
    featured = _captured(
        StayFeaturedSlot.objects.filter(source=StayFeaturedSlot.Source.PAID), period
    )
    gst = subs["gst"] + unlocks["gst"] + featured["gst"]
    refunds = subs["refunded"] + unlocks["refunded"] + featured["refunded"]
    now = timezone.now()
    active_hosts = (
        StaySubscription.objects.filter(status__in=ACTIVE)
        .filter(models.Q(ends_at__isnull=True) | models.Q(ends_at__gt=now))
        .values("host")
        .distinct()
        .count()
    )
    guest = money_metrics(
        PaymentAttempt.objects.filter(
            period.filter("captured_at"), purpose=PaymentAttempt.Purpose.A9_STAY_RESERVATION
        )
    )

    props = Property.objects.all()
    status = Property.ModerationStatus
    listing_counts = counts(
        [
            ("total", "All properties", props.count()),
            (
                "live",
                "Live",
                props.filter(
                    moderation_status=status.APPROVED, listing_status=Property.ListingStatus.LIVE
                ).count(),
            ),
            ("pending", "Pending approval", props.filter(moderation_status=status.PENDING).count()),
            (
                "paused",
                "Paused by host",
                props.filter(
                    moderation_status=status.APPROVED, listing_status=Property.ListingStatus.PAUSED
                ).count(),
            ),
            ("removed", "Turned off", props.filter(moderation_status=status.REMOVED).count()),
        ]
    )
    return summary(
        period,
        model=MODEL,
        totals=[
            total(
                "revenue",
                "Owner subscription revenue",
                "money",
                subs["charged"] - subs["refunded"] - subs["gst"],
                "Before GST, net of refunds.",
            ),
            total(
                "unlock_revenue",
                "Contact-unlock revenue",
                "money",
                unlocks["charged"] - unlocks["refunded"] - unlocks["gst"],
                f"{unlocks['count']} packages bought. Before GST, net of refunds.",
            ),
            total(
                "featured_revenue",
                "Featured listing revenue",
                "money",
                featured["charged"] - featured["refunded"] - featured["gst"],
                "Before GST, net of refunds.",
            ),
            total("gst", "GST collected", "money", gst, "Payable; shown on every purchase."),
            total("refunds", "Refunds", "money", refunds, "Across plans, packages and featured."),
            total("purchases", "Plans bought", "count", purchases),
            total("active", "Hosts on a plan now", "count", active_hosts),
            total(
                "guest_payments",
                "Guest reservation payments",
                "money",
                guest.customer_paid,
                f"{guest.payments} payments, before refunds. The host's money, not platform "
                "revenue.",
            ),
        ],
        plans=plans,
        listing_counts=listing_counts,
    )


def stay_money_payments(period: Period, *, limit: int, offset: int) -> list[dict[str, Any]]:
    """Who paid for a host plan in the period, newest first."""
    rows = list(
        _paid_subscriptions(period)
        .select_related("host__user", "plan", "payment_attempt")
        .order_by("-payment_attempt__captured_at", "-id")[offset : offset + limit]
    )
    money = payment_summaries({sub.id: [sub.payment_attempt_id] for sub in rows})
    return [
        {
            "id": sub.id,
            "paid_at": sub.payment_attempt.captured_at,
            "payer_name": sub.host.display_name,
            "payer_phone": sub.host.user.phone_number,
            "item": sub.plan.name,
            **payment_figures(money[sub.id]),
            "platform_paise": (
                money[sub.id].customer_paid_paise - money[sub.id].cash_refunded_paise
            ),
            "status": sub.status,
        }
        for sub in rows
        if sub.payment_attempt is not None
    ]


HOST_PAYMENTS_LIMIT = 100


def _purchase_documents(purchase: Any) -> dict[str, Any]:
    documents = list(StayDocument.objects.filter(payment_attempt_id=purchase.payment_attempt_id))
    invoice = next((doc for doc in documents if doc.kind == "INVOICE"), None)
    return {
        "invoice_number": invoice.number if invoice else None,
        "document_id": invoice.id if invoice else None,
        "base_paise": purchase.base_paise,
        "gst_paise": purchase.gst_paise,
        "credit_notes": [
            {"id": str(doc.id), "number": doc.number, "total_paise": doc.total_paise}
            for doc in documents
            if doc.kind == "CREDIT_NOTE"
        ],
    }


def host_payments(host: Any) -> list[dict[str, Any]]:
    """What this host has paid the platform: plans and featured slots, newest first.

    Only captured payments; a refund shows against the payment it came from. For the host's own
    receipts list (``GET /partner/stays/payments``)."""
    subs = (
        StaySubscription.objects.filter(host=host, payment_attempt__captured_at__isnull=False)
        .select_related("plan", "payment_attempt")
        .annotate(refunded=refunded_paise("payment_attempt"))
    )
    slots = (
        StayFeaturedSlot.objects.filter(
            host=host,
            source=StayFeaturedSlot.Source.PAID,
            payment_attempt__captured_at__isnull=False,
        )
        .select_related("payment_attempt", "property")
        .annotate(refunded=refunded_paise("payment_attempt"))
    )
    rows: list[dict[str, Any]] = []
    for sub in subs:
        attempt = sub.payment_attempt
        if attempt is None:
            continue
        rows.append(
            {
                **_purchase_documents(sub),
                "id": sub.id,
                "kind": "PLAN",
                "item": sub.plan.name,
                "detail": "",
                "amount_paise": attempt.amount_paise,
                "refunded_paise": annotated(sub, "refunded"),
                "paid_at": attempt.captured_at,
                "starts_at": sub.starts_at,
                "ends_at": sub.ends_at,
                "status": sub.status,
                "reference": attempt.provider_payment_id or str(attempt.id),
            }
        )
    for slot in slots:
        attempt = slot.payment_attempt
        if attempt is None:
            continue
        rows.append(
            {
                **_purchase_documents(slot),
                "id": slot.id,
                "kind": "FEATURED_SLOT",
                "item": "Featured slot",
                "detail": slot.property.title if slot.property else "",
                "amount_paise": attempt.amount_paise,
                "refunded_paise": annotated(slot, "refunded"),
                "paid_at": attempt.captured_at,
                "starts_at": slot.starts_at,
                "ends_at": slot.ends_at,
                "status": slot.status,
                "reference": attempt.provider_payment_id or str(attempt.id),
            }
        )
    rows.sort(key=lambda row: (row["paid_at"], str(row["id"])), reverse=True)
    return rows[:HOST_PAYMENTS_LIMIT]


#: `GET /ops/stays/money` and `GET /ops/stays/money/payments`.
MoneySummaryView, MoneyPaymentsView = money_views(
    name="Stay",
    build_summary=stay_money_summary,
    build_payments=stay_money_payments,
)
