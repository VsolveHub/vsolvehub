// Ported from frontend/apps/customer/features/booking/view/address-form.tsx
import type { Schemas } from "@vsolve/api-client";
import {
  COLOR_TOKENS,
  ChoiceChips,
  Field,
  Input,
  Spinner,
  Text,
  ErrorAnchor,
  useShowFirstError,
} from "@vsolve/mobile-ui";
import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import { Pressable, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { AREA_PAUSED, AREA_PAUSED_MESSAGE } from "@/features/checkout/reasons";

/**
 * Completing a new address, after the pin is on the map.
 *
 * The pin is placed on the map picker (`LocationPicker`). This form is the second step: the fields
 * the Customer checks and completes. Reverse geocoding is good at the street and bad at everything
 * a courier actually needs — it cannot know the flat number, the gate, or which of two towers is
 * yours — so "Flat, plot or building" is always left for them.
 *
 * `AddressRequest` requires `latitude` and `longitude`. The dialog only opens this form from a
 * confirmed pin, so the check below is a guard rather than a step.
 *
 * Serviceability is shown and never blocks: coverage is advisory.
 *
 * The website submits it with a `<button form="…">` in the dialog's footer. A phone has no form
 * element, so the footer calls `submit()` on the handle this form hands its parent instead.
 */

type AddressRequest = Schemas["AddressRequest"];
type LocatedAddress = Schemas["ReverseGeocodeResponse"];

/** The label vocabulary: it constrains the offer, not the field, which stays free text. */
const LABEL_PRESETS = [
  { value: "Home", label: "Home" },
  { value: "Office", label: "Office" },
  { value: "Site", label: "Site" },
] as const;

const OTHER_LABEL = "__other__";

export interface AddressFormHandle {
  submit: () => void;
}

export interface AddressFormProps {
  /** The footer's "Save and use" submits through this. */
  formRef: Ref<AddressFormHandle>;
  /** Seed from the confirmed map pin. A pin cannot resolve a flat number, so `line1` stays empty. */
  initial?: Draft;
  /** Confirmation that the fields arrived from the pin, not from typing. */
  showPinnedBanner?: boolean;
  /** Writes the address. Resolving is the caller's; this only reports the draft. */
  onSubmit: (draft: AddressRequest) => void;
  saveError: string | null;
  /** Called as the pincode changes, so the caller can check coverage. */
  onPostalCodeChange: (postalCode: string) => void;
  serviceability: Schemas["ServiceabilityResponse"] | null;
  isCheckingServiceability: boolean;
}

export interface Draft {
  label: string;
  labelChoice: string;
  line1: string;
  line2: string;
  landmark: string;
  locality: string;
  city: string;
  state: string;
  postalCode: string;
  latitude: string;
  longitude: string;
  /** Geocoder's one-line summary, shown as confirmation after pinning. */
  formattedAddress: string;
}

export const EMPTY_DRAFT: Draft = {
  label: "",
  labelChoice: "Home",
  line1: "",
  line2: "",
  landmark: "",
  locality: "",
  city: "",
  state: "",
  postalCode: "",
  latitude: "",
  longitude: "",
  formattedAddress: "",
};

const REQUIRED_MESSAGE: Record<"line1" | "locality" | "city" | "state" | "postalCode", string> = {
  line1: "Add the flat, plot or building.",
  locality: "Add the street or area.",
  city: "Add the city.",
  state: "Add the state.",
  postalCode: "Add the 6-digit pincode.",
};

/**
 * Turns a reverse-geocode result into form fields. Flat/building is always left empty; street/area
 * takes the neighbourhood; city suffixes like "mandal" are administrative noise and are stripped.
 */
export function draftFromLocated(resolved: LocatedAddress): Draft {
  const postalCode = (resolved.postal_code ?? "").trim();
  const locality = (resolved.locality ?? "").trim();
  let city = (resolved.city ?? "").trim();
  let line1 = (resolved.line1 ?? "").trim();

  if (postalCode && line1.startsWith(postalCode)) {
    line1 = line1.slice(postalCode.length).replace(/^[\s,/-]+/, "").trim();
  } else if (/^\d{6}\b/.test(line1)) {
    line1 = line1.replace(/^\d{6}[\s,/-]*/, "").trim();
  }

  if (
    /^\d+$/.test(line1) ||
    line1.toLowerCase() === locality.toLowerCase() ||
    line1.toLowerCase() === city.toLowerCase()
  ) {
    line1 = "";
  }

  city = city
    .replace(/\s+(mandal|district|rural|urban)\b/gi, "")
    .replace(/,\s*.*$/, "")
    .trim();

  return {
    ...EMPTY_DRAFT,
    line1: "",
    locality: locality || line1,
    city: city || (resolved.city ?? ""),
    state: resolved.state ?? "",
    postalCode,
    latitude: resolved.latitude ?? "",
    longitude: resolved.longitude ?? "",
    formattedAddress: resolved.formatted_address ?? "",
  };
}

export function AddressForm({
  formRef,
  initial = EMPTY_DRAFT,
  showPinnedBanner = false,
  onSubmit,
  saveError,
  onPostalCodeChange,
  serviceability,
  isCheckingServiceability,
}: AddressFormProps) {
  const [draft, setDraft] = useState<Draft>(initial);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<keyof Draft, string>>>({});
  const [pinError, setPinError] = useState<string | null>(null);
  const line1Ref = useRef<{ focus: () => void } | null>(null);
  const showFirstError = useShowFirstError();
  useEffect(() => {
    if (saveError !== null) showFirstError();
  }, [saveError, showFirstError]);

  const isPinned = draft.latitude !== "" && draft.longitude !== "";
  const resolvedLabel = draft.labelChoice === OTHER_LABEL ? draft.label : draft.labelChoice;

  useEffect(() => {
    onPostalCodeChange(draft.postalCode);
  }, [draft.postalCode, onPostalCodeChange]);

  useEffect(() => {
    if (!showPinnedBanner) return;
    line1Ref.current?.focus();
  }, [showPinnedBanner]);

  function set<K extends keyof Draft>(field: K, value: Draft[K]) {
    setDraft((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => {
      if (current[field] === undefined) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
    if (field === "latitude" || field === "longitude") setPinError(null);
  }

  function validate(): boolean {
    const next: Partial<Record<keyof Draft, string>> = {};
    (["line1", "locality", "city", "state", "postalCode"] as const).forEach((field) => {
      if (draft[field].trim() === "") next[field] = REQUIRED_MESSAGE[field];
    });
    if (draft.labelChoice === OTHER_LABEL && draft.label.trim() === "") {
      next.label = "Name this address so you can pick it out later.";
    }
    setFieldErrors(next);

    if (!isPinned) {
      setPinError(
        "We need the location on the map to send a professional. Go back, set the pin, then add your flat or building number.",
      );
    } else {
      setPinError(null);
    }

    return Object.keys(next).length === 0 && isPinned;
  }

  function submit() {
    if (!validate()) return showFirstError();
    onSubmit({
      label: resolvedLabel.trim(),
      line1: draft.line1.trim(),
      line2: draft.line2.trim(),
      landmark: draft.landmark.trim(),
      locality: draft.locality.trim(),
      city: draft.city.trim(),
      state: draft.state.trim(),
      postal_code: draft.postalCode.trim(),
      country_code: "IN",
      latitude: draft.latitude,
      longitude: draft.longitude,
      source: "REVERSE_GEOCODED",
    });
  }

  useImperativeHandle(formRef, () => ({ submit }));

  const cityStatePin = (
    <View className="gap-4 sm:flex-row">
      <View className="sm:flex-1">
        <Field label="City" required error={fieldErrors.city}>
          <Input value={draft.city} onChangeText={(value) => set("city", value)} />
        </Field>
      </View>
      <View className="sm:flex-1">
        <Field label="State" required error={fieldErrors.state}>
          <Input value={draft.state} onChangeText={(value) => set("state", value)} />
        </Field>
      </View>
      <View className="sm:flex-1">
        <Field label="Pincode" required error={fieldErrors.postalCode}>
          <Input
            keyboardType="number-pad"
            value={draft.postalCode}
            onChangeText={(value) => set("postalCode", value)}
            autoComplete="postal-code"
          />
        </Field>
      </View>
    </View>
  );

  return (
    <View className="gap-4">
      {showPinnedBanner ? (
        <View className="rounded-card border border-success-line bg-success-surface p-4">
          <Text className="text-sm font-bold text-text">Location pinned</Text>
          {draft.formattedAddress ? (
            <Text className="mt-0.5 text-sm leading-5 text-text">{draft.formattedAddress}</Text>
          ) : null}
          <Text className="mt-0.5 text-sm leading-5 text-text-secondary">
            Add your flat or building number below.
          </Text>
        </View>
      ) : null}

      <View className="gap-4">
        <Field label="Flat, plot or building" required error={fieldErrors.line1}>
          <Input
            ref={line1Ref}
            value={draft.line1}
            onChangeText={(value) => set("line1", value)}
            autoComplete="address-line1"
          />
        </Field>
        <View className="gap-4 sm:flex-row">
          <View className="sm:flex-1">
            <Field label="Street, area" required error={fieldErrors.locality}>
              <Input value={draft.locality} onChangeText={(value) => set("locality", value)} />
            </Field>
          </View>
          <View className="sm:flex-1">
            <Field label="Landmark">
              <Input value={draft.landmark} onChangeText={(value) => set("landmark", value)} />
            </Field>
          </View>
        </View>
        {/* Geocoded fields: collapsed when the pin filled them, open for manual entry. */}
        {isPinned && draft.city && draft.state && draft.postalCode ? (
          <FieldsDisclosure
            summary="Edit city, state or pincode"
            hint={`${draft.city}, ${draft.state} ${draft.postalCode}`}
            defaultOpen={Boolean(fieldErrors.city || fieldErrors.state || fieldErrors.postalCode)}
          >
            {cityStatePin}
          </FieldsDisclosure>
        ) : (
          cityStatePin
        )}
      </View>

      <Coverage
        postalCode={draft.postalCode}
        serviceability={serviceability}
        isChecking={isCheckingServiceability}
      />

      <View>
        <Text className="mb-2 text-sm font-semibold text-text">Save it as</Text>
        <ChoiceChips
          label="Save it as"
          name="address-label"
          options={[...LABEL_PRESETS, { value: OTHER_LABEL, label: "Other" }]}
          value={draft.labelChoice}
          onChange={(value) => set("labelChoice", value)}
        />
        {draft.labelChoice === OTHER_LABEL ? (
          <View className="mt-3">
            <Field label="What should we call it?" required error={fieldErrors.label}>
              <Input value={draft.label} onChangeText={(value) => set("label", value)} maxLength={60} />
            </Field>
          </View>
        ) : null}
      </View>

      {pinError !== null ? (
        <ErrorAnchor>
          <Text accessibilityRole="alert" className="text-sm font-medium text-danger-text">
            {pinError}
          </Text>
        </ErrorAnchor>
      ) : null}

      {saveError !== null ? (
        <ErrorAnchor>
          <Text accessibilityRole="alert" className="text-sm font-medium text-danger-text">
            {saveError}
          </Text>
        </ErrorAnchor>
      ) : null}
    </View>
  );
}

/**
 * The website's `Disclosure` around form fields. The shared mobile Disclosure wraps its body in a
 * `Text`, which cannot hold inputs, so this draws the same summary row over a plain view.
 */
export function FieldsDisclosure({
  summary,
  hint,
  defaultOpen = false,
  children,
}: {
  summary: string;
  hint?: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={hint === undefined ? summary : `${summary}. ${hint}`}
        onPress={() => setOpen((current) => !current)}
        className="gap-1 rounded-control py-1 sm:flex-row sm:items-center sm:justify-between"
      >
        <View className="min-w-0 flex-row items-center gap-1.5">
          <Svg
            width={12}
            height={12}
            viewBox="0 0 12 12"
            style={open ? { transform: [{ rotate: "90deg" }] } : undefined}
          >
            <Path d="M4 2.5 8 6l-4 3.5" fill="none" stroke={COLOR_TOKENS.textLink} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
          </Svg>
          <Text className="text-sm font-semibold text-action">{summary}</Text>
        </View>
        {hint ? (
          <Text className="pl-[18px] text-xs font-normal text-text-muted sm:pl-0">
            {hint}
          </Text>
        ) : null}
      </Pressable>
      {open ? <View className="mt-2 pt-1">{children}</View> : null}
    </View>
  );
}

/** The coverage verdict for what is typed. Advisory, and says so. */
function Coverage({
  postalCode,
  serviceability,
  isChecking,
}: {
  postalCode: string;
  serviceability: Schemas["ServiceabilityResponse"] | null;
  isChecking: boolean;
}) {
  if (postalCode.trim() === "") return null;

  return (
    <View accessibilityLiveRegion="polite">
      {isChecking ? (
        <View className="flex-row items-center gap-2">
          <Spinner />
          <Text className="text-sm text-text-secondary">Checking whether we cover this pincode…</Text>
        </View>
      ) : serviceability === null ? null : serviceability.is_serviceable ? (
        <Text className="text-sm font-semibold text-success-text">We serve here.</Text>
      ) : serviceability.reason_code === AREA_PAUSED ? (
        <Text className="text-sm text-warning-text">
          <Text className="font-semibold text-warning-text">Bookings are paused here.</Text> {AREA_PAUSED_MESSAGE}
        </Text>
      ) : (
        <Text className="text-sm text-warning-text">
          <Text className="font-semibold text-warning-text">We do not cover this pincode yet.</Text> You
          can still save it — we are expanding, and our team can sometimes reach
          addresses the map has not caught up with.
        </Text>
      )}
    </View>
  );
}
