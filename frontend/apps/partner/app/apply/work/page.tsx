import type { Metadata } from "next";

import { ListingStepGuard } from "@/features/application/view/listing-step-guard";
import { ApplicationEditor } from "@/features/application/view/application-editor";
import { WorkStep } from "@/features/application/view/work-step";
import { getWorkCatalog } from "@/features/catalog/queries";

export const metadata: Metadata = { title: "Work you do" };

/**
 * Every kind of work, as the photo tiles a customer taps. Team and project work asks a few
 * details next (`/apply/work/details`); where the partner works follows (`/apply/areas`).
 */
export default async function WorkPage() {
  const { mainCategories, services } = await getWorkCatalog();

  return (
    <ListingStepGuard redirectTo="/apply/about">
      <ApplicationEditor title="work.picker.title" description="work.picker.description">
        <WorkStep mainCategories={mainCategories} services={services} />
      </ApplicationEditor>
    </ListingStepGuard>
  );
}
