"""The receipt of a completed rental as the customer sees it."""

from typing import Any

from rest_framework import serializers

from apps.rental.vehicles import returns


class ReceiptLineSerializer(serializers.Serializer[Any]):
    title = serializers.CharField()
    amount_paise = serializers.IntegerField()


class RentalReceiptSerializer(serializers.Serializer[Any]):
    reference = serializers.CharField()
    issued_at = serializers.DateTimeField()
    vehicle_title = serializers.CharField()
    registration_number = serializers.CharField()
    partner_name = serializers.CharField()
    starts_at = serializers.DateTimeField()
    ends_at = serializers.DateTimeField()
    lines = ReceiptLineSerializer(many=True, help_text="Everything paid.")
    paid_paise = serializers.IntegerField()
    charges = ReceiptLineSerializer(many=True, help_text="Approved after the return.")
    deposit_returned_paise = serializers.IntegerField()
    final_cost_paise = serializers.IntegerField()
    due_paise = serializers.IntegerField(help_text="Charges above the deposit not yet paid.")
    refund_state = serializers.ChoiceField(choices=returns.REFUND_STATES)
