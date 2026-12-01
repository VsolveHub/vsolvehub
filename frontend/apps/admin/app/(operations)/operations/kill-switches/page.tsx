import type { Metadata } from "next";
import { PageHeader } from "@vsolve/ui";

import { SwitchBoard } from "@/features/kill-switches/view/switch-board";


export const metadata: Metadata = {
  title: "Kill switches",
  robots: { index: false, follow: false },
};

export default function KillSwitchesPage() {
  return (
    <div>
      <PageHeader
        title="Kill switches"
        description="Emergency operational circuit breakers across service areas, notifications, and payouts."
      />
      <SwitchBoard />
    </div>
  );
}
