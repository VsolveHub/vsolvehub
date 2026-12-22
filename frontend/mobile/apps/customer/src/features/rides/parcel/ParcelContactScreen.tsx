import {
  COLOR_TOKENS,
  Field,
  PALETTE,
  Text,
  buttonStyles,
  cn,
  fluidTextStyle,
  useFieldContext,
  useFluidType,
  useMaxFontScale,
} from "@vsolve/mobile-ui";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { ArrowRight, Building2, DoorOpen } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  View,
  useWindowDimensions,
  type TextInputProps,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { goBackOr } from "../go-back";
import { LineClamp } from "../line-clamp";
import { useParcelDraft } from "./draft";
import { EndMark } from "./EndMark";
import { isEndComplete, isPhoneValid, sideRole, type MeetAt, type ParcelEnd, type Side } from "./model";
import { Toggle } from "./toggle";

/** The most the server keeps for each field (§4.1). */
const NAME_MAX = 80;
const BUILDING_MAX = 120;
const UNIT_MAX = 60;
const INSTRUCTIONS_MAX = 120;

/** The preview puts the building and the unit side by side on a phone this wide at normal text. */
const SIDE_BY_SIDE_MIN_WIDTH = 360;

/** The preview's white panel. */
function Panel({ children }: { children: ReactNode }) {
  return <View className="gap-3 rounded-[20px] border border-line bg-surface p-4 shadow-sm">{children}</View>;
}

/**
 * The preview's soft input, with an optional prefix (+91) set off by a line. Inside a Field it is
 * labelled, described and marked invalid by that Field, like the kit's Input.
 */
function ContactInput({
  prefix,
  multiline,
  ...props
}: Omit<TextInputProps, "style" | "className"> & { prefix?: string }) {
  const field = useFieldContext();
  const cap = useMaxFontScale();
  // The typed text follows the screen's width, as the labels around it do (V24).
  const fontSize = fluidTextStyle("text-base", undefined, useFluidType())?.fontSize;
  const labelId = field ? `${field.controlId}-label` : undefined;
  return (
    <View
      className={cn(
        "w-full flex-row gap-2.5 rounded-xl border px-3",
        multiline ? "min-h-[72px] items-start" : "min-h-[46px] items-center",
        field?.invalid ? "border-danger-text bg-danger-surface" : "border-line bg-canvas",
      )}
    >
      {prefix ? <Text className="border-r border-line pr-2.5 text-sm font-bold text-text">{prefix}</Text> : null}
      <TextInput
        nativeID={field?.controlId}
        accessibilityLabelledBy={labelId}
        aria-labelledby={labelId}
        aria-describedby={field?.errorId}
        aria-invalid={field?.invalid || undefined}
        style={{ fontFamily: "PlusJakartaSans_400Regular", fontSize, textAlignVertical: multiline ? "top" : "center" }}
        className={cn("flex-1 py-2.5 text-base text-text", multiline ? "min-h-[72px]" : "min-h-[46px]")}
        placeholderTextColor={COLOR_TOKENS.textMuted}
        maxFontSizeMultiplier={cap}
        multiline={multiline}
        {...props}
      />
    </View>
  );
}

/**
 * Sender details / Receiver details (V3 preview; D8, §5.2 item 5): a Contact panel with the name
 * and mobile number, the address with its building and unit, and where to meet with an optional
 * note for the captain. Save and continue goes back to Review.
 */
export function ParcelContactScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const cap = useMaxFontScale();
  const { side, address } = useLocalSearchParams<{ side?: string; address?: string }>();
  const which: Side = side === "drop" ? "drop" : "pickup";
  const { draft, setEnd } = useParcelDraft();
  const [end, setLocal] = useState<ParcelEnd>(draft[which]);
  const set = (patch: Partial<ParcelEnd>) => setLocal((current) => ({ ...current, ...patch }));

  const role = sideRole(which);
  const ready = isEndComplete(end);
  const phoneWrong = end.phone.length > 0 && !isPhoneValid(end.phone);
  // Large text counts as a narrower phone (up to the app's cap), so neither field is squeezed.
  const placeSideBySide = width / Math.min(fontScale, cap) >= SIDE_BY_SIDE_MIN_WIDTH;
  const save = () => {
    setEnd(which, { ...end, name: end.name.trim(), building: end.building.trim(), unit: end.unit.trim(), instructions: end.instructions.trim() });
    // Opened by its address, with no Review before it: the parcel search, where the details are kept.
    goBackOr(router, "/rides/parcel" as never);
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} className="flex-1 bg-canvas">
      <Stack.Screen options={{ headerTitle: `${role} details` }} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }} keyboardShouldPersistTaps="handled">
        <Panel>
          <Text accessibilityRole="header" className="text-lg font-extrabold text-text">
            Contact
          </Text>
          <Field label="Full name" showOptional={false}>
            <ContactInput
              value={end.name}
              onChangeText={(name) => set({ name })}
              placeholder={`${role}'s name`}
              maxLength={NAME_MAX}
              autoCapitalize="words"
              textContentType="name"
            />
          </Field>
          <Field
            label="Mobile number"
            showOptional={false}
            error={phoneWrong ? "Enter a 10-digit number starting with 6, 7, 8 or 9." : undefined}
          >
            <ContactInput
              prefix="+91"
              value={end.phone}
              onChangeText={(value) => set({ phone: value.replace(/\D/g, "").slice(0, 10) })}
              placeholder="10-digit number"
              keyboardType="number-pad"
              maxLength={10}
              textContentType="telephoneNumber"
            />
          </Field>
        </Panel>

        <Panel>
          {address ? (
            <View className="flex-row items-start gap-3 border-b border-line pb-3">
              <View className="w-3 items-center pt-1.5">
                <EndMark side={which} />
              </View>
              <View className="flex-1 gap-0.5">
                <Text className="text-xs text-text-muted">{which === "pickup" ? "Pickup address" : "Delivery address"}</Text>
                <LineClamp lines={2} className="text-base font-bold text-text">
                  {address}
                </LineClamp>
              </View>
            </View>
          ) : null}
          <View className={placeSideBySide ? "flex-row gap-3" : "gap-3"}>
            <View className={placeSideBySide ? "flex-[1.2]" : undefined}>
              <Field label="Building or store" showOptional={false}>
                <ContactInput
                  value={end.building}
                  onChangeText={(building) => set({ building })}
                  placeholder="Optional"
                  maxLength={BUILDING_MAX}
                />
              </Field>
            </View>
            <View className={placeSideBySide ? "flex-1" : undefined}>
              <Field label="Unit or floor" showOptional={false}>
                <ContactInput value={end.unit} onChangeText={(unit) => set({ unit })} placeholder="Optional" maxLength={UNIT_MAX} />
              </Field>
            </View>
          </View>
        </Panel>

        <Panel>
          <Text accessibilityRole="header" className="text-lg font-extrabold text-text">
            Where to meet
          </Text>
          <Toggle<MeetAt>
            label="Where to meet"
            value={end.meet_at}
            options={[
              { value: "CURB", label: "At curb", icon: Building2 },
              { value: "DOOR", label: "At door", icon: DoorOpen },
            ]}
            onChange={(meet_at) => set({ meet_at })}
          />
          <View className="gap-1.5">
            <View className="flex-row items-center justify-between gap-2">
              <Text className="flex-1 text-sm font-semibold text-text">Instructions for captain</Text>
              <Text className="text-xs text-text-muted">{`${end.instructions.length}/${INSTRUCTIONS_MAX}`}</Text>
            </View>
            <ContactInput
              accessibilityLabel="Instructions for captain"
              value={end.instructions}
              onChangeText={(instructions) => set({ instructions })}
              placeholder="Gate number, landmark or directions (optional)"
              maxLength={INSTRUCTIONS_MAX}
              multiline
            />
          </View>
        </Panel>
      </ScrollView>

      <View style={{ paddingBottom: Math.max(insets.bottom, 12) }} className="border-t border-line bg-surface px-4 pt-3">
        {/* The kit's navy button, drawn here so the arrow can follow the words, as in the preview. */}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: !ready }}
          disabled={!ready}
          onPress={save}
          className={buttonStyles({ variant: "secondary", size: "xl", block: true, className: "rounded-2xl" })}
        >
          <View className="shrink flex-row items-center gap-2">
            <Text className={cn("shrink text-center text-lg font-bold", ready ? "text-action-secondary-text" : "text-warm-600")}>
              Save and continue
            </Text>
            <ArrowRight size={20} color={ready ? COLOR_TOKENS.actionSecondaryText : PALETTE.warm[600]} />
          </View>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}
