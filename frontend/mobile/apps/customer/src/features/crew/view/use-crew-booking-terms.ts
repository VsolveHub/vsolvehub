// Ported from frontend/apps/customer/features/crew/view/use-crew-booking-terms.ts
import { useBookingTerms, type BookingTermsDocument } from "@/features/legal/booking-terms";
import { useRequirement } from "@/features/requirement/queries";

/**
 * The documents to name beside a crew booking's Pay button: the platform terms plus the service
 * terms of the request's category, read from the request record the request screen has cached.
 */
export function useCrewBookingTerms(requirementId: string): BookingTermsDocument[] {
  const categorySlug = useRequirement(requirementId).data?.category_slug;
  return useBookingTerms(categorySlug ? [categorySlug] : []).data ?? [];
}
