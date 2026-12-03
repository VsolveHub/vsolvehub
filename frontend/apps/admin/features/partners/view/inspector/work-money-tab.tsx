"use client";

import type { Schemas } from "@vsolve/api-client";
import { Spinner } from "@vsolve/ui";

import { PartnerHours } from "@/features/partner-availability/view/partner-hours";
import { PartnerActivity } from "@/features/partners/view/partner-activity";
import { TaxProfileSection } from "@/features/partners/view/tax-profile";

type PartnerRecord = Schemas["OperationsPartnerDetail"];

export interface WorkMoneyTabProps {
  partnerId: string | null;
  partner: PartnerRecord | undefined;
  partnerLoading: boolean;
}

export function WorkMoneyTab({
  partnerId,
  partner,
  partnerLoading,
}: WorkMoneyTabProps) {
  if (!partnerId) {
    return (
      <div className="flex items-center gap-2 py-8 text-sm text-text-secondary">
        <Spinner size="sm" />
        Loading partner activity…
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-text-secondary">
          Money and work
        </h3>
        <PartnerActivity partnerId={partnerId} />
      </div>

      <section className="space-y-3 rounded-card border border-line bg-canvas p-4">
        <h3 className="text-xs font-bold uppercase tracking-wider text-text-secondary">
          Business and tax
        </h3>
        {partnerLoading ? (
          <div className="flex items-center gap-2 text-sm text-text-secondary">
            <Spinner size="sm" />
            Loading business profile…
          </div>
        ) : (
          <TaxProfileSection partnerId={partnerId} profile={partner?.business_profile} />
        )}
      </section>

      <div className="rounded-card border border-line bg-canvas p-4">
        <PartnerHours partnerId={partnerId} />
      </div>
    </div>
  );
}
