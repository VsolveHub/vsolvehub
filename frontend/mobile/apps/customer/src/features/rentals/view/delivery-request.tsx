import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Badge,
  Button,
  COLOR_TOKENS,
  FluidTextInput,
  formatMoney,
  Text,
  useMaxFontScale,
  useToast,
} from "@vsolve/mobile-ui";
import {
  isPaymentPreviewChanged,
  usePaymentBox,
  type PaymentFunding,
  type PaymentReference,
} from "@vsolve/query/native";
import { Truck } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { type RentalBooking } from "../model";
import { getApiClient, useCompleteOrOpenCheckout } from "@vsolve/mobile-core";
import { AmountChangedNotice, PayBox } from "@/features/payment/view/pay-box";
import { rentalTransportAction } from "../queries";

export const TRANSPORT_TRIP_LABELS: Record<string, string> = {
  ONE_WAY: "Drop only",
  ROUND_TRIP: "Drop and collect",
};

export function transportStepLabel(status: string | undefined): string {
  switch ((status ?? "").toUpperCase()) {
    case "REQUESTED":
      return "Waiting for owner's price";
    case "QUOTED":
      return "Transport price received";
    case "ACCEPTED":
      return "Transport agreed";
    case "OUT_FOR_DELIVERY":
      return "Out for delivery";
    case "DELIVERED":
      return "Delivered";
    case "DECLINED":
      return "Delivery declined";
    case "EXPIRED":
      return "Delivery request expired";
    case "CANCELLED":
      return "Delivery cancelled";
    default:
      return status ?? "";
  }
}

function formatDateTime(value: Date | string | number | undefined | null): string {
  if (!value) return "";
  const d = new Date(value);
  if (isNaN(d.getTime())) return String(value);
  return d.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "numeric",
    hour12: true,
  });
}

type Action = "accept" | "reject" | "switch-to-pickup";

/**
 * The customer's side of a delivery request.
 *
 * Nothing has been charged until the customer accepts the owner's transport price; accepting
 * opens one payment for rent, platform fee, deposit and transport. A declined or expired request
 * leaves two ways forward: switch to self pickup (and pay the pickup amount) or cancel.
 */
export function DeliveryRequest({ booking }: { booking: RentalBooking }) {
  const maxFontScale = useMaxFontScale();
  const toast = useToast();
  const qc = useQueryClient();
  const transport = booking.transport;
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const status = transport?.status;
  const waitingForAnswer =
    booking.status === "AWAITING_TRANSPORT_QUOTE" && status === "QUOTED" && Boolean(transport?.quote_paise);
  const ended =
    booking.status === "AWAITING_TRANSPORT_QUOTE" && (status === "DECLINED" || status === "EXPIRED");
  // Both ways on from here start the payment, so both show the pay box.
  const reference: PaymentReference | null =
    waitingForAnswer || ended ? { kind: "RENTAL_BOOKING", reference_id: booking.id } : null;
  const box = usePaymentBox(getApiClient(), reference);
  const toPay = box.preview?.to_pay_paise ?? null;

  const completeOrOpenCheckout = useCompleteOrOpenCheckout();
  const act = useMutation({
    mutationFn: ({
      action,
      note: text,
      funding,
    }: {
      action: Action;
      note?: string;
      funding?: PaymentFunding;
    }) => rentalTransportAction(booking.id, action, text ?? "", funding),
    onSuccess: async (updated: any, { action }) => {
      setRejecting(false);
      setNote("");
      void qc.invalidateQueries({ queryKey: ["my-rentals"] });
      if (action === "reject") {
        toast.notify("Sent back to the owner. They can send a new price.", "success");
        return;
      }
      const attemptId = updated?.deposit?.payment_attempt_id || booking.deposit?.payment_attempt_id;
      if (!attemptId) return;
      try {
        const result = await completeOrOpenCheckout(String(attemptId));
        if (result.attempt.status === "CAPTURED") {
          toast.notify("Paid. Nothing was left to pay.", "success");
        } else if (result.mode === "pending") {
          toast.notify("Your payment is still getting ready. Use Pay Now on this booking in a moment.", "info");
        } else {
          toast.notify("We are confirming your payment. This booking updates once it is confirmed.", "info");
        }
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Could not complete payment.");
      } finally {
        void qc.invalidateQueries({ queryKey: ["my-rentals"] });
      }
    },
    onError: (err: unknown) => {
      if (isPaymentPreviewChanged(err)) {
        void box.refresh();
        return;
      }
      setError(err instanceof Error ? err.message : "Failed to process transport request.");
    },
  });

  const pay = (action: "accept" | "switch-to-pickup") => {
    if (box.funding === null) return;
    setError(null);
    act.mutate({ action, funding: box.funding });
  };

  const payBox = reference ? (
    <View>
      {isPaymentPreviewChanged(act.error) ? <AmountChangedNotice /> : null}
      <PayBox box={box} reference={reference} />
    </View>
  ) : null;

  if (!transport) return null;
  const quote = transport.quote_paise ?? 0;
  const address = booking.delivery_address as
    | { line?: string; area?: string; city?: string; pincode?: string; contact_phone?: string }
    | undefined;

  return (
    <View className="mt-3 rounded-xl border border-line bg-surface-sunken p-3.5">
      <View className="flex-row items-center justify-between gap-2">
        <View className="flex-row items-center gap-1.5">
          <Truck size={16} color={COLOR_TOKENS.action} />
          <Text className="text-xs font-bold text-navy-900">Delivery</Text>
        </View>
        <Badge tone={ended ? "danger" : status === "DELIVERED" ? "success" : "warning"}>
          {transportStepLabel(status)}
        </Badge>
      </View>

      {address?.line ? (
        <Text className="mt-1.5 text-xs text-text-secondary">
          To: {[address.line, address.area, address.city].filter(Boolean).join(", ")}
          {address.pincode ? ` ${address.pincode}` : ""}
        </Text>
      ) : null}

      {status === "REQUESTED" && booking.status === "AWAITING_TRANSPORT_QUOTE" ? (
        <Text className="mt-2 text-xs text-text-secondary leading-relaxed">
          The owner is checking your requirement and will send a transport price by{" "}
          <Text className="font-bold text-navy-900">{formatDateTime(transport.respond_by)}</Text>.
          Nothing is charged until you accept it.
          {transport.reject_note ? ` You asked: “${transport.reject_note}”.` : ""}
        </Text>
      ) : null}

      {quote > 0 && status !== "REQUESTED" ? (
        <View className="mt-2 flex-col gap-0.5">
          <Text className="text-xs text-navy-900">
            Transport price:{" "}
            <Text className="text-sm font-extrabold text-action tabular-nums">
              {formatMoney(quote)}
            </Text>
            {transport.trip ? ` · ${TRANSPORT_TRIP_LABELS[transport.trip] ?? transport.trip}` : ""}
          </Text>
          {transport.quote_note ? (
            <Text className="text-xs text-text-secondary">
              Owner&apos;s note: {transport.quote_note}
            </Text>
          ) : null}
        </View>
      ) : null}

      {waitingForAnswer ? (
        <View className="mt-3 flex-col gap-2">
          <Text className="text-xs text-text-secondary leading-relaxed">
            Accept to pay rent, deposit and transport together. Answer by{" "}
            {formatDateTime(transport.respond_by)}.
          </Text>

          {payBox}

          {rejecting ? (
            <View className="flex-col gap-2">
              <FluidTextInput
                maxFontSizeMultiplier={maxFontScale}
                accessibilityLabel="Tell the owner why"
                placeholder="Optional: tell the owner why (e.g. too high)"
                placeholderTextColor={COLOR_TOKENS.placeholderText}
                value={note}
                maxLength={480}
                onChangeText={setNote}
                className="h-10 rounded-xl border border-line bg-surface px-3 text-xs text-navy-900"
              />
              <View className="flex-row items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => setRejecting(false)}
                  className="flex-1"
                >
                  <Text className="text-xs font-semibold text-text">Back</Text>
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={act.isPending}
                  onPress={() => act.mutate({ action: "reject", note })}
                  className="flex-1"
                >
                  <Text className="text-xs font-bold text-white">
                    {act.isPending ? "Rejecting…" : "Reject price"}
                  </Text>
                </Button>
              </View>
            </View>
          ) : (
            <View className="flex-row items-center gap-2">
              <Button
                size="sm"
                variant="primary"
                disabled={act.isPending || box.funding === null}
                onPress={() => pay("accept")}
                className="flex-1"
              >
                <Text className="text-xs font-bold text-white tabular-nums">
                  {act.isPending
                    ? "Opening payment…"
                    : toPay === 0
                      ? "Accept & confirm"
                      : toPay === null
                        ? "Accept & pay"
                        : `Accept & pay ${formatMoney(toPay)}`}
                </Text>
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={act.isPending}
                onPress={() => setRejecting(true)}
              >
                <Text className="text-xs font-semibold text-text">Reject</Text>
              </Button>
            </View>
          )}
        </View>
      ) : null}

      {ended ? (
        <View className="mt-3 flex-col gap-2">
          <Text className="text-xs text-text-secondary leading-relaxed">
            {status === "DECLINED"
              ? "The owner can’t arrange transport for this booking."
              : "The delivery request ran out of time."}
            {transport.decline_reason ? ` “${transport.decline_reason}”` : ""} You haven’t been
            charged. Collect it yourself instead, or cancel below.
          </Text>
          {payBox}
          <Button
            size="sm"
            variant="primary"
            disabled={act.isPending || box.funding === null}
            onPress={() => pay("switch-to-pickup")}
          >
            <Text className="text-xs font-bold text-white tabular-nums">
              {act.isPending
                ? "Opening payment…"
                : toPay === 0
                  ? "Switch to self pickup & confirm"
                  : toPay === null
                    ? "Switch to self pickup & pay"
                    : `Switch to self pickup & pay ${formatMoney(toPay)}`}
            </Text>
          </Button>
        </View>
      ) : null}

      {error ? <Text className="mt-2 text-xs text-danger-text">{error}</Text> : null}
    </View>
  );
}

