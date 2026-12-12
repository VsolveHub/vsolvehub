"use client";

import { allDetailsComplete } from "@vsolve/query/partner-work-picker";

import type { OfferableService } from "@/features/catalog/queries";
import { WorkDetailsForm } from "@/features/work-picker/view/work-details-form";

import { useApplicationEditor, useProceedDisabled } from "./application-editor";

/**
 * Team work and visit-then-quote: the few details Operations needs, once per group.
 *
 * Saved with the draft like every other step; the server checks they are complete when the
 * application is sent.
 */
export function WorkDetailsStep({ services }: { services: readonly OfferableService[] }) {
  const { draft, update, isReadOnly } = useApplicationEditor();

  useProceedDisabled(!allDetailsComplete(draft.workRequests, services));

  return (
    <WorkDetailsForm
      workRequests={draft.workRequests}
      services={services}
      disabled={isReadOnly}
      onChange={(workRequests) => update({ workRequests })}
      insuranceHref="/apply/insurance"
    />
  );
}
