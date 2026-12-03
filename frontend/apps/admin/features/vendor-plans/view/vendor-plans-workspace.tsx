"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Card,
  ErrorState,
  Field,
  Input,
  Select,
  Spinner,
  Textarea,
  cn,
  formatMoney,
} from "@vsolve/ui";
import { useMemo, useState } from "react";

import {
  PREMIUM_CAPABILITIES,
  capabilityCodes,
  createOpsVendorPlan,
  fetchOpsVendorPlans,
  paiseToRupeeInput,
  rupeesToPaise,
  updateOpsVendorPlan,
  type OpsVendorPlan,
  type VendorPlanWrite,
} from "../queries";

const EMPTY_FORM = {
  serviceId: "",
  code: "",
  name: "",
  priceRupees: "",
  durationDays: "30",
  maxActiveListings: "3",
  premiumPriceRupees: "",
  details: "",
  capabilities: [] as string[],
  isActive: true,
};

function formFromPlan(plan: OpsVendorPlan) {
  return {
    serviceId: plan.service ?? "",
    code: plan.code,
    name: plan.name,
    priceRupees: paiseToRupeeInput(plan.price_paise),
    durationDays: String(plan.duration_days),
    maxActiveListings: String(plan.max_active_listings),
    premiumPriceRupees: paiseToRupeeInput(plan.premium_price_paise),
    details: plan.details ?? "",
    capabilities: capabilityCodes(plan.premium_capabilities),
    isActive: plan.is_active,
  };
}

export function VendorPlansWorkspace() {
  const queryClient = useQueryClient();
  const catalog = useQuery({
    queryKey: ["ops", "vendor-plans"],
    queryFn: fetchOpsVendorPlans,
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [serviceFilter, setServiceFilter] = useState("ALL");
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);

  const selected = useMemo(
    () => catalog.data?.plans.find((plan) => plan.id === selectedId) ?? null,
    [catalog.data?.plans, selectedId],
  );

  const visiblePlans = useMemo(() => {
    const plans = catalog.data?.plans ?? [];
    if (serviceFilter === "ALL") return plans;
    if (serviceFilter === "GLOBAL") return plans.filter((plan) => !plan.service);
    return plans.filter((plan) => plan.service === serviceFilter);
  }, [catalog.data?.plans, serviceFilter]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const pricePaise = rupeesToPaise(form.priceRupees);
      const premiumPaise = rupeesToPaise(form.premiumPriceRupees);
      const duration = Number(form.durationDays);
      const maxListings = Number(form.maxActiveListings);
      if (pricePaise == null || premiumPaise == null) {
        throw new Error("Enter plan price and premium add-on price in rupees.");
      }
      if (!form.name.trim()) {
        throw new Error("Enter a plan name.");
      }
      if (!Number.isInteger(duration) || duration < 1) {
        throw new Error("Duration must be a whole number of days.");
      }
      if (!Number.isInteger(maxListings) || maxListings < 1) {
        throw new Error("Max live listings must be a whole number.");
      }
      const body: VendorPlanWrite = {
        service: form.serviceId || null,
        name: form.name.trim(),
        price_paise: pricePaise,
        duration_days: duration,
        max_active_listings: maxListings,
        premium_capabilities: form.capabilities,
        premium_price_paise: premiumPaise,
        details: form.details.trim(),
        is_active: form.isActive,
      };
      if (selected) {
        return updateOpsVendorPlan(selected.id, body);
      }
      if (!form.code.trim()) {
        throw new Error("New plans need a unique code.");
      }
      return createOpsVendorPlan({ ...body, code: form.code.trim() });
    },
    onSuccess: (plan) => {
      setFormError(null);
      setSelectedId(plan.id);
      setForm(formFromPlan(plan));
      void queryClient.invalidateQueries({ queryKey: ["ops", "vendor-plans"] });
    },
    onError: (error: unknown) => {
      setFormError(error instanceof Error ? error.message : "Could not save this plan.");
    },
  });

  if (catalog.isPending) {
    return <Spinner />;
  }
  if (catalog.isError || !catalog.data) {
    return (
      <ErrorState
        severity="warning"
        title="Vendor plans could not be loaded"
        message="Operations access is required to configure subscription plans per service."
      />
    );
  }

  return (
    <div className="mt-6 grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)] lg:items-start">
      <Card padding="md" className="min-w-0">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-bold text-text">Plans by service</h2>
            <p className="mt-1 text-sm leading-5 text-text-secondary">
              A blank service applies the plan to every listing service. Premium placement stays an
              add-on on the plan that lists it.
            </p>
          </div>
          <div className="w-full shrink-0 sm:w-48">
            <Select
              aria-label="Filter plans by service"
              value={serviceFilter}
              onChange={(event) => setServiceFilter(event.target.value)}
              className="min-h-10 border-line py-2 text-sm shadow-2xs hover:border-line-strong sm:min-h-9 sm:py-1.5"
            >
              <option value="ALL">All plans</option>
              <option value="GLOBAL">All services</option>
              {catalog.data.services.map((service) => (
                <option key={service.id} value={service.id}>
                  {service.name}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <ul className="mt-4 flex flex-col gap-2">
          {visiblePlans.length === 0 ? (
            <li className="rounded-control border border-line bg-surface-sunken/50 px-4 py-6 text-center text-sm text-text-secondary">
              No plans match this filter yet.
            </li>
          ) : (
            visiblePlans.map((plan) => {
              const active = plan.id === selectedId;
              return (
                <li key={plan.id}>
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setSelectedId(plan.id);
                      setForm(formFromPlan(plan));
                      setFormError(null);
                    }}
                    className={cn(
                      "flex w-full items-start justify-between gap-3 rounded-control border px-3.5 py-3 text-left transition-colors",
                      "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring",
                      active
                        ? "border-action-line bg-action-surface"
                        : "border-line bg-surface hover:border-line-strong hover:bg-surface-hover",
                    )}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-text">{plan.name}</span>
                        <span className="rounded bg-surface-sunken px-1.5 py-0.5 font-mono text-xs font-medium text-text-muted">
                          {plan.code}
                        </span>
                        {!plan.is_active ? <Badge tone="neutral">Inactive</Badge> : null}
                      </div>
                      <p className="mt-1 text-xs text-text-secondary">
                        {plan.service_name ?? "All services"} · {plan.duration_days} days ·{" "}
                        {plan.max_active_listings} live posts
                      </p>
                    </div>
                    <div className="shrink-0 text-right tabular-nums" data-numeric>
                      <span className="block text-sm font-bold text-text">
                        {formatMoney(plan.price_paise)}
                      </span>
                      {plan.premium_price_paise > 0 ? (
                        <span className="mt-0.5 block text-xs text-text-muted">
                          +{formatMoney(plan.premium_price_paise)} boost
                        </span>
                      ) : null}
                    </div>
                  </button>
                </li>
              );
            })
          )}
        </ul>
      </Card>

      <Card padding="md" className="min-w-0">
        <div className="flex items-center justify-between gap-3 border-b border-line pb-3">
          <h2 className="text-base font-bold text-text">{selected ? "Edit plan" : "New plan"}</h2>
          <Button
            size="sm"
            variant="outline"
            className="min-h-9"
            onClick={() => {
              setSelectedId(null);
              setForm(EMPTY_FORM);
              setFormError(null);
            }}
          >
            New
          </Button>
        </div>

        <form
          className="mt-4 grid gap-3.5"
          onSubmit={(event) => {
            event.preventDefault();
            saveMutation.mutate();
          }}
        >
          <Field label="Service" showOptional={false}>
            <Select
              value={form.serviceId}
              onChange={(event) => setForm((current) => ({ ...current, serviceId: event.target.value }))}
            >
              <option value="">All services</option>
              {catalog.data.services.map((service) => (
                <option key={service.id} value={service.id}>
                  {service.subcategory_name} — {service.name}
                </option>
              ))}
            </Select>
          </Field>
          {!selected ? (
            <Field label="Code" showOptional={false}>
              <Input
                value={form.code}
                onChange={(event) => setForm((current) => ({ ...current, code: event.target.value }))}
              />
            </Field>
          ) : null}
          <Field label="Name" showOptional={false}>
            <Input
              value={form.name}
              onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Plan price (₹)" showOptional={false}>
              <Input
                inputMode="decimal"
                value={form.priceRupees}
                onChange={(event) =>
                  setForm((current) => ({ ...current, priceRupees: event.target.value }))
                }
              />
            </Field>
            <Field label="Premium add-on (₹)" showOptional={false}>
              <Input
                inputMode="decimal"
                value={form.premiumPriceRupees}
                onChange={(event) =>
                  setForm((current) => ({ ...current, premiumPriceRupees: event.target.value }))
                }
              />
            </Field>
            <Field label="Duration (days)" showOptional={false}>
              <Input
                inputMode="numeric"
                value={form.durationDays}
                onChange={(event) =>
                  setForm((current) => ({ ...current, durationDays: event.target.value }))
                }
              />
            </Field>
            <Field label="Max live listings" showOptional={false}>
              <Input
                inputMode="numeric"
                value={form.maxActiveListings}
                onChange={(event) =>
                  setForm((current) => ({ ...current, maxActiveListings: event.target.value }))
                }
              />
            </Field>
          </div>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-semibold text-text">Premium capabilities</legend>
            {PREMIUM_CAPABILITIES.map((capability) => (
              <label
                key={capability.code}
                className="flex cursor-pointer items-start gap-2.5 rounded-control border border-line bg-surface-sunken/40 px-3 py-2 text-sm text-text transition-colors hover:bg-surface-sunken/80"
              >
                <input
                  type="checkbox"
                  checked={form.capabilities.includes(capability.code)}
                  className="mt-0.5 size-4 shrink-0 rounded accent-action"
                  onChange={(event) => {
                    setForm((current) => ({
                      ...current,
                      capabilities: event.target.checked
                        ? [...current.capabilities, capability.code]
                        : current.capabilities.filter((code) => code !== capability.code),
                    }));
                  }}
                />
                <span className="leading-snug">{capability.label}</span>
              </label>
            ))}
          </fieldset>
          <Field label="Additional details">
            <Textarea
              value={form.details}
              onChange={(event) => setForm((current) => ({ ...current, details: event.target.value }))}
              rows={4}
            />
          </Field>
          <label className="flex cursor-pointer items-center gap-2.5 rounded-control border border-line bg-surface-sunken/40 px-3 py-2.5 text-sm font-medium text-text transition-colors hover:bg-surface-sunken/80">
            <input
              type="checkbox"
              checked={form.isActive}
              className="size-4 shrink-0 rounded accent-action"
              onChange={(event) =>
                setForm((current) => ({ ...current, isActive: event.target.checked }))
              }
            />
            <span>Active — partners can buy this plan</span>
          </label>
          {formError ? (
            <p role="alert" className="text-sm font-medium text-danger-text">
              {formError}
            </p>
          ) : null}
          <Button type="submit" className="min-h-11" loading={saveMutation.isPending}>
            {selected ? "Save plan" : "Create plan"}
          </Button>
        </form>
      </Card>
    </div>
  );
}
