import type { Metadata } from "next";
import { PageHeader } from "@vsolve/ui";

import { CustomerDirectory } from "@/features/customers/view/customer-directory";

export const metadata: Metadata = { title: "Customers", robots: { index: false, follow: false } };

export default function CustomersPage() {
  return (
    <div className="flex w-full min-w-0 flex-col gap-5 pb-8">
      <PageHeader
        title="Customers"
        description="Find a customer by mobile number or name, then see their bookings, money and cases."
      />
      <CustomerDirectory />
    </div>
  );
}
