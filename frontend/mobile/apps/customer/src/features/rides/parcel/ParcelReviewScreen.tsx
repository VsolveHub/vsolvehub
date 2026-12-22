import { useMutation, useQueryClient } from "@tanstack/react-query";
import { isApiRequestError } from "@vsolve/api-client";
import { Button, COLOR_TOKENS, Text, cn, formatMoney } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ArrowDownLeft, ArrowUpRight, ChevronRight, Package, Pencil, Plus, ShieldCheck } from "lucide-react-native";
import { useMemo, useState, type ReactNode } from "react";
import { ActivityIndicator, Pressable, ScrollView, Switch, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ART_RATIO, VEHICLE_ART } from "../art";
import { goBackOr } from "../go-back";
import { LineClamp } from "../line-clamp";
import { bookParcel, findOpenRide, useAvailability, useFareQuotes } from "../queries";
import { tripFrom } from "../trip-params";
import { VEHICLES } from "../vehicles";
import { useParcelDraft } from "./draft";
import { EndMark } from "./EndMark";
import { GuidelinesSheet } from "./GuidelinesSheet";
import {
  canConfirm,
  endExtras,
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
  "By confirming, you agree your package follows the guidelines and contains no prohibited items. Items are not insured.";

function errorText(error: unknown): string {
  const code = isApiRequestError(error) ? error.code : null;
  if (code === "quote_expired" || code === "quote_used") return "The price changed. Check the new price and confirm again.";
  if (code === "ride_already_open") return "You already have a ride or a parcel going.";
  if (code === "vehicle_unavailable") return "This vehicle can't be booked here right now. Go back and choose another.";
  return describeError(error, "mutation").message;
}

/** The preview's white panel. */
function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return <View className={cn("rounded-[20px] border border-line bg-surface p-4 shadow-sm", className)}>{children}</View>;
}

/** A panel's title, with a link or a value at the right. */
function PanelTitle({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <View className="flex-row items-center justify-between gap-2">
      <Text accessibilityRole="header" className="flex-1 text-lg font-extrabold text-text">
        {title}
      </Text>
      {children}
    </View>
  );
}

/**
 * One end of the trip as one tap target, as in the preview: Sender or Receiver and where to meet,
 * the address, then the saved name and number and the building, unit and note, with Edit or Add.
 */
function EndRow({ side, end, address, onPress }: { side: Side; end: ParcelEnd; address: string; onPress: () => void }) {
  const complete = isEndComplete(end);
  const role = sideRole(side);
  const meet = meetLabel(end.meet_at);
  const name = end.name.trim();
  const extras = endExtras(end);
  const action = `${complete ? "Edit" : "Add"} ${role.toLowerCase()} details`;
  const said = [meet, address, complete ? `${name}, +91 ${end.phone}` : null, extras || null].filter(Boolean).join(", ");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${action}. ${said}`}
      onPress={onPress}
      className="min-h-touch flex-row gap-3 active:opacity-70"
    >
      {/* The dashed line runs from the pickup's mark down to the drop's, as in the preview. */}
      <View className="w-3 items-center">
        <View className={side === "drop" ? "h-3.5 border-l border-dashed border-line-strong" : "h-3.5"} />
        <EndMark side={side} />
        {side === "pickup" ? <View className="flex-1 border-l border-dashed border-line-strong" /> : null}
      </View>
      <View className="flex-1 gap-1 py-3">
        <Text className={side === "pickup" ? "text-xs font-bold text-success" : "text-xs font-bold text-action-strong"}>
          {role}
          <Text className="font-normal text-text-muted">{` · ${meet}`}</Text>
        </Text>
        {/* One line (V25): the contact page shows the whole address. */}
        <LineClamp className="text-base font-bold text-text">{address}</LineClamp>
        {complete ? (
          <Text className="text-xs font-semibold text-text-secondary">
            {name}
            {/* A no-break space: the number never parts from its +91 when the line wraps (V24). */}
            <Text className="font-normal text-text-muted">{` · +91\u00a0${end.phone}`}</Text>
          </Text>
        ) : null}
        {extras ? <Text className="text-xs text-text-muted">{extras}</Text> : null}
      </View>
      <View className="py-3">
        {complete ? (
          <View className="mt-2 min-h-8 flex-row items-center gap-1 rounded-xl bg-info-surface px-2.5">
            <Pencil size={13} color={COLOR_TOKENS.textLink} />
            <Text className="text-xs font-bold text-text-link">Edit</Text>
          </View>
        ) : (
          <View className="mt-2 min-h-8 flex-row items-center gap-1 rounded-xl bg-action-surface px-2.5">
            <Plus size={13} color={COLOR_TOKENS.actionStrong} />
            <Text className="text-xs font-bold text-action-strong">Add</Text>
          </View>
        )}
      </View>
    </Pressable>
  );
}

/**
 * Review parcel (V3 preview): sending or receiving, the trip with both ends and the vehicle, who
 * pays and the delivery PIN, the package guidelines, then Confirm with the server's fare on the
 * button (§5.2, item 4). The prices, the limits and the prohibited list all come from the server.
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
  // Back to the vehicles. Opened by its address, with no list before it, it opens one for this trip.
  const changeVehicle = () =>
    goBackOr(router, {
      pathname: "/rides/parcel/choose",
      params: { pickupLat, pickupLng, pickupLabel, dropLat, dropLng, dropLabel },
    } as never);

  if (trip === null) {
    return (
      <Notice text="Trip details are missing. Go back and choose where it should go.">
        <Button variant="secondary" onPress={() => goBackOr(router, "/rides/parcel" as never)}>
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
        <Button variant="secondary" onPress={changeVehicle}>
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
            { value: "SEND", label: "I'm sending", icon: ArrowUpRight },
            { value: "RECEIVE", label: "I'm receiving", icon: ArrowDownLeft },
          ]}
          onChange={setMode}
        />

        <Panel className="pb-0">
          <PanelTitle title="Trip details">
            <Pressable
              accessibilityRole="link"
              onPress={editRoute}
              className="min-h-touch flex-row items-center gap-1.5 px-1 active:opacity-70"
            >
              <Pencil size={15} color={COLOR_TOKENS.textLink} />
              <Text className="text-sm font-bold text-text-link">Edit route</Text>
            </Pressable>
          </PanelTitle>
          <View className="mb-1.5 mt-1">
            <EndRow side="pickup" end={draft.pickup} address={trip.pickup.address} onPress={() => edit("pickup")} />
            <View className="ml-6 h-px bg-line" />
            <EndRow side="drop" end={draft.drop} address={trip.drop.address} onPress={() => edit("drop")} />
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Change vehicle. ${vehicleName}, ${limits}`}
            onPress={changeVehicle}
            className="-mx-4 min-h-16 flex-row items-center gap-3 rounded-b-[19px] border-t border-line bg-canvas px-4 py-2.5 active:opacity-70"
          >
            <Image source={VEHICLE_ART[quote.vehicle_type]} contentFit="contain" style={{ width: 53, aspectRatio: ART_RATIO }} />
            <View className="flex-1">
              <Text className="text-base font-bold text-text">{vehicleName}</Text>
              <Text className="text-xs text-text-muted">{limits}</Text>
            </View>
            <ChevronRight size={17} color={COLOR_TOKENS.textMuted} />
          </Pressable>
        </Panel>

        <Panel className="gap-2.5">
          <PanelTitle title="Who pays?">
            <Text className="text-lg font-extrabold text-text">{fare}</Text>
          </PanelTitle>
          <Toggle
            label="Who pays"
            value={draft.payer}
            options={[
              { value: "SENDER", label: "Sender" },
              { value: "RECEIVER", label: "Receiver" },
            ]}
            onChange={setPayer}
          />
          <Text className="text-xs text-text-muted">{payerLine(draft.payer)}</Text>
          <View className="my-1 h-px bg-line" />
          <View className="flex-row items-center gap-3">
            <ShieldCheck size={20} color={COLOR_TOKENS.textSecondary} />
            <View className="flex-1 gap-0.5">
              <Text className="text-base font-bold text-text">Delivery PIN</Text>
              <Text className="text-xs text-text-muted">
                {draft.pinRequired ? "Receiver confirms with a 4-digit PIN" : "No PIN needed at delivery"}
              </Text>
            </View>
            <Switch
              accessibilityLabel="Delivery PIN"
              value={draft.pinRequired}
              onValueChange={setPinRequired}
              trackColor={{ false: COLOR_TOKENS.line, true: COLOR_TOKENS.action }}
              thumbColor={COLOR_TOKENS.white}
              ios_backgroundColor={COLOR_TOKENS.line}
            />
          </View>
        </Panel>

        <Pressable
          accessibilityRole="button"
          onPress={() => setGuideOpen(true)}
          className="min-h-touch flex-row items-center gap-2.5 rounded-[20px] border border-line bg-surface p-4 shadow-sm active:opacity-70"
        >
          <Package size={20} color={COLOR_TOKENS.textSecondary} />
          <View className="flex-1 gap-0.5">
            <Text className="text-base font-bold text-text">Package guidelines</Text>
            <Text className="text-xs text-text-muted">
              {[valueCap !== undefined ? `Value limit ${formatMoney(valueCap)}` : null, "Prohibited items"]
                .filter(Boolean)
                .join(" · ")}
            </Text>
          </View>
          <ChevronRight size={17} color={COLOR_TOKENS.textMuted} />
        </Pressable>
      </ScrollView>

      <View style={{ paddingBottom: Math.max(insets.bottom, 12) }} className="gap-2 border-t border-line bg-surface px-4 pt-3">
        <Text className="text-center text-xs text-text-muted">
          {ready ? AGREEMENT : `Add ${isEndComplete(draft.pickup) ? "receiver" : "sender"} details to continue.`}
        </Text>
        {book.isError ? (
          <Text accessibilityRole="alert" className="text-center text-sm text-danger-text">
            {errorText(book.error)}
          </Text>
        ) : null}
        <Button
          variant="secondary"
          size="xl"
          labelSize="lg"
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
