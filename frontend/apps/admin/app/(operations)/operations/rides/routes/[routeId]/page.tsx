import { DetailPage } from "@/features/shared-rides/view/parts";
import { RouteDetail } from "@/features/shared-rides/view/routes";

export default async function OpsRoutePage({ params }: { params: Promise<{ routeId: string }> }) {
  const { routeId } = await params;
  return (
    <DetailPage tab="routes" back="Routes & fares">
      <RouteDetail routeId={routeId} />
    </DetailPage>
  );
}
