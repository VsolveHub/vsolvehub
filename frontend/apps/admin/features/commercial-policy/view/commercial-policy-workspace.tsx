"use client";

import { friendlyErrorMessage } from "@vsolve/query";
import { Badge, Button, Card, ConfirmAction, ErrorState, Spinner } from "@vsolve/ui";
import { AlertTriangle } from "lucide-react";
import { useEffect, useState } from "react";

import {
  RentalEarlierVersions,
  RentalFeeEditorDrawer,
  RentalScheduledCard,
  formatRentalWhen,
  useRentalPlatformFee,
} from "../../moderation/rental-platform-fee";
import {
  CHARGE_CODES,
  CHARGE_LABEL,
  bpsToPercent,
  categoryLabel,
  draftFrom,
  requiredCategories,
  toActivateBody,
  type ActivateBody,
  type CommercialPolicy,
  type PolicyDraft,
  type TaxCategoryUsage,
} from "../model";
import { useActivateCommercialPolicy, useCommercialPolicies, useTaxCategories } from "../queries";
import {
  CommercialPolicyEditorDrawer,
  POLICY_BASIS,
  POLICY_FEE_PAYER,
  POLICY_TAX_BASIS,
  POLICY_WHO,
} from "./commercial-policy-editor-drawer";
import { MoneyExampleCard } from "./money-example-card";

const MATRIX_COLS =
  "xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1.15fr)_minmax(0,1.45fr)_minmax(0,0.6fr)_minmax(0,1.1fr)_minmax(0,0.8fr)_auto]";

const METRIC_BOX =
  "order-3 min-w-0 rounded-control border border-line bg-surface-sunken/50 px-3 py-2.5 xl:order-none xl:rounded-none xl:border-0 xl:bg-transparent xl:p-0";

const MOBILE_LABEL =
  "mb-1 block text-xs font-bold uppercase tracking-[0.06em] text-text-muted xl:hidden";

function day(iso: string | null | undefined): string {
  return iso ? new Date(iso).toLocaleDateString("en-IN", { dateStyle: "medium" }) : "no end date";
}

function today(): string {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

/** The category crew and project jobs are taxed under, for the worked example. */
function exampleCategory(usage: readonly TaxCategoryUsage[], draft: PolicyDraft): string {
  return (
    requiredCategories(usage)[0] ??
    draft.taxRates.find((row) => row.category.trim())?.category.trim() ??
    ""
  );
}

function GstRatesCard({
  policy,
  usage,
  usageError,
}: {
  policy: CommercialPolicy;
  usage: readonly TaxCategoryUsage[];
  usageError: boolean;
}) {
  const ratesMap = (policy.tax_rates_bps ?? {}) as Record<string, number>;
  const rates = Object.entries(ratesMap);
  const usageOf = new Map(usage.map((row) => [row.code, row]));
  const charges = (policy.charge_tax_categories ?? {}) as Record<string, string>;
  const enabledCharges = CHARGE_CODES.filter((code) => Boolean(charges[code]));
  const materialRate = ratesMap[policy.material_tax_category];

  return (
    <Card padding="none" className="overflow-hidden">
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-4 sm:px-6">
        <div>
          <h2 className="text-sm font-bold tracking-tight text-text sm:text-base">GST rates</h2>
          <p className="mt-0.5 text-xs text-text-secondary sm:text-sm">
            {POLICY_TAX_BASIS[policy.tax_basis] ?? policy.tax_basis}.
          </p>
        </div>
        <p className="text-xs text-text-muted">
          Materials:{" "}
          <span className="font-semibold text-text">
            {categoryLabel(policy.material_tax_category)}
          </span>
          {typeof materialRate === "number" ? ` (${bpsToPercent(materialRate)}%)` : ""} ·{" "}
          {enabledCharges.length > 0
            ? `${enabledCharges.length} extra ${enabledCharges.length === 1 ? "charge" : "charges"} configured`
            : "Extra charges: Not allowed"}
        </p>
      </div>

      {usageError ? (
        <p className="border-t border-line bg-warning-surface px-4 py-2.5 text-xs font-medium text-warning-text sm:px-6">
          The list of tax categories could not be loaded, so rates show without the services that use them. Reload to try again.
        </p>
      ) : null}

      <table className="block w-full border-collapse text-left text-sm sm:table">
        <thead className="hidden border-y border-line bg-surface-sunken text-xs font-bold uppercase tracking-[0.06em] text-text-muted sm:table-header-group">
          <tr>
            <th className="px-6 py-2.5">Category</th>
            <th className="px-4 py-2.5 text-right">Rate</th>
            <th className="px-6 py-2.5">Used by</th>
          </tr>
        </thead>
        <tbody className="block divide-y divide-line border-t border-line sm:table-row-group sm:border-t-0">
          {rates.map(([code, bps]) => {
            const used = usageOf.get(code);
            return (
              <tr
                key={code}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-4 py-3 transition-colors hover:bg-surface-hover sm:table-row sm:px-0 sm:py-0"
              >
                <td className="min-w-0 flex-1 sm:table-cell sm:px-6 sm:py-3">
                  <span className="font-medium text-text">{categoryLabel(code)}</span>
                  <span className="mt-0.5 block font-mono text-xs text-text-muted sm:mt-0 sm:ml-2 sm:inline sm:text-xs">
                    {code}
                  </span>
                </td>

                <td
                  data-numeric
                  className="shrink-0 text-right font-bold text-text tabular-nums sm:table-cell sm:px-4 sm:py-3 sm:font-semibold"
                >
                  {bpsToPercent(bps)}%
                </td>

                <td className="w-full text-xs sm:w-auto sm:table-cell sm:px-6 sm:py-3 sm:text-sm">
                  {used ? (
                    used.crew_and_project_service_count > 0 ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="info">Crew &amp; projects</Badge>
                        <span className="text-xs text-text-muted">
                          {used.service_count} {used.service_count === 1 ? "service" : "services"}
                        </span>
                      </div>
                    ) : (
                      <span
                        className="text-text-secondary"
                        title={
                          used.example_services.length > 0
                            ? `e.g. ${used.example_services.join(", ")}`
                            : undefined
                        }
                      >
                        {used.service_count} {used.service_count === 1 ? "service" : "services"}
                        {used.example_services.length > 0 ? (
                          <span className="ml-1.5 text-xs text-text-muted">
                            · e.g. {used.example_services.slice(0, 2).join(", ")}
                          </span>
                        ) : null}
                      </span>
                    )
                  ) : (
                    <span className="text-text-muted">Unused</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {enabledCharges.length > 0 ? (
        <details className="border-t border-line bg-surface-sunken/60">
          <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-2.5 text-xs font-semibold text-text-secondary sm:px-6 [&::-webkit-details-marker]:hidden">
            <span>Extra charge tax mapping ({enabledCharges.length})</span>
            <span className="text-text-muted">View rules</span>
          </summary>
          <div className="grid grid-cols-1 gap-2 border-t border-line px-4 py-3 text-xs sm:grid-cols-2 sm:px-6 lg:grid-cols-3">
            {CHARGE_CODES.map((code) => {
              const mapped = charges[code];
              return (
                <div
                  key={code}
                  className="flex items-center justify-between gap-2 rounded-control border border-line bg-surface px-3 py-2"
                >
                  <span className="text-text-secondary">{CHARGE_LABEL[code] ?? code}</span>
                  <span className={mapped ? "font-semibold text-text" : "text-text-muted"}>
                    {mapped ? categoryLabel(mapped) : "Not allowed"}
                  </span>
                </div>
              );
            })}
          </div>
        </details>
      ) : null}
    </Card>
  );
}

/**
 * How crew and project jobs and rentals are charged across the platform.
 *
 * Read views are calm, high-contrast, and unified; editing happens inside focused slide-over
 * drawers so the active rules and worked ₹10,000 breakdown stay clean on every viewport.
 */
export function CommercialPolicyWorkspace() {
  const policies = useCommercialPolicies();
  const taxCategories = useTaxCategories();
  const activate = useActivateCommercialPolicy();
  const rental = useRentalPlatformFee();

  const rows = policies.data ?? [];
  const usage = taxCategories.data ?? [];
  const latest = rows[0];
  const active = rows.find((row) => row.status === "ACTIVE");
  const earlierCrewRows = rows.filter((row) => row.status !== "ACTIVE");

  const [draft, setDraft] = useState<PolicyDraft | null>(null);
  const [editingCrew, setEditingCrew] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<ActivateBody | null>(null);

  const freshDraft = () => ({ ...draftFrom(latest), effectiveFrom: today() });

  useEffect(() => {
    if (policies.isSuccess && draft === null) {
      setDraft({ ...draftFrom(latest), effectiveFrom: today() });
    }
  }, [policies.isSuccess, latest, draft]);

  if (policies.isPending || draft === null) {
    return (
      <p className="flex items-center gap-2 text-sm text-text-secondary">
        <Spinner size="sm" /> Loading the commercial policy…
      </p>
    );
  }
  if (policies.isError) {
    return (
      <ErrorState
        title="The policy could not be loaded"
        message="Nothing has changed. Try again."
      />
    );
  }

  const set = (patch: Partial<PolicyDraft>) => setDraft({ ...draft, ...patch });
  const setRate = (category: string, percent: string) =>
    set({
      taxRates: draft.taxRates.some((row) => row.category.trim() === category)
        ? draft.taxRates.map((row) =>
            row.category.trim() === category ? { ...row, percent } : row,
          )
        : [...draft.taxRates.filter((row) => row.category.trim()), { category, percent }],
    });
  const removeRate = (category: string) =>
    set({
      taxRates: draft.taxRates.filter((row) => row.category.trim() !== category),
      materialTaxCategory: draft.materialTaxCategory === category ? "" : draft.materialTaxCategory,
      chargeTaxCategories: Object.fromEntries(
        Object.entries(draft.chargeTaxCategories).filter(([, value]) => value !== category),
      ),
    });

  const openCrewEditor = () => {
    setDraft(freshDraft());
    setError(null);
    setEditingCrew(true);
  };

  const asDraft = active ? draftFrom(active) : draft;
  const devSeed = active ? /seed|not an owner decision/i.test(active.approval_reference) : false;
  const rentalData = rental.fee.data;
  const rentalCurrent = rentalData?.current;

  return (
    <div className="flex flex-col gap-5">
      {devSeed ? (
        <div>
          <span className="inline-flex max-w-full items-center gap-2 rounded-control border border-warning-line bg-warning-surface px-3 py-1.5 text-xs font-semibold text-warning-text">
            <AlertTriangle aria-hidden className="h-3.5 w-3.5 shrink-0" />
            <span>Crew &amp; project jobs: Test values — not approved by the owner</span>
          </span>
        </div>
      ) : null}

      {/* 1. Unified Active Policy Matrix (single responsive DOM across every viewport) */}
      <Card padding="none" className="overflow-hidden">
        <div className="px-4 py-4 sm:px-6">
          <h2 className="text-sm font-bold tracking-tight text-text sm:text-base">
            In force now, by service
          </h2>
          <p className="mt-0.5 text-xs text-text-secondary sm:text-sm">
            Every change is a new version with a Finance approval reference.
          </p>
        </div>

        {/* Column Header (xl+) */}
        <div
          aria-hidden="true"
          className={`hidden border-y border-line bg-surface-sunken px-6 py-2.5 text-xs font-bold uppercase tracking-[0.06em] text-text-muted xl:grid xl:gap-4 ${MATRIX_COLS}`}
        >
          <span>Service</span>
          <span>Commission</span>
          <span>Platform fee</span>
          <span>TDS</span>
          <span>Invoice issued by</span>
          <span>Version</span>
          <span className="sr-only">Action</span>
        </div>

        <div className="divide-y divide-line border-t border-line xl:border-t-0">
          {/* Row 1: Crew & project jobs */}
          <div
            className={`grid grid-cols-1 gap-3 p-4 min-[480px]:grid-cols-2 sm:p-6 lg:grid-cols-4 xl:items-start xl:gap-4 xl:px-6 xl:py-4 ${MATRIX_COLS}`}
          >
            <div className="order-1 min-w-0 lg:col-span-3 xl:order-none xl:col-span-1">
              <p className="text-sm font-bold text-text sm:text-[15px] xl:text-sm">
                Crew &amp; project jobs
              </p>
              {active ? (
                <p className="mt-0.5 text-xs text-text-muted">
                  Since {day(active.effective_from)} · {day(active.effective_until)}
                </p>
              ) : null}
            </div>

            {active ? (
              <>
                <div className={METRIC_BOX}>
                  <span className={MOBILE_LABEL}>Commission</span>
                  <p data-numeric className="text-base font-bold text-text tabular-nums">
                    {bpsToPercent(active.commission_bps)}%
                  </p>
                  <p className="mt-0.5 text-xs leading-snug text-text-muted">
                    of the {POLICY_BASIS[active.commission_basis] ?? active.commission_basis}
                  </p>
                </div>

                <div className={METRIC_BOX}>
                  <span className={MOBILE_LABEL}>Platform fee</span>
                  {active.platform_fee_treatment === "NONE" ? (
                    <p className="font-semibold text-text">None</p>
                  ) : (
                    <>
                      <p data-numeric className="text-base font-bold text-text tabular-nums">
                        {bpsToPercent(active.platform_fee_bps)}%
                      </p>
                      <p className="mt-0.5 text-xs leading-snug text-text-muted">
                        + {bpsToPercent(active.platform_fee_tax_bps)}% GST ·{" "}
                        {POLICY_FEE_PAYER[active.platform_fee_treatment]?.toLowerCase()}
                      </p>
                    </>
                  )}
                </div>

                <div className={METRIC_BOX}>
                  <span className={MOBILE_LABEL}>TDS withheld</span>
                  {active.withholding_basis === "NONE" || active.withholding_bps === 0 ? (
                    <p className="font-semibold text-text">Off</p>
                  ) : (
                    <>
                      <p data-numeric className="text-base font-bold text-text tabular-nums">
                        {bpsToPercent(active.withholding_bps)}%
                      </p>
                      <p className="mt-0.5 text-xs leading-snug text-text-muted">
                        of the {POLICY_BASIS[active.withholding_basis]}
                      </p>
                    </>
                  )}
                </div>

                <div className={METRIC_BOX}>
                  <span className={MOBILE_LABEL}>Invoice issued by</span>
                  <div className="space-y-0.5 text-xs leading-relaxed text-text-secondary">
                    <div>
                      Work: <strong className="text-text">{POLICY_WHO[active.supplier_of_record]}</strong>
                    </div>
                    <div>
                      Materials:{" "}
                      <strong className="text-text">
                        {POLICY_WHO[active.material_supplier_of_record]}
                      </strong>
                    </div>
                    <div>
                      Site visits:{" "}
                      <strong className="text-text">{POLICY_WHO[active.visit_supplier_of_record]}</strong>
                    </div>
                  </div>
                </div>

                <div className="order-2 flex items-center min-[480px]:justify-end xl:order-none xl:justify-start">
                  <Badge tone="success">v{active.version} · In force</Badge>
                </div>

                <div className="order-4 min-[480px]:col-span-2 lg:col-span-4 xl:order-none xl:col-span-1 xl:flex xl:justify-end xl:self-center">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={openCrewEditor}
                    className="w-full sm:w-auto"
                  >
                    Change…
                  </Button>
                </div>
              </>
            ) : (
              <>
                <div className="order-3 min-[480px]:col-span-2 lg:col-span-4 xl:order-none xl:col-span-5">
                  <p className="text-sm text-danger-text">
                    No policy is active, so crew and project estimates cannot be priced.
                  </p>
                </div>
                <div className="order-4 min-[480px]:col-span-2 lg:col-span-4 xl:order-none xl:col-span-1 xl:flex xl:justify-end xl:self-center">
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={openCrewEditor}
                    className="w-full sm:w-auto"
                  >
                    Set the numbers…
                  </Button>
                </div>
              </>
            )}
          </div>

          {/* Row 2: Rentals */}
          <div
            className={`grid grid-cols-1 gap-3 p-4 min-[480px]:grid-cols-2 sm:p-6 lg:grid-cols-4 xl:items-start xl:gap-4 xl:px-6 xl:py-4 ${MATRIX_COLS}`}
          >
            <div className="order-1 min-w-0 lg:col-span-3 xl:order-none xl:col-span-1">
              <p className="text-sm font-bold text-text sm:text-[15px] xl:text-sm">Rentals</p>
              <p className="mt-0.5 text-xs text-text-muted">
                {rentalCurrent
                  ? `From ${formatRentalWhen(rentalCurrent.effective_from)}`
                  : "Bookings keep the fee they were made at"}
              </p>
            </div>

            {rental.fee.isPending ? (
              <div className="order-3 min-[480px]:col-span-2 lg:col-span-4 xl:order-none xl:col-span-6">
                <span className="inline-flex items-center gap-2 text-sm text-text-secondary">
                  <Spinner size="sm" /> Loading the rental fee…
                </span>
              </div>
            ) : rental.fee.isError || !rentalData ? (
              <div className="order-3 min-[480px]:col-span-2 lg:col-span-4 xl:order-none xl:col-span-6">
                <ErrorState
                  inline
                  title="The rental fee could not be loaded"
                  message="Nothing has changed. Try again."
                />
              </div>
            ) : (
              <>
                <div className="hidden text-text-muted xl:block">—</div>

                <div className={`${METRIC_BOX} min-[480px]:col-span-2 lg:col-span-4 xl:col-span-1`}>
                  <span className={MOBILE_LABEL}>Platform fee</span>
                  <p data-numeric className="text-base font-bold text-text tabular-nums">
                    {rentalCurrent ? `${rentalCurrent.percent}%` : "Not set"}
                  </p>
                  <p className="mt-0.5 text-xs leading-snug text-text-muted">
                    Added on top of the daily rate. Refundable deposit is not included.
                  </p>
                </div>

                <div className="hidden text-text-muted xl:block">—</div>
                <div className="hidden text-text-muted xl:block">—</div>

                <div className="order-2 flex items-center min-[480px]:justify-end xl:order-none xl:justify-start">
                  {rentalCurrent ? (
                    <Badge tone="success">v{rentalCurrent.version} · In force</Badge>
                  ) : (
                    <Badge tone="neutral">No fee set</Badge>
                  )}
                </div>

                <div className="order-4 min-[480px]:col-span-2 lg:col-span-4 xl:order-none xl:col-span-1 xl:flex xl:justify-end xl:self-center">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={rental.openEditor}
                    className="w-full sm:w-auto"
                  >
                    {rentalCurrent ? "Change fee…" : "Set fee…"}
                  </Button>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Footer metadata strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-surface-sunken px-4 py-3 text-xs text-text-muted sm:px-6">
          {active ? (
            <span>
              Approval (Crew &amp; projects):{" "}
              <span className="font-medium text-text-secondary">“{active.approval_reference}”</span>
            </span>
          ) : (
            <span>No active Crew &amp; projects policy</span>
          )}
          {rentalData ? (
            rentalCurrent ? (
              <span>
                Rentals: v{rentalCurrent.version} · {rentalCurrent.percent}% · Approval{" "}
                {rentalCurrent.approval_reference}
                {rentalCurrent.created_by_name ? ` · Added by ${rentalCurrent.created_by_name}` : ""}
              </span>
            ) : (
              <span>No fee is set for rentals, so customers are not charged one.</span>
            )
          ) : null}
        </div>
      </Card>

      {/* 2. Scheduled Rentals (when present) */}
      {rentalData ? (
        <RentalScheduledCard upcoming={rentalData.upcoming} withdraw={rental.withdraw} />
      ) : null}

      {/* 3. Worked ₹10,000 Example */}
      {active ? (
        <MoneyExampleCard draft={asDraft} category={exampleCategory(usage, asDraft)} />
      ) : null}

      {/* 4. GST Rates & Extra Charge Mapping */}
      {active ? (
        <GstRatesCard
          policy={active}
          usage={usage}
          usageError={taxCategories.isError}
        />
      ) : null}

      {/* 5. Quiet Earlier Versions Disclosures */}
      {earlierCrewRows.length > 0 ? (
        <details className="rounded-[var(--radius-card)] border border-line bg-surface shadow-card">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5 text-sm font-semibold text-text sm:px-6 [&::-webkit-details-marker]:hidden">
            <span>Earlier versions · Crew &amp; projects ({earlierCrewRows.length})</span>
            <span className="text-xs font-medium text-text-muted">View audit trail</span>
          </summary>
          <ul className="divide-y divide-line border-t border-line px-4 py-1 sm:px-6">
            {earlierCrewRows.map((row) => (
              <li key={row.id} className="py-2.5 text-sm text-text-secondary">
                <span className="font-semibold text-text">Version {row.version}</span> ·{" "}
                {row.status.toLowerCase()} · from {day(row.effective_from)} · approval “
                {row.approval_reference}”
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {rentalData ? <RentalEarlierVersions history={rentalData.history} /> : null}

      {/* 6. Slide-Over Editor Drawers & Confirmation Modals */}
      <CommercialPolicyEditorDrawer
        open={editingCrew}
        onOpenChange={(open) => {
          if (!activate.isPending) setEditingCrew(open);
        }}
        draft={draft}
        latestVersion={latest?.version}
        usage={usage}
        taxCategoriesPending={taxCategories.isPending}
        exampleCategoryCode={exampleCategory(usage, draft)}
        error={error}
        onUpdate={set}
        onRateChange={setRate}
        onRemoveRate={removeRate}
        onReset={() => {
          setDraft(freshDraft());
          setError(null);
        }}
        onReview={() => {
          const result = toActivateBody(draft, { required: requiredCategories(usage) });
          if ("error" in result) return setError(result.error);
          setError(null);
          activate.reset();
          setPending(result.body);
        }}
      />

      <ConfirmAction
        open={pending !== null}
        onOpenChange={(open) => (open ? null : setPending(null))}
        title={`Activate version ${pending?.version ?? ""}`}
        consequence="New crew and project estimates are priced with these numbers from the start date, and the current version is retired. Estimates already sent keep their numbers."
        confirmLabel="Activate"
        pending={activate.isPending}
        onConfirm={() =>
          pending &&
          activate.mutate(pending, {
            onSuccess: (saved) => {
              setPending(null);
              setEditingCrew(false);
              setDraft({ ...draftFrom(saved), effectiveFrom: today() });
            },
          })
        }
      >
        {activate.isError ? (
          <p role="alert" className="text-sm text-danger-text">
            {friendlyErrorMessage(activate.error)}
          </p>
        ) : null}
      </ConfirmAction>

      <RentalFeeEditorDrawer state={rental} />
    </div>
  );
}
