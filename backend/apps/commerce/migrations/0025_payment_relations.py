"""Say which payment paid for an Order, which payments are duplicates, and what replaced a refund.

An Order made before this migration is linked to the payment its invoice was issued for: the one
that booked it. An Order with no such invoice takes the first captured payment of its checkout
that was not sent straight back. Nothing else about a stored payment changes.
"""

import django.db.models.deletion
from django.db import migrations, models


def link_orders_to_their_payment(apps, _schema_editor):
    order_model = apps.get_model("commerce", "Order")
    attempt_model = apps.get_model("commerce", "PaymentAttempt")
    document_model = apps.get_model("commerce", "TaxDocument")
    refund_model = apps.get_model("commerce", "Refund")
    unlinked = order_model.objects.filter(payment_attempt__isnull=True)
    invoiced = document_model.objects.filter(
        order_id=models.OuterRef("id"), kind="INVOICE", payment_attempt__isnull=False
    ).order_by("created_at", "id")
    unlinked.update(payment_attempt_id=models.Subquery(invoiced.values("payment_attempt_id")[:1]))
    sent_back = refund_model.objects.filter(
        payment_attempt_id=models.OuterRef("id"), idempotency_key__startswith="automatic:"
    )
    first_capture = attempt_model.objects.filter(
        ~models.Exists(sent_back),
        checkout_id=models.OuterRef("checkout_id"),
        purpose="BOOKING_GROUP",
        status__in=("CAPTURED", "PARTIALLY_REFUNDED", "REFUNDED"),
    ).order_by("captured_at", "created_at", "id")
    unlinked.update(payment_attempt_id=models.Subquery(first_capture.values("id")[:1]))


class Migration(migrations.Migration):
    dependencies = [
        ("commerce", "0024_refund_notifies_on_completion"),
    ]

    operations = [
        migrations.AddField(
            model_name="order",
            name="payment_attempt",
            field=models.OneToOneField(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.PROTECT,
                related_name="funded_order",
                to="commerce.paymentattempt",
            ),
        ),
        migrations.AddField(
            model_name="paymentattempt",
            name="duplicate_of",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.PROTECT,
                related_name="duplicates",
                to="commerce.paymentattempt",
            ),
        ),
        migrations.AddField(
            model_name="paymentattempt",
            name="retry_of",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.PROTECT,
                related_name="retries",
                to="commerce.paymentattempt",
            ),
        ),
        migrations.AddField(
            model_name="refund",
            name="replaced_by",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.PROTECT,
                related_name="replaces",
                to="commerce.refund",
            ),
        ),
        migrations.AddConstraint(
            model_name="paymentattempt",
            constraint=models.CheckConstraint(
                condition=models.Q(duplicate_of__isnull=True)
                | ~models.Q(duplicate_of=models.F("id")),
                name="commerce_payment_attempt_not_its_own_duplicate",
            ),
        ),
        migrations.AddConstraint(
            model_name="refund",
            constraint=models.CheckConstraint(
                condition=models.Q(replaced_by__isnull=True)
                | ~models.Q(replaced_by=models.F("id")),
                name="commerce_refund_not_its_own_replacement",
            ),
        ),
        migrations.RunPython(link_orders_to_their_payment, migrations.RunPython.noop),
    ]
