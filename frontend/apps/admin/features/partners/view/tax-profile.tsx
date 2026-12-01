"use client";

import type { Schemas } from "@vsolve/api-client";
import { friendlyErrorMessage } from "@vsolve/query";
import { Button } from "@vsolve/ui";
import { useState } from "react";

import { useVerifyTaxProfile } from "@/features/partners/queries";

const BUSINESS_TYPE: Record<string, string> = {
  INDIVIDUAL: "Individual",
  WORKFORCE_AGENCY: "Workforce agency",
  PROJECT_VENDOR: "Project vendor",
  EMPLOYER: "Employer",
  RENTAL_OWNER: "Rental owner",
  PROPERTY_HOST: "Property host",
};

/** GSTIN state codes are the first two digits. Exported for tests. */
export function stateCodeFromGstin(gstin: string | null | undefined): string {
  const head = (gstin ?? "").slice(0, 2);
  return /^\d{2}$/.test(head) ? head : "";
}

/**
 * The Partner's business identity and the one decision Operations takes on it: the GSTIN was
 * checked against the GST portal. Invoices carry it only after this.
 */
export function TaxProfileSection({
  partnerId,
  profile,
}: {
  partnerId: string;
  profile: Schemas["PartnerBusinessProfile"] | null | undefined;
}) {
  const verify = useVerifyTaxProfile(partnerId);
  const [stateCode, setStateCode] = useState(
    () => profile?.registered_state_code || stateCodeFromGstin(profile?.gstin),
  );

  if (!profile) {
    return (
      <p className="text-xs text-text-secondary">
        No business details filled in (individual account).
      </p>
    );
  }

  const verified = Boolean(profile.gstin_verified_at);
  return (
    <div className="space-y-3">
      <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
        <div>
          <dt className="text-text-secondary">Type</dt>
          <dd className="font-semibold text-text">
            {BUSINESS_TYPE[profile.business_type ?? ""] ?? profile.business_type}
          </dd>
        </div>
        <div>
          <dt className="text-text-secondary">Legal name</dt>
          <dd className="font-semibold text-text">{profile.legal_name || "—"}</dd>
        </div>
        <div>
          <dt className="text-text-secondary">GSTIN</dt>
          <dd className="font-mono font-semibold text-text">
            {profile.gst_registered ? profile.gstin || "Missing" : "Not GST registered"}
          </dd>
        </div>
        <div>
          <dt className="text-text-secondary">Registration no.</dt>
          <dd className="font-semibold text-text">{profile.registration_number || "—"}</dd>
        </div>
      </dl>
      {profile.gst_registered && profile.gstin ? (
        verified ? (
          <span className="inline-flex items-center rounded-full border border-success-line bg-success-surface px-3 py-1 text-xs font-semibold text-success-text">
            ✓ GSTIN verified{" "}
            {new Intl.DateTimeFormat("en-IN", {
              month: "short",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
              timeZone: "Asia/Kolkata",
            }).format(new Date(profile.gstin_verified_at as string))}
          </span>
        ) : (
          <div className="flex flex-wrap items-end gap-2 rounded-control border border-line bg-surface p-3">
            <p className="w-full text-xs text-text-secondary">
              Check the GSTIN &amp; legal name on the GST portal, then verify state code:
            </p>
            <div>
              <label
                htmlFor="gst-state-input"
                className="mb-1 block text-xs font-semibold text-text-secondary"
              >
                State code
              </label>
              <input
                id="gst-state-input"
                type="text"
                value={stateCode}
                maxLength={8}
                className="h-8 w-20 rounded-control border border-line bg-canvas px-2 font-mono text-xs font-semibold text-text focus:border-navy-700 focus:outline-none"
                onChange={(event) =>
                  setStateCode(event.target.value.replace(/[^0-9a-z]/gi, "").toUpperCase())
                }
              />
            </div>
            <Button size="sm" loading={verify.isPending} onClick={() => verify.mutate(stateCode)}>
              Mark GSTIN verified
            </Button>
            {verify.isError ? (
              <p role="alert" className="w-full text-xs text-danger-text">
                {friendlyErrorMessage(verify.error)}
              </p>
            ) : null}
          </div>
        )
      ) : null}
    </div>
  );
}
