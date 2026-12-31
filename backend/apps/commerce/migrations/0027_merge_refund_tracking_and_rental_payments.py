"""Joins the refund tracking and the self-drive and shared trip payment branches."""

from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [
        ("commerce", "0025_payment_relations"),
        (
            "commerce",
            "0026_remove_paymentattempt_commerce_payment_attempt_checkout_matches_purpose_and_more",
        ),
    ]

    operations = []
