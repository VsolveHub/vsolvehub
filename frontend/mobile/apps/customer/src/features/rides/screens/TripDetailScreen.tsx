import { Badge, Button, Text, formatMoney } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Star } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Linking, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { talkToUsUrl } from "@/lib/support";

import { paymentNote } from "../parcel/model";
import { rideKey, useRide, type Ride } from "../queries";
import { rideStatus } from "../ride-status";
import { cancelledText, firstName } from "../ride-stage";
import { sameTripParams } from "../trip-params";
import { VEHICLES } from "../vehicles";
import { RideMap } from "./RideMap";
import { FareLines, ReviewSheet } from "./ride-parts";

function stamp(iso: string | null | undefined): string | null {
  return iso ? new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : null;
}

function Stop({ shape, address, time }: { shape: "dot" | "square"; address: string; time: string | null }) {
  return (
    <View className="flex-row items-start gap-3">
      <View className={`mt-1.5 h-2.5 w-2.5 ${shape === "dot" ? "rounded-full bg-green-600" : "bg-text"}`} />
      <View className="flex-1">
        <Text className="text-sm text-text">{address}</Text>
        {time ? <Text className="text-xs text-text-muted">{time}</Text> : null}
      </View>
    </View>
  );
}

function CaptainRow({ ride }: { ride: Ride }) {
  const captain = ride.captain;
  if (!captain) return null;
  const vehicle = captain.vehicle;
  return (
    <View className="flex-row items-center gap-3 rounded-2xl border border-line bg-surface p-3">
      {captain.photo_url ? (
        <Image source={{ uri: captain.photo_url }} style={{ width: 48, height: 48, borderRadius: 24 }} />
      ) : (
        <View className="h-12 w-12 items-center justify-center rounded-full bg-surface-sunken">
          <Text className="text-lg font-bold text-text">{captain.name.trim().charAt(0).toUpperCase()}</Text>
        </View>
      )}
      <View className="flex-1">
        <Text className="text-base font-bold text-text">{captain.name}</Text>
        <Text className="text-sm text-text-muted">
          {VEHICLES[vehicle.vehicle_type]?.name ?? vehicle.vehicle_type} · {vehicle.make_model}, {vehicle.colour}
        </Text>
        <Text className="text-xs text-text-muted">{`Plate ending ${vehicle.registration_number}`}</Text>
      </View>
    </View>
  );
}

/**
 * A finished ride: the route, who drove, the fare line by line, the rider's rating (or Rate now),
 * Book again and Get help. The server decides what is shown; this page only lays it out.
 */
export function TripDetailScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const { rideId } = useLocalSearchParams<{ rideId: string }>();
  const ride = useRide(rideId);
  const [rating, setRating] = useState(false);

  if (ride.isPending) {
    return (
      <View className="flex-1 items-center justify-center bg-canvas">
        <ActivityIndicator color="#2563EB" />
      </View>
    );
  }
  if (ride.isError) {
    return (
      <View className="flex-1 items-center justify-center gap-4 bg-canvas px-4">
        <Text className="text-center text-slate-700">{describeError(ride.error, "read").message}</Text>
        <Button onPress={() => void ride.refetch()}>Try again</Button>
      </View>
    );
  }

  const data = ride.data;
  const parcel = data.kind === "PARCEL";
  const status = rideStatus(data);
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
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: Math.max(insets.bottom, 16) + 16, gap: 12 }}>
        <View className="h-48 overflow-hidden rounded-2xl border border-line">
          <RideMap ride={data} />
        </View>

        <View className="flex-row items-center justify-between gap-2">
          <Text className="flex-1 text-xl font-extrabold text-text">
            {parcel ? "Pick up & Drop" : (VEHICLES[data.vehicle_type]?.name ?? data.vehicle_type)}
          </Text>
          <Badge tone={status.tone}>{status.label}</Badge>
        </View>
        {data.state === "CANCELLED" ? (
          <Text className="text-sm text-text-muted">{cancelledText(data.cancelled_by)}</Text>
        ) : null}

        <View className="gap-3 rounded-2xl border border-line bg-surface p-3">
          <Stop shape="dot" address={data.pickup.address} time={stamp(data.started_at ?? data.created_at)} />
          {data.kind === "RENTAL" ? (
            <Text className="text-sm text-text-muted">{`Pickup only · ${data.rental_hours} h package`}</Text>
          ) : (
            <Stop shape="square" address={data.drop.address} time={stamp(data.completed_at)} />
          )}
        </View>

        <CaptainRow ride={data} />

        {data.state === "COMPLETED" && data.captain ? (
          data.my_rating != null ? (
            <View accessibilityLabel={`You rated ${data.my_rating} stars`} className="flex-row items-center gap-1">
              <Text className="mr-1 text-sm text-text-muted">You rated</Text>
              {[1, 2, 3, 4, 5].map((n) => (
                <Star key={n} size={18} color="#f87000" fill={n <= (data.my_rating ?? 0) ? "#f87000" : "transparent"} />
              ))}
            </View>
          ) : (
            <Button variant="outline" block onPress={() => setRating(true)}>
              {`Rate ${firstName(data.captain.name)} now`}
            </Button>
          )
        ) : null}

        <View className="gap-2 rounded-2xl border border-line bg-surface p-3">
          <Text className="text-sm font-bold text-text">Fare</Text>
          <FareLines ride={data} />
          <View className="flex-row items-center justify-between gap-3 border-t border-line pt-2">
            <Text className="flex-1 text-xs text-text-muted">
              {data.kind === "PARCEL" && data.parcel ? paymentNote(data.parcel.payer) : "Cash or UPI to your captain"}
            </Text>
            <Text className="text-base font-bold text-text">{formatMoney(data.final_fare_paise ?? data.fare_paise)}</Text>
          </View>
        </View>

        <Button size="lg" block onPress={bookAgain}>
          Book again
        </Button>
        <Button size="lg" block variant="outline" onPress={help}>
          Get help
        </Button>
      </ScrollView>

      {rating ? (
        <ReviewSheet
          ride={data}
          parcel={parcel}
          onRated={(stars) => {
            queryClient.setQueryData<Ride>(rideKey(data.id), (old) => (old ? { ...old, my_rating: stars } : old));
          }}
          onDone={() => setRating(false)}
        />
      ) : null}
    </View>
  );
}
