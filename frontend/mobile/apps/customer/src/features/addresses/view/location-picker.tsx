// Ported from frontend/packages/ui/src/location-picker/location-picker.tsx
// and frontend/apps/customer/features/addresses/view/location-picker.tsx
import { getCurrentPosition, usePlaceSearch, type PlaceSuggestion } from "@vsolve/mobile-core";
import { COLOR_TOKENS, Button, Input, Spinner, Text } from "@vsolve/mobile-ui";
import Constants from "expo-constants";
import { LocateFixed, Search } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { Platform, Pressable, View } from "react-native";

import { useVoiceInput, voicePlaceholder, VoiceMessage, VoiceMicButton } from "@/features/voice";

import { useReverseGeocode, type ResolvedLocation } from "../queries";
import { MapCanvas, type LatLng } from "./map-canvas";

/**
 * Put the pin on the door: search, use the device, or drag the map.
 *
 * The website's picker: a map with the pin fixed in the centre, so the person moves the map under
 * it. However the pin arrives — a search result, the device, a drag — the address text comes from
 * Django's reverse geocoder for the coordinate the pin settled on.
 *
 * ## No pin until the person places one
 *
 * The map opens on a city view so there is something to drag, but that view is not an answer:
 * Confirm stays disabled until the person has searched, located, dragged, or arrived with a pin.
 *
 * ## Without a map
 *
 * Android draws the map only when the build carries the Maps key (`extra.mapsEnabled`). Without
 * it the picker says so and still offers the device's location. Search stays too: on the website
 * it needs the browser map script, here it is the server's own search, and without it someone not
 * standing at the site would have no way to place the pin at all.
 *
 * ## Privacy
 *
 * Coordinates live in this component's state and are handed to `onConfirm`. Nothing is stored,
 * logged or put in a URL.
 */

export interface LocationPickerProps {
  /** An existing pin to start from, e.g. when re-pinning a saved address. */
  initial?: { latitude: string; longitude: string } | null;
  /** Ask the device for its position as soon as the picker opens. */
  autoLocate?: boolean;
  /**
   * The confirmed pin with the server's address text. When the lookup failed the text fields are
   * empty and the person types them on the next step.
   */
  onConfirm: (location: ResolvedLocation) => void;
  confirmLabel?: string;
  /** A finger is on the map, so a scrolling parent should stand still while it drags. */
  onMapTouchingChange?: (touching: boolean) => void;
}

const SEARCH_MIN_CHARS = 3;
const SEARCH_DEBOUNCE_MS = 300;

/** Whether this build can draw the map. iOS draws Apple Maps with no key; Android needs the key. */
export function isMapAvailable(): boolean {
  if (Platform.OS === "ios") return true;
  if (Platform.OS !== "android") return false;
  const extra = Constants.expoConfig?.extra as { mapsEnabled?: unknown } | undefined;
  return extra?.mapsEnabled === true;
}

/** Six decimals: the contract's precision, and the de-duplication key. */
function keyOf(point: LatLng): string {
  return `${point.lat.toFixed(6)},${point.lng.toFixed(6)}`;
}

/** A pin whose text the server could not name. The person types the rest. */
function coordsOnly(point: LatLng): ResolvedLocation {
  return {
    formatted_address: "",
    line1: "",
    locality: "",
    city: "",
    state: "",
    postal_code: "",
    country_code: "IN",
    latitude: point.lat.toFixed(6),
    longitude: point.lng.toFixed(6),
    provider: "device",
  };
}

/** Why the device gave no position, told apart because the remedies differ. */
export type DeviceFailure = "denied" | "unavailable" | "timeout" | "off";

export const DEVICE_FAILURE_MESSAGE: Record<DeviceFailure, string> = {
  denied:
    "Location permission is off for this app. Turn it on in your phone's settings, or search for the place instead.",
  unavailable:
    "Your device could not get a location fix. Move near a window or try again in a moment.",
  timeout: "Finding your location took too long. Try again.",
  off: "Location is turned off on this phone. Turn it on, or search for the place instead.",
};

export function classifyDeviceError(error: unknown): DeviceFailure {
  if (typeof error === "object" && error !== null && "code" in error) {
    switch ((error as { code: unknown }).code) {
      case 1:
        return "denied";
      case 3:
        return "timeout";
      case 4:
        return "off";
    }
  }
  return "unavailable";
}

type Lookup =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "done"; result: ResolvedLocation }
  | { status: "failed" };

export function LocationPicker({
  initial = null,
  autoLocate = false,
  onConfirm,
  confirmLabel = "Confirm location",
  onMapTouchingChange,
}: LocationPickerProps) {
  const hasMap = isMapAvailable();
  const { mutateAsync: reverseGeocode } = useReverseGeocode();
  // Held in a ref so a fresh function each render does not re-create every callback below.
  const geocode = useRef(reverseGeocode);
  useEffect(() => {
    geocode.current = reverseGeocode;
  }, [reverseGeocode]);

  // Captured once: the picker answers "where did it open", and a parent re-render must not move a
  // pin the person has since dragged.
  const [initialPoint] = useState<LatLng | null>(() =>
    initial !== null && initial.latitude !== "" && initial.longitude !== ""
      ? { lat: Number(initial.latitude), lng: Number(initial.longitude) }
      : null,
  );

  const [pin, setPin] = useState<LatLng | null>(initialPoint);
  const [lookup, setLookup] = useState<Lookup>({ status: "idle" });
  const [isLocating, setIsLocating] = useState(false);
  const [deviceFailure, setDeviceFailure] = useState<DeviceFailure | null>(null);
  const [target, setTarget] = useState<(LatLng & { seq: number }) | null>(null);

  /** Whether a map settle counts as the person's answer. False until they search, locate or drag. */
  const armed = useRef(initialPoint !== null);
  const lastKey = useRef<string | null>(null);
  /** Only the latest lookup may write; a slow early answer must not win. */
  const lookupSeq = useRef(0);

  /** Places the pin and names it. Returns whether the server answered. */
  const resolve = useCallback(async (point: LatLng): Promise<boolean> => {
    const key = keyOf(point);
    if (key === lastKey.current) return true;
    lastKey.current = key;
    setPin(point);
    const seq = ++lookupSeq.current;
    setLookup({ status: "loading" });
    try {
      const result = await geocode.current({
        latitude: point.lat.toFixed(6),
        longitude: point.lng.toFixed(6),
      });
      if (seq === lookupSeq.current) setLookup({ status: "done", result });
      return true;
    } catch {
      // Not surfaced or logged: the error's request context carries the coordinate.
      if (seq === lookupSeq.current) setLookup({ status: "failed" });
      return false;
    }
  }, []);

  const moveTo = useCallback(
    (point: LatLng) => {
      armed.current = true;
      setTarget((current) => ({ ...point, seq: (current?.seq ?? 0) + 1 }));
      void resolve(point);
    },
    [resolve],
  );

  const locate = useCallback(async () => {
    setDeviceFailure(null);
    setIsLocating(true);
    let point: LatLng;
    try {
      const position = await getCurrentPosition({ prompt: true, maxAgeMs: 30_000, timeoutMs: 12_000 });
      point = { lat: position.coords.latitude, lng: position.coords.longitude };
    } catch (error) {
      setDeviceFailure(classifyDeviceError(error));
      return;
    } finally {
      setIsLocating(false);
    }
    moveTo(point);
  }, [moveTo]);

  // Once, on open: the starting pin and the auto-locate both answer "how did it open". Started from
  // a timer rather than the effect body, and guarded inside it, so a development double-mount
  // (which clears the first timer) still runs it exactly once.
  const started = useRef(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      if (started.current) return;
      started.current = true;
      if (initialPoint !== null) void resolve(initialPoint);
      else if (autoLocate) void locate();
    }, 0);
    return () => clearTimeout(timer);
  }, [autoLocate, initialPoint, locate, resolve]);

  function onSettle(point: LatLng) {
    if (!armed.current) return;
    void resolve(point);
  }

  function confirm() {
    if (pin === null) return;
    onConfirm(lookup.status === "done" ? lookup.result : coordsOnly(pin));
  }

  const canConfirm = pin !== null && lookup.status !== "loading" && !isLocating;

  return (
    <View className="gap-3">
      <PlaceSearch onPick={moveTo} />

      {hasMap ? (
        <MapCanvas
          start={initialPoint}
          target={target}
          onDragStart={() => {
            armed.current = true;
          }}
          onSettle={onSettle}
          onTouchingChange={onMapTouchingChange}
        />
      ) : (
        <Text className="rounded-control border border-line bg-surface-sunken px-3 py-2.5 text-sm text-text-secondary">
          The map is not available right now. Use your current location instead.
        </Text>
      )}

      <Button
        variant="outline"
        block
        onPress={() => void locate()}
        loading={isLocating}
        loadingLabel="Finding your location"
        icon={<LocateFixed size={16} color={COLOR_TOKENS.text} />}
      >
        Use my current location
      </Button>
      {deviceFailure !== null ? (
        <Text accessibilityRole="alert" className="text-sm font-medium text-danger-text">
          {DEVICE_FAILURE_MESSAGE[deviceFailure]}
        </Text>
      ) : null}

      <PinPreview pin={pin} lookup={lookup} hasMap={hasMap} />

      <Button block onPress={confirm} disabled={!canConfirm}>
        {confirmLabel}
      </Button>
    </View>
  );
}

function PinPreview({ pin, lookup, hasMap }: { pin: LatLng | null; lookup: Lookup; hasMap: boolean }) {
  return (
    <View accessibilityLiveRegion="polite" className="min-h-11">
      {pin === null ? (
        <Text className="text-sm text-text-secondary">
          {hasMap
            ? "Search for the area or drag the map to put the pin on the door."
            : "Search for the area, or tap Use my current location to place the pin."}
        </Text>
      ) : lookup.status === "loading" ? (
        <View className="flex-row items-center gap-2">
          <Spinner />
          <Text className="text-sm text-text-secondary">Finding the address…</Text>
        </View>
      ) : lookup.status === "done" ? (
        <Text className="text-sm font-semibold text-text">{lookup.result.formatted_address}</Text>
      ) : lookup.status === "failed" ? (
        <Text className="text-sm text-warning-text">
          We could not name this spot. You can still use the pin and type the address next.
        </Text>
      ) : null}
    </View>
  );
}

const SEARCH_FAILED = "Search is not working right now. Drag the map or use your location.";

/** One search result as the website lists it: the place, then where it is. */
function splitLabel(label: string): { main: string; secondary: string } {
  const comma = label.indexOf(",");
  if (comma === -1) return { main: label.trim(), secondary: "" };
  return { main: label.slice(0, comma).trim(), secondary: label.slice(comma + 1).trim() };
}

/**
 * Search with our own list, restricted to India: the server's place search (the website asks
 * Google Places in the browser; the phone has no browser key, so Django asks for it).
 */
function PlaceSearch({ onPick }: { onPick: (point: LatLng) => void }) {
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  /** Set when the input text is a picked result, so it does not search again. */
  const [picked, setPicked] = useState(false);
  const inputRef = useRef<{ focus(): void } | null>(null);
  // A spoken place fills the box and brings up the same suggestions as typing; the person still
  // picks one, because a recogniser can mishear a street name.
  const hear = (value: string) => {
    setPicked(false);
    setQuery(value);
  };
  const voice = useVoiceInput({ inputRef, onPartial: hear, onFinal: hear });

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query]);

  const input = picked ? "" : debounced.trim();
  const search = usePlaceSearch(input.length >= SEARCH_MIN_CHARS ? input : "");
  const suggestions: readonly PlaceSuggestion[] = input.length >= SEARCH_MIN_CHARS ? (search.data?.results ?? []) : [];

  function pick(place: PlaceSuggestion) {
    const { main } = splitLabel(place.label);
    setPicked(true);
    setQuery(main);
    onPick({ lat: Number(place.latitude), lng: Number(place.longitude) });
  }

  return (
    <View className="relative" style={{ zIndex: 20, elevation: 20 }}>
      <View className="relative justify-center">
        <View pointerEvents="none" className="absolute left-3 z-10">
          <Search size={16} color={COLOR_TOKENS.textMuted} />
        </View>
        <Input
          ref={inputRef}
          accessibilityLabel="Search for the area, street or building"
          placeholder={voicePlaceholder(voice.listening, "Search area, street, society…", "Hanamkonda")}
          autoCorrect={false}
          autoComplete="off"
          returnKeyType="search"
          className="pl-9 pr-12"
          value={query}
          onChangeText={(value) => {
            setPicked(false);
            setQuery(value);
          }}
        />
        <View className="absolute right-1.5">
          <VoiceMicButton voice={voice} />
        </View>
      </View>
      <VoiceMessage voice={voice} />
      {suggestions.length > 0 ? (
        <View
          accessibilityLabel="Search results"
          className="absolute inset-x-0 top-full mt-1 max-h-64 overflow-hidden rounded-control border border-line bg-surface py-1"
          style={{ elevation: 6 }}
        >
          {suggestions.slice(0, 6).map((place, index) => {
            const { main, secondary } = splitLabel(place.label);
            return (
              <Pressable
                key={`${place.latitude},${place.longitude},${index}`}
                accessibilityRole="button"
                onPress={() => pick(place)}
                className="px-3 py-2.5 active:bg-surface-sunken"
              >
                <Text className="text-sm font-semibold text-text">{main}</Text>
                {secondary !== "" ? <Text className="text-xs text-text-secondary">{secondary}</Text> : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {search.isError ? (
        <Text accessibilityRole="alert" className="mt-1.5 text-sm text-warning-text">
          {SEARCH_FAILED}
        </Text>
      ) : null}
    </View>
  );
}
