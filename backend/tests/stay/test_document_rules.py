from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest

from apps.stay.documents import stay_document_pdf


@pytest.mark.parametrize(
    ("gstin", "kind"), [("", "INVOICE"), ("36AAMCV1641F1ZB", "INVOICE"), ("", "CREDIT_NOTE")]
)
def test_stay_document_pdf_renders(gstin, kind):
    document = SimpleNamespace(
        kind=kind,
        issuer={"name": "V Solve Hub", "gstin": gstin},
        number="STY-2026-27-1",
        issued_at=None,
        buyer_name="Host",
        buyer_gstin="",
        item_label="Starter monthly",
        taxable_paise=19900,
        cgst_paise=1791,
        sgst_paise=1791,
        total_paise=23482,
        is_test=True,
        starts_at=None,
        ends_at=None,
        payment_attempt=SimpleNamespace(provider_payment_id="pay_example"),
    )
    assert stay_document_pdf(document).startswith(b"%PDF")


def test_gst_lines_show_the_rate_like_the_sample_invoice():
    from unittest.mock import patch  # noqa: PLC0415

    document = SimpleNamespace(
        kind="INVOICE",
        issuer={"name": "V Solve Hub", "gstin": "36AAMCV1641F1ZB"},
        number="STY-2026-27-1",
        issued_at=None,
        buyer_name="Host",
        buyer_gstin="",
        item_label="Starter",
        taxable_paise=19900,
        cgst_paise=1791,
        sgst_paise=1791,
        total_paise=23482,
        is_test=False,
        starts_at=None,
        ends_at=None,
        payment_attempt=SimpleNamespace(provider_payment_id="pay_x"),
    )
    with patch("apps.stay.documents.render_pdf", return_value=b"%PDF") as render:
        stay_document_pdf(document)
    labels = [line.label for line in render.call_args.args[0].lines]
    assert labels[1:] == ["CGST 9%", "SGST 9%"]


def test_the_period_shows_the_dates_in_india():
    from unittest.mock import patch  # noqa: PLC0415

    starts_at = datetime(2026, 12, 31, 18, 35, tzinfo=UTC)  # 00:05 on 1 January in India
    document = SimpleNamespace(
        kind="INVOICE",
        issuer={"name": "V Solve Hub", "gstin": ""},
        number="STY-2026-27-1",
        issued_at=starts_at,
        buyer_name="Host",
        buyer_gstin="",
        item_label="Starter",
        taxable_paise=19900,
        cgst_paise=1791,
        sgst_paise=1791,
        total_paise=23482,
        is_test=False,
        starts_at=starts_at,
        ends_at=starts_at + timedelta(days=30),
        payment_attempt=SimpleNamespace(provider_payment_id="pay_x"),
    )
    with patch("apps.stay.documents.render_pdf", return_value=b"%PDF") as render:
        stay_document_pdf(document)
    assert ("Period", "01 Jan 2027 - 31 Jan 2027") in render.call_args.args[0].meta
