"use client";

import {
  Badge,
  Button,
  ChoiceChips,
  Field,
  Input,
  Select,
  Spinner,
  formatMoney,
} from "@vsolve/ui";
import { Plus, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";

import { PolicyDrawer } from "../../shared/policy-drawer";
import {
  CHARGE_CODES,
  CHARGE_LABEL,
  categoryLabel,
  newTaxCategory,
  priceExample,
  rateRows,
  type PolicyDraft,
  type TaxCategoryUsage,
} from "../model";
import { EXAMPLE_WORK_PAISE } from "./money-example-card";

export const POLICY_WHO: Record<string, string> = { PARTNER: "Partner", VSOLVE: "Vsolve" };

export const POLICY_FEE_PAYER: Record<string, string> = {
  NONE: "No fee",
  CUSTOMER: "Customer pays",
  PARTNER: "Partner pays",
};

export const POLICY_BASIS: Record<string, string> = {
  PARTNER_QUOTE: "partner's price including GST",
  TAXABLE_VALUE: "partner's price before GST",
  NONE: "off",
};

export const POLICY_TAX_BASIS: Record<string, string> = {
  EXCLUSIVE: "Added on top of the partner's price",
  INCLUSIVE: "Already inside the partner's price",
};

const toOptions = (map: Record<string, string>, keys: string[]) =>
  keys.map((value) => ({ value, label: map[value] ?? value }));

function EditorSection({
  title,
  hint,
  children,
}: {
  title: string;
  hint: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3 border-t border-line pt-5 first:border-t-0 first:pt-0">
      <div>
        <h4 className="text-sm font-bold text-text">{title}</h4>
        <p className="mt-0.5 text-xs leading-relaxed text-text-secondary">{hint}</p>
      </div>
      <div className="flex min-w-0 flex-col gap-3">{children}</div>
    </section>
  );
}

function PercentInput({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <Field label={label} showOptional={false}>
      <div className="relative w-full max-w-[9rem]">
        <Input
          inputMode="decimal"
          value={value}
          disabled={disabled}
          className="pr-8"
          onChange={(event) => onChange(event.target.value)}
        />
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-text-muted"
        >
          %
        </span>
      </div>
    </Field>
  );
}

function RateTable({
  draft,
  usage,
  onRate,
  onRemove,
}: {
  draft: PolicyDraft;
  usage: readonly TaxCategoryUsage[];
  onRate: (category: string, percent: string) => void;
  onRemove: (category: string) => void;
}) {
  const rows = rateRows(draft, usage);
  const [typed, setTyped] = useState("");
  const [addError, setAddError] = useState<string | null>(null);

  const addCategory = () => {
    const result = newTaxCategory(
      typed,
      rows.map((row) => row.category),
    );
    if (result.error !== undefined) {
      setAddError(result.error);
      return;
    }
    onRate(result.code, "");
    setTyped("");
    setAddError(null);
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="sm:overflow-hidden sm:rounded-control sm:border sm:border-line">
        <table className="block w-full border-collapse text-left text-sm sm:table">
          <thead className="hidden bg-surface-sunken text-xs text-text-secondary sm:table-header-group">
            <tr>
              <th className="px-3 py-2 font-semibold">Tax category</th>
              <th className="px-3 py-2 font-semibold">Used by</th>
              <th className="px-3 py-2 font-semibold">GST rate</th>
            </tr>
          </thead>
          <tbody className="block space-y-2.5 sm:table-row-group sm:space-y-0 sm:divide-y sm:divide-line">
            {rows.map((row) => (
              <tr
                key={row.category}
                className="block space-y-2 rounded-control border border-line bg-surface p-3 align-middle sm:table-row sm:space-y-0 sm:rounded-none sm:border-0 sm:p-0"
              >
                <td className="block border-b border-line/60 pb-2 sm:table-cell sm:border-b-0 sm:px-3 sm:py-2.5">
                  <span className="block font-semibold text-text">{categoryLabel(row.category)}</span>
                  <span className="block break-all font-mono text-xs text-text-muted">{row.category}</span>
                </td>
                <td className="flex flex-col gap-1 py-0.5 text-text-secondary sm:table-cell sm:px-3 sm:py-2.5">
                  <span className="text-xs font-semibold text-text-muted sm:hidden">Used by</span>
                  <div>
                    {row.usage ? (
                      <>
                        {row.usage.service_count}{" "}
                        {row.usage.service_count === 1 ? "service" : "services"}
                        {row.usage.crew_and_project_service_count > 0 ? (
                          <Badge tone="info" className="ml-1.5">
                            Crew &amp; projects
                          </Badge>
                        ) : null}
                        {row.usage.example_services.length > 0 ? (
                          <span className="mt-0.5 block text-xs text-text-muted sm:line-clamp-2">
                            e.g. {row.usage.example_services.join(", ")}
                          </span>
                        ) : null}
                      </>
                    ) : (
                      <span className="text-text-muted">No service uses this</span>
                    )}
                  </div>
                </td>
                <td className="flex items-center justify-between gap-3 pt-1 sm:table-cell sm:px-3 sm:py-2.5">
                  <span className="text-xs font-semibold text-text-muted sm:hidden">GST rate</span>
                  <div className="flex items-center gap-1">
                    <div className="relative w-24">
                      <Input
                        aria-label={`GST rate for ${categoryLabel(row.category)}`}
                        inputMode="decimal"
                        value={row.percent}
                        placeholder="—"
                        className="pr-7"
                        onChange={(event) => onRate(row.category, event.target.value)}
                      />
                      <span
                        aria-hidden
                        className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-sm text-text-muted"
                      >
                        %
                      </span>
                    </div>
                    {row.usage ? null : (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Remove ${categoryLabel(row.category)}`}
                        onClick={() => onRemove(row.category)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr className="block rounded-control border border-line bg-surface sm:table-row sm:rounded-none sm:border-0">
                <td colSpan={3} className="block px-3 py-3 text-text-muted sm:table-cell">
                  No tax categories yet. Add one below.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <Field
          label="Add a category no service uses yet"
          description="For example materials or transport, when they need a rate of their own."
          showOptional={false}
          error={addError ?? undefined}
          className="flex-1 min-w-[12rem]"
        >
          <Input
            value={typed}
            placeholder="materials"
            onChange={(event) => {
              setTyped(event.target.value);
              setAddError(null);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                addCategory();
              }
            }}
          />
        </Field>
        <Button size="sm" variant="outline" onClick={addCategory}>
          <Plus className="size-4" /> Add
        </Button>
      </div>
    </div>
  );
}

export interface CommercialPolicyEditorDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  draft: PolicyDraft;
  latestVersion: number | undefined;
  usage: readonly TaxCategoryUsage[];
  taxCategoriesPending: boolean;
  exampleCategoryCode: string;
  error: string | null;
  onUpdate: (patch: Partial<PolicyDraft>) => void;
  onRateChange: (category: string, percent: string) => void;
  onRemoveRate: (category: string) => void;
  onReset: () => void;
  onReview: () => void;
}

export function CommercialPolicyEditorDrawer({
  open,
  onOpenChange,
  draft,
  latestVersion,
  usage,
  taxCategoriesPending,
  exampleCategoryCode,
  error,
  onUpdate,
  onRateChange,
  onRemoveRate,
  onReset,
  onReview,
}: CommercialPolicyEditorDrawerProps) {
  const priced = draft.taxRates.filter((row) => row.category.trim() && row.percent.trim());
  const pricedOptions = priced.map((row) => ({
    value: row.category.trim(),
    label: `${categoryLabel(row.category.trim())} (${row.percent}%)`,
  }));
  const optionsWith = (current: string) =>
    current && !pricedOptions.some((option) => option.value === current)
      ? [...pricedOptions, { value: current, label: `${categoryLabel(current)} (no rate)` }]
      : pricedOptions;

  const liveExample = exampleCategoryCode
    ? priceExample(draft, { workPaise: EXAMPLE_WORK_PAISE, taxCategory: exampleCategoryCode })
    : null;

  return (
    <PolicyDrawer
      open={open}
      onOpenChange={onOpenChange}
      eyebrow="Crew & project jobs"
      title={`New version ${draft.version}`}
      description={`Starts from version ${latestVersion ?? "—"}. Change only what Finance approved; nothing changes until you activate it.`}
      size="xl"
      footer={
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-line bg-surface-sunken px-3 py-2 text-xs">
            <span className="font-medium text-text-secondary">
              Impact on {formatMoney(EXAMPLE_WORK_PAISE)} job:
            </span>
            {liveExample ? (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-semibold tabular-nums">
                <span className="text-text">
                  Customer <strong>{formatMoney(liveExample.customerPays)}</strong>
                </span>
                <span className="text-success-text">
                  Partner <strong>{formatMoney(liveExample.partnerReceives)}</strong>
                </span>
                <span className="text-info-text">
                  Vsolve <strong>{formatMoney(liveExample.vsolveKeeps)}</strong>
                </span>
              </div>
            ) : (
              <span className="text-text-muted">Fill in every percentage to preview</span>
            )}
          </div>

          {error ? (
            <p role="alert" className="text-xs font-medium text-danger-text sm:text-sm">
              {error}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button variant="ghost" size="sm" onClick={onReset}>
              Undo my changes
            </Button>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button variant="primary" onClick={onReview}>
                Review and activate version {draft.version}…
              </Button>
            </div>
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        <EditorSection
          title="Approval"
          hint="The Finance or legal sign-off for these numbers, and when they start."
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Approval reference" showOptional={false} required className="sm:col-span-2">
              <Input
                value={draft.approvalReference}
                placeholder="e.g. FIN-2026-14"
                maxLength={120}
                onChange={(event) => onUpdate({ approvalReference: event.target.value })}
              />
            </Field>
            <Field label="Takes effect" showOptional={false} required>
              <Input
                type="date"
                value={draft.effectiveFrom}
                onChange={(event) => onUpdate({ effectiveFrom: event.target.value })}
              />
            </Field>
            <Field label="Ends" description="Leave empty to keep it running.">
              <Input
                type="date"
                value={draft.effectiveUntil}
                onChange={(event) => onUpdate({ effectiveUntil: event.target.value })}
              />
            </Field>
          </div>
        </EditorSection>

        <EditorSection
          title="Commission"
          hint="Vsolve's share of each job, taken from what the partner is paid."
        >
          <PercentInput
            label="Commission"
            value={draft.commissionPercent}
            onChange={(value) => onUpdate({ commissionPercent: value })}
          />
          <Field label="Worked out on the" showOptional={false}>
            <ChoiceChips
              label="Commission is worked out on"
              name="commission-basis"
              options={toOptions(POLICY_BASIS, ["TAXABLE_VALUE", "PARTNER_QUOTE"])}
              value={draft.commissionBasis}
              onChange={(value) => onUpdate({ commissionBasis: value })}
            />
          </Field>
        </EditorSection>

        <EditorSection title="Platform fee" hint="A separate fee on each job, with GST on it.">
          <Field label="Who pays it" showOptional={false}>
            <ChoiceChips
              label="Who pays the platform fee"
              name="platform-fee-payer"
              options={toOptions(POLICY_FEE_PAYER, ["NONE", "CUSTOMER", "PARTNER"])}
              value={draft.platformFeeTreatment}
              onChange={(value) => onUpdate({ platformFeeTreatment: value })}
            />
          </Field>
          {draft.platformFeeTreatment !== "NONE" ? (
            <div className="flex flex-wrap gap-3">
              <PercentInput
                label="Fee"
                value={draft.platformFeePercent}
                onChange={(value) => onUpdate({ platformFeePercent: value })}
              />
              <PercentInput
                label="GST on the fee"
                value={draft.platformFeeTaxPercent}
                onChange={(value) => onUpdate({ platformFeeTaxPercent: value })}
              />
            </div>
          ) : null}
        </EditorSection>

        <EditorSection
          title="TDS"
          hint="Income tax Vsolve withholds from the partner's payout and pays to the government."
        >
          <Field label="Withhold" showOptional={false}>
            <ChoiceChips
              label="TDS is worked out on"
              name="withholding-basis"
              options={[
                { value: "NONE", label: "Off" },
                { value: "TAXABLE_VALUE", label: "On the price before GST" },
                { value: "PARTNER_QUOTE", label: "On the price including GST" },
              ]}
              value={draft.withholdingBasis}
              onChange={(value) =>
                onUpdate({
                  withholdingBasis: value,
                  withholdingPercent: value === "NONE" ? "0" : draft.withholdingPercent,
                })
              }
            />
          </Field>
          {draft.withholdingBasis !== "NONE" ? (
            <PercentInput
              label="TDS rate"
              value={draft.withholdingPercent}
              onChange={(value) => onUpdate({ withholdingPercent: value })}
            />
          ) : null}
        </EditorSection>

        <EditorSection
          title="GST rates"
          hint="One rate per tax category. The categories come from your services, so there is nothing to type but the percentage."
        >
          <Field label="Partner prices" showOptional={false}>
            <ChoiceChips
              label="GST and the partner's price"
              name="tax-basis"
              options={toOptions(POLICY_TAX_BASIS, ["EXCLUSIVE", "INCLUSIVE"])}
              value={draft.taxBasis}
              onChange={(value) => onUpdate({ taxBasis: value })}
            />
          </Field>
          {taxCategoriesPending ? (
            <p className="flex items-center gap-2 text-sm text-text-secondary">
              <Spinner size="sm" /> Loading tax categories…
            </p>
          ) : (
            <RateTable
              draft={draft}
              usage={usage}
              onRate={onRateChange}
              onRemove={onRemoveRate}
            />
          )}
        </EditorSection>

        <EditorSection
          title="Materials and extra charges"
          hint="Which GST rate each one is charged at. Only categories with a rate are offered."
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Materials" showOptional={false} required>
              <Select
                value={draft.materialTaxCategory}
                onChange={(event) => onUpdate({ materialTaxCategory: event.target.value })}
              >
                <option value="">Choose a rate…</option>
                {optionsWith(draft.materialTaxCategory).map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
            {CHARGE_CODES.map((code) => (
              <Field key={code} label={CHARGE_LABEL[code] ?? code} showOptional={false}>
                <Select
                  value={draft.chargeTaxCategories[code] ?? ""}
                  onChange={(event) =>
                    onUpdate({
                      chargeTaxCategories: {
                        ...draft.chargeTaxCategories,
                        [code]: event.target.value,
                      },
                    })
                  }
                >
                  <option value="">Not allowed on estimates</option>
                  {optionsWith(draft.chargeTaxCategories[code] ?? "").map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              </Field>
            ))}
          </div>
        </EditorSection>

        <EditorSection
          title="Who issues the invoice"
          hint="The supplier named on the tax invoice for each part of a job."
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {(
              [
                ["The work", "supplierOfRecord"],
                ["Materials", "materialSupplierOfRecord"],
                ["Site visits", "visitSupplierOfRecord"],
              ] as const
            ).map(([label, key]) => (
              <Field key={key} label={label} showOptional={false}>
                <ChoiceChips
                  label={`Who invoices ${label.toLowerCase()}`}
                  name={key}
                  layout="bar"
                  options={toOptions(POLICY_WHO, ["PARTNER", "VSOLVE"])}
                  value={draft[key]}
                  onChange={(value) => onUpdate({ [key]: value } as Partial<PolicyDraft>)}
                />
              </Field>
            ))}
          </div>
        </EditorSection>
      </div>
    </PolicyDrawer>
  );
}
