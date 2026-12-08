import type { Metadata } from "next";

import { PartnerShell } from "@/features/session/partner-shell";
import { NewPropertyFlow } from "@/features/stays/view/property-create-form";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Add a property",
  robots: { index: false, follow: false },
};

/**
 * `/stays/new` — steps 1–5 of listing a property (type, name and area, about the place, what's
 * there, photos), one page each in registration's step frame. Saving on the last page creates
 * the property and continues at `/stays/properties/{id}/setup`.
 */
export default function NewStayPropertyPage() {
  return (
    <PartnerShell requirePartnerRole>
      <NewPropertyFlow />
    </PartnerShell>
  );
}
