import type { Metadata } from "next";

import { PageHeader } from "@vsolve/ui";

import { CommercialPolicyWorkspace } from "@/features/commercial-policy/view/commercial-policy-workspace";

export const metadata: Metadata = {
  title: "Commission and tax",
  robots: { index: false, follow: false },
};

/** Every fee the platform charges, on one page, so a pricing change has one place to look. */
export default function CommercialPolicyPage() {
  return (
    <div className="flex w-full max-w-6xl flex-col gap-2">
      <PageHeader
        title="Commission and tax"
        description="What the platform charges, by service."
      />
      <CommercialPolicyWorkspace />
    </div>
  );
}
