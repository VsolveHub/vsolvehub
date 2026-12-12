import type { Metadata } from "next";
import { Suspense } from "react";

import { getWorkCatalog } from "@/features/catalog/queries";
import { PartnerShell } from "@/features/session/partner-shell";
import { AddWorkScreen } from "@/features/work-picker/view/add-work-screen";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Add work",
  robots: { index: false, follow: false },
};

/**
 * Me › My work › Add work (`/me/work/add`): team and project work, straight into review.
 * `?fix=<group>` opens a group Operations sent back.
 */
export default async function AddWorkPage() {
  const { mainCategories, services } = await getWorkCatalog();
  return (
    <PartnerShell requirePartnerRole>
      <Suspense>
        <AddWorkScreen mainCategories={mainCategories} services={services} />
      </Suspense>
    </PartnerShell>
  );
}
