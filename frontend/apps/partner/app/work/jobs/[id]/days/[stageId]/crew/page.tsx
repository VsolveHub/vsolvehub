import type { Metadata } from "next";

import { PartnerShell } from "@/features/session/partner-shell";
import { CrewSelectionScreen } from "@/features/shift/view/crew-selection-screen";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Change crew",
  robots: { index: false, follow: false },
};

export default async function CrewSelectionPage({
  params,
}: {
  params: Promise<{ id: string; stageId: string }>;
}) {
  const { id, stageId } = await params;
  return (
    <PartnerShell requirePartnerRole>
      <CrewSelectionScreen engagementId={id} stageId={stageId} />
    </PartnerShell>
  );
}
