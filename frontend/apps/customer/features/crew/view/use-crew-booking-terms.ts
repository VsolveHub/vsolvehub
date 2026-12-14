"use client";

import { useBookingTerms, type BookingTermsDocument } from "@/features/legal/booking-terms";
import { useRequirement } from "@/features/requirement/queries";

/**
 * The documents to name beside a crew booking's Pay button: the platform terms plus the service
 * terms of the request's category. The request record is already cached by the request page, so
 * this is one small read on the booking-fee route and none on the request page.
 */
export function useCrewBookingTerms(requirementId: string): BookingTermsDocument[] {
  const categorySlug = useRequirement(requirementId).data?.category_slug;
  return useBookingTerms(categorySlug ? [categorySlug] : []).data ?? [];
}
