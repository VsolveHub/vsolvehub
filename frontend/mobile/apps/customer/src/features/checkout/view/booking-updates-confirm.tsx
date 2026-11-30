import { useSetWhatsAppUpdates, useWhatsAppUpdates } from "@vsolve/mobile-core";
import { describeError } from "@vsolve/query/native";
import { Button, Text, WhatsAppUpdatesSwitch } from "@vsolve/mobile-ui";
import { useState } from "react";
import { Pressable, View } from "react-native";

/**
 * Where this booking's updates go, confirmed before the booking is.
 *
 * Owner decision, 30 November 2026: checkout shows the saved number and WhatsApp choice, and the
 * customer goes ahead only after tapping OK. SMS always goes to the number (service messages need
 * no opt-in); WhatsApp goes too when the switch is on. The switch starts at their saved choice, or
 * on when they have never made one, and either answer lets them continue: consent is never the
 * price of a booking. OK saves the choice with a receipt that says it was given at checkout.
 */
export function BookingUpdatesConfirm({
  phone,
  confirmed,
  onConfirmed,
  onChange,
}: {
  phone: string;
  confirmed: boolean;
  onConfirmed: () => void;
  onChange: () => void;
}) {
  const saved = useWhatsAppUpdates();
  const save = useSetWhatsAppUpdates();
  const [choice, setChoice] = useState<boolean | null>(null);
  const whatsApp = choice ?? saved.data ?? true;

  if (confirmed) {
    return (
      <View className="flex-row items-start justify-between gap-3">
        <Text className="min-w-0 flex-1 text-sm text-text-secondary">
          Updates go to <Text className="font-bold text-navy-900">{phone}</Text> by SMS
          {whatsApp ? " and WhatsApp" : ""}.
        </Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Change where updates go" onPress={onChange} hitSlop={8}>
          <Text className="text-sm font-bold text-action-strong">Change</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View className="gap-3">
      <Text className="text-sm text-text-secondary">
        We send every step of this booking to <Text className="font-bold text-navy-900">{phone}</Text> by
        SMS.
      </Text>
      <WhatsAppUpdatesSwitch
        value={whatsApp}
        onValueChange={setChoice}
        disabled={saved.isPending || save.isPending}
        label="Also on WhatsApp from V Solve Hub"
        hint="With a link to track your booking."
      />
      <Button
        variant="outline"
        loading={save.isPending}
        loadingLabel="Saving"
        disabled={saved.isPending}
        onPress={() => save.mutate({ enabled: whatsApp, source: "checkout" }, { onSuccess: onConfirmed })}
      >
        OK, send updates here
      </Button>
      {save.isError ? (
        <Text className="text-xs text-danger-text">{describeError(save.error, "mutation").message}</Text>
      ) : null}
    </View>
  );
}
