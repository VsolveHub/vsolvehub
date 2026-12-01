import type { Metadata } from "next";

import { BookingStatusPage } from "@/features/tracking/booking-status-page";

// The status link as every message sends it: `https://www.vsolvehub.com/t?c=<code>`. Airtel's DLT
// whitelists a dynamic link by its fixed part ending in "?", so the code travels in the query.
// `&receipt=1` is the payment SMS: the same page, leading with the receipt. Never a redirect —
// Airtel rejects a whitelisted link that redirects.
export const metadata: Metadata = {
  title: "Your booking",
  robots: { index: false, follow: false },
};

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ c?: string | string[]; receipt?: string | string[] }>;
}) {
  const params = await searchParams;
  return <BookingStatusPage code={first(params.c)} showReceipt={first(params.receipt) === "1"} />;
}
