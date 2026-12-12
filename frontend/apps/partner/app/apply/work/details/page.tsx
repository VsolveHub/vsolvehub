import type { Metadata } from "next";

import { ApplicationEditor } from "@/features/application/view/application-editor";
import { ListingStepGuard } from "@/features/application/view/listing-step-guard";
import { WorkDetailsStep } from "@/features/application/view/work-details-step";
import { getWorkCatalog } from "@/features/catalog/queries";

export const metadata: Metadata = { title: "A few details" };

/** Team and project work's details, between "Work you do" and "Where you work". */
export default async function WorkDetailsPage() {
  const { services } = await getWorkCatalog();

  return (
    <ListingStepGuard redirectTo="/apply/about">
      <ApplicationEditor title="work.details.title" description="work.details.description">
        <WorkDetailsStep services={services} />
      </ApplicationEditor>
    </ListingStepGuard>
  );
}
