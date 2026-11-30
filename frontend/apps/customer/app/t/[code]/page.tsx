import type { Metadata } from "next";

import { BookingStatusPage } from "@/features/tracking/booking-status-page";

// A booking's status link (`carts.tracking`): never indexed, never cached by a crawler.
export const metadata: Metadata = {
  title: "Your booking",
  robots: { index: false, follow: false },
};

export default async function Page({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <BookingStatusPage code={code} />;
}
