import { useMutation } from "@tanstack/react-query";
import { Button, COLOR_TOKENS, Sheet, Text, formatMoney, useConfirm } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import * as Location from "expo-location";
import { Image } from "expo-image";
import { CheckCircle2, Phone, Share2, ShieldAlert, Star } from "lucide-react-native";
import { useState } from "react";
import { Linking, Pressable, Share, View } from "react-native";

import { rateCaptain, raiseRiderSos, type Place, type Ride } from "../queries";
import { paymentNote } from "../parcel/model";
import { RIDER_CANCEL_REASONS, firstName, rideStage, shareTripText } from "../ride-stage";
import { VEHICLES } from "../vehicles";

/** The captain's photo, or the first letter of their name when they have none (or it cannot load). */
export function CaptainAvatar({ name, photoUrl, size = 48 }: { name: string; photoUrl: string | null; size?: number }) {
  return photoUrl ? (
    <Image
      accessibilityLabel={`Photo of ${name}`}
      accessibilityIgnoresInvertColors
      source={{ uri: photoUrl }}
      style={{ width: size, height: size, borderRadius: size / 2 }}
    />
  ) : (
    <View style={{ width: size, height: size, borderRadius: size / 2 }} className="items-center justify-center bg-selected">
      <Text className="text-lg font-extrabold text-white">{name.trim().charAt(0).toUpperCase()}</Text>
    </View>
  );
}

/**
 * The preview's captain card: photo, name, rating and vehicle on the left, the plate and the car on
 * the right, and Call under them while the ride is live (brief §5.9). The server sends the full
 * plate only while the ride is live; after it, just the last 4 characters, which are shown as such.
 * Call shows only while the server sends the number. There is no in-app chat (DECISIONS.md V11).
 */
export function CaptainCard({ ride }: { ride: Ride }) {
  const captain = ride.captain;
  if (!captain) return null;
  const vehicle = captain.vehicle;
  const stage = rideStage(ride.state);
  const live = stage === "coming" || stage === "arrived" || stage === "in_trip" || stage === "returning";
  const phone = live ? captain.phone_number : null;
  return (
    <View className="gap-3 rounded-3xl border border-line bg-surface p-3.5 shadow-sm">
      <View className="flex-row items-center gap-3">
        <CaptainAvatar name={captain.name} photoUrl={captain.photo_url} />
        <View className="flex-1">
          <Text className="text-base font-extrabold text-text">{captain.name}</Text>
          <Text className="text-sm text-text-secondary">
            {captain.rating != null ? `★ ${captain.rating.toFixed(1)}` : "New captain"}
            {` · ${VEHICLES[vehicle.vehicle_type]?.name ?? vehicle.vehicle_type}`}
          </Text>
        </View>
        <View className="max-w-[45%] items-end gap-1">
          <View
            accessibilityLabel={`Number plate ${live ? "" : "ending "}${vehicle.registration_number.split("").join(" ")}`}
            className="rounded-md border border-warning-line bg-warning-surface px-2 py-1"
          >
            <Text className="text-sm font-extrabold tracking-wider text-text">
              {live ? vehicle.registration_number : `•••• ${vehicle.registration_number}`}
            </Text>
          </View>
          <Text className="text-right text-xs text-text-muted">{`${vehicle.make_model}, ${vehicle.colour}`}</Text>
        </View>
      </View>
      {phone ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => void Linking.openURL(`tel:${phone}`)}
          className="min-h-touch flex-row items-center justify-center gap-2 rounded-xl bg-info-surface active:opacity-80"
        >
          <Phone size={18} color={COLOR_TOKENS.textLink} />
          <Text className="text-sm font-bold text-text-link">{`Call ${firstName(captain.name)}`}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function StartCode({ code }: { code: string }) {
  return (
    <View className="flex-row items-center justify-between gap-3 rounded-2xl bg-surface-sunken px-4 py-3">
      <View className="flex-1">
        <Text className="text-xs font-semibold uppercase text-text-muted">Start code</Text>
        <Text className="text-xs text-text-muted">Tell it to your captain when you meet.</Text>
      </View>
      <Text
        accessibilityLabel={`Start code ${code.split("").join(" ")}`}
        className="text-3xl font-extrabold tracking-[0.25em] text-text"
      >
        {code}
      </Text>
    </View>
  );
}

/** The bill line by line (Taxi brief §5.6), when there is more than the fare: from the server. */
export function FareLines({ ride }: { ride: Ride }) {
  const lines = ride.fare_lines ?? [];
  if (lines.length < 2) return null;
  return (
    <View className="gap-1 border-t border-line pt-2">
      {lines.map((line) => (
        <View key={line.code} className="flex-row items-center justify-between">
          <Text className="text-sm text-text-muted">{line.text}</Text>
          <Text className="text-sm text-text">{formatMoney(line.amount_paise)}</Text>
        </View>
      ))}
    </View>
  );
}

/**
 * The preview's trip card: pickup and drop joined by a dotted line, then what to pay. The fare is
 * paid to the captain, in cash or UPI; a parcel says who pays and where.
 */
export function TripSummary({ ride }: { ride: Ride }) {
  const parcel = ride.kind === "PARCEL" ? ride.parcel : null;
  const ended = rideStage(ride.state) === "pay" || rideStage(ride.state) === "returned";
  return (
    <View className="gap-3 rounded-3xl border border-line bg-surface p-3.5">
      <View>
        <View className="flex-row items-start gap-3">
          <View className="w-3 items-center pt-1.5">
            <View className="h-3 w-3 rounded-full border-2 border-success bg-success-surface" />
          </View>
          <Text className="flex-1 text-sm text-text">{ride.pickup.address}</Text>
        </View>
        <View className="ml-[5px] h-3 border-l border-dashed border-line-strong" />
        <View className="flex-row items-start gap-3">
          <View className="w-3 items-center pt-1.5">
            <View className="h-3 w-3 rounded-sm bg-action" />
          </View>
          <Text className="flex-1 text-sm text-text">
            {ride.kind === "RENTAL" ? `Pickup only · ${ride.rental_hours} h package` : ride.drop.address}
          </Text>
        </View>
      </View>
      <FareLines ride={ride} />
      <View className="gap-1 border-t border-line pt-2">
        <View className="flex-row items-center justify-between gap-3">
          <Text className="text-sm font-semibold text-text">{ended ? "Total fare" : "Fare"}</Text>
          <Text className="text-base font-extrabold text-text">{formatMoney(ride.final_fare_paise ?? ride.fare_paise)}</Text>
        </View>
        <Text className="text-xs text-text-muted">{parcel ? paymentNote(parcel.payer) : "Cash or UPI to your captain"}</Text>
        {parcel?.return_fare_paise != null ? (
          <View className="flex-row items-center justify-between">
            <Text className="text-xs text-text-muted">Includes the return trip</Text>
            <Text className="text-sm font-bold text-text">{formatMoney(parcel.return_fare_paise)}</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** The phone's last known place, only if location is already allowed. Never asks, never waits. */
async function lastKnownPlace(): Promise<Place | null> {
  try {
    const permission = await Location.getForegroundPermissionsAsync();
    if (!permission.granted) return null;
    const last = await Location.getLastKnownPositionAsync();
    return last ? { latitude: last.coords.latitude, longitude: last.coords.longitude } : null;
  } catch {
    return null;
  }
}

type SosResult = { sent: true; number: string } | { sent: false; message: string; number: string };

/**
 * The preview's row under the live ride: Share trip, Cancel and SOS, each only when it applies.
 * SOS asks first in the app's own dialog, then says whether support was alerted, with the
 * emergency number the server sends.
 */
export function TripActions({
  ride,
  share,
  sos,
  cancelLabel,
  onCancel,
}: {
  ride: Ride;
  share: boolean;
  sos: boolean;
  /** "Cancel ride" or "Cancel parcel"; no cancel when not given. */
  cancelLabel?: string;
  onCancel?: () => void;
}) {
  const confirm = useConfirm();
  const [result, setResult] = useState<SosResult | null>(null);
  const raise = useMutation({
    mutationFn: async () => raiseRiderSos(ride.id, await lastKnownPlace()),
    onSuccess: (answer) => setResult({ sent: true, number: answer.emergency_number }),
    onError: (error) =>
      setResult({ sent: false, message: describeError(error, "mutation").message, number: ride.emergency_number }),
  });

  async function askSos() {
    const yes = await confirm({
      title: "Send SOS?",
      message: "VSolve support will be alerted at once.",
      confirmLabel: "Send SOS",
      destructive: true,
    });
    if (yes) raise.mutate();
  }

  return (
    <>
      <View className="flex-row items-center gap-2">
        {share ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => void Share.share({ message: shareTripText(ride) })}
            className="min-h-touch flex-1 flex-row items-center justify-center gap-1.5 rounded-xl bg-info-surface px-2 active:opacity-80"
          >
            <Share2 size={18} color={COLOR_TOKENS.textLink} />
            <Text className="text-sm font-bold text-text-link">Share trip</Text>
          </Pressable>
        ) : null}
        {cancelLabel && onCancel ? (
          <Pressable
            accessibilityRole="button"
            onPress={onCancel}
            className="min-h-touch flex-1 items-center justify-center rounded-xl px-2 active:bg-surface-hover"
          >
            <Text className="text-sm font-bold text-text-secondary">{cancelLabel}</Text>
          </Pressable>
        ) : null}
        {sos ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ busy: raise.isPending }}
            disabled={raise.isPending}
            onPress={() => void askSos()}
            className="min-h-touch w-[26%] flex-row items-center justify-center gap-1.5 rounded-xl border border-danger-line bg-danger-surface px-2 active:opacity-80"
          >
            <ShieldAlert size={18} color={COLOR_TOKENS.danger} />
            <Text className="text-sm font-bold text-danger-text">SOS</Text>
          </Pressable>
        ) : null}
      </View>

      <Sheet
        open={result !== null}
        onOpenChange={(open) => {
          if (!open) setResult(null);
        }}
        title={result?.sent ? "SOS sent" : "SOS not sent"}
        description={result ? (result.sent ? "VSolve support has been alerted." : result.message) : undefined}
        footer={
          result ? (
            <View className="gap-2">
              <Button variant="danger" size="lg" block onPress={() => void Linking.openURL(`tel:${result.number}`)}>
                {`Call ${result.number}`}
              </Button>
              <Button variant="ghost" block onPress={() => setResult(null)}>
                Close
              </Button>
            </View>
          ) : null
        }
      />
    </>
  );
}

/**
 * The preview's "Why are you cancelling?" sheet: the reasons the server accepts, and Keep booking.
 * It does not promise there is no charge: that is the server's to decide.
 */
export function CancelSheet({
  open,
  onOpenChange,
  parcel,
  pending,
  error,
  onReason,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  parcel: boolean;
  pending: boolean;
  error: unknown;
  onReason: (code: string) => void;
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Why are you cancelling?"
      description={`Select a reason to cancel this ${parcel ? "parcel" : "ride"}.`}
      footer={
        <Button variant="ghost" block onPress={() => onOpenChange(false)}>
          Keep booking
        </Button>
      }
    >
      <View className="gap-2 py-1">
        {RIDER_CANCEL_REASONS.map(({ code, label }) => (
          <Button key={code} variant="outline" size="lg" block className="rounded-2xl" disabled={pending} onPress={() => onReason(code)}>
            {label}
          </Button>
        ))}
        {error ? (
          <Text accessibilityRole="alert" className="text-sm text-danger-text">
            {describeError(error, "mutation").message}
          </Text>
        ) : null}
      </View>
    </Sheet>
  );
}

/**
 * After the trip, one bottom sheet for everything that is left: what to pay, the rating, and a
 * short thank-you, one after the other in the same sheet. Skipping, closing and Done all leave the
 * page. Rating is asked once: a ride that already has one does not open it.
 */
export function ReviewSheet({
  ride,
  onRated,
  onDone,
  parcel = false,
}: {
  ride: Ride;
  onRated: (stars: number) => void;
  onDone: () => void;
  /** A parcel: the payment was between the captain and the sender or receiver, so only rating. */
  parcel?: boolean;
}) {
  const [stars, setStars] = useState(0);
  const [thanked, setThanked] = useState(false);
  const [closed, setClosed] = useState(false);
  const rate = useMutation({
    mutationFn: () => rateCaptain(ride.id, stars),
    onSuccess: () => {
      onRated(stars);
      setThanked(true);
    },
  });
  const name = ride.captain ? firstName(ride.captain.name) : "your captain";
  const open = !closed && (ride.my_rating == null || thanked);
  const leave = () => {
    setClosed(true);
    onDone();
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) leave();
      }}
      title={thanked ? "Thanks for rating!" : parcel ? "Rate your captain" : "Pay your captain"}
      description={
        thanked
          ? "Your feedback helps keep rides safe and friendly."
          : parcel
            ? "How was the delivery?"
            : "Cash or UPI, straight to your captain."
      }
      footer={
        thanked ? (
          <Button size="lg" block onPress={leave}>
            Done
          </Button>
        ) : (
          <View className="gap-2">
            <Button size="lg" block disabled={stars === 0} loading={rate.isPending} onPress={() => rate.mutate()}>
              Submit rating
            </Button>
            <Button variant="ghost" block onPress={leave}>
              Skip
            </Button>
          </View>
        )
      }
    >
      {thanked ? (
        <View className="items-center py-6">
          <View className="h-20 w-20 items-center justify-center rounded-full bg-success-surface">
            <CheckCircle2 size={40} color={COLOR_TOKENS.success} />
          </View>
        </View>
      ) : (
        <View className="items-center gap-4 py-2">
          {parcel ? null : (
            <>
              <Text className="text-5xl font-extrabold text-text">{formatMoney(ride.final_fare_paise ?? ride.fare_paise)}</Text>
              <View className="w-full">
                <FareLines ride={ride} />
              </View>
              <View className="h-px w-full bg-line" />
            </>
          )}
          <Text className="text-base font-semibold text-text">
            {parcel ? `How was ${name}?` : `How was your ride with ${name}?`}
          </Text>
          <View className="flex-row gap-3">
            {[1, 2, 3, 4, 5].map((value) => (
              <Pressable
                key={value}
                accessibilityRole="button"
                accessibilityLabel={`${value} star${value === 1 ? "" : "s"}`}
                hitSlop={6}
                onPress={() => setStars(value)}
              >
                <Star size={38} color={COLOR_TOKENS.action} fill={value <= stars ? COLOR_TOKENS.action : "transparent"} />
              </Pressable>
            ))}
          </View>
          {rate.isError ? (
            <Text accessibilityRole="alert" className="text-center text-sm text-danger-text">
              {describeError(rate.error, "mutation").message}
            </Text>
          ) : null}
        </View>
      )}
    </Sheet>
  );
}
