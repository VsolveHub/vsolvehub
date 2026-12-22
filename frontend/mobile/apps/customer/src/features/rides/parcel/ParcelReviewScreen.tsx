import { useMutation, useQueryClient } from "@tanstack/react-query";
import { isApiRequestError } from "@vsolve/api-client";
import { Button, COLOR_TOKENS, Text, cn, formatMoney } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ChevronRight, Package } from "lucide-react-native";
import { useMemo, useState, type ReactNode } from "react";
import { ActivityIndicator, Pressable, ScrollView, Switch, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ART_RATIO, VEHICLE_ART } from "../art";
import { bookParcel, findOpenRide, useAvailability, useFareQuotes } from "../queries";
import { tripFrom } from "../trip-params";
import { VEHICLES } from "../vehicles";
import { useParcelDraft } from "./draft";
import { GuidelinesSheet } from "./GuidelinesSheet";
import {
  canConfirm,
  endLine,
  isEndComplete,
  limitsText,
  meetLabel,
  payerLine,
  sideRole,
  toRequest,
  type ParcelEnd,
  type Side,
} from "./model";
import { Toggle } from "./toggle";

/** What agreeing means, said once above the button (D6): there is no tick box. */
const AGREEMENT =
  "By confirming, you agree your package follows these guidelines and is not on the prohibited list. Items are not insured.";

function errorText(error: unknown): string {
  const code = isApiRequestError(error) ? error.code : null;
  if (code === "quote_expired" || code === "quote_used") return "The price changed. Check the new price and confirm again.";
  if (code === "ride_already_open") return "You already have a ride or a parcel going.";
  if (code === "vehicle_unavailable") return "This vehicle can't be booked here right now. Go back and choose another.";
  return describeError(error, "mutation").message;
}

/** The preview's white card. */
function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <View className={cn("rounded-2xl border border-line bg-surface p-4", className)}>{children}</View>;
}

/** The pickup's green dot or the drop's orange square, as on the search and tracking screens. */
function EndMark({ side }: { side: Side }) {
  return side === "pickup" ? (
    <View className="h-3 w-3 rounded-full border-2 border-success bg-success-surface" />
  ) : (
    <View className="h-3 w-3 rounded-sm bg-action" />
  );
}

/**
 * One end of the trip as one tap target, as in the preview: Sender or Receiver and how to meet,
 * the name (or Add contact), the phone, then the address, building, unit and note on one line.
 */
function EndRow({ side, end, address, onPress }: { side: Side; end: ParcelEnd; address: string; onPress: () => void }) {
  const complete = isEndComplete(end);
  const role = sideRole(side);
  const name = end.name.trim();
  const details = endLine(address, end);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${role}: ${name || "Add contact"}, ${details}. ${complete ? "Edit" : "Add"}`}
      onPress={onPress}
      className="min-h-touch flex-row items-center gap-3 py-1 active:opacity-70"
    >
      <View className="w-3 items-center self-start pt-1.5">
        <EndMark side={side} />
      </View>
      <View className="flex-1 gap-0.5">
        <Text className="text-sm text-text-muted">{`${role} · ${meetLabel(end.meet_at)}`}</Text>
        <Text className={name ? "text-base font-bold text-text" : "text-base font-bold text-text-muted"}>
          {name || "Add contact"}
        </Text>
        {end.phone ? <Text className="text-sm text-text-muted">{`+91 ${end.phone}`}</Text> : null}
        <Text className="text-sm text-text-muted">{details}</Text>
      </View>
      {complete ? (
        <View className="rounded-full bg-info-surface px-3 py-1.5">
          <Text className="text-xs font-bold text-text-link">Edit</Text>
        </View>
      ) : (
        <View className="rounded-full bg-action-surface px-3.5 py-2">
          <Text className="text-sm font-bold text-text">Add</Text>
        </View>
      )}
    </Pressable>
  );
}

/**
 * Review parcel (V3 preview): sending or receiving, both ends, the vehicle, who pays, PIN
 * confirmation and the package guidelines, then Confirm with the server's fare on the button
 * (§5.2, item 4). The prices, the limits and the prohibited list all come from the server.
 */
export function ParcelReviewScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<Record<string, string>>();
  const { pickupLat, pickupLng, pickupLabel, dropLat, dropLng, dropLabel, vehicle } = params;
  const trip = useMemo(
    () => tripFrom({ pickupLat, pickupLng, pickupLabel, dropLat, dropLng, dropLabel }),
    [pickupLat, pickupLng, pickupLabel, dropLat, dropLng, dropLabel],
  );
  const { draft, setMode, setPayer, setPinRequired } = useParcelDraft();
  const [guideOpen, setGuideOpen] = useState(false);

  // The prices chosen on the last screen are still kept (the same trip, the same key).
  const quotes = useFareQuotes(trip, true, "PARCEL");
  const list = quotes.data?.quotes ?? [];
  const quote = list.find((item) => item.vehicle_type === vehicle) ?? null;
  const rules = useAvailability(
    trip ? { latitude: Number(trip.pickup.latitude), longitude: Number(trip.pickup.longitude) } : null,
  );

  const book = useMutation({
    mutationFn: () => bookParcel(quote!.id, toRequest(draft)),
    onSuccess: (ride) => {
      // The quotes are used up: forget them, so a later parcel gets fresh prices.
      queryClient.removeQueries({ queryKey: ["rides", "quotes"] });
      router.replace(`/rides/ride/${ride.id}` as never);
    },
    onError: async (error) => {
      const code = isApiRequestError(error) ? error.code : null;
      if (code === "quote_expired" || code === "quote_used") void quotes.refetch();
      if (code === "ride_already_open") {
        const openId = await findOpenRide().catch(() => null);
        if (openId) router.replace(`/rides/ride/${openId}` as never);
      }
    },
  });

  const edit = (side: Side) =>
    router.push({
      pathname: "/rides/parcel/contact",
      params: { side, address: side === "pickup" ? trip?.pickup.address : trip?.drop.address },
    } as never);
  // Back to the parcel search. When it is still under Review it keeps what was typed there;
  // otherwise it opens with this pickup. What was typed for the parcel is kept either way.
  const editRoute = () =>
    router.dismissTo({ pathname: "/rides/parcel", params: { pickupLat, pickupLng, pickupLabel } } as never);

  if (trip === null) {
    return (
      <Notice text="Trip details are missing. Go back and choose where it should go.">
        <Button variant="secondary" onPress={() => router.back()}>
          Back
        </Button>
      </Notice>
    );
  }
  if (quotes.isPending) {
    return (
      <View className="flex-1 items-center justify-center gap-2 bg-canvas">
        <ActivityIndicator color={COLOR_TOKENS.action} />
        <Text className="text-sm text-text-muted">Getting prices…</Text>
      </View>
    );
  }
  if (quotes.isError) {
    return (
      <Notice title="Price unavailable" text={describeError(quotes.error, "read").message}>
        <Button variant="secondary" onPress={() => void quotes.refetch()}>
          Refresh price
        </Button>
      </Notice>
    );
  }
  if (quote === null) {
    return (
      <Notice title="Vehicle unavailable" text="This vehicle isn't available for this trip. Go back and choose another.">
        <Button variant="secondary" onPress={() => router.back()}>
          Choose another
        </Button>
      </Notice>
    );
  }

  const fare = formatMoney(quote.fare_paise);
  const vehicleName = VEHICLES[quote.vehicle_type].name;
  const limits = limitsText(quote);
  const valueCap = rules.data?.parcel_rules.value_cap_paise;
  const ready = canConfirm(draft);

  return (
    <View className="flex-1 bg-canvas">
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
        <Toggle
          label="Sending or receiving"
          value={draft.mode}
          options={[
            { value: "SEND", label: "I'm sending" },
            { value: "RECEIVE", label: "I'm receiving" },
          ]}
          onChange={setMode}
        />

        <Card className="gap-3">
          <View className="flex-row items-center justify-between gap-3">
            <Text className="text-base font-extrabold text-text">Trip details</Text>
            <Pressable
              accessibilityRole="link"
              onPress={editRoute}
              className="min-h-touch justify-center px-1 active:opacity-70"
            >
              <Text className="text-sm font-bold text-text-link">Edit route</Text>
            </Pressable>
          </View>
          <EndRow side="pickup" end={draft.pickup} address={trip.pickup.address} onPress={() => edit("pickup")} />
          <View className="h-px bg-line" />
          <EndRow side="drop" end={draft.drop} address={trip.drop.address} onPress={() => edit("drop")} />
          <View className="h-px bg-line" />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${vehicleName}, ${limits}. Change vehicle`}
            onPress={() => router.back()}
            className="min-h-touch flex-row items-center gap-3 active:opacity-70"
          >
            <Image source={VEHICLE_ART[quote.vehicle_type]} contentFit="contain" style={{ width: 56, aspectRatio: ART_RATIO }} />
            <View className="flex-1">
              <Text className="text-base font-bold text-text">{vehicleName}</Text>
              <Text className="text-sm text-text-muted">{limits}</Text>
            </View>
            <ChevronRight size={20} color={COLOR_TOKENS.textMuted} />
          </Pressable>
        </Card>

        <Card className="gap-3">
          <Text className="text-base font-extrabold text-text">Who pays?</Text>
          <Toggle
            label="Who pays"
            value={draft.payer}
            options={[
              { value: "SENDER", label: "Sender" },
              { value: "RECEIVER", label: "Receiver" },
            ]}
            onChange={setPayer}
          />
          <Text className="text-sm text-text-muted">{payerLine(draft.payer, fare)}</Text>
        </Card>

        <Card className="flex-row items-center gap-3">
          <View className="flex-1 gap-0.5">
            <Text className="text-base font-extrabold text-text">PIN confirmation</Text>
            <Text className="text-sm text-text-muted">Verify delivery with a 4-digit PIN.</Text>
          </View>
          <Switch
            accessibilityLabel="PIN confirmation"
            value={draft.pinRequired}
            onValueChange={setPinRequired}
            trackColor={{ false: COLOR_TOKENS.line, true: COLOR_TOKENS.action }}
            thumbColor={COLOR_TOKENS.white}
            ios_backgroundColor={COLOR_TOKENS.line}
          />
        </Card>

        <Card className="py-2">
          <Pressable
            accessibilityRole="button"
            onPress={() => setGuideOpen(true)}
            className="min-h-touch flex-row items-center gap-3 active:opacity-70"
          >
            <View className="h-9 w-9 items-center justify-center rounded-full bg-surface-sunken">
              <Package size={19} color={COLOR_TOKENS.textMuted} />
            </View>
            <View className="flex-1">
              <Text className="text-base font-bold text-text">Package guidelines</Text>
              <Text className="text-sm text-text-muted">
                {["Sealed", valueCap !== undefined ? `Up to ${formatMoney(valueCap)}` : null, "Prohibited items"]
                  .filter(Boolean)
                  .join(" · ")}
              </Text>
            </View>
            <ChevronRight size={20} color={COLOR_TOKENS.textMuted} />
          </Pressable>
        </Card>
      </ScrollView>

      <View style={{ paddingBottom: Math.max(insets.bottom, 12) }} className="gap-2 border-t border-line bg-surface px-4 pt-3">
        <Text className="text-center text-xs text-text-muted">
          {ready ? AGREEMENT : "Add a valid name and phone for both contacts."}
        </Text>
        {book.isError ? (
          <Text accessibilityRole="alert" className="text-center text-sm text-danger-text">
            {errorText(book.error)}
          </Text>
        ) : null}
        <Button
          variant="secondary"
          size="xl"
          block
          className="rounded-2xl"
          disabled={!ready}
          loading={book.isPending}
          onPress={() => book.mutate()}
        >
          {`Confirm parcel · ${fare}`}
        </Button>
      </View>

      <GuidelinesSheet
        open={guideOpen}
        onOpenChange={setGuideOpen}
        availability={rules.data}
        loading={rules.isPending}
        error={rules.isError ? describeError(rules.error, "read").message : null}
        onRetry={() => void rules.refetch()}
      />
    </View>
  );
}

function Notice({ title, text, children }: { title?: string; text: string; children: ReactNode }) {
  return (
    <View className="flex-1 items-center justify-center gap-3 bg-canvas px-6">
      {title ? <Text className="text-center text-lg font-extrabold text-text">{title}</Text> : null}
      <Text className="text-center text-base text-text-muted">{text}</Text>
      {children}
    </View>
  );
}
