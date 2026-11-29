"""What a quoted service line is called.

The label is stored on the quote line and copied onto the booking's lines, the payment allocations
and the issued document, so every bill the Customer reads (checkout, booking, receipt, PDF) and
every Operations screen prints this string. It is stated once, here.

One of a thing is just its name: "Cupboard / Hinge Repair", not "Cupboard / Hinge Repair x 1".
Customer screens already show a quantity column or suffix of their own, and "x 1" beside a
quantity of 1 reads as noise. More than one keeps its count in the label, because some screens
(Operations lists, older clients) print the label alone and must not lose how many were booked.
"""


def service_line_label(service_name: str, quantity: int) -> str:
    """The stored label for `quantity` of one service."""
    return service_name if quantity == 1 else f"{service_name} x {quantity}"
