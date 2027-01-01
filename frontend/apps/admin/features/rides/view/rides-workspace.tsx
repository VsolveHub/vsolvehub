"use client";

import { Car } from "lucide-react";

import { ServiceTabs, useServiceTab } from "@/features/money/service-tabs";
import { useSharedCounts } from "@/features/shared-rides/ops-queries";
import { DisputesTab } from "@/features/shared-rides/view/disputes";
import { ReportsTab } from "@/features/shared-rides/view/reports";
import { RoutesTab } from "@/features/shared-rides/view/routes";
import { SharedRules } from "@/features/shared-rides/view/shared-rules";
import { SosTab } from "@/features/shared-rides/view/sos";
import { SharedTripList } from "@/features/shared-rides/view/trip-list";

import { CaptainsList } from "./captains-list";
import { DailyFee } from "./daily-fee";
import { RateCards } from "./rate-cards";
import { RideList } from "./ride-list";

const TABS = [
  { key: "rides", label: "Rides" },
  { key: "shared", label: "Shared trips" },
  { key: "sos", label: "SOS" },
  { key: "disputes", label: "Disputes" },
  { key: "reports", label: "Reports" },
  { key: "captains", label: "Captains" },
  { key: "rate-cards", label: "Rate cards" },
  { key: "routes", label: "Routes & fares" },
  { key: "shared-rules", label: "Shared rules" },
  { key: "daily-fee", label: "Daily fee" },
] as const;

/** Operations › Rides: live and past rides, the SOS queue and the captains (brief §5.11). */
export function RidesWorkspace() {
  const [tab, setTab] = useServiceTab(TABS);
  const counts = useSharedCounts().data;

  return (
    // The console already pads the page, and Operations asked for Rides to read larger.
    <div className="flex w-full flex-col gap-6 [zoom:1.1]">
      <div>
        <div className="flex items-center gap-2">
          <Car className="size-6 text-brand-600" aria-hidden />
          <h1 className="text-2xl font-bold text-navy-900">Rides</h1>
        </div>
        <p className="mt-1 text-sm text-text-secondary">
          Watch live rides and shared trips, answer SOS alerts, settle disputes, and set fares and rules.
        </p>
      </div>

      <ServiceTabs tabs={TABS} active={tab} onChange={setTab} label="Rides sections" counts={counts} urgent="sos" />

      {tab === "rides" ? <RideList /> : null}
      {tab === "shared" ? <SharedTripList /> : null}
      {tab === "sos" ? <SosTab /> : null}
      {tab === "disputes" ? <DisputesTab /> : null}
      {tab === "reports" ? <ReportsTab /> : null}
      {tab === "captains" ? <CaptainsList /> : null}
      {tab === "routes" ? <RoutesTab /> : null}
      {tab === "shared-rules" ? <SharedRules /> : null}
      {tab === "rate-cards" ? <RateCards /> : null}
      {tab === "daily-fee" ? <DailyFee /> : null}
    </div>
  );
}
