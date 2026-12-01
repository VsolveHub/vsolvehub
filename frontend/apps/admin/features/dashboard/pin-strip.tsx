"use client";

import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { hrefForMetric, humanize } from "./kind-dashboard";
import { useDashboardPreference, useDashboardAggregates, useUpdateDashboardPreference } from "./queries";
import { Button, ErrorState, formatMoney } from "@vsolve/ui";

const DEFAULT_PINS = ["open_cases", "collected_gmv_paise", "wallet_liability_paise", "active_partners"];

export function DashboardPinStrip() {
  const { data: pref, isLoading: prefLoading } = useDashboardPreference();
  const { data: businessData } = useDashboardAggregates("overview");
  const { data: customerData } = useDashboardAggregates("customer");
  const { data: vendorData } = useDashboardAggregates("vendor");
  const { data: bookingData } = useDashboardAggregates("booking");
  const updatePreference = useUpdateDashboardPreference();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string[]>([]);

  if (prefLoading) return null;

  const pins = pref?.pinned_tiles && pref.pinned_tiles.length > 0 ? pref.pinned_tiles : DEFAULT_PINS;

  const allData: Record<string, unknown> = {
    ...(businessData || {}),
    ...(customerData || {}),
    ...(vendorData || {}),
    ...(bookingData || {}),
  };
  // Only single numbers can be a tile; series and breakdowns belong to the dashboards. Pins that
  // are already saved stay choosable even if today's aggregates do not carry them.
  const choices = Array.from(
    new Set([...pins, ...Object.keys(allData).filter((key) => typeof allData[key] === "number")]),
  );

  const startEditing = () => {
    setDraft(pins);
    updatePreference.reset();
    setEditing(true);
  };

  const toggle = (key: string) =>
    setDraft((current) =>
      current.includes(key) ? current.filter((pin) => pin !== key) : [...current, key],
    );

  // Close only once the server has the new pins, so a refused save is not silently lost.
  const handleSave = () => updatePreference.mutate(draft, { onSuccess: () => setEditing(false) });

  return (
    <div className="mb-8 rounded-card border border-line bg-surface p-4 shadow-card sm:p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-xs font-bold uppercase tracking-wider text-text-muted">Pinned metrics</h2>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => (editing ? setEditing(false) : startEditing())}
          aria-expanded={editing}
        >
          {editing ? "Cancel" : "Edit pins"}
        </Button>
      </div>

      {editing ? (
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-sm text-text-secondary">
            Choose the numbers to keep at the top of Dashboards. {draft.length} selected.
          </legend>
          <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-3">
            {choices.map((key) => {
              const checked = draft.includes(key);
              return (
                <label
                  key={key}
                  className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-2 text-sm text-text hover:bg-surface"
                >
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-[var(--color-action)]"
                    checked={checked}
                    onChange={() => toggle(key)}
                  />
                  {humanize(key)}
                </label>
              );
            })}
          </div>
          {updatePreference.isError ? (
            <ErrorState
              inline
              title="We could not save your pins"
              message="Your pinned metrics are unchanged. Try again."
            />
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              onClick={handleSave}
              disabled={draft.length === 0}
              loading={updatePreference.isPending}
              loadingLabel="Saving"
            >
              Save pins
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setDraft(DEFAULT_PINS)}>
              Reset to default
            </Button>
          </div>
        </fieldset>
      ) : (
        <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 sm:gap-4 lg:grid-cols-4">
          {pins.map((pin: string) => {
            const rawValue = allData[pin];
            const isMoney = pin.includes("paise");
            // A pin with no figure today shows a dash, not a zero that reads as a real count.
            const displayValue =
              rawValue == null
                ? "—"
                : isMoney && typeof rawValue === "number"
                  ? formatMoney(rawValue, { showPaise: true })
                  : typeof rawValue === "number"
                    ? rawValue.toLocaleString("en-IN")
                    : String(rawValue);
            const href = hrefForMetric("", pin) ?? hrefForMetric("overview", pin);
            const className =
              "group flex flex-col justify-between rounded-control border border-line bg-surface-sunken/50 p-3.5 transition-all hover:border-line-strong hover:bg-surface hover:shadow-card sm:p-4";
            const body = (
              <>
                <div>
                  <span className="flex items-center justify-between gap-2 text-xs font-medium text-text-secondary">
                    <span className="truncate">{humanize(pin)}</span>
                    {href ? (
                      <ArrowUpRight
                        aria-hidden
                        className="h-3.5 w-3.5 shrink-0 text-text-muted transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-text-link"
                      />
                    ) : null}
                  </span>
                  <div className="mt-1.5 whitespace-nowrap text-lg font-bold tabular-nums text-text sm:text-xl" data-numeric>
                    {displayValue}
                  </div>
                </div>
                {href ? (
                  <span className="mt-2.5 text-xs font-semibold text-text-link">Open →</span>
                ) : null}
              </>
            );
            return href ? (
              <Link key={pin} href={href} className={className}>
                {body}
              </Link>
            ) : (
              <div key={pin} className={className}>
                {body}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
