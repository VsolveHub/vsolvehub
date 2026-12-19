import { Sparkles } from "lucide-react";

/** Marks a property whose owner pays for a featured slot. Shown on cards in every sort. */
export function FeaturedTag() {
  return (
    <span className="mr-1.5 inline-flex items-center gap-0.5 rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 align-middle text-[10.5px] font-bold uppercase tracking-wide text-amber-800">
      <Sparkles className="size-3" aria-hidden />
      Featured
    </span>
  );
}

/** Card border for a featured property, so it stands out in the list. */
export const FEATURED_CARD_CLASS = "border-amber-300 ring-1 ring-amber-200";
