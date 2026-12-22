import { Button, Field, Input, Text, cn, useFieldContext, useMaxFontScale } from "@vsolve/mobile-ui";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, TextInput, View, type TextInputProps } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useParcelDraft } from "./draft";
import { isEndComplete, isPhoneValid, sideRole, type MeetAt, type ParcelEnd, type Side } from "./model";
import { Toggle } from "./toggle";

/** The most the server keeps for each field (§4.1). */
const NAME_MAX = 80;
const BUILDING_MAX = 120;
const UNIT_MAX = 60;
const INSTRUCTIONS_MAX = 120;

/**
 * The mobile number with +91 inside the field, as in the preview. It is drawn like the kit's
 * Input and labelled by its Field the same way.
 */
function PhoneInput(props: Omit<TextInputProps, "style">) {
  const field = useFieldContext();
  const cap = useMaxFontScale();
  const labelId = field ? `${field.controlId}-label` : undefined;
  return (
    <View
      className={cn(
        "min-h-11 w-full flex-row items-center gap-2 rounded-control border px-3",
        field?.invalid ? "border-danger-text bg-danger-surface" : "border-line-strong bg-surface",
      )}
    >
      <Text className="text-base text-text">+91</Text>
      <TextInput
        nativeID={field?.controlId}
        accessibilityLabelledBy={labelId}
        aria-labelledby={labelId}
        aria-describedby={field?.errorId}
        aria-invalid={field?.invalid || undefined}
        style={{ fontFamily: "PlusJakartaSans_500Medium" }}
        className="min-h-11 flex-1 py-2.5 text-base text-text"
        maxFontSizeMultiplier={cap}
        {...props}
      />
    </View>
  );
}

/**
 * Sender details / Receiver details (V3 preview; D8, §5.2 item 5): who is there, the address with
 * its building and unit, how to meet, and an optional note for the captain. Save and continue goes
 * back to Review.
 */
export function ParcelContactScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { side, address } = useLocalSearchParams<{ side?: string; address?: string }>();
  const which: Side = side === "drop" ? "drop" : "pickup";
  const { draft, setEnd } = useParcelDraft();
  const [end, setLocal] = useState<ParcelEnd>(draft[which]);
  const set = (patch: Partial<ParcelEnd>) => setLocal((current) => ({ ...current, ...patch }));

  const phoneWrong = end.phone.length > 0 && !isPhoneValid(end.phone);
  const title = which === "pickup" ? "Who's sending the parcel?" : "Who's receiving the parcel?";
  const save = () => {
    setEnd(which, { ...end, name: end.name.trim(), building: end.building.trim(), unit: end.unit.trim(), instructions: end.instructions.trim() });
    router.back();
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} className="flex-1 bg-canvas">
      <Stack.Screen options={{ headerTitle: `${sideRole(which)} details` }} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }} keyboardShouldPersistTaps="handled">
        <Text className="text-2xl font-extrabold text-text">{title}</Text>

        <Field label="Full name" showOptional={false}>
          <Input
            value={end.name}
            onChangeText={(name) => set({ name })}
            maxLength={NAME_MAX}
            autoCapitalize="words"
            textContentType="name"
          />
        </Field>

        <Field
          label="Mobile number"
          showOptional={false}
          error={phoneWrong ? "Enter a valid 10-digit mobile number." : undefined}
        >
          <PhoneInput
            value={end.phone}
            onChangeText={(value) => set({ phone: value.replace(/\D/g, "").slice(0, 10) })}
            keyboardType="number-pad"
            maxLength={10}
            textContentType="telephoneNumber"
          />
        </Field>

        <View className="gap-3 rounded-2xl border border-line bg-surface p-4">
          {address ? (
            <View className="gap-0.5">
              <Text className="text-sm text-text-muted">Address</Text>
              <Text className="text-base font-bold text-text">{address}</Text>
            </View>
          ) : null}
          <Field label="Store or building">
            <Input value={end.building} onChangeText={(building) => set({ building })} maxLength={BUILDING_MAX} />
          </Field>
          <Field label="Unit or floor">
            <Input value={end.unit} onChangeText={(unit) => set({ unit })} maxLength={UNIT_MAX} />
          </Field>
        </View>

        <View className="gap-2">
          <Text className="text-base font-extrabold text-text">How to meet</Text>
          <Toggle<MeetAt>
            label="How to meet"
            value={end.meet_at}
            options={[
              { value: "CURB", label: "At curb" },
              { value: "DOOR", label: "At door" },
            ]}
            onChange={(meet_at) => set({ meet_at })}
          />
        </View>

        <Field label="Instructions for captain">
          <Input
            value={end.instructions}
            onChangeText={(instructions) => set({ instructions })}
            maxLength={INSTRUCTIONS_MAX}
          />
          <Text className="text-xs text-text-muted">{`${end.instructions.length}/${INSTRUCTIONS_MAX}`}</Text>
        </Field>
      </ScrollView>

      <View style={{ paddingBottom: Math.max(insets.bottom, 12) }} className="border-t border-line bg-surface px-4 pt-3">
        <Button variant="secondary" size="xl" block className="rounded-2xl" disabled={!isEndComplete(end)} onPress={save}>
          Save and continue
        </Button>
      </View>
    </KeyboardAvoidingView>
  );
}
