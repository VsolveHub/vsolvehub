import type { Metadata } from "next";

import { PartnerShell } from "@/features/session/partner-shell";
import { ListingSetup } from "@/features/stays/view/listing-setup";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "List your property",
  robots: { index: false, follow: false },
};

/** `/stays/properties/{id}/setup?step=…` — floors, rooms, visiting hours, then publish. */
export default async function SetupPage({ params }: { params: Promise<{ propertyId: string }> }) {
  const { propertyId } = await params;
  return (
    <PartnerShell requirePartnerRole>
      <ListingSetup propertyId={propertyId} />
    </PartnerShell>
  );
}
