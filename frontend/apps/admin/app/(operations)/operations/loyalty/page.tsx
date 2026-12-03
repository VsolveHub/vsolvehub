import type { Metadata } from "next";
import { PageHeader } from "@vsolve/ui";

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
        description="Wallet limits, V Coins campaigns and the referral program. Changes apply without a deploy; referrals keep the terms that applied when the friend signed up."
      />
      <LoyaltyWorkspace />
    </div>
  );
}
