import pytest

from apps.pricing.tax import gst_kept_after_refund_paise


@pytest.mark.parametrize(
    ("charged", "refunded", "gst", "expected"),
    [
        (23482, 0, 3582, 3582),
        (23482, 11741, 3582, 1791),
        (23482, 23482, 3582, 0),
        (23482, 30000, 3582, 0),
        (100, 50, 0, 0),
        (0, 0, 0, 0),
        (2, 1, 1, 0),
        (100, -1, 18, 18),
    ],
)
def test_refund_gst(charged, refunded, gst, expected):
    assert gst_kept_after_refund_paise(charged, refunded, gst) == expected
