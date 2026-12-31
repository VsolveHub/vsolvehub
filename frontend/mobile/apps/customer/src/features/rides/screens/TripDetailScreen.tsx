import { Badge, COLOR_TOKENS, Text } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Info } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { ActivityIndicator, Linking, Pressable, ScrollView, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { MainButton, Panel as Card } from "@/features/pickup-drop";
import { talkToUsUrl } from "@/lib/support";

import { timeLabel, tripTime } from "../later";
import { parcelCopy } from "../parcel/model";
import { rideKey, useRide, type Ride } from "../queries";
import { rideStatus } from "../ride-status";
import { NO_CAPTAIN_TEXT, cancelledText } from "../ride-stage";
import { sameTripParams } from "../trip-params";
import { VEHICLES } from "../vehicles";
import { RideMap } from "./RideMap";
import { CaptainCard, FareCard, RatedStars, ReviewSheet, StopList, TextLink } from "./ride-parts";

/** The date and time as support reads them, with the year: only for the help message. */
function stamp(iso: string | null | undefined): string | null {
  return iso ? new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : null;
}

/** The preview's map height on this page: 62% of the screen's width, between 193 and 288. */
function mapHeight(width: number): number {
  return Math.min(288, Math.max(193, Math.round(width * 0.62)));
}

/** What a trip that ended without its rider says, the same words as its finished page. */
function endNote(ride: Ride): string | null {
  if (ride.state !== "CANCELLED" && ride.state !== "NO_CAPTAIN_FOUND") return null;
  if (ride.kind === "PARCEL") return parcelCopy(ride, "").detail;
  return ride.state === "NO_CAPTAIN_FOUND" ? NO_CAPTAIN_TEXT : cancelledText(ride.cancelled_by);
}

/** The preview's line: a label on the left, its value on the right; they wrap with large text. */
function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View className="flex-row flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <Text className="text-sm text-text">{label}</Text>
      {typeof children === "string" ? <Text className="text-sm font-bold text-text">{children}</Text> : children}
    </View>
  );
}

function Panel({ children }: { children: ReactNode }) {
  return <Card padding="sm">{children}</Card>;
}

/**
 * A finished trip, as the V3 preview's trip page (DECISIONS.md V23, V27): the route map, what it
 * was with its status and when it was booked, why it ended early, who drove, the route as places
 * (each its name and one line, the whole address on a tap) with when it was picked up and dropped,
 * the fare with how it was paid, who sent and received a parcel, and the rider's rating (or Rate
 * your captain). Book again and Get help stay at the bottom. The server decides every fact shown;
 * this page lays them out.
 */
export function TripDetailScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { rideId } = useLocalSearchParams<{ rideId: string }>();
  const ride = useRide(rideId);
  const [rating, setRating] = useState(false);

  if (ride.isPending) {
    return (
      <View className="flex-1 items-center justify-center bg-canvas">
        <ActivityIndicator color={COLOR_TOKENS.action} />
      </View>
    );
  }
  if (ride.isError) {
    return (
      <View className="flex-1 items-center justify-center gap-4 bg-canvas px-4">
        <Text className="text-center text-text-secondary">{describeError(ride.error, "read").message}</Text>
        <MainButton onPress={() => void ride.refetch()}>Try again</MainButton>
      </View>
    );
  }

  const data = ride.data;
  const parcel = data.kind === "PARCEL";
  const status = rideStatus(data);
  const vehicle = VEHICLES[data.vehicle_type]?.name ?? data.vehicle_type;
  const now = new Date();
  const at = (iso: string | null | undefined) => (iso ? tripTime(new Date(iso), now) : null);
  const clock = (iso: string | null | undefined) => (iso ? timeLabel(new Date(iso)) : null);
  const returned = data.state === "RETURNED";
  const started = clock(data.started_at);
  const endedAt = clock(returned ? (data.parcel?.returned_at ?? data.completed_at) : data.completed_at);
  const ended = endedAt ? `${returned ? "Returned" : parcel ? "Delivered" : "Dropped"} ${endedAt}` : null;
  const note = endNote(data);
  const rateable = data.state === "COMPLETED" && data.captain != null;

  const bookAgain = () =>
    router.push({
      pathname: parcel ? "/rides/parcel/choose" : "/rides/choose-ride",
      params: { ...sameTripParams(data), ...(parcel || !data.vehicle_type ? {} : { vehicle: data.vehicle_type }) },
    } as never);
  // Only the ride's number and date go to support: the addresses stay in the app.
  const help = () =>
    void Linking.openURL(
      talkToUsUrl(`Hi, I need help with my ride on ${stamp(data.created_at) ?? "an earlier date"} (ref ${data.id.slice(0, 8)}).`),
    );

  return (
    <View className="flex-1 bg-canvas">
      <ScrollView contentContainerStyle={{ paddingBottom: 16 }}>
        <View style={{ height: mapHeight(width) }} className="bg-surface-sunken">
          <RideMap ride={data} />
        </View>

        <View className="gap-3.5 p-4">
          <View className="gap-1">
            <View className="flex-row flex-wrap items-center justify-between gap-2">
              <Text accessibilityRole="header" className="shrink text-base font-extrabold text-text">
                {parcel ? `Parcel · ${vehicle}` : vehicle}
              </Text>
              <Badge tone={status.tone}>{status.label}</Badge>
            </View>
            {/* The same 8 characters support is given as the ride's ref under Get help. */}
            <Text className="text-xs text-text-secondary">{`Booked ${at(data.created_at)} · #${data.id.slice(0, 8)}`}</Text>
          </View>

          {note ? (
            <View className="flex-row items-start gap-2.5 rounded-2xl bg-info-surface p-3">
              <Info size={18} color={COLOR_TOKENS.infoText} />
              <Text className="flex-1 text-sm text-info-text">{note}</Text>
            </View>
          ) : null}

          <CaptainCard ride={data} layout="details" />
          <Panel>
            <StopList ride={data} pickupTime={started ? `Picked up ${started}` : null} dropTime={ended} />
          </Panel>
          <FareCard ride={data} />

          {parcel && data.parcel ? (
            <Panel>
              <Line label="Sender">{data.parcel.pickup.name}</Line>
              <Line label="Receiver">{data.parcel.drop.name}</Line>
            </Panel>
          ) : null}

          {rateable ? (
            data.my_rating != null ? (
              <Panel>
                <Line label="Your rating">
                  <RatedStars stars={data.my_rating} size={18} />
                </Line>
              </Panel>
            ) : (
              <Pressable
                accessibilityRole="button"
                onPress={() => setRating(true)}
                className="min-h-12 items-center justify-center rounded-2xl bg-surface-sunken px-4 active:opacity-80"
              >
                <Text className="text-base font-bold text-text">Rate your captain</Text>
              </Pressable>
            )
          ) : null}
        </View>
      </ScrollView>

      <View style={{ paddingBottom: Math.max(insets.bottom, 12) }} className="gap-1 border-t border-line bg-surface px-4 pt-3">
        <MainButton onPress={bookAgain}>
          Book again
        </MainButton>
        <TextLink label="Get help" onPress={help} />
      </View>

      {rating ? (
        <ReviewSheet
          ride={data}
          parcel={parcel}
          later
          open
          onOpenChange={(open) => {
            if (!open) setRating(false);
          }}
          onRated={(stars) => {
            queryClient.setQueryData<Ride>(rideKey(data.id), (old) => (old ? { ...old, my_rating: stars } : old));
          }}
        />
      ) : null}
    </View>
  );
}
