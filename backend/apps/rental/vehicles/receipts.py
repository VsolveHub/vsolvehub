"""The receipt of a completed rental, worked out from what was actually paid and returned.

The same figures go on the screen and, through the platform's document renderer, into the PDF.
"""

from typing import Any

from django.utils import timezone

from apps.commerce.documents import DocumentLine, DocumentSpec, render_pdf
from apps.commerce.documents.money import format_money
from apps.commerce.documents.sources import issuer_address, issuer_contact, issuer_name
from apps.rental.models import RentalBooking
from apps.rental.services import RentalStateError, _customer_name
from apps.rental.vehicles import returns
from apps.rental.vehicles.after import completed
from apps.rental.vehicles.booking_serializers import CustomerVehicleRentalSerializer
from apps.rental.vehicles.bookings import reference_of
from apps.rental.vehicles.listings import display_number
from apps.rental.vehicles.models import RentalCharge, RentalFine

FOOTNOTE = (
    "This is a receipt for money paid to V Solve Hub for a vehicle rental. "
    "It is <b>not a tax invoice</b>. Quote the number above if you contact us about this rental."
)


def _line(label: str, amount: int) -> dict[str, Any]:
    return {"title": label, "amount_paise": amount}


def receipt_data(booking: RentalBooking) -> dict[str, Any]:
    if not completed(booking):
        raise RentalStateError(
            "The receipt is ready once the rental is complete.", code="receipt_not_ready"
        )
    rental = booking.vehicle_rental
    paid_booking = CustomerVehicleRentalSerializer().get_paid_paise(booking)
    days = f"{rental.days} day{'' if rental.days == 1 else 's'}"
    lines = [_line(f"Rent, {days}", booking.price_paise)]
    if booking.platform_fee_paise:
        lines.append(_line("Platform fee", booking.platform_fee_paise))
    if booking.transport_paise:
        lines.append(_line("Delivery", booking.transport_paise))
    deposit = booking.deposit
    lines.append(_line("Refundable deposit", deposit.amount_paise))
    # A coupon or coins would make less money change hands than the lines come to.
    discount = sum(line["amount_paise"] for line in lines) - paid_booking
    if discount > 0:
        lines.append(_line("Discount", -discount))
    if rental.balance_paid_at is not None and rental.balance_paise:
        lines.append(_line("Charges above the deposit", rental.balance_paise))
    paid_fines = RentalFine.objects.filter(rental_id=booking.pk, status=RentalFine.Status.PAID)
    lines.extend(_line(fine.get_kind_display(), fine.approved_paise or 0) for fine in paid_fines)

    paid = sum(line["amount_paise"] for line in lines)
    returned = deposit.amount_paise - (deposit.consumed_paise or 0)
    charges = [
        _line(charge.get_kind_display(), charge.approved_paise)
        for charge in RentalCharge.objects.filter(rental_id=booking.pk)
        if charge.approved_paise
    ]
    return {
        "reference": reference_of(booking.pk),
        "issued_at": rental.settled_at,
        "vehicle_title": booking.asset.title,
        "registration_number": display_number(booking.asset.vehicle.registration_number),
        "partner_name": booking.asset.partner.display_name,
        "starts_at": rental.starts_at,
        "ends_at": rental.ends_at,
        "lines": lines,
        "paid_paise": paid,
        "charges": charges,
        "deposit_returned_paise": returned,
        "final_cost_paise": paid - returned,
        "due_paise": 0 if rental.balance_paid_at else rental.balance_paise,
        "refund_state": returns.refund_state(booking),
    }


def receipt_pdf(booking: RentalBooking) -> bytes:
    data = receipt_data(booking)

    def rows(lines: list[dict[str, Any]]) -> tuple[DocumentLine, ...]:
        return tuple(
            DocumentLine(label=row["title"], amount=format_money(row["amount_paise"]))
            for row in lines
        )

    when = timezone.localtime(data["starts_at"]).strftime("%d %b %Y, %I:%M %p")
    until = timezone.localtime(data["ends_at"]).strftime("%d %b %Y, %I:%M %p")
    after = [
        _line("Deposit returned", -data["deposit_returned_paise"]),
        _line("Final cost", data["final_cost_paise"]),
    ]
    if data["due_paise"]:
        after.append(_line("Still to pay", data["due_paise"]))
    return render_pdf(
        DocumentSpec(
            title="Rental receipt",
            number=data["reference"],
            issued_on=data["issued_at"],
            issuer_name=issuer_name(),
            buyer_name=_customer_name(booking.customer),
            lines=rows(data["lines"]),
            total_label="Total paid",
            total_amount=format_money(data["paid_paise"]),
            payment_heading="After the return",
            payment_lines=rows(after),
            context_heading="Taken for charges" if data["charges"] else "",
            context_lines=rows(data["charges"]),
            issuer_address=issuer_address(),
            issuer_contact=issuer_contact(),
            footnote=FOOTNOTE,
            meta=(
                ("Vehicle", f"{data['vehicle_title']} · {data['registration_number']}"),
                ("Rented from", data["partner_name"]),
                ("Collected", when),
                ("Due back", until),
            ),
        )
    )
