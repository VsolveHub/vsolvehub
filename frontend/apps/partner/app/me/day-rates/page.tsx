import type { Metadata } from "next";

import { PartnerShell } from "@/features/session/partner-shell";
import { DayRatesScreen } from "@/features/day-rates/view/day-rates-screen";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "My day rates",
  robots: { index: false, follow: false },
};

/** "My day rates" (`/me/day-rates`), reached from the row under Contractor Crew on `/me`. */
export default function DayRatesPage() {
  return (
    <PartnerShell requirePartnerRole>
      <DayRatesScreen />
    </PartnerShell>
  );
}
