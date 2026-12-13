"""The go-live data script in docs/runbooks/pricing-gst-golive.md, run exactly as it is written.

The script is the part of the rollout nobody can rehearse in production, so it is run here against
the seeded catalog: it previews without writing, writes with `APPLY=1`, switches the policy at the
chosen minute and not before, and refuses to guess.
"""

import re
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from django.core.management import call_command
from django.utils import timezone

from apps.pricing.models import CancellationPolicy, CancellationPolicyBand, PricingPolicy
from apps.pricing.selectors import current_cancellation_policy, current_pricing_policy
from apps.pricing.snapshots import pricing_policy_snapshot
from apps.pricing.visit_price import price_visit
from apps.requirements.models import M2AccessPrice

pytestmark = pytest.mark.django_db

RUNBOOK = Path(__file__).resolve().parents[3] / "docs" / "runbooks" / "pricing-gst-golive.md"
IST = ZoneInfo("Asia/Kolkata")


def _script() -> str:
    match = re.search(r"```python\n(.*?)\n```", RUNBOOK.read_text(encoding="utf-8"), re.DOTALL)
    assert match is not None, "the runbook has no python block"
    return match.group(1)


def _run(monkeypatch: pytest.MonkeyPatch, *, when: datetime | None, apply: bool = False) -> None:
    if when is None:
        monkeypatch.delenv("EFFECTIVE_AT", raising=False)
    else:
        monkeypatch.setenv("EFFECTIVE_AT", when.astimezone(IST).strftime("%Y-%m-%d %H:%M"))
    monkeypatch.setenv("APPLY", "1") if apply else monkeypatch.delenv("APPLY", raising=False)
    namespace: dict[str, Any] = {"__name__": "__main__"}
    try:
        exec(compile(_script(), "pricing_golive.py", "exec"), namespace)  # noqa: S102
    except SystemExit as stopped:
        if stopped.code not in (0, None):
            raise


def _in_three_days() -> datetime:
    return (timezone.now() + timedelta(days=3)).replace(hour=6, minute=0, second=0, microsecond=0)


@pytest.fixture(autouse=True)
def seeded() -> None:
    call_command("seed_technician_catalog")


def test_the_preview_prints_the_change_and_writes_nothing(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    _run(monkeypatch, when=_in_three_days())

    out = capsys.readouterr().out
    assert "PREVIEW ONLY" in out
    assert "a Rs 499 visit costs Rs 576.13, the partner keeps Rs 399.20" in out
    assert PricingPolicy.objects.filter(code="m1-technician").count() == 1
    assert CancellationPolicy.objects.filter(code="m1-scheduled-today").count() == 1
    assert M2AccessPrice.objects.count() == 0


def test_applying_writes_the_new_policy_to_start_at_the_chosen_minute(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    start = _in_three_days()

    _run(monkeypatch, when=start, apply=True)

    before = current_pricing_policy(code="m1-technician", at=start - timedelta(minutes=1))
    after = current_pricing_policy(code="m1-technician", at=start + timedelta(minutes=1))
    assert before is not None
    assert after is not None
    assert (before.version, before.tax_basis) == (1, PricingPolicy.TaxBasis.INCLUSIVE)
    assert (after.version, after.tax_basis) == (2, PricingPolicy.TaxBasis.EXCLUSIVE)
    assert (
        after.service_gst_basis_points,
        after.gst_rate_basis_points,
        after.commission_basis_points,
        after.commission_floor_paise,
        after.commission_cap_paise,
        after.platform_fee_value,
        after.minimum_service_subtotal_paise,
    ) == (500, 1_800, 2_000, 2_000, 50_000, 2_900, 4_900)
    visit = price_visit(task_subtotal_paise=49_900, policy=pricing_policy_snapshot(after))
    assert (visit.total_paise, visit.partner_share_paise) == (57_613, 39_920)


def test_the_new_cancellation_bands_keep_their_fees_and_add_the_partner_share(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    start = _in_three_days()

    _run(monkeypatch, when=start, apply=True)

    new = current_cancellation_policy(code="m1-scheduled-today", at=start + timedelta(minutes=1))
    old = current_cancellation_policy(code="m1-scheduled-today", at=start - timedelta(minutes=1))
    assert new is not None
    assert old is not None
    assert new.version == 2
    assert {band.code: (band.fee_paise, band.partner_share_paise) for band in new.bands.all()} == {
        "more-than-24-hours": (0, 0),
        "24-to-2-hours": (4_900, 0),
        "less-than-2-hours": (9_900, 5_000),
        "verified-arrival": (14_900, 10_000),
    }
    # A quote made before the switch still reads the old bands, which carry no partner share.
    assert {band.partner_share_paise for band in old.bands.all()} == {0}


def test_the_visit_plans_are_99_199_299_with_each_pro_paid_80_percent(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    start = _in_three_days()

    _run(monkeypatch, when=start, apply=True)

    rows = M2AccessPrice.objects.filter(kind=M2AccessPrice.Kind.A5_VISIT_PLAN).order_by("plan_size")
    assert [(row.plan_size, row.amount_paise, row.vendor_payout_basis_points) for row in rows] == [
        (1, 9_900, 8_000),
        (2, 19_900, 8_000),
        (3, 29_900, 8_000),
    ]
    assert {row.effective_from for row in rows} == {start.astimezone(IST).date()}


def test_running_it_again_after_it_was_applied_changes_nothing(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    start = _in_three_days()
    _run(monkeypatch, when=start, apply=True)
    capsys.readouterr()

    _run(monkeypatch, when=start, apply=True)

    assert "already adds GST on top" in capsys.readouterr().out
    assert PricingPolicy.objects.filter(code="m1-technician").count() == 2
    assert CancellationPolicy.objects.filter(code="m1-scheduled-today").count() == 2
    assert CancellationPolicyBand.objects.filter(policy__version=2).count() == 4
    assert M2AccessPrice.objects.count() == 3


def test_it_refuses_to_guess_a_start_time(monkeypatch: pytest.MonkeyPatch) -> None:
    with pytest.raises(SystemExit, match="EFFECTIVE_AT"):
        _run(monkeypatch, when=None, apply=True)

    assert PricingPolicy.objects.filter(code="m1-technician").count() == 1


def test_it_refuses_a_start_time_that_has_already_passed(monkeypatch: pytest.MonkeyPatch) -> None:
    with pytest.raises(SystemExit, match="not in the future"):
        _run(monkeypatch, when=timezone.now() - timedelta(hours=1), apply=True)

    assert PricingPolicy.objects.filter(code="m1-technician").count() == 1


def test_it_refuses_when_the_cancellation_fees_are_not_the_brief_fees(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    CancellationPolicyBand.objects.filter(code="less-than-2-hours").update(fee_paise=12_900)

    with pytest.raises(SystemExit, match="cancellation fees"):
        _run(monkeypatch, when=_in_three_days(), apply=True)

    assert PricingPolicy.objects.filter(code="m1-technician").count() == 1
