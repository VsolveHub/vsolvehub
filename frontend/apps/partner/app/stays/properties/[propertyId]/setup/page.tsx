import { PartnerShell } from "@/features/session/partner-shell";
import { ListingSetup } from "@/features/stays/view/listing-setup";

export const dynamic = "force-dynamic";
export default async function SetupPage({ params, searchParams }: { params: Promise<{ propertyId: string }>; searchParams: Promise<{ step?: string }> }) {
  const { propertyId } = await params;
  const { step } = await searchParams;
  return <PartnerShell requirePartnerRole><ListingSetup propertyId={propertyId} startAtReview={step === "review"} /></PartnerShell>;
}
