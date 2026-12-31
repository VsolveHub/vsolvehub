import { DetailPage } from "@/features/shared-rides/view/parts";
import { SharedTripDetail } from "@/features/shared-rides/view/trip-detail";

export default async function OpsSharedTripPage({ params }: { params: Promise<{ rideId: string }> }) {
  const { rideId } = await params;
  return (
    <DetailPage tab="shared" back="Shared trips">
      <SharedTripDetail rideId={rideId} />
    </DetailPage>
  );
}
