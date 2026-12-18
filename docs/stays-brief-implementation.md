# Stays brief implementation

Work is on feat/stays-monetisation-main. Contract version is 1.146.0.

## Changes

- Trusted listing helpers, server unlock requirements and serializer phone protection.
- Positive V Coins funding lines and full invoice totals on receipts.
- Shared integer half-up refund GST helper and net plan reporting.
- One refund alert containing all partner reversals, with replay protection.
- Operations alert list, filters, audited resolution note and Finance Alerts drawer.
- Stays document model, capture invoices, cumulative refund credit notes, separate financial-year sequences and buyer-only PDF downloads.
- Partner invoice and credit-note links, plus customer contact-package history.
- Schema migrations and regenerated OpenAPI and TypeScript contracts.
- Guest browse applies combined price, room and availability filters to the same room type. Standalone price filters use the listing's starting price.
- Partner Expo includes Telugu and Hindi labels for the room photo fallback, managed floor, and floors and rooms.

The refund path calculates cumulative GST returned and subtracts earlier credit notes. This preserves invoice reconciliation across multiple partial refunds.

## Verification status

Backend Ruff, format, strict mypy, migration drift, OpenAPI validation, and generated schema drift checks passed via `backend\scripts\quality-static.cmd`. OpenAPI reported 30 enum naming warnings, one assignment serializer type hint warning, and zero errors.

The combined backend suite passed all 474 tests against a fresh PostgreSQL test database.

The previous web run passed 3,880 Vitest cases, workspace typecheck, and web lint. This follow-up changed backend and Partner Expo files.

Partner Expo typecheck passed. The Stays and catalog tests passed all 113 cases across 25 suites and exited cleanly after the test clients stopped scheduling cache cleanup timers. The Partner mobile UI guard still reports violations in Application and Rides files outside this change.

The SAC code for Stays invoices is pending the CA's decision. Browser and Expo Go smoke tests are pending.

## Runtime verification commands

The combined backend check runs against a fresh test database.

```powershell
.\.venv\Scripts\python.exe -m pytest tests/stay tests/foundation/test_slugs.py tests/locations/test_nearby_browse.py tests/partners/test_stay_host_track.py tests/test_list_pagination.py tests/commerce/test_ops_money.py tests/commerce/test_financial_alerts.py tests/commerce/test_refund_after_partner_paid_alert.py tests/pricing/test_refund_gst.py tests/loyalty/test_checkout_funding.py tests/mobile/test_partner_stays.py --create-db -q --tb=short -p no:cacheprovider --no-cov
```

From frontend, run the following.

```powershell
pnpm --filter partner-mobile typecheck
pnpm --filter partner-mobile test --runInBand --silent --detectOpenHandles src/features/stays src/i18n/catalogs/catalogs.test.ts
```
