import { describeError, isFieldError } from "@vsolve/query/native";
import {
  COLOR_TOKENS,
  Badge,
  Button,
  Disclosure,
  Field,
  Input,
  Text,
  ErrorAnchor,
  useShowFirstError,
} from "@vsolve/mobile-ui";
import { useState, useEffect } from "react";
import { Pressable, View } from "react-native";
import { Check } from "lucide-react-native";

import type { Address, AddressPatch } from "@/features/addresses/queries";

/**
 * The address fields and nothing else, the website's `address-form.tsx`: the pin status strip,
 * the fields, "Use this address by default", and the server's rejections at their field.
 * Coordinates are a status here, never an input.
 */

export interface AddressDraft {
  label: string;
  line1: string;
  line2: string;
  landmark: string;
  locality: string;
  city: string;
  state: string;
  postal_code: string;
  is_default: boolean;
}

export const EMPTY_DRAFT: AddressDraft = {
  label: "",
  line1: "",
  line2: "",
  landmark: "",
  locality: "",
  city: "",
  state: "",
  postal_code: "",
  is_default: false,
};

export function draftFromAddress(address: Address): AddressDraft {
  return {
    label: address.label ?? "",
    line1: address.line1 ?? "",
    line2: address.line2 ?? "",
    landmark: address.landmark ?? "",
    locality: address.locality ?? "",
    city: address.city ?? "",
    state: address.state ?? "",
    postal_code: address.postal_code ?? "",
    is_default: address.is_default ?? false,
  };
}

/** The subset of a draft that `PATCH` accepts. */
export function patchFromDraft(draft: AddressDraft): AddressPatch {
  return {
    label: draft.label.trim(),
    line1: draft.line1.trim(),
    line2: draft.line2.trim(),
    landmark: draft.landmark.trim(),
    locality: draft.locality.trim(),
    city: draft.city.trim(),
    state: draft.state.trim(),
    postal_code: draft.postal_code.trim(),
    is_default: draft.is_default,
  };
}

const REQUIRED: readonly (keyof AddressDraft)[] = ["label", "line1", "locality", "city", "state", "postal_code"];

const REQUIRED_MESSAGE: Partial<Record<keyof AddressDraft, string>> = {
  label: "Name this address so you can pick it out later, like Home or Office.",
  line1: "Add the flat, house or building.",
  locality: "Add the area or neighbourhood.",
  city: "Add the city.",
  state: "Add the state.",
  postal_code: "Add the 6-digit PIN code.",
};

export function missingFields(draft: AddressDraft): Partial<Record<string, string>> {
  const errors: Partial<Record<string, string>> = {};
  for (const key of REQUIRED) {
    if (String(draft[key]).trim() === "") errors[key] = REQUIRED_MESSAGE[key] ?? "This is needed.";
  }
  return errors;
}

function serverFieldErrors(error: unknown): Partial<Record<string, string>> {
  if (!isFieldError(error)) return {};
  const mapped: Partial<Record<string, string>> = {};
  for (const [field, messages] of Object.entries(error.fieldErrors)) {
    mapped[field] = Array.isArray(messages) ? messages.join(" ") : String(messages);
  }
  return mapped;
}

export interface AccountAddressFormProps {
  draft: AddressDraft;
  onChange: (draft: AddressDraft) => void;
  onSubmit: () => void;
  error?: unknown;
  isSaving?: boolean;
  submitLabel: string;
  onCancel?: () => void;
  hasPin: boolean;
  onRepin?: () => void;
  showDefaultToggle?: boolean;
  formattedAddress?: string;
}

export function AccountAddressForm({
  draft,
  onChange,
  onSubmit,
  error,
  isSaving = false,
  submitLabel,
  onCancel,
  hasPin,
  onRepin,
  showDefaultToggle = true,
  formattedAddress,
}: AccountAddressFormProps) {
  const [touched, setTouched] = useState(false);
  const showFirstError = useShowFirstError();
  useEffect(() => {
    if (error) showFirstError();
  }, [error, showFirstError]);
  const localErrors = touched ? missingFields(draft) : {};
  const fieldErrors = { ...localErrors, ...serverFieldErrors(error) };

  function set<K extends keyof AddressDraft>(key: K, value: AddressDraft[K]) {
    onChange({ ...draft, [key]: value });
  }

  function handleSubmit() {
    setTouched(true);
    if (Object.keys(missingFields(draft)).length > 0) return showFirstError();
    onSubmit();
  }

  return (
    <View>
      <View className="flex-row flex-wrap items-center justify-between gap-3 rounded-control border border-line bg-surface-sunken px-3 py-2.5">
        <View className="min-w-0 flex-1 gap-0.5">
          <View className="flex-row flex-wrap items-center gap-2">
            {hasPin ? <Badge tone="success">Pinned on map</Badge> : <Badge tone="warning">Not pinned</Badge>}
            <Text className="min-w-0 flex-1 text-sm text-text-secondary">
              {hasPin ? "Editing the text below keeps this pin." : "Without a pin we cannot send anyone here."}
            </Text>
          </View>
          {hasPin && formattedAddress ? <Text className="text-xs text-text">{formattedAddress}</Text> : null}
        </View>
        {onRepin ? (
          <Button variant="outline" onPress={onRepin}>
            {hasPin ? "Pin again" : "Pin my location"}
          </Button>
        ) : null}
      </View>

      <View className="mt-4 gap-4">
        <Field label="Name this address" required error={fieldErrors.label}>
          <Input value={draft.label} maxLength={60} placeholder="Home" onChangeText={(v) => set("label", v)} />
        </Field>
        <Field label="Flat, house or building" required error={fieldErrors.line1}>
          <Input value={draft.line1} maxLength={200} onChangeText={(v) => set("line1", v)} />
        </Field>
        <Field label="Street or apartment" error={fieldErrors.line2}>
          <Input value={draft.line2} maxLength={200} onChangeText={(v) => set("line2", v)} />
        </Field>
        <Field label="Landmark" description="Helps the technician find the door." error={fieldErrors.landmark}>
          <Input value={draft.landmark} maxLength={160} onChangeText={(v) => set("landmark", v)} />
        </Field>
        <Field label="Area" required error={fieldErrors.locality}>
          <Input value={draft.locality} maxLength={160} onChangeText={(v) => set("locality", v)} />
        </Field>

        {hasPin && draft.city && draft.state && draft.postal_code ? (
          <Disclosure
            summary="Edit city, state or PIN code"
            hint={`${draft.city}, ${draft.state} ${draft.postal_code}`}
            defaultOpen={Boolean(fieldErrors.city || fieldErrors.state || fieldErrors.postal_code)}
          >
            <View className="gap-4 pt-1">
              <Field label="City" required error={fieldErrors.city}>
                <Input value={draft.city} maxLength={120} onChangeText={(v) => set("city", v)} />
              </Field>
              <Field label="State" required error={fieldErrors.state}>
                <Input value={draft.state} maxLength={120} onChangeText={(v) => set("state", v)} />
              </Field>
              <Field label="PIN code" required error={fieldErrors.postal_code}>
                <Input value={draft.postal_code} keyboardType="number-pad" maxLength={12} onChangeText={(v) => set("postal_code", v)} />
              </Field>
            </View>
          </Disclosure>
        ) : (
          <>
            <Field label="City" required error={fieldErrors.city}>
              <Input value={draft.city} maxLength={120} onChangeText={(v) => set("city", v)} />
            </Field>
            <Field label="State" required error={fieldErrors.state}>
              <Input value={draft.state} maxLength={120} onChangeText={(v) => set("state", v)} />
            </Field>
            <Field label="PIN code" required error={fieldErrors.postal_code}>
              <Input value={draft.postal_code} keyboardType="number-pad" maxLength={12} onChangeText={(v) => set("postal_code", v)} />
            </Field>
          </>
        )}
      </View>

      {showDefaultToggle ? (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: draft.is_default }}
          onPress={() => set("is_default", !draft.is_default)}
          className="mt-4 flex-row items-start gap-2.5"
        >
          <View
            className={`mt-0.5 size-5 shrink-0 items-center justify-center rounded-sm border ${
              draft.is_default ? "border-action bg-action" : "border-line-strong bg-white"
            }`}
          >
            {draft.is_default ? <Check size={14} color={COLOR_TOKENS.white} strokeWidth={3} /> : null}
          </View>
          <View className="min-w-0 flex-1">
            <Text className="text-sm text-text">Use this address by default</Text>
            <Text className="text-sm text-text-secondary">It will be selected first the next time you book.</Text>
          </View>
        </Pressable>
      ) : null}

      {error && !isFieldError(error) ? (
        <ErrorAnchor>
          <Text accessibilityRole="alert" className="mt-4 text-sm font-medium text-danger-text">
            {describeError(error, "mutation").message}
          </Text>
        </ErrorAnchor>
      ) : null}

      <View className="mt-5 flex-row flex-wrap gap-2">
        <Button loading={isSaving} loadingLabel="Saving address" onPress={handleSubmit}>
          {submitLabel}
        </Button>
        {onCancel ? (
          <Button variant="ghost" onPress={onCancel} disabled={isSaving}>
            Cancel
          </Button>
        ) : null}
      </View>
    </View>
  );
}
