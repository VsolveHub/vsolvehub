// Ported from frontend/apps/customer/features/bookings/view/next-step-bar.tsx
import { useQueries } from "@tanstack/react-query";
import { COLOR_TOKENS, Text, cn } from "@vsolve/mobile-ui";
import { useServerCountdown } from "@vsolve/query/native";
import { Link } from "expo-router";
import { AlertCircle, ChevronRight, Star } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { ratingsQuery } from "@/features/ratings/queries";
import { canShowVisitFeedback } from "@/features/ratings/view/visit-feedback-form";
import { visitQuery, type Visit } from "@/features/visit/queries";

import { holdDeadline, isPaidGroup } from "../model/booking-phase";
import { nextStepText, nextSteps } from "../model/next-step";
import type { BookingGroup } from "../queries";

/**
 * One line at the top of the booking page: the most urgent thing the customer has to do, and a
 * link to the exact place to do it. Nothing to do renders nothing.
 *
 * The visit and ratings reads are the same cached queries the page's cards and the feedback
 * sheet already use, so the bar adds no requests and no polling of its own.
 *
 * Named `NextStepBar` because the kit's `ActionBar` is the sticky bottom bar.
 */
export function NextStepBar({ group }: { readonly group: BookingGroup }) {
  const paid = isPaidGroup(group);
  const bookingIds = group.units
    .map((unit) => unit.booking_id)
    .filter((id): id is string => paid && id !== null);
  const rateable = group.units
    .filter((unit) =>
      canShowVisitFeedback({
        bookingId: unit.booking_id,
        isPaid: paid,
        unitStatus: unit.status,
        bookingStatus: unit.booking_status,
      }),
    )
    .map((unit) => unit.booking_id)
    .filter((id): id is string => id !== null);

  const visitReads = useQueries({ queries: bookingIds.map((id) => visitQuery(id)) });
  const ratingReads = useQueries({ queries: rateable.map((id) => ratingsQuery("booking", id, true)) });
  const countdown = useServerCountdown(holdDeadline(group), 1000);

  const visits: Record<string, Visit | undefined> = {};
  bookingIds.forEach((id, index) => {
    visits[id] = visitReads[index]?.data;
  });
  const canRate: Record<string, boolean | undefined> = {};
  rateable.forEach((id, index) => {
    canRate[id] = ratingReads[index]?.data?.can_rate;
  });

  const steps = nextSteps({ group, visits, canRate, holdEnded: countdown?.isExpired === true });
  const first = steps[0];
  if (!first) return null;

  const text = nextStepText(first, countdown && !countdown.isExpired ? countdown.display : null);
  const more = steps.length - 1;
  const quiet = first.code === "RATE";
  const Icon = quiet ? Star : AlertCircle;
  const ink = quiet ? COLOR_TOKENS.text : COLOR_TOKENS.warningText;

  return (
    <Link href={first.href as never} asChild>
      <Pressable
        testID="next-step-bar"
        accessibilityRole="link"
        accessibilityLabel={more > 0 ? `${text}, and ${more} more to do` : text}
        className={cn(
          "min-h-12 w-full flex-row items-center gap-3 rounded-card border px-4 py-3 active:opacity-80",
          quiet ? "border-line bg-surface-sunken" : "border-warning-line bg-warning-surface",
        )}
      >
        <Icon size={20} color={ink} />
        <Text className={cn("flex-1 text-sm font-semibold leading-snug", quiet ? "text-text" : "text-warning-text")}>
          {text}
        </Text>
        {more > 0 ? (
          <View className="rounded-full bg-surface px-2 py-0.5">
            <Text className="text-xs font-semibold text-text">+{more}</Text>
          </View>
        ) : null}
        <ChevronRight size={20} color={ink} />
      </Pressable>
    </Link>
  );
}
