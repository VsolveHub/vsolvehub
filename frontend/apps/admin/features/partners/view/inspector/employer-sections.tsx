"use client";

import type { Schemas } from "@vsolve/api-client";
import { describeError } from "@vsolve/query";
import { Button } from "@vsolve/ui";
import { useState, type ReactNode } from "react";

import { useSetEmployerCheck } from "@/features/partner-review/queries";
import {
  CATEGORIES,
  GST_SEARCH_URL,
  ID_TYPES,
  PROOFS,
  ROLES,
  SIZES,
  STRUCTURES,
  label,
} from "@/features/partner-review/view/employer-review-panel";

type Application = Schemas["OperationsPartnerApplicationDetail"];
type Check = Schemas["EmployerCheck"];

function Item({
  name,
  children,
  wide = false,
}: {
  name: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className={wide ? "sm:col-span-2" : undefined}>
      <dt className="text-text-secondary">{name}</dt>
      <dd className="min-w-0 break-words font-semibold text-text">{children}</dd>
    </div>
  );
}

/** Employer identity, GST details and automated hints, laid out as in the unified preview. */
export function EmployerDetailsSection({ application }: { application: Application }) {
  const employer = application.employer;
  const hints = application.employer_hints ?? [];
  const [copied, setCopied] = useState(false);
  if (!employer) return null;

  const business = employer.business;
  const individual = employer.hiring_as === "INDIVIDUAL";
  const pinned = business?.latitude && business.longitude;

  async function copyGstin(gstin: string) {
    try {
      await navigator.clipboard.writeText(gstin);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section
      aria-labelledby="employer-details-title"
      className="space-y-3 rounded-card border border-line bg-canvas p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3
          id="employer-details-title"
          className="text-xs font-bold uppercase tracking-wider text-text-secondary"
        >
          Employer details
        </h3>
        <span className="rounded-full border border-line bg-surface-sunken px-2.5 py-0.5 text-xs font-semibold text-text-secondary">
          {individual ? "Individual" : employer.hiring_as === "BUSINESS" ? "Business" : "Type not chosen"}
        </span>
      </div>

      <dl className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
        {business ? (
          <>
            <Item name="Shown on jobs as">
              {business.trade_name || business.legal_name || "Not given"}
            </Item>
            <Item name="Legal name">{business.legal_name || "Not given"}</Item>
          </>
        ) : (
          <Item name="Name">{application.display_name || "Not given"}</Item>
        )}
        {employer.poster_role ? (
          <Item name="Poster role">{label(ROLES, employer.poster_role)}</Item>
        ) : null}
        {business ? (
          <Item name="Industry · size">
            {[label(CATEGORIES, business.business_category), label(SIZES, business.company_size)]
              .filter(Boolean)
              .join(" · ") || "Not given"}
          </Item>
        ) : null}
        <Item name="ID they will upload">
          {label(ID_TYPES, employer.id_document_type) || "Not given"}
        </Item>
        {employer.email ? <Item name="Email">{employer.email}</Item> : null}
        {business?.legal_structure ? (
          <Item name="Legal structure">{label(STRUCTURES, business.legal_structure)}</Item>
        ) : null}
        {business?.business_proof_type ? (
          <Item name="Business proof">{label(PROOFS, business.business_proof_type)}</Item>
        ) : null}
        {individual ? (
          <Item name="Location" wide>
            {[employer.area, employer.city, employer.pin_code].filter(Boolean).join(", ") ||
              "Not given"}
          </Item>
        ) : null}
        {business ? (
          <Item name="Address" wide>
            {[business.address, business.area, business.city, business.state, business.pin_code]
              .filter(Boolean)
              .join(", ") || "Not given"}
          </Item>
        ) : null}
        {pinned && business ? (
          <Item name="Map pin">
            <a
              href={`https://www.google.com/maps?q=${business.latitude},${business.longitude}`}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-text-link hover:underline"
            >
              View on map
            </a>
          </Item>
        ) : null}
        {business?.website_url ? (
          <Item name="Website">
            <a
              href={business.website_url}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-text-link hover:underline"
            >
              {business.website_url}
            </a>
          </Item>
        ) : null}
        {business ? (
          <Item name="GST" wide>
            {business.gst_registered ? (
              <span className="mt-0.5 flex flex-wrap items-center gap-2">
                <span className="font-mono">{business.gstin}</span>
                <button
                  type="button"
                  aria-label="Copy GSTIN"
                  onClick={() => void copyGstin(business.gstin)}
                  className="text-xs font-semibold text-text-link hover:underline"
                >
                  {copied ? "Copied" : "Copy GSTIN"}
                </button>
                <a
                  href={GST_SEARCH_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-semibold text-text-link hover:underline"
                >
                  Open GST portal search ↗
                </a>
              </span>
            ) : (
              "No GST"
            )}
          </Item>
        ) : null}
      </dl>

      {hints.length > 0 ? (
        <div className="space-y-1.5 border-t border-line pt-2">
          <p className="text-xs font-bold text-text">Automated checks (“What we noticed”)</p>
          {hints.map((hint) => (
            <div
              key={hint.code}
              className={[
                "rounded-control border px-3 py-2 text-xs",
                hint.level === "WARN"
                  ? "border-warning-line bg-warning-surface text-warning-text"
                  : "border-success-line bg-success-surface text-success-text",
              ].join(" ")}
            >
              {hint.level === "WARN" ? "⚠ " : "✓ "}
              {hint.message}
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}

/** The employer checklist: Pass or Fail per check, with a required note on a fail. */
export function EmployerChecklistSection({
  application,
  canRecord,
}: {
  application: Application;
  canRecord: boolean;
}) {
  const checks = application.employer_checks ?? [];
  const record = useSetEmployerCheck();
  const [failing, setFailing] = useState<Check["code"] | null>(null);
  const [note, setNote] = useState("");

  if (application.track !== "EMPLOYER" || checks.length === 0) return null;

  function pass(code: Check["code"]) {
    setFailing(null);
    record.mutate({ applicationId: application.id, code, result: "PASS" });
  }

  function fail(code: Check["code"]) {
    record.mutate(
      { applicationId: application.id, code, result: "FAIL", note: note.trim() },
      { onSuccess: () => setFailing(null) },
    );
  }

  return (
    <section
      aria-labelledby="employer-checks-title"
      className="mt-4 space-y-3 rounded-card border border-line bg-canvas p-4"
    >
      <h4
        id="employer-checks-title"
        className="text-xs font-bold uppercase tracking-wider text-text-secondary"
      >
        Employer verification checklist
      </h4>
      {canRecord ? null : (
        <p className="text-xs text-text-secondary">Claim this application to record the checks.</p>
      )}
      <div className="space-y-2">
        {checks.map((check) => (
          <div
            key={check.code}
            className="rounded-control border border-line bg-surface p-3 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold text-text">{check.label}</p>
                <p className="mt-0.5 text-text-secondary">
                  {check.result === "PASS"
                    ? "Passed"
                    : check.result === "FAIL"
                      ? `Failed${check.note ? `: ${check.note}` : ""}`
                      : "Pending check"}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label={`Pass: ${check.label}`}
                  disabled={!canRecord || record.isPending}
                  onClick={() => pass(check.code)}
                  className={[
                    "rounded-control border px-2.5 py-1 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-45",
                    check.result === "PASS"
                      ? "border-success-line bg-success-surface text-success-text"
                      : "border-line bg-surface text-text hover:bg-surface-sunken",
                  ].join(" ")}
                >
                  Pass
                </button>
                <button
                  type="button"
                  aria-label={`Fail: ${check.label}`}
                  disabled={!canRecord || record.isPending}
                  onClick={() => {
                    setFailing(check.code);
                    setNote(check.result === "FAIL" ? check.note : "");
                  }}
                  className={[
                    "rounded-control border px-2.5 py-1 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-45",
                    check.result === "FAIL"
                      ? "border-danger-line bg-danger-surface text-danger-text"
                      : "border-line bg-surface text-text hover:bg-surface-sunken",
                  ].join(" ")}
                >
                  Fail
                </button>
              </div>
            </div>

            {failing === check.code ? (
              <div className="mt-3 space-y-2 rounded-control border border-line bg-canvas p-3">
                <label
                  htmlFor={`fail-note-${check.code}`}
                  className="block text-xs font-semibold text-text-secondary"
                >
                  Why did it fail?
                </label>
                <textarea
                  id={`fail-note-${check.code}`}
                  rows={2}
                  maxLength={480}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  className="w-full rounded-control border border-line bg-surface p-2 text-xs text-text focus:border-navy-700 focus:outline-none"
                />
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={note.trim().length === 0}
                    loading={record.isPending}
                    loadingLabel="Recording…"
                    onClick={() => fail(check.code)}
                  >
                    Record fail
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setFailing(null)}>
                    Cancel
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        ))}
      </div>

      {record.isError ? (
        <p role="alert" className="text-xs font-semibold text-danger-text">
          {describeError(record.error, "mutation").message}
        </p>
      ) : null}
    </section>
  );
}
