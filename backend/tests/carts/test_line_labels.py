"""What a quoted service line is called, on every bill that prints it.

A paid booking's receipt read "Cupboard / Hinge Repair x 1" in a row whose quantity column already
said 1. One of a thing is its name; more than one keeps the count, because Operations screens print
the label alone.
"""

import pytest

from apps.carts.line_labels import service_line_label


@pytest.mark.parametrize(
    ("quantity", "expected"),
    [
        (1, "Cupboard / Hinge Repair"),
        (2, "Cupboard / Hinge Repair x 2"),
        (10, "Cupboard / Hinge Repair x 10"),
    ],
)
def test_one_of_a_thing_is_its_name_and_more_keeps_the_count(quantity: int, expected: str) -> None:
    assert service_line_label("Cupboard / Hinge Repair", quantity) == expected
