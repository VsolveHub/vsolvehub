"""TDS under Income Tax section 194-O (docs/pricing-gst-revamp/README.md, section 2).

A Partner's gross through us is added up per financial year (April to March). From the earning that
takes it past Rs 5 lakh, 0.1% of that earning's whole gross is held back on it and on every later
earning that year, as its own ledger line; 5% when there is no PAN on file.
"""

import itertools
import uuid
from datetime import datetime

import pytest
from django.db import transaction
from django.utils import timezone
from pytest_django.fixtures import SettingsWrapper

from apps.identity.models import User
from apps.partners.models import PartnerApplication, PartnerDocument, PartnerProfile
from apps.payouts import services
from apps.payouts.ledger_sources import TDS, describe_ledger_sources
from apps.payouts.models import PartnerLedgerEntry, PartnerPayoutAccount
from apps.payouts.services import (
    release_payout_hold,
    reverse_booking_earning_for_refund,
    withhold_tds_194o,
)
from tests.payouts.test_payout_api import _earning as _earning_of_a_booking

pytestmark = [
    pytest.mark.django_db(transaction=True),
    pytest.mark.usefixtures("partner_gates_open"),
]

THRESHOLD_PAISE = 50_000_000  # Rs 5,00,000
_keys = itertools.count(1)


@pytest.fixture(autouse=True)
def tds_switched_on(settings: SettingsWrapper) -> None:
    """TDS is off by default (owner decision, 15 December 2026); these tests are about it on."""

    settings.PAYOUT_TDS_194O_ENABLED = True


def _partner() -> PartnerProfile:
    user = User.objects.create_user(phone_number=f"+919{uuid.uuid4().int % 10**9:09d}")
    return PartnerProfile.objects.create(user=user, display_name="Ravi Kumar")


def _earning(
    partner: PartnerProfile, gross_paise: int, *, on: datetime | None = None
) -> PartnerLedgerEntry:
    entry = PartnerLedgerEntry.objects.create(
        partner=partner,
        kind=PartnerLedgerEntry.Kind.EARNING,
        status=PartnerLedgerEntry.Status.AVAILABLE,
        gross_paise=gross_paise,
        commission_paise=gross_paise // 5,
        net_paise=gross_paise - gross_paise // 5,
        idempotency_key=f"tds-test-earning:{next(_keys)}",
    )
    if on is not None:
        PartnerLedgerEntry.objects.filter(id=entry.id).update(created_at=on)
        entry.refresh_from_db()
    return entry


@pytest.fixture
def pan_on_file(monkeypatch: pytest.MonkeyPatch) -> None:
    """Every Partner in the test has a PAN, so the rate is the ordinary 0.1%."""

    monkeypatch.setattr(services, "partner_has_pan", lambda _partner: True)


@pytest.mark.usefixtures("pan_on_file")
def test_nothing_is_held_back_while_tds_is_switched_off(settings: SettingsWrapper) -> None:
    settings.PAYOUT_TDS_194O_ENABLED = False
    partner = _partner()
    _earning(partner, THRESHOLD_PAISE)

    earning = _earning(partner, 10_000)  # past Rs 5 lakh: held back if TDS were on

    assert withhold_tds_194o(earning=earning) is None
    assert not PartnerLedgerEntry.objects.filter(reason=services.TDS_194O_REASON).exists()


def test_tds_is_switched_off_unless_the_owner_turns_it_on() -> None:
    from config.settings import base  # noqa: PLC0415 - the shipped default, not the test override

    assert base.PAYOUT_TDS_194O_ENABLED is False


def test_nothing_is_held_back_until_the_year_passes_five_lakh() -> None:
    partner = _partner()
    _earning(partner, THRESHOLD_PAISE - 10_000)

    earning = _earning(partner, 10_000)  # takes the year to exactly Rs 5 lakh: not past it

    assert withhold_tds_194o(earning=earning) is None


@pytest.mark.usefixtures("pan_on_file")
def test_the_earning_that_passes_five_lakh_is_held_back_on_its_whole_gross() -> None:
    partner = _partner()
    _earning(partner, THRESHOLD_PAISE - 10_000)

    earning = _earning(partner, 100_000)  # Rs 1,000 takes the year to Rs 5,00,990
    tds = withhold_tds_194o(earning=earning)

    assert tds is not None
    # 0.1% of Rs 1,000 is Rs 1.00: of the whole earning, not of the Rs 990 above the line.
    assert (tds.gross_paise, tds.net_paise, tds.commission_paise) == (-100, -100, 0)
    assert tds.kind == PartnerLedgerEntry.Kind.REVERSAL
    assert tds.status == PartnerLedgerEntry.Status.AVAILABLE
    assert tds.corrects_id == earning.id
    assert tds.calculation_snapshot["rate_basis_points"] == 10
    assert tds.calculation_snapshot["financial_year_gross_paise"] == THRESHOLD_PAISE + 90_000


@pytest.mark.usefixtures("pan_on_file")
def test_every_later_earning_that_year_is_held_back_too() -> None:
    partner = _partner()
    _earning(partner, THRESHOLD_PAISE)

    first = withhold_tds_194o(earning=_earning(partner, 49_900))
    second = withhold_tds_194o(earning=_earning(partner, 129_980))

    assert first is not None
    assert second is not None
    assert (first.net_paise, second.net_paise) == (-50, -130)  # 0.1% half-up of 499.00, 1,299.80


def test_with_no_pan_on_file_the_rate_is_five_percent(monkeypatch: pytest.MonkeyPatch) -> None:
    partner = _partner()
    _earning(partner, THRESHOLD_PAISE)
    assert services.partner_has_pan(partner) is False

    without = withhold_tds_194o(earning=_earning(partner, 100_000))
    monkeypatch.setattr(services, "partner_has_pan", lambda _partner: True)
    with_pan = withhold_tds_194o(earning=_earning(partner, 100_000))

    assert without is not None
    assert with_pan is not None
    assert (without.net_paise, with_pan.net_paise) == (-5_000, -100)
    assert without.calculation_snapshot["pan_on_file"] is False
    assert with_pan.calculation_snapshot["pan_on_file"] is True


def test_a_new_financial_year_starts_the_count_again() -> None:
    partner = _partner()
    last_march = timezone.make_aware(datetime(2026, 3, 31, 12, 0))
    _earning(partner, THRESHOLD_PAISE * 2, on=last_march)  # the 2025-26 year

    earning = _earning(partner, 100_000, on=timezone.make_aware(datetime(2026, 4, 2, 12, 0)))

    assert withhold_tds_194o(earning=earning) is None


def test_asking_twice_writes_one_line() -> None:
    partner = _partner()
    _earning(partner, THRESHOLD_PAISE)
    earning = _earning(partner, 100_000)

    first = withhold_tds_194o(earning=earning)
    second = withhold_tds_194o(earning=earning)

    assert first is not None
    assert second is not None
    assert first.id == second.id
    assert PartnerLedgerEntry.objects.filter(corrects=earning).count() == 1


@pytest.mark.usefixtures("pan_on_file")
def test_the_statement_names_the_line_tds() -> None:
    partner = _partner()
    _earning(partner, THRESHOLD_PAISE)
    tds = withhold_tds_194o(earning=_earning(partner, 100_000))
    assert tds is not None

    assert describe_ledger_sources([tds])[tds.id].type == TDS


def test_a_cancellation_fee_share_neither_counts_towards_the_year_nor_carries_tds() -> None:
    partner = _partner()
    share = _earning(partner, THRESHOLD_PAISE * 2)  # a huge fee "gross", for the test
    PartnerLedgerEntry.objects.filter(id=share.id).update(
        calculation_snapshot={"source": "cancellation_fee_share"}
    )
    earning = _earning(partner, 100_000)

    assert withhold_tds_194o(earning=earning) is None


@pytest.mark.usefixtures("pan_on_file")
def test_the_tds_of_a_held_earning_is_held_with_it_and_freed_with_it() -> None:
    _booked, earning = _earning_of_a_booking("tds-held")
    _earning(earning.partner, THRESHOLD_PAISE)
    tds = withhold_tds_194o(earning=earning)
    assert tds is not None
    assert tds.status == PartnerLedgerEntry.Status.AVAILABLE

    with transaction.atomic():
        services._freeze_unpaid_earning(booking_id=earning.booking_id, rental_booking_id=None)
    tds.refresh_from_db()
    assert tds.status == PartnerLedgerEntry.Status.PENDING

    release_payout_hold(booking_id=earning.booking_id)
    tds.refresh_from_db()
    assert tds.status == PartnerLedgerEntry.Status.AVAILABLE


@pytest.mark.usefixtures("pan_on_file")
def test_an_earning_written_held_gets_its_tds_held() -> None:
    partner = _partner()
    _earning(partner, THRESHOLD_PAISE)
    earning = _earning(partner, 100_000)
    PartnerLedgerEntry.objects.filter(id=earning.id).update(
        status=PartnerLedgerEntry.Status.PENDING
    )
    earning.refresh_from_db()

    tds = withhold_tds_194o(earning=earning)

    assert tds is not None
    assert tds.status == PartnerLedgerEntry.Status.PENDING


def _account(partner: PartnerProfile, *, status: str, pan: str = "ABCPE1234F") -> None:
    PartnerPayoutAccount.objects.create(
        partner=partner,
        status=status,
        account_last4="9012",
        holder_name="Ravi Kumar",
        pan=pan,
        effective_from=timezone.now(),
    )


def test_a_partner_has_a_pan_once_operations_verifies_it_with_the_account() -> None:
    partner = _partner()
    assert services.partner_has_pan(partner) is False

    _account(partner, status=PartnerPayoutAccount.Status.PENDING)
    assert services.partner_has_pan(partner) is False  # typed, not yet verified

    PartnerPayoutAccount.objects.filter(partner=partner).update(
        status=PartnerPayoutAccount.Status.VERIFIED
    )
    assert services.partner_has_pan(partner) is True


def test_a_verified_account_with_no_pan_does_not_count() -> None:
    partner = _partner()
    _account(partner, status=PartnerPayoutAccount.Status.VERIFIED, pan="")

    assert services.partner_has_pan(partner) is False


def test_a_replaced_or_rejected_account_does_not_count() -> None:
    partner = _partner()
    _account(partner, status=PartnerPayoutAccount.Status.REPLACED)
    _account(partner, status=PartnerPayoutAccount.Status.REJECTED)

    assert services.partner_has_pan(partner) is False


def test_an_approved_tax_document_is_not_a_pan() -> None:
    # The GSTIN certificate is an optional upload; it must not lower anyone's TDS rate.
    partner = _partner()
    application = PartnerApplication.objects.create(partner=partner)
    PartnerDocument.objects.create(
        application=application,
        kind=PartnerDocument.Kind.TAX,
        status=PartnerDocument.Status.APPROVED,
        version=1,
        object_key="tests/gstin-certificate.pdf",
        content_type="application/pdf",
        size_bytes=1_000,
        sha256="0" * 64,
    )

    assert services.partner_has_pan(partner) is False


@pytest.mark.usefixtures("pan_on_file")
def test_a_refund_that_reverses_an_earning_gives_back_its_tds() -> None:
    _booked, earning = _earning_of_a_booking("tds-refund")
    # A year that this earning takes past Rs 5 lakh, so it carries TDS.
    _earning(earning.partner, THRESHOLD_PAISE - earning.gross_paise + 1)
    tds = withhold_tds_194o(earning=earning)
    assert tds is not None
    refund_id = uuid.uuid4()

    reversal = reverse_booking_earning_for_refund(
        booking_id=earning.booking_id, refund_id=refund_id, actor=None
    )

    assert reversal is not None
    assert reversal.net_paise == -earning.net_paise
    [tds_back] = PartnerLedgerEntry.objects.filter(corrects=tds)
    assert tds_back.net_paise == -tds.net_paise  # the whole TDS line, the same share as the earning
    # The earning, its TDS, and both reversals add up to nothing: the Partner owes no TDS.
    chain = PartnerLedgerEntry.objects.filter(id__in=[earning.id, tds.id, reversal.id, tds_back.id])
    assert sum(entry.net_paise for entry in chain) == 0


@pytest.mark.usefixtures("pan_on_file")
def test_a_repeated_refund_gives_the_tds_back_once() -> None:
    _booked, earning = _earning_of_a_booking("tds-refund-twice")
    _earning(earning.partner, THRESHOLD_PAISE - earning.gross_paise + 1)
    tds = withhold_tds_194o(earning=earning)
    assert tds is not None
    refund_id = uuid.uuid4()

    for _ in range(2):
        reverse_booking_earning_for_refund(
            booking_id=earning.booking_id, refund_id=refund_id, actor=None
        )

    assert PartnerLedgerEntry.objects.filter(corrects=tds).count() == 1


def test_an_earning_with_no_tds_gets_no_tds_line_back() -> None:
    _booked, earning = _earning_of_a_booking("tds-refund-none")

    reverse_booking_earning_for_refund(
        booking_id=earning.booking_id, refund_id=uuid.uuid4(), actor=None
    )

    assert (
        PartnerLedgerEntry.objects.filter(
            idempotency_key__startswith="refund-reversal-tds:"
        ).count()
        == 0
    )


@pytest.mark.usefixtures("pan_on_file")
def test_a_refunded_earning_is_left_out_of_the_five_lakh_total() -> None:
    _booked, earning = _earning_of_a_booking("tds-refund-year")
    partner = earning.partner
    _earning(partner, THRESHOLD_PAISE - earning.gross_paise + 1)
    assert (
        withhold_tds_194o(earning=earning) is not None
    )  # this earning took the year past the line
    reverse_booking_earning_for_refund(
        booking_id=earning.booking_id, refund_id=uuid.uuid4(), actor=None
    )

    # Without the refunded earning the year is under the line again, so a small new one is free.
    assert withhold_tds_194o(earning=_earning(partner, 100)) is None


@pytest.mark.usefixtures("pan_on_file")
def test_two_refunds_on_one_booking_give_the_tds_back_once() -> None:
    _booked, earning = _earning_of_a_booking("tds-two-refunds")
    _earning(earning.partner, THRESHOLD_PAISE - earning.gross_paise + 1)
    tds = withhold_tds_194o(earning=earning)
    assert tds is not None

    for _ in range(2):  # a partial refund, then a dispute refund: different refund ids
        reverse_booking_earning_for_refund(
            booking_id=earning.booking_id, refund_id=uuid.uuid4(), actor=None
        )

    assert PartnerLedgerEntry.objects.filter(corrects=tds).count() == 1


def test_the_audit_flag_follows_the_pan_not_the_rates(settings: SettingsWrapper) -> None:
    # Operations trials one flat rate: both settings equal. A Partner with no PAN must still be
    # recorded as having none.
    settings.PAYOUT_TDS_194O_NO_PAN_RATE_BASIS_POINTS = settings.PAYOUT_TDS_194O_RATE_BASIS_POINTS
    partner = _partner()
    _earning(partner, THRESHOLD_PAISE)

    tds = withhold_tds_194o(earning=_earning(partner, 100_000))

    assert tds is not None
    assert tds.calculation_snapshot["pan_on_file"] is False
