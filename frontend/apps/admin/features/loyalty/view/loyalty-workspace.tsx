"use client";

import { useState } from "react";

import type { StepUpSession } from "@/features/finance/queries";
import { StepUpGate } from "@/features/finance/view/step-up-gate";
import { ServiceTabs } from "@/features/money/service-tabs";

import { CouponsPanel } from "./coupons-panel";
import { EarnRulesPanel } from "./earn-rules-panel";
import { LoyaltyBoard } from "./loyalty-board";
import { ReferralProgramEditor } from "./referral-program-editor";
import { ReferralReviewQueue } from "./referral-review-queue";

const TABS = [
  { key: "settings", label: "Settings" },
  { key: "earn", label: "Earn rules" },
  { key: "program", label: "Referral program" },
  { key: "review", label: "Referral review" },
  { key: "coupons", label: "Coupons" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

export function LoyaltyWorkspace() {
  const [tab, setTab] = useState<TabKey>("settings");
  const [session, setSession] = useState<StepUpSession | null>(null);
  const [stepUpReason, setStepUpReason] = useState<string | null>(null);
  // Reject and reverse move value, so they sit behind the same step-up confirmation as refunds.
  // One customer's wallet and coin corrections are on their customer record.
  const needsStepUp = tab === "review";

  return (
    <div>
      <ServiceTabs tabs={TABS} active={tab} onChange={setTab} label="Wallet and loyalty sections" />

      {needsStepUp ? (
        <div className="mt-4">
          <StepUpGate
            session={session}
            reason={stepUpReason ?? undefined}
            onSteppedUp={(stepped) => {
              setSession(stepped);
              setStepUpReason(null);
            }}
          />
        </div>
      ) : null}

      <div className="mt-4">
        {tab === "settings" ? <LoyaltyBoard /> : null}
        {tab === "earn" ? <EarnRulesPanel /> : null}
        {tab === "program" ? <ReferralProgramEditor /> : null}
        {tab === "review" ? <ReferralReviewQueue onStepUpRequired={setStepUpReason} /> : null}
        {tab === "coupons" ? <CouponsPanel /> : null}
      </div>
    </div>
  );
}
