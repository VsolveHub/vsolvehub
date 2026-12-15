# Pricing & GST revamp: build brief

This brief covers fixed-price home visits, visit plans and the crew booking fee. Every rule in it
has been approved by the owner and the CA. Build exactly this; if something in the code disagrees
with the brief, ask before inventing a third rule.

## 1. Why we're changing it

VSolveHub is GST-registered: **GSTIN 36AAMCV1641F1ZB**, V SOLVE HUB PRIVATE LIMITED, Telangana.

Today every fixed-price service works like this: 18% GST is taken out of the whole price, then an
18% commission is taken from what is left. On a ₹499 job the partner gets only **₹346.77**
(69.5%). The tax rate is also wrong for home services. Under GST section 9(5) the platform pays
**5%** for an unregistered professional, not 18%.

The new model follows the industry's standard approach (Urban Company's):
- the partner gets the job price minus one commission;
- GST is added on top and shown to the customer as a separate line;
- the platform pays the professional's GST.

## 2. The rules

### Fixed price (home visits)

| Rule | Value |
|---|---|
| Commission | 20% of the job price. Minimum ₹20, maximum ₹500, never more than the job price. |
| Partner gets | The job price minus the commission. **GST never comes out of the partner's money.** |
| Job price | The task prices plus the minimum visit top-up (minimum stays ₹49) |
| Platform fee | ₹29 per visit (unchanged; two professionals means two visits and two fees) |
| GST | Added **on top**, in two parts: **5% on the full job price** (section 9(5)) and **18% on VSolveHub's part** (commission + platform fee) |
| Categories | The same rule for every fixed-price category: repairs, appliances, cleaning, painting, salon at home and the rest |
| CGST / SGST | Round each tax line half-up to the paisa, then split it in equal halves. An odd paisa goes to SGST. Every visit is in Telangana, so it is never IGST. |
| Customer sees | Item total, then "Taxes and fee" (tap to see the platform fee and the GST), then "To pay" |
| Partner sees | "Job price ₹499 · VSolveHub (20%) −₹99.80 · You get ₹399.20" |

### Cancellation fees (fixed price)

The fee amounts don't change. The partner now gets a share of the two late bands.

| Band (code) | Fee | Partner's share | VSolveHub keeps |
|---|---|---|---|
| More than 24 hours before | ₹0 | — | — |
| 24 to 2 hours before | ₹49 | ₹0 | ₹49 |
| `less-than-2-hours` | ₹99 | **₹50** | ₹49 |
| `verified-arrival` | ₹149 | **₹100** | ₹49 |

- A kept fee is taxed at **18%, inside the fee**: ₹99 includes ₹15.10 GST and ₹149 includes
  ₹22.73. This follows CBIC Circular 178/10/2022: cancellation charges are taxable.
- The partner's share is paid to them as compensation from the fee.

### Visit plans (site visits for quote-based services)

| Plan | Customer pays | Each pro gets |
|---|---|---|
| 1 pro | ₹79 | 80% of the share |
| 2 pros | ₹129 | 80% of each share |
| 3 pros | ₹199 | 80% of each share |

- **Taxes are inside the price.** The customer pays exactly ₹79, ₹129 or ₹199 (owner, 15 December
  2026; first set at ₹99 / ₹199 / ₹299).
- VSolveHub's 20% absorbs the GST (5% on the visit + 18% on our part).
- The price split into shares (remainder on the first share) and the pro's 80% (rounded down)
  already work this way in code. Only the prices, the percentage and the GST on the receipt change.

### Crew booking fee

- Stays **₹50 per worker per day**, paid online.
- **18% GST inside the fee.**
- Wages still go directly to the crew lead; we don't touch them.
- If the fee is forfeited, the lead's travel compensation is paid out of our fee. The fee's GST
  stays as charged.

### Tax treatments that apply everywhere

| Case | Treatment |
|---|---|
| V Coins and wallet | A way to pay, not a discount. GST is on the full price; VSolveHub funds the coins. |
| Full refund | Issue a credit note that reverses the whole invoice, tax included |
| Refund after a kept cancellation fee | The credit note reverses everything except the kept fee, and the kept fee keeps its 18% GST |
| TDS (Income Tax section 194-O) | **Built but switched off** (owner, 15 December 2026): `PAYOUT_TDS_194O_ENABLED` is off by default, so no TDS line is written until the owner turns it on. When on: a partner's gross through us is tracked per financial year (April to March). From the earning that takes them past **₹5 lakh**, hold back **0.1% of the gross** on that earning and every later one that year, as a ledger line. A partner with no PAN on file: 5%. The CA files the deposits and returns. |
| Partners liable for GST registration (above ₹20 lakh a year) | Not handled in this build. Every fixed-price partner is treated as unregistered, which is true for almost all of them today. |

## 3. Test cases: exact expected numbers

These are the acceptance tests. Every number must match to the paisa. Write a test for each row.

### Fixed price, one visit each

| Job price | Commission | Partner gets | GST 5% (CGST / SGST) | GST 18% on commission + ₹29 (CGST / SGST) | Total taxes | Customer pays |
|---|---|---|---|---|---|---|
| ₹49 | ₹20.00 (minimum) | ₹29.00 | ₹2.45 (1.22 / 1.23) | ₹8.82 (4.41 / 4.41) | ₹11.27 | ₹89.27 |
| ₹99 | ₹20.00 (minimum) | ₹79.00 | ₹4.95 (2.47 / 2.48) | ₹8.82 (4.41 / 4.41) | ₹13.77 | ₹141.77 |
| ₹149 | ₹29.80 | ₹119.20 | ₹7.45 (3.72 / 3.73) | ₹10.58 (5.29 / 5.29) | ₹18.03 | ₹196.03 |
| ₹499 | ₹99.80 | ₹399.20 | ₹24.95 (12.47 / 12.48) | ₹23.18 (11.59 / 11.59) | ₹48.13 | ₹576.13 |
| ₹1,299 | ₹259.80 | ₹1,039.20 | ₹64.95 (32.47 / 32.48) | ₹51.98 (25.99 / 25.99) | ₹116.93 | ₹1,444.93 |
| ₹3,999 | ₹500.00 (maximum) | ₹3,499.00 | ₹199.95 (99.97 / 99.98) | ₹95.22 (47.61 / 47.61) | ₹295.17 | ₹4,323.17 |

- **Cart with two visits** (₹499 + ₹149): ₹576.13 + ₹196.03 = **₹772.16**. Each visit carries its
  own ₹29 fee.
- **A booking made before the switch** keeps its old snapshot and still settles the old way:
  ₹499 → partner gets ₹346.77.
- **Cancellation, `less-than-2-hours` band** on the ₹499 visit:
  - the customer gets back ₹576.13 − ₹99 = **₹477.13**;
  - the partner gets a ₹50 ledger earning;
  - the ₹99 kept includes ₹15.10 GST.

### Visit plans (taxes inside)

Per pro, with `S` = the share and `P` = the pro's 80%, rounded down:

```
C (VSolveHub's taxable part) = round((S − 1.05 × P) ÷ 1.23)
GST 18%                      = round(18% × C)
GST 5%                       = S − P − C − GST 18%
```

The GST 5% must be within one paisa of 5% × (P + C).

| Plan | Share | Pro gets | VSolveHub's part | GST 5% | GST 18% |
|---|---|---|---|---|---|
| ₹79 (1 pro) | ₹79.00 | ₹63.20 | ₹10.28 | ₹3.67 | ₹1.85 |
| ₹129 (2 pros) | ₹64.50 each | ₹51.60 each | ₹8.39 each | ₹3.00 each | ₹1.51 each |
| ₹199 (3 pros) | ₹66.34 / ₹66.33 / ₹66.33 | ₹53.07 / ₹53.06 / ₹53.06 | ₹8.63 each | ₹3.09 each | ₹1.55 each |

### Crew fee (18% inside, worked out once on the whole fee)

| Booking | Fee | GST inside | Taxable value |
|---|---|---|---|
| 1 worker × 1 day | ₹50 | ₹7.63 | ₹42.37 |
| 4 workers × 3 days | ₹600 | ₹91.53 | ₹508.47 |

## 4. What to change, in order

All money is integer paise. Do the backend first, then the screens.

### Backend

| # | Task | Where |
|---|---|---|
| 1 | Add to `PricingPolicy`: `tax_basis` (`INCLUSIVE` / `EXCLUSIVE`, default `INCLUSIVE`), `service_gst_basis_points` (default 0), `service_gst_base` (`JOB_VALUE` / `PARTNER_SHARE`, default `JOB_VALUE`). In `EXCLUSIVE`, the existing `gst_rate_basis_points` means "the rate on VSolveHub's part". Add `partner_share_paise` to `CancellationPolicyBand` (default 0, with a constraint that it is ≤ `fee_paise`). Write the migrations, with DB constraints for the bounds. | [`pricing/models.py`](../../backend/apps/pricing/models.py) |
| 2 | Add `exclusive_gst_paise` (half-up) and a CGST/SGST split helper beside the existing inclusive helpers. | [`pricing/tax.py`](../../backend/apps/pricing/tax.py) |
| 3 | **One price rule.** `price_visit` must also return the commission, the partner's share, a `tax_inclusive` flag and the two tax lines. It must work from a policy **or** a frozen snapshot dict, so the offer and settlement code reuse it instead of repeating the arithmetic. A snapshot with no `tax_basis` is an old booking and is treated as `INCLUSIVE`. | [`pricing/visit_price.py`](../../backend/apps/pricing/visit_price.py) |
| 4 | The policy snapshot must carry the new fields, and cancellation band snapshots must carry `partner_share_paise`. Build the snapshot in one place. | [`carts/planning/pricing.py`](../../backend/apps/carts/planning/pricing.py) `_policy_snapshot` |
| 5 | Delete the duplicate price arithmetic in `create_quote` and call `price_visit` instead. | [`carts/services/checkout.py`](../../backend/apps/carts/services/checkout.py) (around lines 103–175) |
| 6 | **Database constraints.** `FulfilmentPlan`, `PlanUnit`, `Quote` and `QuoteUnit` all check `total = subtotal + minimum + fee`, which assumes tax is inside. Add a `tax_inclusive` boolean (default `True`) to each, and make the check `total = subtotal + minimum + fee`, plus `tax` when not inclusive. Add a `TAX` kind to `QuoteLine.Kind` and write the two tax lines for every visit. This keeps unit totals, fulfilment lines and payment allocations adding up exactly. | [`carts/models.py`](../../backend/apps/carts/models.py), [`carts/planning/commands.py`](../../backend/apps/carts/planning/commands.py) `_create_quote_lines` |
| 7 | API: add `tax_included` to the cart estimate, the plans and the quote. Make the quote's `included_in_total` real; today it is hard-coded `True`. | [`carts/pricing_preview.py`](../../backend/apps/carts/pricing_preview.py), [`carts/serializers.py`](../../backend/apps/carts/serializers.py) |
| 8 | Partner offer and settlement: when `EXCLUSIVE`, the work's value is the job price itself (no GST taken out). The commission comes from the shared rule in task 3. | [`assignments/group_services.py`](../../backend/apps/assignments/group_services.py#L272), [`payouts/services.py`](../../backend/apps/payouts/services.py#L113) |
| 9 | Tax invoice:<br>• when `EXCLUSIVE`, each payment line's tax is the TAX line's amount, and 0 on every other line; print the tax lines with a "CGST ₹x · SGST ₹y" note;<br>• take the rates from the quote's snapshot, not the live policy;<br>• credit notes for partial refunds today copy the invoice's full tax per line; make them follow the refund rules in section 2 ("Tax treatments"). | [`commerce/services/base.py`](../../backend/apps/commerce/services/base.py#L113), [`commerce/documents/sources.py`](../../backend/apps/commerce/documents/sources.py) |
| 10 | Cancellation share: when a fee is charged and the band has a partner share, create a partner ledger `EARNING` with gross = fee, commission = fee − share, net = share. Use one idempotency key per booking. Do it in both the customer and the Operations cancel paths, and copy the crew forfeit entry's pattern. | [`fulfilment/cancellation/cancel.py`](../../backend/apps/fulfilment/cancellation/cancel.py) `_cancel_locked_unit`, pattern in [`requirements/booking_fees.py`](../../backend/apps/requirements/booking_fees.py#L485) |
| 11 | Visit plans: the prices and the 80% are data (task 16). In code, show the GST inside on the visit-plan receipt, using the formula in section 3. | [`requirements/pricing.py`](../../backend/apps/requirements/pricing.py), the M2 receipt in [`commerce/documents/sources.py`](../../backend/apps/commerce/documents/sources.py) |
| 12 | Crew fee: replace `tax_paise=0, tax_basis="UNKNOWN"` with 18% inside, and show it on the crew fee receipt. | [`requirements/engagements/rate_card.py`](../../backend/apps/requirements/engagements/rate_card.py#L86) |
| 13 | TDS 194-O as described in section 2: track the partner's financial-year gross, and add the 0.1% (or 5%) hold-back as a ledger line at settlement. | [`payouts/services.py`](../../backend/apps/payouts/services.py) `settle_booking_earning` |
| 14 | The booking assistant says "Includes GST". When GST is on top, it should say "Taxes". | [`assistant/tools.py`](../../backend/apps/assistant/tools.py#L648) |
| 15 | Regenerate the API contract, bump the version and add a CHANGELOG entry. | `contracts/openapi/` (commands in [`AGENTS.md`](../../AGENTS.md)) |
| 16 | A data script for go-live (see section 6), in the repo's usual form: a paste-able `manage.py shell` script that previews first and writes only with `APPLY=1`. | `docs/runbooks/` |

### Screens

| Where | Change |
|---|---|
| Customer website | Cart, checkout and receipt: show "Taxes and fee" (tap to see the platform fee and GST) when `tax_included` is false. Today it says "Includes GST". Start at [`cart-summary.tsx`](../../frontend/apps/customer/features/cart/view/cart-summary.tsx). |
| Customer app (`frontend/mobile`) | The same change. The app must look like the website. |
| Partner website and app | Job offer, job screen and earnings show "Job price · VSolveHub (20%) · You get". Check what the offer payload already carries (`group_services` computes the commission and net) and add what's missing. Copy is needed in English, Telugu and Hindi. |
| Partner earnings | Show the cancellation share and any TDS line with plain labels: "Cancellation fee share" and "TDS (0.1%)". |

## 5. Repo rules

Read [`AGENTS.md`](../../AGENTS.md) first.

- Work on a branch. **Never push to `main` and never deploy.** The owner reviews and merges.
- Money is integer paise. Every money invariant needs a database constraint, not just code.
- **Never re-price an old booking.** Old quotes settle from the snapshot frozen into them.
- No made-up fallbacks: no default prices, rates or success states.
- **Write the tests, but don't run them.** The owner runs the test suites. You may run
  `backend\scripts\quality-static.cmd`, `pnpm lint` and `pnpm typecheck`.
- Production data changes go in a paste-able `manage.py shell` script that previews first and
  writes only with `APPLY=1`.

## 6. Going live (the owner does this)

1. Deploy the backend with its migrations. Nothing changes for customers yet, because the old
   policy is still in force.
2. Run the data script, effective at a chosen date and time. It creates:
   - `m1-technician`, next version: `EXCLUSIVE`, commission 2000 bp, floor ₹20, cap ₹500, 5% on
     `JOB_VALUE`, 18% on our part, ₹29 fixed fee, minimum ₹49;
   - `m1-scheduled-today`, next version: the same bands and fees, with the partner shares from
     section 2;
   - `M2AccessPrice` rows for ₹79 / ₹129 / ₹199 with `vendor_payout_basis_points = 8000`.
3. On the server, set `DOCUMENT_ISSUER_GSTIN=36AAMCV1641F1ZB`.
   - **Not before step 1.** Without this build, today's receipts can't print the CGST/SGST split.
   - Don't put a comment on the same line in `.env`.
   - Then run `docker compose up -d api worker beat`.
4. Deploy the websites (Vercel) and publish the app updates (OTA).
5. Tell partners: "From [date], you keep 80% of the job price. GST is paid by VSolveHub, not
   taken from your money."
6. For the first week, check every day that money collected = partners + GST + Razorpay +
   VSolveHub.

## 7. Not in this build

- **Quote estimates** (the pro's own price for bigger jobs): on hold. Don't change
  `CommercialPolicy` or `requirements/financials.py`.
- **Rides / captains**: later.
- **Rentals, stays, careers**: later.
- **An Operations screen for editing the pricing policy**: Django admin is enough for now.
