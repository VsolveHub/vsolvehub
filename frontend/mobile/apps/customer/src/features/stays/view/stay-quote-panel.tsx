// Ported from frontend/apps/customer/features/stays/view/stay-quote-panel.tsx
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isApiRequestError } from "@vsolve/api-client";
import { describeError } from "@vsolve/query/native";
import {
  Button,
  COLOR_TOKENS,
  Input,
  QuantityStepper,
  Select,
  Text,
  Textarea,
  TouchDatePicker,
} from "@vsolve/mobile-ui";
import { AlertCircle, Calendar, Info, Phone, Users } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import {
  formatPaise,
  formatRate,
  pricePeriodOf,
  roomConfigurationName,
  stayLengthLabel,
  unitPriceText,
  type StayProperty,
} from "../model";
import { addDaysIso, formatReadableDate, todayIso } from "../pickup-time";
import { createStayEnquiry, fetchStayQuote } from "../queries";
import { StayEnquirySent } from "./stay-enquiry-sent";
import { StaySignInCard, useIsSignedIn } from "./stay-sign-in-card";

interface StayQuotePanelProps {
  property: StayProperty;
  onSelectUnit?: (unitId: string) => void;
  onViewProperty?: () => void;
  onBookVisit?: () => void;
  initialUnitId?: string;
  /** The look the guest is looking at, sent with the enquiry so the host knows which room. */
  lookId?: string;
  /** "1 BHK · With balcony": shown so the guest sees what they are asking about. */
  lookName?: string;
}

/** Server limits, in the property's unit: 24 months or 90 nights. */
const LENGTH_CHOICES = { HOUR: 90, DAY: 90, WEEK: 90, MONTH: 24, NIGHT: 90 } as const;

function refusalMessage(err: unknown, minimumLabel: string): string {
  if (isApiRequestError(err)) {
    if (err.code === "min_stay_not_met") return `Minimum stay is ${minimumLabel}.`;
    if (err.code === "dates_unavailable") return "The host isn't taking stays from that date.";
  }
  return describeError(err, "mutation").message;
}

const isSignInError = (error: unknown) => isApiRequestError(error) && error.status === 401;

/**
 * The guest's side of a stay: send an enquiry, and the host calls.
 *
 * Nothing is paid here. The guest picks a room (when there is more than one), a start date,
 * how long (months or nights, whichever the property is priced in) and how many people. The
 * estimate is the server's quote for that room and length, so the guest knows roughly what to
 * expect before the call.
 */
export function StayQuotePanel({
  property,
  onSelectUnit,
  onViewProperty,
  onBookVisit,
  initialUnitId,
  lookId,
  lookName,
}: StayQuotePanelProps) {
  const queryClient = useQueryClient();
  const signedIn = useIsSignedIn();
  const [chosenPeriod, setChosenPeriod] = useState<string | null>(null);
  const minimum = Math.max(property.min_stay_nights ?? 1, 1);
  const [checkIn, setCheckIn] = useState(() => addDaysIso(todayIso(), 7));
  const [dateOpen, setDateOpen] = useState(false);
  const [length, setLength] = useState(minimum);
  const [lengthText, setLengthText] = useState(String(minimum));
  const [selectedUnitId, setSelectedUnitId] = useState<string>(
    property.units.find((u) => u.id === initialUnitId)?.id ?? property.units[0]?.id ?? "",
  );
  const [adultCount, setAdultCount] = useState(1);
  const [childCount, setChildCount] = useState(0);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);

  const selectedUnit = property.units.find((u) => u.id === selectedUnitId) ?? property.units[0];
  const prices = selectedUnit?.prices ?? [];
  const selectedPrice = prices.find((price) => price.period === chosenPeriod) ?? prices[0];
  const period = pricePeriodOf(selectedPrice?.period);
  const monthly = period === "MONTH";
  const perBed = selectedUnit?.price_basis === "PER_BED";
  const minimumLabel = stayLengthLabel(minimum, period);
  const maxLength = LENGTH_CHOICES[period];
  // Only a look of the chosen room type travels with the enquiry.
  const chosenLookId =
    lookId && (selectedUnit?.looks ?? []).some((look) => look.id === lookId) ? lookId : undefined;
  // Room capacity gates the total headcount.
  const maxGuests = Math.max(selectedUnit?.max_guests ?? 1, 1);
  const adults = Math.min(Math.max(adultCount, 1), Math.max(maxGuests - childCount, 1));
  const children = Math.min(childCount, Math.max(maxGuests - adults, 0));
  const totalGuests = adults + children;

  const quote = useQuery({
    queryKey: ["stay-quote", property.id, selectedUnitId, checkIn, length, period, totalGuests],
    queryFn: () =>
      fetchStayQuote({
        property_id: property.id,
        unit_id: selectedUnitId || null,
        check_in: checkIn,
        length,
        price_period: period,
        guest_count: totalGuests,
      }),
    enabled: Boolean(property.id && checkIn && selectedUnitId && selectedPrice),
    retry: false,
  });

  // Both numbers come from the server: the listed rate, and the quote for this length.
  const rate = quote.data?.nightly_rate_paise ?? selectedPrice?.amount_paise;
  const estimate = quote.data?.total_quote_paise ?? null;
  const quoteProblem = quote.error ? refusalMessage(quote.error, minimumLabel) : null;

  // The quote is open to everyone; sending an enquiry shares the guest's name and phone, so it
  // needs an account.
  const mutation = useMutation({
    mutationFn: () =>
      createStayEnquiry({
        property_id: property.id,
        unit_id: selectedUnitId || null,
        look_id: chosenLookId ?? null,
        check_in: checkIn,
        stay_length: length,
        price_period: period,
        guest_count: totalGuests,
        adults,
        children,
        message,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["my-stay-enquiries"] });
    },
    // A 401 shows as the "session ended" card, not as a message.
    onError: (err: unknown) => {
      if (!isSignInError(err)) setError(refusalMessage(err, minimumLabel));
    },
  });
  const sessionEnded = isSignInError(mutation.error);

  if (mutation.data) {
    return (
      <StayEnquirySent
        enquiry={mutation.data}
        onViewProperty={onViewProperty}
        onBookVisit={onBookVisit}
      />
    );
  }

  const reset = () => {
    setError(null);
    mutation.reset();
  };

  const handleSubmit = () => {
    setError(null);
    if (!checkIn) {
      setError(monthly ? "Choose a move-in date." : "Choose a check-in date.");
      return;
    }
    if (quoteProblem) {
      setError(quoteProblem);
      return;
    }
    mutation.mutate();
  };

  const commitLength = (raw: string) => {
    const next = Number(raw);
    const clamped = Number.isInteger(next) ? Math.min(maxLength, Math.max(minimum, next)) : minimum;
    setLength(clamped);
    setLengthText(String(clamped));
    reset();
  };

  const periodOptions = prices.map((price) => ({
    value: price.period,
    label: `${formatRate(price.amount_paise, pricePeriodOf(price.period))}${perBed ? " per bed" : " per room"}`,
  }));

  const rateLine =
    rate == null
      ? "Price unavailable"
      : `${formatRate(rate, period)} × ${length}${perBed ? ` × ${totalGuests} guests` : ""}`;
  const estimateText = quote.isFetching
    ? "Calculating…"
    : estimate == null
      ? "Ask the owner"
      : `about ${formatPaise(estimate)}`;
  const problem = error ?? quoteProblem;

  return (
    <View>
      <Text className="text-xs text-text-secondary">
        The host calls you to talk it through. Nothing is paid here.
      </Text>

      <View className="mt-6 gap-5">
        {property.units.length > 1 ? (
          <View className="gap-1.5">
            <Text className="text-xs font-bold text-text">Room</Text>
            <View className="gap-2">
              {property.units.map((unit) => {
                const active = selectedUnitId === unit.id;
                return (
                  <Pressable
                    key={unit.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => {
                      setSelectedUnitId(unit.id);
                      setChosenPeriod(null);
                      setAdultCount(1);
                      setChildCount(0);
                      onSelectUnit?.(unit.id);
                      reset();
                    }}
                    className={`min-h-11 flex-row items-center justify-between gap-2 rounded-control border p-3 ${
                      active ? "border-action bg-action-surface" : "border-line bg-surface"
                    }`}
                  >
                    <Text className="flex-1 text-xs font-bold text-text">{roomConfigurationName(unit)}</Text>
                    <Text className="text-xs font-extrabold text-action">{unitPriceText(unit)}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        {chosenLookId && lookName ? (
          <Text
            testID="enquiry-look"
            className="rounded-control bg-surface-sunken px-3 py-2 text-xs text-text-secondary"
          >
            You&apos;re asking about <Text className="font-bold text-text">{lookName}</Text>
          </Text>
        ) : null}

        <View className="gap-3">
          <View className="gap-1.5">
            <View className="flex-row items-center gap-1.5">
              <Calendar size={14} color={COLOR_TOKENS.textSecondary} />
              <Text className="text-xs font-bold text-text">{monthly ? "Move-in date" : "Check-in date"}</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${monthly ? "Move-in date" : "Check-in date"}: ${formatReadableDate(checkIn)}`}
              onPress={() => setDateOpen(true)}
              className="min-h-11 flex-row items-center justify-between rounded-control border border-line-strong bg-surface px-3.5 py-2.5"
            >
              <Text className="text-base text-text">{checkIn.split("-").reverse().join("/")}</Text>
              <Calendar size={18} color={COLOR_TOKENS.textSecondary} />
            </Pressable>
            <TouchDatePicker
              open={dateOpen}
              onOpenChange={setDateOpen}
              value={checkIn}
              minDate={todayIso()}
              title={monthly ? "Move-in date" : "Check-in date"}
              onChange={(value) => {
                setCheckIn(value);
                reset();
              }}
            />
          </View>

          <View className="gap-1.5">
            <Text className="text-xs font-bold text-text">{`For how many ${period.toLowerCase()}s`}</Text>
            <Input
              accessibilityLabel={`For how many ${period.toLowerCase()}s`}
              keyboardType="number-pad"
              value={lengthText}
              onChangeText={(raw) => {
                setLengthText(raw);
                const next = Number(raw);
                if (raw !== "" && Number.isInteger(next) && next >= 1) {
                  setLength(next);
                  reset();
                }
              }}
              onBlur={() => commitLength(lengthText)}
              className="min-h-11 rounded-control border border-line bg-surface-sunken px-3.5 py-2.5 text-sm font-medium text-text"
            />
          </View>
        </View>

        <View className="relative z-20 gap-1.5">
          <Text className="text-xs font-bold text-text">Price period</Text>
          <Select
            presentation="dropdown"
            value={period}
            placeholder="Price period"
            options={periodOptions}
            onChange={(event) => {
              setChosenPeriod(event.target.value);
              reset();
            }}
          />
        </View>

        {/* Adults + Children breakdown */}
        <View className="gap-2">
          <View className="flex-row items-center gap-1.5">
            <Users size={14} color={COLOR_TOKENS.textSecondary} />
            <Text className="text-xs font-bold text-text">Guests</Text>
          </View>
          <View className="flex-row items-center justify-between rounded-control border border-line bg-surface-sunken px-3.5 py-2">
            <View>
              <Text className="text-sm font-semibold text-text">Adults</Text>
              <Text className="text-[11px] text-text-secondary">Age 13+</Text>
            </View>
            <QuantityStepper
              roundedButtons
              hideLabel
              label="Adults"
              value={adultCount}
              min={1}
              max={Math.max(maxGuests - childCount, 1)}
              decrementLabel="Decrease adults"
              incrementLabel="Increase adults"
              onChange={(next) => setAdultCount(next)}
            />
          </View>
          <View className="flex-row items-center justify-between rounded-control border border-line bg-surface-sunken px-3.5 py-2">
            <View>
              <Text className="text-sm font-semibold text-text">Children</Text>
              <Text className="text-[11px] text-text-secondary">Under 13</Text>
            </View>
            <QuantityStepper
              roundedButtons
              hideLabel
              label="Children"
              value={childCount}
              min={0}
              max={Math.max(maxGuests - adultCount, 0)}
              decrementLabel="Decrease children"
              incrementLabel="Increase children"
              onChange={(next) => setChildCount(next)}
            />
          </View>
          <Text className="px-1 text-[11px] text-text-secondary">
            <Text className="font-semibold text-text">{totalGuests}</Text> guest
            {totalGuests === 1 ? "" : "s"} total
            {maxGuests > 1 ? ` · room fits up to ${maxGuests}` : ""}
          </Text>
        </View>

        <View className="gap-1.5">
          <Text className="text-xs font-bold text-text">Message to the host (optional)</Text>
          <Textarea
            accessibilityLabel="Message to the host (optional)"
            value={message}
            onChangeText={setMessage}
            placeholder="e.g. Working professional, can visit this weekend."
            rows={2}
            className="rounded-control border border-line bg-surface-sunken p-3 text-xs text-text"
          />
        </View>

        <View className="gap-2.5 rounded-control border border-line bg-surface-sunken p-4">
          <View className="flex-row items-center justify-between gap-2">
            <Text className="flex-1 text-xs text-text-secondary">{rateLine}</Text>
            <Text className="text-sm font-bold text-text">{estimateText}</Text>
          </View>
          <View className="flex-row items-start gap-1.5 pt-1">
            <Phone size={14} color={COLOR_TOKENS.textSecondary} />
            <Text className="flex-1 text-[11px] text-text-secondary">Your name and phone go to the owner.</Text>
          </View>
          <View className="flex-row items-start gap-1.5">
            <Info size={14} color={COLOR_TOKENS.textSecondary} />
            <Text className="flex-1 text-[11px] text-text-secondary">
              Estimate only. Agree the final price with the owner.
            </Text>
          </View>
        </View>

        {problem ? (
          <View
            accessibilityRole="alert"
            className="flex-row items-center gap-2 rounded-control border border-danger-line bg-danger-surface p-3"
          >
            <AlertCircle size={16} color={COLOR_TOKENS.danger} />
            <Text className="flex-1 text-xs font-medium text-danger-text">{problem}</Text>
          </View>
        ) : null}

        {!signedIn || sessionEnded ? (
          <StaySignInCard
            title="Sign in to send an enquiry"
            message="The host calls you on your phone number. Your dates stay here while you sign in."
            expired={sessionEnded && signedIn}
            onSignIn={() => mutation.reset()}
          />
        ) : (
          <Button
            className="w-full py-3"
            disabled={mutation.isPending || quote.isFetching || !selectedPrice || Boolean(quoteProblem)}
            loading={mutation.isPending}
            loadingLabel="Sending enquiry…"
            onPress={handleSubmit}
          >
            Send enquiry
          </Button>
        )}
      </View>
    </View>
  );
}
