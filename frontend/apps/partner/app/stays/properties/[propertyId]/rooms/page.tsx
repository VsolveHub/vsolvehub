import { PartnerShell } from "@/features/session/partner-shell";
import { RoomsWorkspace } from "@/features/stays/view/rooms-workspace";

export const dynamic = "force-dynamic";
export const metadata = { title: "Rooms & availability", robots: { index: false, follow: false } };

export default async function PropertyRoomsPage({ params }: { params: Promise<{ propertyId: string }> }) {
  const { propertyId } = await params;
  return <PartnerShell requirePartnerRole><RoomsWorkspace propertyId={propertyId} /></PartnerShell>;
}
