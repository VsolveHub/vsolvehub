import type { Metadata } from "next";
import { PageHeader } from "@vsolve/ui";
import { Suspense } from "react";

import { LoyaltyWorkspace } from "@/features/loyalty/view/loyalty-workspace";

export const metadata: Metadata = {
  title: "Wallet and loyalty",
  robots: { index: false, follow: false },
};

export default function LoyaltyOperationsPage() {
  return (
    <div>
      <PageHeader
        title="Wallet and loyalty"
        description="Customer wallets, V Coins and referrals: who has what, and the rules behind them."
      />
      {/* Suspense: the workspace keeps its tab in the URL (`?tab=`). */}
      <Suspense fallback={null}>
        <LoyaltyWorkspace />
      </Suspense>
    </div>
  );
}
