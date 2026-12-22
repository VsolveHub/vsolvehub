import { useMutation } from "@tanstack/react-query";
import { Button, COLOR_TOKENS, PALETTE, Sheet, Text, fitScale, formatMoney, useConfirm, useMaxFontScale } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import * as Location from "expo-location";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { CheckCircle2, ChevronDown, ChevronUp, LifeBuoy, Phone, Share2, ShieldAlert, Star } from "lucide-react-native";
import { useState } from "react";
import { Linking, Pressable, Share, View, useWindowDimensions } from "react-native";

import { captainFitsOneRow } from "../captain-card";
import { rideTextSize } from "../fluid-type";
import { LineClamp } from "../line-clamp";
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
 * A plate never breaks over two lines: where the screen is too narrow for it beside the captain at
 * the text size in use, and always on trip details (the preview's `driverInfo`), the vehicle and
 * its plate take a row of their own under the captain (V24).
 */
export function CaptainCard({ ride, layout = "live" }: { ride: Ride; layout?: "live" | "details" }) {
  const { width, fontScale } = useWindowDimensions();
  const textScale = Math.min(fontScale, useMaxFontScale());
  const captain = ride.captain;
  if (!captain) return null;
  const vehicle = captain.vehicle;
  const stage = rideStage(ride.state);
  const live = stage === "coming" || stage === "arrived" || stage === "in_trip" || stage === "returning";
  const phone = live ? captain.phone_number : null;
  const plateText = live ? vehicle.registration_number : `•••• ${vehicle.registration_number}`;
  const oneRow = layout === "live" && captainFitsOneRow(width, plateText, textScale);
  const model = `${vehicle.make_model}, ${vehicle.colour}`;
  const plate = (
    <View
      accessibilityLabel={`Number plate ${live ? "" : "ending "}${vehicle.registration_number.split("").join(" ")}`}
      className="shrink-0 rounded-md border border-warning-line bg-warning-surface px-2 py-1"
    >
      <Text className="text-sm font-extrabold tracking-wider text-text">{plateText}</Text>
    </View>
  );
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
        {oneRow ? (
          <View className="max-w-[45%] items-end gap-1">
            {plate}
            <Text className="text-right text-xs text-text-muted">{model}</Text>
          </View>
        ) : null}
      </View>
      {oneRow ? null : (
        <View className="flex-row items-center gap-3 border-t border-line pt-3">
          <Text className="flex-1 text-sm text-text-secondary">{model}</Text>
          {plate}
        </View>
      )}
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

/** The preview's text links under a finished trip. */
export function TextLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="link" onPress={onPress} className="min-h-touch items-center justify-center active:opacity-70">
      <Text className="text-sm font-bold text-text-link">{label}</Text>
    </Pressable>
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

/** One end of the trip card: one line, or on trip details the whole address (V25). */
function RoutePlace({ text, full }: { text: string; full: boolean }) {
  return full ? (
    <Text className="flex-1 text-sm text-text">{text}</Text>
  ) : (
    <LineClamp className="flex-1 text-sm text-text">{text}</LineClamp>
  );
}

/**
 * The preview's trip card: pickup and drop joined by a dotted line, then what to pay. The fare is
 * paid to the captain, in cash or UPI; a parcel says who pays and where. Each place takes one line,
 * except on trip details (`fullAddresses`), the one page that shows the whole address (V25).
 */
export function TripSummary({ ride, fullAddresses = false }: { ride: Ride; fullAddresses?: boolean }) {
  const parcel = ride.kind === "PARCEL" ? ride.parcel : null;
  // A place on one line sits level with its mark; a whole address starts level with it.
  const row = fullAddresses ? "flex-row items-start gap-3" : "flex-row items-center gap-3";
  const mark = fullAddresses ? "w-3 items-center pt-1" : "w-3 items-center";
  const ended = rideStage(ride.state) === "pay" || rideStage(ride.state) === "returned";
  return (
    <View className="gap-3 rounded-3xl border border-line bg-surface p-3.5">
      <View>
        <View className={row}>
          <View className={mark}>
            <View className="h-3 w-3 rounded-full border-2 border-success bg-success-surface" />
          </View>
          <RoutePlace full={fullAddresses} text={ride.pickup.address} />
        </View>
        <View className="ml-[5px] h-3 border-l border-dashed border-line-strong" />
        <View className={row}>
          <View className={mark}>
            <View className="h-3 w-3 rounded-sm bg-action" />
          </View>
          <RoutePlace
            full={fullAddresses}
            text={ride.kind === "RENTAL" ? `Pickup only · ${ride.rental_hours} h package` : ride.drop.address}
          />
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
  onHelp,
}: {
  ride: Ride;
  share: boolean;
  sos: boolean;
  /** "Cancel ride" or "Cancel parcel"; no cancel when not given. */
  cancelLabel?: string;
  onCancel?: () => void;
  /** Get help, in the cancel button's place once the trip can no longer be cancelled. */
  onHelp?: () => void;
}) {
  const confirm = useConfirm();
  const [result, setResult] = useState<SosResult | null>(null);
  // The labels stay on one line (V24): the phone's large text grows them only while they fit their
  // button, and a narrow phone takes the preview's tighter gaps (its `max-width: 360px`).
  const { width } = useWindowDimensions();
  const cap = useMaxFontScale();
  const narrow = width <= 360;
  const gap = narrow ? 5 : 8;
  const pad = narrow ? 5 : 8;
  const helpLabel = cancelLabel && onCancel ? cancelLabel : onHelp ? "Get help" : null;
  const wide = (share ? 1 : 0) + (helpLabel ? 1 : 0);
  const row = width - 32;
  const sosWidth = sos ? row * 0.26 : 0;
  const slot = (row - sosWidth - gap * (wide + (sos ? 1 : 0) - 1)) / Math.max(1, wide);
  const fontSize = rideTextSize(14, width);
  // A button's room for its words: its width less its padding, and the icon with its gap. The bar
  // takes the smallest of its labels' sizes, so its words stay one size.
  const fit = (label: string, room: number, icon: boolean) => fitScale(room - pad * 2 - (icon ? 18 + 6 : 0), fontSize, label, cap);
  const barScale = Math.min(
    share ? fit("Share trip", slot, true) : cap,
    helpLabel ? fit(helpLabel, slot, helpLabel === "Get help") : cap,
    sos ? fit("SOS", sosWidth, true) : cap,
  );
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
      <View style={{ gap }} className="flex-row items-center">
        {share ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => void Share.share({ message: shareTripText(ride) })}
            style={{ paddingHorizontal: pad }}
            className="min-h-touch flex-1 flex-row items-center justify-center gap-1.5 rounded-xl bg-info-surface active:opacity-80"
          >
            <Share2 size={18} color={COLOR_TOKENS.textLink} />
            <Text maxFontSizeMultiplier={barScale} className="text-sm font-bold text-text-link">
              Share trip
            </Text>
          </Pressable>
        ) : null}
        {cancelLabel && onCancel ? (
          <Pressable
            accessibilityRole="button"
            onPress={onCancel}
            style={{ paddingHorizontal: pad }}
            className="min-h-touch flex-1 items-center justify-center rounded-xl active:bg-surface-hover"
          >
            <Text maxFontSizeMultiplier={barScale} className="text-sm font-bold text-text-secondary">
              {cancelLabel}
            </Text>
          </Pressable>
        ) : onHelp ? (
          <Pressable
            accessibilityRole="button"
            onPress={onHelp}
            style={{ paddingHorizontal: pad }}
            className="min-h-touch flex-1 flex-row items-center justify-center gap-1.5 rounded-xl active:bg-surface-hover"
          >
            <LifeBuoy size={18} color={COLOR_TOKENS.textSecondary} />
            <Text maxFontSizeMultiplier={barScale} className="text-sm font-bold text-text-secondary">
              Get help
            </Text>
          </Pressable>
        ) : null}
        {sos ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ busy: raise.isPending }}
            disabled={raise.isPending}
            onPress={() => void askSos()}
            style={{ paddingHorizontal: pad }}
            className="min-h-touch w-[26%] flex-row items-center justify-center gap-1.5 rounded-xl border border-danger-line bg-danger-surface active:opacity-80"
          >
            <ShieldAlert size={18} color={COLOR_TOKENS.danger} />
            <Text maxFontSizeMultiplier={barScale} className="text-sm font-bold text-danger-text">
              SOS
            </Text>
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

const SCORE_LABELS = ["Tap a star to rate", "Very poor", "Poor", "Average", "Good", "Excellent"] as const;

/** Stars given, lit in orange, as the preview's "Your rating" and its thank-you show them. */
export function RatedStars({ stars, size = 22 }: { stars: number; size?: number }) {
  return (
    <View accessibilityLabel={`${stars} out of 5 stars`} className="flex-row gap-1">
      {[1, 2, 3, 4, 5].map((value) => (
        <Star
          key={value}
          size={size}
          color={value <= stars ? COLOR_TOKENS.action : COLOR_TOKENS.line}
          fill={value <= stars ? COLOR_TOKENS.action : COLOR_TOKENS.line}
        />
      ))}
    </View>
  );
}

/** The preview's navy receipt: what to pay the captain, and the bill line by line under a toggle. */
function FareReceipt({ ride, name, compact }: { ride: Ride; name: string; compact: boolean }) {
  const [open, setOpen] = useState(false);
  const lines = ride.fare_lines ?? [];
  const total = formatMoney(ride.final_fare_paise ?? ride.fare_paise);
  return (
    <LinearGradient
      colors={[PALETTE.navy[800], PALETTE.navy[900]]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{
        borderRadius: 20,
        paddingHorizontal: compact ? 16 : 20,
        paddingTop: compact ? 12 : 16,
        paddingBottom: lines.length > 0 ? 4 : compact ? 12 : 16,
      }}
    >
      <Text className="text-center text-sm text-white">{`Pay ${name} by cash or UPI`}</Text>
      <Text className={`text-center font-extrabold text-white ${compact ? "text-3xl" : "text-4xl"}`}>{total}</Text>
      {lines.length > 0 ? (
        <View className="mt-2 border-t border-white/20">
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            onPress={() => setOpen((isOpen) => !isOpen)}
            className="min-h-touch flex-row items-center justify-center gap-1.5"
          >
            <Text className="text-sm font-bold text-signal-200">Fare breakdown</Text>
            {open ? <ChevronUp size={14} color={PALETTE.signal[200]} /> : <ChevronDown size={14} color={PALETTE.signal[200]} />}
          </Pressable>
          {open ? (
            <View className="gap-1.5 pb-3">
              {lines.map((line) => (
                <View key={line.code} className="flex-row items-center justify-between">
                  <Text className="text-sm text-white">{line.text}</Text>
                  <Text className="text-sm text-white">{formatMoney(line.amount_paise)}</Text>
                </View>
              ))}
              <View className="my-1 h-px bg-white/20" />
              <View className="flex-row items-center justify-between">
                <Text className="text-sm font-bold text-white">Total fare</Text>
                <Text className="text-sm font-bold text-white">{total}</Text>
              </View>
            </View>
          ) : null}
        </View>
      ) : null}
    </LinearGradient>
  );
}

/**
 * The preview's rating sheet, over the finished trip: what to pay (a ride only), then the stars
 * with their names, then "Rating saved" in the same sheet. Skip for now and Done close it and
 * leave the rider on the trip page, where "Rate captain" opens it again until a rating is given.
 */
export function ReviewSheet({
  ride,
  open,
  onOpenChange,
  onRated,
  parcel = false,
}: {
  ride: Ride;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRated: (stars: number) => void;
  /** A parcel: the payment was between the captain and the sender or receiver, so only rating. */
  parcel?: boolean;
}) {
  const [stars, setStars] = useState(0);
  const [thanked, setThanked] = useState(false);
  const rate = useMutation({
    mutationFn: () => rateCaptain(ride.id, stars),
    onSuccess: () => {
      onRated(stars);
      setThanked(true);
    },
  });
  const captain = ride.captain;
  const name = captain ? firstName(captain.name) : "your captain";
  // Asked once: a rated trip shows only its thank-you, while it is still open.
  const visible = open && (ride.my_rating == null || thanked);
  // A short screen takes the preview's tighter sheet (its `max-height: 650px`), and a very short
  // one leaves out the photo, as the question names the captain, so the stars stay in view (V24).
  const { height } = useWindowDimensions();
  const short = height < 650;
  const avatar = height < 600 ? 0 : short ? 46 : 62;

  return (
    <Sheet
      open={visible}
      onOpenChange={onOpenChange}
      title={thanked ? "Rating saved" : parcel ? "Parcel delivered" : "Trip complete"}
      footer={
        thanked ? (
          <Button variant="secondary" size="xl" labelSize="lg" block className="rounded-2xl" onPress={() => onOpenChange(false)}>
            Done
          </Button>
        ) : (
          <View className="gap-1">
            <Button
              variant="secondary"
              size="xl"
              labelSize="lg"
              block
              className="rounded-2xl"
              disabled={stars === 0}
              loading={rate.isPending}
              onPress={() => rate.mutate()}
            >
              Submit rating
            </Button>
            <Button variant="ghost" block onPress={() => onOpenChange(false)}>
              Skip for now
            </Button>
          </View>
        )
      }
    >
      {thanked ? (
        <View className="items-center gap-3 py-4">
          <View className="h-16 w-16 items-center justify-center rounded-full bg-success-surface">
            <CheckCircle2 size={34} color={COLOR_TOKENS.success} />
          </View>
          <Text className="text-lg font-extrabold text-text">Thanks for your feedback</Text>
          <RatedStars stars={stars} size={26} />
          {captain ? (
            <Text className="text-center text-sm text-text-muted">{`Your rating for ${captain.name} is saved.`}</Text>
          ) : null}
        </View>
      ) : (
        <View className={short ? "gap-2 py-1" : "gap-4 py-1"}>
          {parcel ? null : <FareReceipt ride={ride} name={name} compact={short} />}
          <View className={short ? "items-center gap-1.5" : "items-center gap-2"}>
            {captain && avatar > 0 ? <CaptainAvatar name={captain.name} photoUrl={captain.photo_url} size={avatar} /> : null}
            <Text className={`text-center font-extrabold text-text ${short ? "text-base" : "text-lg"}`}>
              {`How was your ${parcel ? "delivery" : "ride"} with ${name}?`}
            </Text>
            <View accessibilityRole="radiogroup" accessibilityLabel="Your rating" className="flex-row gap-1">
              {[1, 2, 3, 4, 5].map((value) => (
                <Pressable
                  key={value}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: value === stars }}
                  accessibilityLabel={`${value} star${value === 1 ? "" : "s"}, ${SCORE_LABELS[value]}`}
                  onPress={() => setStars(value)}
                  className="h-12 w-12 items-center justify-center rounded-xl active:bg-surface-hover"
                >
                  <Star
                    size={32}
                    color={value <= stars ? COLOR_TOKENS.action : COLOR_TOKENS.line}
                    fill={value <= stars ? COLOR_TOKENS.action : COLOR_TOKENS.line}
                  />
                </Pressable>
              ))}
            </View>
            <Text accessibilityLiveRegion="polite" className="text-sm text-text-muted">
              {SCORE_LABELS[stars]}
            </Text>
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