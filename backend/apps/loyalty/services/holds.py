"""Waiting-period handling shared by booking coins and referral rewards."""

from uuid import UUID

from django.db import transaction

from apps.loyalty.services.coins import cancel_pending_grants_for_source, release_due_coin_grants
from apps.loyalty.services.referral import release_due_referral_rewards, requalify_after_refund


def release_due_rewards() -> dict[str, int]:
    """Nightly/periodic sweep: pay everything whose waiting period is over."""
    return {
        "coin_grants_released": release_due_coin_grants(),
        "referrals_paid": release_due_referral_rewards(),
    }


@transaction.atomic
def cancel_pending_rewards_for_source(*, source_type: str, source_id: UUID) -> None:
    """A refund inside the waiting period cancels the coins that booking earned and un-qualifies
    the referral it triggered. Already-released rewards are untouched (Operations can reverse).
    """
    reason = "Booking refunded during the waiting period"
    cancel_pending_grants_for_source(source_type=source_type, source_id=source_id, reason=reason)
    requalify_after_refund(source_type=source_type, source_id=source_id)
    # `CustomerCompletion` is deliberately left alone: it is the outbox idempotency record, and
    # deleting it would let a replayed completion event grant the coins again.


def cancel_pending_rewards_for_payment(*, payment_attempt_id: UUID, reason_code: str) -> None:
    """Refund hook for a charge outside a cart: a rental, a stay or a project stage.

    Maps the refunded payment to the completion that earned the reward, the same source the
    completion event used. A returned security deposit is the normal end of a rental or stay,
    not a refund of it, so it never cancels anything.
    """
    from apps.commerce.models import PaymentAttempt  # noqa: PLC0415 - commerce imports loyalty
    from apps.rental.models import RentalBooking  # noqa: PLC0415
    from apps.requirements.models import EngagementStage  # noqa: PLC0415
    from apps.stay.models import StayReservation  # noqa: PLC0415

    if "deposit" in reason_code:
        return
    attempts = PaymentAttempt.objects.filter(id=payment_attempt_id)
    purpose = attempts.values_list("purpose", flat=True).first()
    source_ids: list[UUID] = []
    source_type = ""
    if purpose == PaymentAttempt.Purpose.A7_RENTAL_BOOKING:
        source_type = "RENTAL_COMPLETED"
        source_ids = list(
            RentalBooking.objects.filter(
                deposit__payment_attempt_id=payment_attempt_id
            ).values_list("id", flat=True)
        )
    elif purpose == PaymentAttempt.Purpose.A9_STAY_RESERVATION:
        source_type = "STAY_CHECKED_OUT"
        source_ids = list(
            StayReservation.objects.filter(payment_attempt_id=payment_attempt_id).values_list(
                "id", flat=True
            )
        )
    elif purpose == PaymentAttempt.Purpose.M2_STAGE_FUNDING:
        source_type = "ENGAGEMENT"
        source_ids = list(
            EngagementStage.objects.filter(payment_attempt_id=payment_attempt_id)
            .values_list("engagement_id", flat=True)
            .distinct()
        )
    for source_id in source_ids:
        cancel_pending_rewards_for_source(source_type=source_type, source_id=source_id)


def cancel_pending_rewards_for_order(*, order_id: UUID) -> None:
    """Commerce refund hook: run the cancel for every booking on the refunded order."""
    from apps.commerce.models import Booking  # noqa: PLC0415 - commerce imports loyalty

    for booking_id in Booking.objects.filter(order_id=order_id).values_list("id", flat=True):
        cancel_pending_rewards_for_source(source_type="BOOKING", source_id=booking_id)
