from celery import shared_task

from apps.rental.transport import expire_transport_requests


@shared_task
def expire_rental_transport_requests() -> int:
    """Delivery requests the owner never priced, or prices the customer never answered."""
    return expire_transport_requests()


@shared_task
def send_rental_overdue_reminders() -> int:
    """Items still out after their last day: remind the owner and customer, then Operations."""
    # Imported here: tasks.py is loaded by Celery autodiscovery before services is needed.
    from apps.rental.services import send_overdue_return_reminders  # noqa: PLC0415

    return send_overdue_return_reminders()


@shared_task
def look_after_vehicle_papers() -> int:
    """Warn partners about papers running out, and delete files nobody needs any more."""
    from apps.rental.vehicles.conditions import delete_unsent_photos  # noqa: PLC0415
    from apps.rental.vehicles.licences import delete_unwanted_photos  # noqa: PLC0415
    from apps.rental.vehicles.notices import send_paper_reminders  # noqa: PLC0415
    from apps.rental.vehicles.papers import delete_abandoned_uploads  # noqa: PLC0415

    return (
        send_paper_reminders()
        + delete_abandoned_uploads()
        + delete_unwanted_photos()
        + delete_unsent_photos()
    )


@shared_task
def remind_vehicle_handovers() -> int:
    """An hour before a vehicle rental starts: tell the customer and the partner, once each."""
    from apps.rental.vehicles.reminders import send_handover_reminders  # noqa: PLC0415

    return send_handover_reminders()


@shared_task
def look_after_vehicle_returns() -> int:
    """Refund deposits whose inspection time passed, send unanswered charges to Operations, and
    close extensions nobody answered or paid for."""
    from apps.rental.vehicles.returns import pass_return_deadlines  # noqa: PLC0415
    from apps.rental.vehicles.road import lapse_extensions  # noqa: PLC0415

    return pass_return_deadlines() + lapse_extensions()
