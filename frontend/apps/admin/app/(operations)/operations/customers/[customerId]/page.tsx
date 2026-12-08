import type { Metadata } from "next";
import Link from "next/link";

import { CustomerRecord } from "@/features/customers/view/customer-record";

export const metadata: Metadata = { title: "Customer", robots: { index: false, follow: false } };

export default async function CustomerPage({ params }: { params: Promise<{ customerId: string }> }) {
  const { customerId } = await params;
  return (
    <div className="flex w-full min-w-0 flex-col gap-5 pb-8">
      <Link href="/operations/customers" className="inline-flex w-fit items-center gap-2 text-sm font-semibold text-text-secondary transition-colors hover:text-text-link">
        ← All customers
      </Link>
      <CustomerRecord customerId={customerId} />
    </div>
  );
}
