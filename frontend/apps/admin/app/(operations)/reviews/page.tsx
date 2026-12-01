import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { Button, PageHeader } from "@vsolve/ui";
import { Users } from "lucide-react";
import { ApplicationsPage } from "@/features/partner-review/view/applications-page";

export const metadata: Metadata = { title: "Partner applications" };

/**
 * Partner application review.
 *
 * Queue and detail side by side on a wide screen, stacked on a narrow one. The
 * selected id lives in component state rather than the URL for now: a reviewer's
 * queue position is not something to share or bookmark, and putting an
 * application id in a shareable link is a small invitation to pass one around
 * outside the audited reveal flow.
 */
export default function ReviewsPage() {
  return (
    <div className="flex flex-col lg:-my-6 lg:h-[calc(100dvh-4rem)] lg:min-h-0 lg:pt-6">
      <div className="shrink-0">
        <PageHeader
          title="Partner applications"
          description="Verify partner KYC documents, inspect capabilities and trade coverage, request corrections, or approve partners to take work."
          actions={
            <Link href="/operations/partners" className="shrink-0">
              <Button variant="outline" size="sm" className="flex items-center gap-1.5 whitespace-nowrap">
                <Users className="h-4 w-4" />
                <span>All partners directory</span>
              </Button>
            </Link>
          }
        />
      </div>
      <div className="flex min-h-0 flex-1 flex-col">
        <Suspense fallback={null}>
          <ApplicationsPage />
        </Suspense>
      </div>
    </div>
  );
}

