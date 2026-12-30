import { useMutation } from "@tanstack/react-query";
import { Button, COLOR_TOKENS, PALETTE, Text, cn, fitScale, formatMoney, useConfirm, useMaxFontScale } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import * as Location from "expo-location";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import {
  Banknote,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Ellipsis,
  LifeBuoy,
  Phone,
  Share2,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react-native";
import { useCallback, useRef, useState, type ReactNode } from "react";
import { Linking, Pressable, Share, View, useWindowDimensions } from "react-native";

import {
  BottomSheet as Sheet, CancelReasons, CodePanel, ContactButton, DriverCard, Line, MainButton, Node, Panel,
  RatedStars, StarPicker, pickup,
} from "@/features/pickup-drop";

import { ART_RATIO, VEHICLE_ART } from "../art";
import { captainFitsOneRow } from "../captain-card";
import { rideTextSize } from "../fluid-type";
import { LineClamp } from "../line-clamp";
import { rateCaptain, raiseRiderSos, type Place, type Ride } from "../queries";
import { paymentNote } from "../parcel/model";
import { placeParts, withoutPlusCode } from "../place-parts";
import { RIDER_CANCEL_REASONS, firstName, rideStage, shareTripText } from "../ride-stage";
import { VEHICLES } from "../vehicles";
import type { CodeItem } from "./CodeCard";

export { RatedStars } from "@/features/pickup-drop";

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
 * The captain card (brief §5.9). Live (DECISIONS.md V27): the photo with its rating, the vehicle's
 * picture beside it, the plate large on the right with the colour and model under it, the name
 * under the photo, and Call while the server sends the number. On trip details and the finished
 * page (the preview's `driverInfo`): the captain on one row, then the vehicle and its plate. The
 * server sends the full plate only while the ride is live; after it, just the last 4 characters,
 * which are shown as such. There is no in-app chat (V11). A plate never breaks over two lines: where
 * the live card is too narrow for it beside the pictures at the text size in use, the vehicle and
 * its plate take a row of their own (V24).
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
  const oneRow = captainFitsOneRow(width, plateText, textScale);
  const model = `${vehicle.make_model}, ${vehicle.colour}`;
  const typeName = VEHICLES[vehicle.vehicle_type]?.name ?? vehicle.vehicle_type;
  const plateLabel = `Number plate ${live ? "" : "ending "}${vehicle.registration_number.split("").join(" ")}`;
  const call = phone ? (
    <ContactButton
      icon={Phone}
      label={`Call ${firstName(captain.name)}`}
      onPress={() => void Linking.openURL(`tel:${phone}`)}
    />
  ) : null;

  if (layout === "details" || !live) {
    const plate = (
      <View accessibilityLabel={plateLabel} className="shrink-0 rounded-md border border-warning-line bg-warning-surface px-2 py-1">
        <Text className="text-sm font-extrabold tracking-wider text-text">{plateText}</Text>
      </View>
    );
    return (
      <DriverCard contacts={call}>
        <View className="flex-row items-center gap-3">
          <CaptainAvatar name={captain.name} photoUrl={captain.photo_url} />
          <View className="flex-1">
            <Text className="text-base font-extrabold text-text">{captain.name}</Text>
            <Text className="text-sm text-text-secondary">
              {captain.rating != null ? `★ ${captain.rating.toFixed(1)}` : "New captain"}
              {` · ${typeName}`}
            </Text>
          </View>
        </View>
        <View className="flex-row items-center gap-3 border-t border-line pt-3">
          <Text className="flex-1 text-sm text-text-secondary">{model}</Text>
          {plate}
        </View>
      </DriverCard>
    );
  }

  const plate = (
    <View accessibilityLabel={plateLabel} className="shrink-0 rounded-lg border border-warning-line bg-warning-surface px-2.5 py-1">
      <Text className="text-base font-extrabold tracking-wider text-text">{plateText}</Text>
    </View>
  );
  const art = VEHICLE_ART[vehicle.vehicle_type as keyof typeof VEHICLE_ART];
  return (
    <DriverCard contacts={call}>
      <View className="flex-row items-center gap-3">
        <View className="flex-row items-center">
          <View className="items-center pb-2.5">
            <View className="rounded-full border-[3px] border-surface shadow-sm">
              <CaptainAvatar name={captain.name} photoUrl={captain.photo_url} size={54} />
            </View>
            <View className="absolute bottom-0 rounded-full bg-surface px-2 py-px shadow-sm">
              <Text className="text-xs font-extrabold text-text">
                {captain.rating != null ? `★ ${captain.rating.toFixed(1)}` : "New"}
              </Text>
            </View>
          </View>
          {art ? (
            <Image
              accessibilityIgnoresInvertColors
              source={art}
              contentFit="contain"
              style={{ width: 62, aspectRatio: ART_RATIO, marginLeft: -6 }}
            />
          ) : null}
        </View>
        {oneRow ? (
          <View className="flex-1 items-end gap-1">
            {plate}
            <Text className="text-right text-xs text-text-secondary">{model}</Text>
          </View>
        ) : null}
      </View>
      <View>
        <Text className="text-base font-extrabold text-text">{captain.name}</Text>
        <Text className="text-xs text-text-secondary">{captain.rating != null ? `${typeName} captain` : `New ${typeName} captain`}</Text>
      </View>
      {oneRow ? null : (
        <View className="flex-row items-center gap-3 border-t border-line pt-3">
          <Text className="flex-1 text-sm text-text-secondary">{model}</Text>
          {plate}
        </View>
      )}
    </DriverCard>
  );
}

/** The preview's text links under a finished trip. */
export function TextLink({ label, onPress, danger = false }: { label: string; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable accessibilityRole="link" onPress={onPress} className="min-h-touch items-center justify-center active:opacity-70">
      <Text className={cn("text-sm font-bold", danger ? "text-danger-text" : "text-text-link")}>{label}</Text>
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
        <Line key={line.code} label={line.text} value={formatMoney(line.amount_paise)} />
      ))}
    </View>
  );
}

/**
 * The preview's trip card on the finished page and while searching: pickup and drop joined by a
 * dotted line, each on one line (V25), then what to pay. The fare is paid to the captain, in cash or
 * UPI; a parcel says who pays and where. Trip details and Ride details show places as their name
 * and one line instead (`StopList`, V27).
 */
export function TripSummary({ ride }: { ride: Ride }) {
  const parcel = ride.kind === "PARCEL" ? ride.parcel : null;
  const row = "flex-row items-center gap-3";
  const mark = "w-3.5 items-center";
  const ended = rideStage(ride.state) === "pay" || rideStage(ride.state) === "returned";
  return (
    <Panel padding="sm">
      <View>
        <View className={row}>
          <View className={mark}>
            <Node kind="start" />
          </View>
          <LineClamp className="flex-1 text-sm text-text">{withoutPlusCode(ride.pickup.address)}</LineClamp>
        </View>
        <View className="ml-[6px] h-3 border-l border-dashed border-line-strong" />
        <View className={row}>
          <View className={mark}>
            <Node kind="end" />
          </View>
          <LineClamp className="flex-1 text-sm text-text">
            {ride.kind === "RENTAL" ? `Pickup only · ${ride.rental_hours} h package` : withoutPlusCode(ride.drop.address)}
          </LineClamp>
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
    </Panel>
  );
}

/** The route's marks: a green ring at the pickup, an orange square at the drop. */
function StopMark({ end }: { end: boolean }) {
  return <Node kind={end ? "end" : "start"} />;
}

/**
 * One end of the route (DECISIONS.md V27): the place's name in bold, the rest of its address on
 * one grey line, and the time when the server has it. A tap shows the whole address; a screen
 * reader always hears all of it.
 */
function Stop({ address, end, time, joined = false }: { address: string; end: boolean; time?: string | null; joined?: boolean }) {
  const [open, setOpen] = useState(false);
  const { name, rest } = placeParts(address);
  return (
    <Pressable
      accessibilityRole={rest ? "button" : undefined}
      accessibilityLabel={time ? `${withoutPlusCode(address)}. ${time}` : withoutPlusCode(address)}
      accessibilityState={rest ? { expanded: open } : undefined}
      accessibilityHint={rest ? (open ? "Shows the short address" : "Shows the full address") : undefined}
      disabled={!rest}
      onPress={() => setOpen((isOpen) => !isOpen)}
      className="min-h-touch flex-row items-stretch gap-3 rounded-xl active:opacity-70"
    >
      {/* The mark, and from the pickup a dashed line down to the drop's mark. */}
      <View className="w-3.5 items-center pt-1.5">
        <StopMark end={end} />
        {joined ? <View className="-mb-1.5 mt-1 flex-1 border-l border-dashed border-line-strong" /> : null}
      </View>
      <View className={joined ? "flex-1 gap-0.5 pb-4" : "flex-1 gap-0.5"}>
        {open ? (
          <Text className="text-base font-bold text-text">{name}</Text>
        ) : (
          <LineClamp className="text-base font-bold text-text">{name}</LineClamp>
        )}
        {rest ? (
          open ? (
            <Text className="text-sm text-text-secondary">{rest}</Text>
          ) : (
            <LineClamp className="text-sm text-text-secondary">{rest}</LineClamp>
          )
        ) : null}
        {time ? (
          <View className="mt-0.5 flex-row items-center gap-1">
            <Clock size={13} color={COLOR_TOKENS.textSecondary} />
            <Text className="text-xs font-bold text-text-secondary">{time}</Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

/** The route as places: pickup, then drop (a rental's package where the drop would be). */
export function StopList({ ride, pickupTime, dropTime }: { ride: Ride; pickupTime?: string | null; dropTime?: string | null }) {
  return (
    <View>
      <Stop address={ride.pickup.address} end={false} time={pickupTime} joined />
      <Stop
        address={ride.kind === "RENTAL" ? `Pickup only · ${ride.rental_hours} h package` : ride.drop.address}
        end
        time={dropTime}
      />
    </View>
  );
}

/** The small green tag that says what is paid and how. */
export function PayChip({ text }: { text: string }) {
  return (
    <View className="flex-row items-center gap-1.5 self-start rounded-lg bg-success-surface px-2.5 py-1">
      <Banknote size={15} color={COLOR_TOKENS.successText} />
      <Text className="shrink text-xs font-bold text-success-text">{text}</Text>
    </View>
  );
}

/** How a trip is paid, in words: to the captain, or for a parcel, by whom and where. */
function payWords(ride: Ride): string {
  return ride.kind === "PARCEL" && ride.parcel ? paymentNote(ride.parcel.payer) : "Cash or UPI to your captain";
}

/**
 * Trip details' fare card (V27): the server's lines when there is more than the fare, the total
 * large, and a green tag with how it is paid. A returned parcel adds what its return cost.
 */
export function FareCard({ ride }: { ride: Ride }) {
  const lines = ride.fare_lines ?? [];
  const ended = rideStage(ride.state) === "pay" || rideStage(ride.state) === "returned";
  const parcel = ride.kind === "PARCEL" ? ride.parcel : null;
  return (
    <Panel padding="sm">
      {lines.length > 1
        ? lines.map((line) => (
            <Line key={line.code} label={line.text} value={formatMoney(line.amount_paise)} />
          ))
        : null}
      {parcel?.return_fare_paise != null ? (
        <View className="flex-row items-center justify-between gap-3">
          <Text className="flex-1 text-sm text-text-secondary">Includes the return trip</Text>
          <Text className="text-sm font-bold text-text">{formatMoney(parcel.return_fare_paise)}</Text>
        </View>
      ) : null}
      <View className="flex-row flex-wrap items-center justify-between gap-x-3">
        <Text className="text-sm font-semibold text-text">{ended ? "Total fare" : "Fare"}</Text>
        <Text className="text-xl font-extrabold text-text">{formatMoney(ride.final_fare_paise ?? ride.fare_paise)}</Text>
      </View>
      <PayChip text={payWords(ride)} />
    </Panel>
  );
}

/**
 * The live sheet's trip card (V27): what is booked, where to on one line, the fare with how it is
 * paid, and a "more" button. The whole card opens Ride details.
 */
export function TripStrip({ ride, onPress }: { ride: Ride; onPress: () => void }) {
  const parcel = ride.kind === "PARCEL";
  const vehicle = VEHICLES[ride.vehicle_type]?.name ?? ride.vehicle_type;
  const where = ride.kind === "RENTAL" ? `${ride.rental_hours} h package · Pickup only` : `To ${placeParts(ride.drop.address).name}`;
  const pays = parcel && ride.parcel ? (ride.parcel.payer === "RECEIVER" ? "Receiver pays" : "Sender pays") : "Cash or UPI";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${parcel ? "Parcel" : "Ride"} details. ${where}. ${formatMoney(ride.fare_paise)}, ${pays}`}
      onPress={onPress}
      className={cn(pickup.card, "min-h-touch flex-row items-center gap-3 p-3.5 active:opacity-80")}
    >
      <View className="flex-1 gap-1">
        <Text className="text-xs text-text-secondary">{`${parcel ? "Parcel · " : ""}${vehicle} · Trip details`}</Text>
        <LineClamp className="text-base font-extrabold text-text">{where}</LineClamp>
        <PayChip text={`${formatMoney(ride.final_fare_paise ?? ride.fare_paise)} · ${pays}`} />
      </View>
      <View className="h-11 w-11 items-center justify-center rounded-2xl bg-surface-sunken">
        <Ellipsis size={22} color={COLOR_TOKENS.textLink} />
      </View>
    </Pressable>
  );
}

/** A row of the Ride details sheet: an icon, a title with a line under it, and what sits at the end. */
function DetailRow({ icon, title, line, end }: { icon: ReactNode; title: string; line: string; end?: ReactNode }) {
  return (
    <View className="flex-row items-center gap-3 border-b border-line py-3.5">
      {icon}
      <View className="flex-1">
        <Text className="text-base font-bold text-text">{title}</Text>
        <Text className="text-xs text-text-secondary">{line}</Text>
      </View>
      {end}
    </View>
  );
}

/** Under the fare in Ride details: the server's lines when there is more than the fare, and a parcel's return trip. */
function SheetFareLines({ ride }: { ride: Ride }) {
  const lines = (ride.fare_lines ?? []).length > 1 ? (ride.fare_lines ?? []) : [];
  const back = ride.kind === "PARCEL" ? ride.parcel?.return_fare_paise : null;
  if (lines.length === 0 && back == null) return null;
  return (
    <View className="gap-1 border-b border-line py-2.5 pl-[34px]">
      {lines.map((line) => (
        <Line key={line.code} label={line.text} value={formatMoney(line.amount_paise)} />
      ))}
      {back != null ? (
        <View className="flex-row items-center justify-between gap-3">
          <Text className="flex-1 text-sm text-text-secondary">Includes the return trip</Text>
          <Text className="text-sm font-bold text-text">{formatMoney(back)}</Text>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Ride details (V27), from the live sheet's trip card: the route as places, the code to hand on,
 * the fare and how it is paid, Share trip status (a ride only: a parcel shares each code), then
 * Cancel while cancelling is allowed or Get help after, and Close. Each action closes the sheet
 * first and then runs.
 */
export function RideDetailsSheet({
  ride,
  open,
  onOpenChange,
  onDismiss,
  code,
  share,
  cancelLabel,
  onCancel,
  onHelp,
}: {
  ride: Ride;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDismiss: () => void;
  code: CodeItem | null;
  share?: () => void;
  cancelLabel?: string;
  onCancel?: () => void;
  onHelp?: () => void;
}) {
  const parcel = ride.kind === "PARCEL";
  const delivery = code?.key === "pin";
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      onDismiss={onDismiss}
      title={parcel ? "Parcel details" : "Ride details"}
      footer={
        <Button variant="outline" size="lg" block className="rounded-2xl" onPress={() => onOpenChange(false)}>
          Close
        </Button>
      }
    >
      <View>
        <View className="border-b border-line pb-3">
          <StopList ride={ride} />
        </View>
        {code ? (
          <View className="mt-3">
            <CodePanel
              title={code.title}
              code={code.code}
              detail={code.hint}
              delivery={delivery}
              icon={<ShieldCheck size={22} color={delivery ? PALETTE.navy[100] : PALETTE.signal[300]} />}
              accessibilityLabel={`${code.title} ${code.code.split("").join(" ")}`}
            />
          </View>
        ) : null}
        <DetailRow
          icon={<Banknote size={22} color={COLOR_TOKENS.textSecondary} />}
          title={formatMoney(ride.final_fare_paise ?? ride.fare_paise)}
          line={payWords(ride)}
        />
        <SheetFareLines ride={ride} />
        {share ? (
          <DetailRow
            icon={<Share2 size={22} color={COLOR_TOKENS.textSecondary} />}
            title="Share trip status"
            line="Send your captain and route to someone you trust"
            end={
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Share trip status"
                onPress={share}
                className="min-h-touch min-w-touch justify-center rounded-full bg-info-surface px-4 active:opacity-70"
              >
                <Text className="text-sm font-bold text-text-link">Share</Text>
              </Pressable>
            }
          />
        ) : null}
        {cancelLabel && onCancel ? (
          <Pressable
            accessibilityRole="button"
            onPress={onCancel}
            className="mt-4 min-h-12 items-center justify-center rounded-2xl bg-danger-surface px-4 active:opacity-80"
          >
            <Text className="text-base font-bold text-danger-text">{cancelLabel}</Text>
          </Pressable>
        ) : onHelp ? (
          <Pressable
            accessibilityRole="button"
            onPress={onHelp}
            className="mt-4 min-h-12 flex-row items-center justify-center gap-2 rounded-2xl bg-surface-sunken px-4 active:opacity-80"
          >
            <LifeBuoy size={18} color={COLOR_TOKENS.textSecondary} />
            <Text className="text-base font-bold text-text-secondary">Get help</Text>
          </Pressable>
        ) : null}
      </View>
    </Sheet>
  );
}

/**
 * Safety (V27), from the button on the live map: Send SOS (which asks first, as before) and, for a
 * ride, Share trip status.
 */
export function SafetySheet({
  open,
  onOpenChange,
  onDismiss,
  parcel,
  onSos,
  share,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDismiss: () => void;
  parcel: boolean;
  onSos: () => void;
  share?: () => void;
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      onDismiss={onDismiss}
      title="Safety"
      description={`Help is one tap away during your ${parcel ? "delivery" : "ride"}.`}
      footer={
        <Button variant="ghost" block onPress={() => onOpenChange(false)}>
          Close
        </Button>
      }
    >
      <View className="gap-2 py-1">
        <Pressable
          accessibilityRole="button"
          onPress={onSos}
          className="min-h-12 flex-row items-center justify-center gap-2 rounded-2xl bg-danger px-4 active:opacity-80"
        >
          <ShieldAlert size={18} color={COLOR_TOKENS.textInverse} />
          <Text className="text-base font-bold text-white">Send SOS</Text>
        </Pressable>
        {share ? (
          <Button variant="outline" size="lg" block className="rounded-2xl" onPress={share}>
            Share trip status
          </Button>
        ) : null}
      </View>
    </Sheet>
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
 * SOS: asks first in the app's own dialog, then says whether support was alerted, with the
 * emergency number the server sends. `ask` starts it; `sheet` is the answer, to render once.
 */
export function useRiderSos(ride: Ride | undefined): { ask: () => Promise<void>; busy: boolean; sheet: ReactNode } {
  const confirm = useConfirm();
  const [result, setResult] = useState<SosResult | null>(null);
  const raise = useMutation({
    mutationFn: async (asked: { id: string; number: string }) => raiseRiderSos(asked.id, await lastKnownPlace()),
    onSuccess: (answer) => setResult({ sent: true, number: answer.emergency_number }),
    onError: (error, asked) => setResult({ sent: false, message: describeError(error, "mutation").message, number: asked.number }),
  });

  async function ask() {
    if (!ride) return;
    const asked = { id: ride.id, number: ride.emergency_number };
    const yes = await confirm({
      title: "Send SOS?",
      message: "VSolve support will be alerted at once.",
      confirmLabel: "Send SOS",
      destructive: true,
    });
    if (yes) raise.mutate(asked);
  }

  const sheet = (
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
            <MainButton destructive onPress={() => void Linking.openURL(`tel:${result.number}`)}>
              {`Call ${result.number}`}
            </MainButton>
            <Button variant="ghost" block onPress={() => setResult(null)}>
              Close
            </Button>
          </View>
        ) : null
      }
    />
  );
  return { ask, busy: raise.isPending, sheet };
}

/**
 * Runs an action once a sheet has closed, so the next sheet or dialog never opens over a closing
 * one (iOS refuses a second modal while the first is still going). `onDismiss` goes on the sheet;
 * where the phone never calls it, the action runs after the sheet's slide-out instead.
 */
export function useAfterClose(): { schedule: (action: () => void) => void; onDismiss: () => void } {
  const pending = useRef<(() => void) | null>(null);
  const onDismiss = useCallback(() => {
    const action = pending.current;
    pending.current = null;
    action?.();
  }, []);
  const schedule = useCallback(
    (action: () => void) => {
      pending.current = action;
      setTimeout(onDismiss, 450);
    },
    [onDismiss],
  );
  return { schedule, onDismiss };
}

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
  const sosFlow = useRiderSos(ride);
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
            <Text maxFontSizeMultiplier={barScale} className="shrink text-center text-sm font-bold text-text-link">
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
            <Text maxFontSizeMultiplier={barScale} className="shrink text-center text-sm font-bold text-danger-text">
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
            <Text maxFontSizeMultiplier={barScale} className="shrink text-center text-sm font-bold text-text-secondary">
              Get help
            </Text>
          </Pressable>
        ) : null}
        {sos ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ busy: sosFlow.busy }}
            disabled={sosFlow.busy}
            onPress={() => void sosFlow.ask()}
            style={{ paddingHorizontal: pad }}
            className="min-h-touch w-[26%] flex-row items-center justify-center gap-1.5 rounded-xl border border-danger-line bg-danger-surface active:opacity-80"
          >
            <ShieldAlert size={18} color={COLOR_TOKENS.danger} />
            <Text maxFontSizeMultiplier={barScale} className="shrink text-center text-sm font-bold text-danger-text">
              SOS
            </Text>
          </Pressable>
        ) : null}
      </View>

      {sosFlow.sheet}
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
        <CancelReasons reasons={RIDER_CANCEL_REASONS} pending={pending} onReason={onReason} />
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
        borderRadius: pickup.cardRadius,
        paddingHorizontal: compact ? 16 : 20,
        paddingTop: compact ? 12 : 16,
        paddingBottom: lines.length > 0 ? 4 : compact ? 12 : 16,
      }}
    >
      <Text className="text-center text-sm text-white">{`Pay ${name} by cash or UPI`}</Text>
      <Text className={`text-center font-extrabold text-text-inverse ${compact ? "text-2xl" : "text-3xl"}`}>{total}</Text>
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
                  <Text className="min-w-0 flex-1 text-sm text-text-inverse">{line.text}</Text>
                  <Text className="shrink text-right text-sm text-text-inverse">{formatMoney(line.amount_paise)}</Text>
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
  later = false,
}: {
  ride: Ride;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRated: (stars: number) => void;
  /** A parcel: the payment was between the captain and the sender or receiver, so only rating. */
  parcel?: boolean;
  /** Rated after the trip (from the home or trip details): no "Pay" card, as that moment is over. */
  later?: boolean;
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
      title={thanked ? "Rating saved" : later ? `Rate your ${parcel ? "delivery" : "trip"}` : parcel ? "Parcel delivered" : "Trip complete"}
      footer={
        thanked ? (
          <MainButton onPress={() => onOpenChange(false)}>Done</MainButton>
        ) : (
          <View className="gap-1">
            <MainButton
              disabled={stars === 0}
              loading={rate.isPending}
              onPress={() => rate.mutate()}
            >
              Submit rating
            </MainButton>
            <Button variant="ghost" block onPress={() => onOpenChange(false)}>
              {later ? "Not now" : "Skip for now"}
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
          {parcel || later ? null : <FareReceipt ride={ride} name={name} compact={short} />}
          <View className={short ? "items-center gap-1.5" : "items-center gap-2"}>
            {captain && avatar > 0 ? <CaptainAvatar name={captain.name} photoUrl={captain.photo_url} size={avatar} /> : null}
            <Text className={`text-center font-extrabold text-text ${short ? "text-base" : "text-lg"}`}>
              {`How was your ${parcel ? "delivery" : "ride"} with ${name}?`}
            </Text>
            <StarPicker
              label="Your rating"
              stars={stars}
              describe={(value) => `${value} star${value === 1 ? "" : "s"}, ${SCORE_LABELS[value]}`}
              onChange={setStars}
            />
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
