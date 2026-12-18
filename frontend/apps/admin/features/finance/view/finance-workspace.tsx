"use client";

import { useState } from "react";

import { RefundHealth } from "@/features/finance/view/refund-health";
import { FinancialAlerts } from "./financial-alerts";
import { RefundConsole } from "@/features/finance/view/refund-console";
import { CompactStepUpGate } from "@/features/finance/view/step-up-gate";
import type { StepUpSession } from "@/features/finance/queries";

export function FinanceWorkspace() {
  const [tab, setTab] = useState("refunds");
  const [session, setSession] = useState<StepUpSession | null>(null);
  const [reason, setReason] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-5">
      <nav aria-label="Finance tabs" className="flex gap-4">
        <button onClick={() => setTab("refunds")} aria-pressed={tab === "refunds"}>Refunds</button>
        <button onClick={() => setTab("alerts")} aria-pressed={tab === "alerts"}>Alerts</button>
      </nav>
      {tab === "alerts" ? <FinancialAlerts /> : <>
      <RefundHealth onAlerts={() => setTab("alerts")} />
      <CompactStepUpGate
        session={session}
        reason={reason ?? undefined}
        onSteppedUp={(stepped) => {
          setSession(stepped);
          setReason(null);
        }}
      />

      <RefundConsole onStepUpRequired={setReason} />
      </>}
    </div>
  );
}
