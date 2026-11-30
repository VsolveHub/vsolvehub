import { ApiRequestError, request } from "@vsolve/api-client";
import { getApiClient, useAuthStore } from "@vsolve/mobile-core";
import { Badge, Button, EmptyState, ErrorState, Screen, Spinner, Text } from "@vsolve/mobile-ui";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Linking, View } from "react-native";

import { SUPPORT } from "@/lib/support";

import { STAGE_COPY, describeWindow, type TrackedBooking } from "./model";

/**
 * A booking's public status page in the app, opened from the link in its WhatsApp and SMS messages
 * (`https://www.vsolvehub.com/t/<code>`).
 *
 * It shows only what the messages already said — each visit, its time, where it stands, the
 * professional's first name — and works signed out, like a courier tracking link. Doing anything
 * to the booking goes through the signed-in booking page.
 */
export function BookingStatusScreen({ code }: { code: string }) {
  const router = useRouter();
  const signedIn = useAuthStore((state) => state.status) === "signedIn";
  const status = useQuery({
    queryKey: ["booking-status-link", code],
    queryFn: () =>
      request(() => getApiClient().GET("/api/v1/track/{code}/", { params: { path: { code } } })),
    refetchInterval: 60_000,
    retry: (count, error) => !(error instanceof ApiRequestError && error.status === 404) && count < 2,
  });

  if (status.isPending) {
    return (
      <Screen contentClassName="items-center justify-center p-6">
        <Spinner />
      </Screen>
    );
  }
  if (status.isError) {
    const gone = status.error instanceof ApiRequestError && status.error.status === 404;
    return (
      <Screen contentClassName="p-4">
        {gone ? (
          <EmptyState
            title="This link has expired"
            description="Booking links work until a week after the booking ends. Your bookings are always in the app."
          />
        ) : (
          <ErrorState
            title="We could not load this booking"
            message="Check your connection and try again."
            actionLabel="Try again"
            onAction={() => void status.refetch()}
          />
        )}
        <Button className="mt-4" variant="outline" onPress={() => router.replace("/activity" as never)}>
          Open my bookings
        </Button>
      </Screen>
    );
  }

  const booking: TrackedBooking = status.data;
  const manage = `/bookings/${booking.booking_group_id}`;

  return (
    <Screen scroll contentClassName="gap-3 px-4 pb-8 pt-4">
      <Text className="text-2xl font-extrabold text-navy-900">Your booking</Text>
      {booking.visits.map((visit, index) => {
        const stage = STAGE_COPY[visit.stage];
        return (
          <View key={`${visit.starts_at}-${index}`} className="gap-2 rounded-2xl border border-line bg-surface p-4">
            <View className="flex-row flex-wrap items-center gap-2">
              <Badge tone={stage.tone}>{stage.label}</Badge>
            </View>
            <Text className="text-base font-bold text-navy-900">{visit.service}</Text>
            <Text className="text-sm text-text-secondary">
              {describeWindow(visit.starts_at, visit.arrival_window_minutes)}
            </Text>
            {visit.professional_first_name ? (
              <Text className="text-sm text-text-secondary">
                Your professional: <Text className="font-semibold text-navy-900">{visit.professional_first_name}</Text>
              </Text>
            ) : null}
            <Text className="text-xs leading-relaxed text-text-muted">{stage.detail}</Text>
          </View>
        );
      })}

      <Button
        size="lg"
        block
        onPress={() =>
          signedIn
            ? router.replace(manage as never)
            : router.push(`/login?next=${encodeURIComponent(manage)}` as never)
        }
      >
        {signedIn ? "Manage this booking" : "Log in to manage this booking"}
      </Button>
      {SUPPORT.phone ? (
        <Button variant="outline" block onPress={() => void Linking.openURL(SUPPORT.phone!.telHref)}>
          Call support
        </Button>
      ) : null}
    </Screen>
  );
}
