"use client";

import { ServiceTabs, useServiceTab } from "@/features/money/service-tabs";
import { WalletsPanel } from "@/features/wallets/view/wallets-panel";

import { CoinsPanel } from "./coins-panel";
import { CouponsPanel } from "./coupons-panel";
import { ReferralsPanel } from "./referrals-panel";

/** One tab per subject. Each has its totals, its list and its own rules, so there is no Settings tab. */
const TABS = [
  { key: "wallets", label: "Wallets" },
  { key: "coins", label: "V Coins" },
  { key: "referrals", label: "Referrals" },
  { key: "coupons", label: "Coupons" },
] as const;

export function LoyaltyWorkspace() {
  const [tab, setTab] = useServiceTab(TABS);
  return (
    <div>
      <ServiceTabs tabs={TABS} active={tab} onChange={setTab} label="Wallet and loyalty sections" />
      <div className="mt-4">
        {tab === "wallets" ? <WalletsPanel /> : null}
        {tab === "coins" ? <CoinsPanel /> : null}
        {tab === "referrals" ? <ReferralsPanel /> : null}
        {tab === "coupons" ? <CouponsPanel /> : null}
      </div>
    </div>
  );
}
