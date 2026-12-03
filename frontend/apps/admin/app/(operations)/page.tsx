import type { Metadata } from "next";

import { HomeDashboard } from "@/features/dashboard/home-dashboard";

export const metadata: Metadata = {
  title: "Home",
};

/**
 * Home answers three questions, in this order: how is the business doing, is anything broken or
 * waiting on me, and what are my own open cases. The sidebar stays the map of the console.
 */
export default function OperationsHomePage() {
  return <HomeDashboard />;
}
