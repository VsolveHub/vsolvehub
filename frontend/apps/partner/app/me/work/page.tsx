import type { Metadata } from "next";

import { getWorkCatalog } from "@/features/catalog/queries";
import { PartnerShell } from "@/features/session/partner-shell";
import { MyWorkScreen } from "@/features/work-picker/view/my-work-screen";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "My work",
  robots: { index: false, follow: false },
};

/** Me › My work (`/me/work`): every group the Partner works in, and where each one stands. */
export default async function MyWorkPage() {
  const { services } = await getWorkCatalog();
  return (
    <PartnerShell requirePartnerRole>
      <MyWorkScreen services={services} />
    </PartnerShell>
  );
}
