# Pricing and GST go-live: the data script

**What this is.** The one data change that switches fixed-price bookings to the new rule: GST on
top of the price, the partner keeps 80% of the job price, and late cancellations pay the partner a
share. It is the "run the data script" step of section 6 of
[the build brief](../pricing-gst-revamp/README.md). Nothing in the code switches by itself: until
this runs, the old policy is still in force and every price is exactly as it is today.

**It previews first and writes only with `APPLY=1`.** Run it once without `APPLY` and read what it
prints. Run it again with `APPLY=1` to write.

## Before you run it

1. The backend with this branch's migrations is deployed (brief section 6, step 1). The script
   needs the new `PricingPolicy` fields and the `partner_share_paise` column.
2. Pick the moment the new rule starts, as an Indian time (IST). It must be **in the future**:
   bookings already made keep the price and the cancellation fees they were quoted, and bookings
   made before this moment are quoted under the old rule. `EFFECTIVE_AT` has no default, on
   purpose; the script refuses to guess a start time.

## What it writes

| Table | Row | Change |
|---|---|---|
| `PricingPolicy` | `m1-technician`, next version | GST on top: 5% on the job price and 18% on VSolveHub's part (commission plus platform fee). Commission 20%, minimum ₹20, maximum ₹500. Platform fee ₹29 fixed. Minimum job ₹49. Starts at `EFFECTIVE_AT`. |
| `PricingPolicy` | the version it replaces | `effective_to` set to `EFFECTIVE_AT`, so there is no gap and no overlap. |
| `CancellationPolicy` | `m1-scheduled-today`, next version | The same four bands and fees as today, with the partner's share: `less-than-2-hours` ₹50 and `verified-arrival` ₹100. The other two bands pay the partner nothing. |
| `M2AccessPrice` | visit plans of 1, 2 and 3 professionals | ₹79, ₹129 and ₹199, each pro paid 80% (`vendor_payout_basis_points = 8000`), starting on the date of `EFFECTIVE_AT`. |

It also checks its own work before it writes anything. It prices the brief's ₹499 visit with the
new policy and refuses to continue unless the customer pays ₹576.13. It never touches a quote,
a booking or any money already recorded.

## Run it

PowerShell, from `backend\`. Save the script below as `pricing_golive.py` anywhere (it is not part
of the app), then:

```powershell
# 1. Preview. Writes nothing.
$env:EFFECTIVE_AT = "2026-12-21 06:00"        # IST, in the future
Get-Content .\pricing_golive.py | .\.venv\Scripts\python.exe manage.py shell

# 2. When the preview is what you expect, write it.
$env:APPLY = "1"
Get-Content .\pricing_golive.py | .\.venv\Scripts\python.exe manage.py shell
```

On the server, use the same command through `docker compose exec api python manage.py shell`.
Running it again after it has been applied is harmless: it sees the new policy and says so.

```python
import os
from datetime import datetime
from zoneinfo import ZoneInfo

from django.db import transaction
from django.utils import timezone

from apps.pricing.models import (
    CancellationPolicy,
    CancellationPolicyBand,
    PricingPolicy,
)
from apps.pricing.visit_price import price_visit
from apps.requirements.models import M2AccessPrice

PRICING_CODE = "m1-technician"
CANCELLATION_CODE = "m1-scheduled-today"
APPLY = os.environ.get("APPLY") == "1"

# The partner's share of each kept cancellation fee, in paise. Every other band pays nothing.
PARTNER_SHARE_PAISE = {"less-than-2-hours": 5_000, "verified-arrival": 10_000}
# The fees the brief says are unchanged. The script refuses to carry over anything else.
EXPECTED_FEE_PAISE = {
    "more-than-24-hours": 0,
    "24-to-2-hours": 4_900,
    "less-than-2-hours": 9_900,
    "verified-arrival": 14_900,
}
# Visit plans: how many professionals -> what the customer pays, in paise.
VISIT_PLAN_PRICE_PAISE = {1: 7_900, 2: 12_900, 3: 19_900}
VISIT_PLAN_PRO_SHARE_BASIS_POINTS = 8_000


def stop(message):
    raise SystemExit(f"STOPPED: {message}")


raw = os.environ.get("EFFECTIVE_AT", "").strip()
if not raw:
    stop('set EFFECTIVE_AT first, an IST time such as "2026-12-21 06:00". It has no default.')
try:
    effective_at = datetime.fromisoformat(raw).replace(tzinfo=ZoneInfo("Asia/Kolkata"))
except ValueError:
    stop(f"EFFECTIVE_AT {raw!r} is not a date and time like 2026-12-21 06:00.")
if effective_at <= timezone.now():
    stop(f"EFFECTIVE_AT {effective_at:%Y-%m-%d %H:%M} IST is not in the future.")

old_policy = PricingPolicy.objects.filter(code=PRICING_CODE).order_by("-version").first()
old_cancellation = (
    CancellationPolicy.objects.filter(code=CANCELLATION_CODE).order_by("-version").first()
)
if old_policy is None or old_cancellation is None:
    stop("the current pricing or cancellation policy does not exist. Is this the right database?")

print(f"EFFECTIVE_AT : {effective_at:%Y-%m-%d %H:%M} IST   APPLY={APPLY}")
if old_policy.tax_basis == PricingPolicy.TaxBasis.EXCLUSIVE:
    print(f"Nothing to do: {PRICING_CODE} v{old_policy.version} already adds GST on top.")
    raise SystemExit(0)

old_bands = list(old_cancellation.bands.order_by("display_order"))
fees = {band.code: band.fee_paise for band in old_bands}
if fees != EXPECTED_FEE_PAISE:
    stop(f"the cancellation fees are {fees}, not the brief's {EXPECTED_FEE_PAISE}.")

new_policy = PricingPolicy(
    code=PRICING_CODE,
    version=old_policy.version + 1,
    minimum_service_subtotal_paise=4_900,
    tax_basis=PricingPolicy.TaxBasis.EXCLUSIVE,
    service_gst_basis_points=500,
    service_gst_base=PricingPolicy.ServiceGstBase.JOB_VALUE,
    gst_rate_basis_points=1_800,
    platform_fee_mode=PricingPolicy.PlatformFeeMode.FIXED,
    platform_fee_value=2_900,
    commission_basis_points=2_000,
    commission_floor_paise=2_000,
    commission_cap_paise=50_000,
    effective_from=effective_at,
    effective_to=None,
    is_active=True,
)

# The brief's own check: a Rs 499 job costs the customer Rs 576.13, and the partner keeps Rs 399.20.
check = price_visit(task_subtotal_paise=49_900, policy=new_policy)
if (check.total_paise, check.partner_share_paise) != (57_613, 39_920):
    stop(f"a Rs 499 visit would cost {check.total_paise} and pay the partner "
         f"{check.partner_share_paise}, not 57613 and 39920.")

print()
print(f"PricingPolicy {PRICING_CODE}: v{old_policy.version} -> v{new_policy.version}")
for field in (
    "tax_basis", "service_gst_basis_points", "gst_rate_basis_points", "commission_basis_points",
    "commission_floor_paise", "commission_cap_paise", "platform_fee_value",
    "minimum_service_subtotal_paise",
):
    print(f"  {field:32} {getattr(old_policy, field)!s:>10} -> {getattr(new_policy, field)!s:>10}")
print(f"  old v{old_policy.version} stops at {effective_at:%Y-%m-%d %H:%M} IST")
print(f"  check: a Rs 499 visit costs Rs {check.total_paise / 100:.2f}, "
      f"the partner keeps Rs {check.partner_share_paise / 100:.2f}")

print()
print(f"CancellationPolicy {CANCELLATION_CODE}: v{old_cancellation.version} -> "
      f"v{old_cancellation.version + 1}")
for band in old_bands:
    share = PARTNER_SHARE_PAISE.get(band.code, 0)
    print(f"  {band.code:22} fee Rs {band.fee_paise / 100:>6.2f}   partner share Rs "
          f"{band.partner_share_paise / 100:>6.2f} -> Rs {share / 100:>6.2f}")

print()
visit_day = effective_at.date()
print(f"M2AccessPrice A5_VISIT_PLAN from {visit_day}:")
for size, price in VISIT_PLAN_PRICE_PAISE.items():
    current = (
        M2AccessPrice.objects.filter(
            kind=M2AccessPrice.Kind.A5_VISIT_PLAN, plan_size=size, effective_from__lte=visit_day
        )
        .order_by("-effective_from")
        .first()
    )
    before = f"Rs {current.amount_paise / 100:.2f}" if current else "none"
    print(f"  {size} professional(s): {before} -> Rs {price / 100:.2f}, "
          f"each pro {VISIT_PLAN_PRO_SHARE_BASIS_POINTS / 100:.0f}% of their share")

if not APPLY:
    print("\nPREVIEW ONLY. Nothing was written. Set $env:APPLY = '1' and run it again to write.")
    raise SystemExit(0)

with transaction.atomic():
    if old_policy.effective_to is None or old_policy.effective_to > effective_at:
        old_policy.effective_to = effective_at
        old_policy.save(update_fields=["effective_to"])
    new_policy.save()

    if old_cancellation.effective_to is None or old_cancellation.effective_to > effective_at:
        old_cancellation.effective_to = effective_at
        old_cancellation.save(update_fields=["effective_to"])
    new_cancellation = CancellationPolicy.objects.create(
        code=CANCELLATION_CODE,
        version=old_cancellation.version + 1,
        effective_from=effective_at,
        effective_to=None,
        is_active=True,
    )
    for band in old_bands:
        CancellationPolicyBand.objects.create(
            policy=new_cancellation,
            code=band.code,
            condition_text=band.condition_text,
            fee_paise=band.fee_paise,
            partner_share_paise=PARTNER_SHARE_PAISE.get(band.code, 0),
            display_order=band.display_order,
        )

    for size, price in VISIT_PLAN_PRICE_PAISE.items():
        M2AccessPrice.objects.update_or_create(
            kind=M2AccessPrice.Kind.A5_VISIT_PLAN,
            plan_size=size,
            effective_from=visit_day,
            defaults={
                "amount_paise": price,
                "vendor_payout_basis_points": VISIT_PLAN_PRO_SHARE_BASIS_POINTS,
                "source_reference": "Pricing and GST revamp brief",
            },
        )

print("\nAPPLIED. Check it took, then follow section 6 of the brief from step 3.")
```

## After it has run

Read the policy back from Django admin (Pricing, Pricing policies) or ask the server what it will
use at the start time:

```powershell
.\.venv\Scripts\python.exe manage.py shell -c "from datetime import datetime; from zoneinfo import ZoneInfo; from apps.pricing.selectors import current_pricing_policy as c; p = c(code='m1-technician', at=datetime(2026,12,21,6,1,tzinfo=ZoneInfo('Asia/Kolkata'))); print(p, p.tax_basis)"
```

It should print `m1-technician:v<next> EXCLUSIVE`. Then continue with brief section 6: set
`DOCUMENT_ISSUER_GSTIN` (not before the backend is deployed), restart `api worker beat`, deploy the
websites, publish the app updates, and tell the partners.

## Undoing it before the start time

Until `EFFECTIVE_AT` passes, nothing has used the new rows, so they can be switched off. In Django
admin, untick **Is active** on the new `m1-technician` and `m1-scheduled-today` versions and clear
**Effective to** on the old ones; delete the three `M2AccessPrice` rows it added only if no visit
plan has been bought at the new price. After the start time, do not edit the rows: add a newer
version instead. A booking is priced from the policy frozen into its quote, never from the live
row, so a change only ever affects bookings made after it.

## What it deliberately does not do

- It does not change a quote, a booking, an invoice or a ledger line that already exists.
- It does not set `DOCUMENT_ISSUER_GSTIN` or deploy anything. Those are steps 3 and 4 of section 6.
- It does not touch quote estimates, rides, rentals, stays or careers (brief section 7).
