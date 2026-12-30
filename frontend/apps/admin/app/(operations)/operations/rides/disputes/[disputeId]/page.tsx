import { DetailPage } from "@/features/shared-rides/view/parts";
import { DisputeDetail } from "@/features/shared-rides/view/disputes";

export default async function OpsDisputePage({ params }: { params: Promise<{ disputeId: string }> }) {
  const { disputeId } = await params;
  return (
    <DetailPage tab="disputes" back="Disputes">
      <DisputeDetail disputeId={disputeId} />
    </DetailPage>
  );
}
