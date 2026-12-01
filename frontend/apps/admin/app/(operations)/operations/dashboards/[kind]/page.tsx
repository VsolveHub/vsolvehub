import { Metadata } from "next";

import { DashboardTabs } from "../../../../../features/dashboard/dashboard-tabs";
import { DashboardView } from "../../../../../features/dashboard/kind-dashboard";
import { DashboardPinStrip } from "../../../../../features/dashboard/pin-strip";

export const metadata: Metadata = {
  title: "Dashboard",
};

export default async function DashboardPage(props: { params: Promise<{ kind: string }> }) {
  const params = await props.params;
  return (
    <div className="flex w-full flex-col gap-6">
      <DashboardTabs />
      <DashboardPinStrip />
      <DashboardView kind={params.kind} />
    </div>
  );
}
