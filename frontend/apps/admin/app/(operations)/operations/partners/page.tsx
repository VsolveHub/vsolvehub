import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { PageHeader, Button } from "@vsolve/ui";

import { PartnersWorkspace } from "@/features/partners/view/partners-workspace";

export const metadata: Metadata = { title: "All partners" };

export default function PartnersPage() {
  return (
    <div className="flex flex-col lg:-my-6 lg:h-[calc(100dvh-4rem)] lg:min-h-0 lg:pt-6">
      <div className="shrink-0">
        <PageHeader
          title="Partners"
          description="Find a Partner and read their record — application details, skills, coverage and history."
          actions={
            <Link href="/operations/partners/import" className="shrink-0">
              <Button className="whitespace-nowrap">Import Partners</Button>
            </Link>
          }
        />
      </div>
      <div className="flex min-h-0 flex-1 flex-col">
        <Suspense fallback={null}>
          <PartnersWorkspace />
        </Suspense>
      </div>
    </div>
  );
}
