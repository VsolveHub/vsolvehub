import type { Metadata } from "next";
import { Suspense } from "react";

import { UnifiedPartnersWorkspace } from "@/features/partners/view/unified-partners-workspace";

export const metadata: Metadata = { title: "Partners" };

export default function PartnersPage() {
  return (
    <div className="space-y-4">
      <Suspense fallback={null}>
        <UnifiedPartnersWorkspace />
      </Suspense>
    </div>
  );
}
