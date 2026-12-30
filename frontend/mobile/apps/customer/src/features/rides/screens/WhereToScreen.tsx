import {
  PERMISSION_DENIED,
  getCurrentPosition,
  usePlaceAutocomplete,
  usePlaceDetails,
  useReverseGeocode,
  type PlaceBias,
  type PlacePrediction,
  type PlaceSuggestion,
} from "@vsolve/mobile-core";
import { COLOR_TOKENS, Text, fluidTextStyle, useFluidType, useKeyboardHeight } from "@vsolve/mobile-ui";
import { Banner, Header, MainButton } from "@/features/pickup-drop";
import { describeError } from "@vsolve/query/native";
import { useRouter } from "expo-router";
import * as Crypto from "expo-crypto";
import {
  ArrowRight,
  ArrowUpDown,
  Briefcase,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Clock,
  History,
  House,
  Info,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  X,
} from "lucide-react-native";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import MapView, { Marker, PROVIDER_DEFAULT, PROVIDER_GOOGLE, type MapPressEvent } from "react-native-maps";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Chips, Note } from "@/features/self-drive/kit";
import { useVoiceInput, voicePlaceholder, VoiceMessage, VoiceMicButton } from "@/features/voice";

import { useAddresses, type Address } from "../../addresses/queries";
import { LaterSheet } from "../LaterSheet";
import { goBackOr } from "../go-back";
import { whenLabel } from "../later";
import { LineClamp } from "../line-clamp";
import mapStyle from "../map-style.json";
import { defaultPackage, rentalPackages } from "../rental";
import { rideTabs, type RideTab } from "../ride-tabs";
import { useAvailability, useRecentPlaces, type RideKind } from "../queries";

interface Coords {
  latitude: number;
  longitude: number;
}

interface Place extends Coords {
  label: string;
}

type Field = "pickup" | "drop";
type PickupStatus = "locating" | "ready" | "denied" | "failed";

// The server refuses a search shorter than this (`PlaceAutocompleteQuerySerializer`).
const MIN_SEARCH_CHARS = 3;
// Suggestions prefer places this close to the pickup (Google's own limit); Outstation drops are not limited.
const NEARBY_RADIUS_M = 50_000;
const SEARCH_PAUSE_MS = 250;
const AREA_DELTA = 0.02;

// Theme colours for props that take a colour and not a class.
const NAVY = COLOR_TOKENS.text;
const MUTED = COLOR_TOKENS.textMuted;
const SIGNAL = COLOR_TOKENS.action;

/** "Forum Mall, Koramangala, Bengaluru" -> a bold name and a grey line for the rest. */
function splitLabel(label: string): { title: string; subtitle: string } {
  const [title, ...rest] = label.split(",");
  return { title: (title ?? label).trim(), subtitle: rest.join(",").trim() };
}

/** "3.4 km", or "650 m" when it is closer than a kilometre. */
function distanceLabel(metres: number): string {
  return metres < 1000 ? `${Math.round(metres / 10) * 10} m` : `${(metres / 1000).toFixed(1)} km`;
}

/** A saved address as one line of text for the trip, e.g. "12 Road No 4, Gachibowli, Hyderabad". */
function addressLine(address: Address): string {
  return [address.line1, address.locality, address.city].filter(Boolean).join(", ");
}

function SavedIcon({ label }: { label: string }) {
  const name = label.trim().toLowerCase();
  if (name === "home") return <House size={20} color={NAVY} />;
  if (name === "work" || name === "office") return <Briefcase size={20} color={NAVY} />;
  return <MapPin size={20} color={NAVY} />;
}

/**
 * Where to: opens as a search list, like a ride app does, not as a map. The map is one tap away
 * ("Set location on map") and only used to drop a pin. For Pick up & Drop it is the same screen,
 * destination first, asking "Where should it go?" and going on to the parcel's vehicle choice.
 */
export interface WhereToProps {
  kind?: RideKind;
  initialTab?: RideTab;
  /**
   * Inside a tab of the Pick up & Drop home (docs/rides-v3/DECISIONS.md V4): no header of its
   * own, and no field is opened until the rider taps one, so changing tab never brings the
   * keyboard up.
   */
  embedded?: boolean;
  /** The pickup the home already found or the rider chose there. */
  initialPickup?: Place | null;
  /** Which field to open first; the drop when not given. */
  focus?: Field;
  /** A later pickup time chosen on the home. */
  initialPickupAt?: Date | null;
  /** A vehicle tapped on the home, to select first on the next screen. */
  vehicle?: string;
  /** The home's microphone: start listening as soon as the field is open. */
  startVoice?: boolean;
}

export function WhereToScreen({
  kind = "RIDE",
  initialTab = "RIDE",
  embedded = false,
  initialPickup = null,
  focus,
  initialPickupAt = null,
  vehicle,
  startVoice = false,
}: WhereToProps = {}) {
  const parcel = kind === "PARCEL";
  const question = parcel ? "Where should it go?" : "Where to?";
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const keyboardOpen = useKeyboardHeight() > 0;
  // The field's text follows the screen's width, as the labels around it do (V24).
  const fieldSize = fluidTextStyle("text-base", undefined, useFluidType())?.fontSize;
  const mapRef = useRef<MapView>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  // Android scrolls the page to keep a focused field above the keyboard and leaves it there when the
  // keyboard closes, so the fields stayed up under the header until the rider dragged the page down.
  // With the keyboard gone the page goes back to its top: the fields, with what was just picked.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // After the footer is back and the page has its full height, or the scroll is undone by the resize.
    const hide = Keyboard.addListener("keyboardDidHide", () => {
      clearTimeout(timer);
      timer = setTimeout(() => scrollRef.current?.scrollTo({ y: 0, animated: true }), 150);
    });
    return () => {
      clearTimeout(timer);
      hide.remove();
    };
  }, []);
  const reverse = useReverseGeocode();

  const [pickup, setPickup] = useState<Place | null>(initialPickup);
  const [drop, setDrop] = useState<Place | null>(null);
  const [deviceCoords, setDeviceCoords] = useState<Coords | null>(null);
  const [pickupStatus, setPickupStatus] = useState<PickupStatus>(initialPickup ? "ready" : "locating");
  // The field being typed into. Drop first: that is what the rider came to do. A rental has no drop.
  const [active, setActive] = useState<Field | null>(
    embedded ? null : focus ?? (initialTab === "RENTAL" ? null : "drop"),
  );
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [mapMode, setMapMode] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const centeredRef = useRef(false);
  const hadInitialRegionRef = useRef(false);
  const pickupChosenRef = useRef(initialPickup !== null);
  const [pickupAt, setPickupAt] = useState<Date | null>(initialPickupAt);
  const [whenOpen, setWhenOpen] = useState(false);
  // Rides only: how far ahead this pickup can be booked. Pick up & Drop is always now.
  const availability = useAvailability(parcel ? null : pickup);
  const limits = !parcel && availability.data?.vehicle_types.length ? availability.data.book_ahead : null;
  // Ride · Rental · Outstation, each only where it runs (Taxi brief D1, D19). The rider chooses on
  // the home's tabs; this screen has no switch of its own (V29).
  const tabs = rideTabs(availability.data, kind);
  // Opened by its address on Rental or Outstation, one that does not run here shows Ride.
  // Inside the home's tab, the tab is the home's (V4): it never turns into a Ride.
  const tab = initialTab;
  const rental = tab === "RENTAL" && (embedded || tabs.includes("RENTAL"));
  const outstation = tab === "OUTSTATION" && (embedded || tabs.includes("OUTSTATION"));
  // The Rental tab's own look (Vehicle Rentals V3, C2): a banner, the pickup and time in one card.
  const driverHire = embedded && rental;
  // The home showed this tab before it knew the place (V3); the server has now said it does not run here.
  const notHere =
    embedded &&
    availability.data !== undefined &&
    (rental ? availability.data.rental.length === 0 : outstation ? availability.data.outstation.length === 0 : false);
  const [roundTrip, setRoundTrip] = useState(false);
  const [returnAt, setReturnAt] = useState<Date | null>(null);
  const [returnOpen, setReturnOpen] = useState(false);
  // A return must come after leaving (D14): a leave time moved past it clears it.
  const leaveAt = pickupAt ?? new Date();
  const returnTime = outstation && roundTrip && returnAt && returnAt > leaveAt ? returnAt : null;
  const packages = rentalPackages(availability.data);
  const [hours, setHours] = useState<number | null>(null);
  const chosenHours = hours ?? defaultPackage(packages);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query), SEARCH_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [query]);

  // One session per search: the typing and the chosen place are billed together, then a new one starts.
  const [session, setSession] = useState(() => Crypto.randomUUID());
  // Suggestions are measured from the pickup (or where the phone is, while that is still unset) and, but for an
  // Outstation drop, prefer places near it.
  const origin = (active === "pickup" ? deviceCoords ?? pickup : pickup ?? deviceCoords) ?? null;
  const bias: PlaceBias | null = origin
    ? {
        latitude: origin.latitude,
        longitude: origin.longitude,
        ...(outstation && active === "drop" ? {} : { radiusM: NEARBY_RADIUS_M }),
      }
    : null;
  const search = usePlaceAutocomplete(active ? debounced : "", session, bias);
  const details = usePlaceDetails();
  const results = search.data?.results ?? [];
  const showResults = active !== null && debounced.trim().length >= MIN_SEARCH_CHARS;
  // Before typing: saved addresses for either field, and recent drops for the drop.
  const showSaved = active !== null && query.trim() === "";
  const saved = useAddresses(showSaved);
  const savedAddresses = saved.data ?? [];
  // Recent drop places, under "Where to?" until the rider types (Taxi brief §5.1).
  const showRecent = active === "drop" && query.trim() === "";
  const recent = useRecentPlaces(showRecent);
  const recentPlaces = recent.data?.results ?? [];

  const setters = { pickup: setPickup, drop: setDrop };

  // A spoken place fills the field being typed into and lists the same matches; the rider picks one.
  const fieldRef = useRef<ComponentRef<typeof TextInput>>(null);
  const voice = useVoiceInput({ inputRef: fieldRef, onPartial: setQuery, onFinal: setQuery });
  // The home's microphone: listen for the open field at once, as if its mic was tapped.
  useEffect(() => {
    if (startVoice && active !== null) voice.toggle();
    // Once, on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function activate(field: Field | null) {
    // Words meant for one field never land in the other.
    if (voice.listening) voice.stop();
    setActive(field);
    setQuery("");
    setDebounced("");
  }

  // Set a place now, then swap its label for the street address once the server answers.
  function placeAt(field: Field, latitude: number, longitude: number, label: string) {
    const set = setters[field];
    set({ latitude, longitude, label });
    reverse.mutate(
      { latitude: latitude.toFixed(6), longitude: longitude.toFixed(6) },
      { onSuccess: (res) => set((p) => (p ? { ...p, label: res.formatted_address || p.label } : p)) },
    );
  }

  const mapCenter = (active === "drop" ? drop ?? pickup : pickup ?? drop) ?? deviceCoords;

  function applyDeviceCoords(coords: Coords) {
    setDeviceCoords({ latitude: coords.latitude, longitude: coords.longitude });
    if (!pickupChosenRef.current) {
      placeAt("pickup", coords.latitude, coords.longitude, "Your location");
      setPickupStatus("ready");
    }
  }

  // Current location as the default pickup. No fallback city: if we can't locate,
  // we say so and let the rider type the pickup instead.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { coords } = await getCurrentPosition({ prompt: true, maxAgeMs: 60_000, timeoutMs: 15_000 });
        if (!cancelled) applyDeviceCoords(coords);
      } catch (error) {
        if (cancelled || pickupChosenRef.current) return;
        const code = typeof error === "object" && error !== null && "code" in error ? error.code : null;
        setPickupStatus(code === PERMISSION_DENIED ? "denied" : "failed");
      }
    })();
    return () => {
      cancelled = true;
    };
    // Runs once on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // If the rider opens the map after initial locating failed, try once more to center on their area.
  useEffect(() => {
    if (!mapMode || mapCenter || pickupStatus === "locating") return;
    let cancelled = false;
    (async () => {
      try {
        const { coords } = await getCurrentPosition({ prompt: true, maxAgeMs: 5 * 60_000, timeoutMs: 10_000 });
        if (!cancelled) applyDeviceCoords(coords);
      } catch {
        // Map stays usable; user can pan or search.
      }
    })();
    return () => {
      cancelled = true;
    };
    // Retry only when entering map mode without a coordinate.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapMode]);

  // Center the map once per open on the rider's area (especially when location arrives after mount).
  useEffect(() => {
    if (!mapMode || !mapReady || centeredRef.current || !mapCenter) return;
    centeredRef.current = true;
    mapRef.current?.animateToRegion(
      {
        latitude: mapCenter.latitude,
        longitude: mapCenter.longitude,
        latitudeDelta: AREA_DELTA,
        longitudeDelta: AREA_DELTA,
      },
      hadInitialRegionRef.current ? 0 : 300,
    );
  }, [mapMode, mapReady, mapCenter]);

  // A suggestion has no pin yet: ask for it, in the same session, then use it like any other place.
  function pickSuggestion(field: Field, suggestion: PlacePrediction) {
    details.mutate(
      { placeId: suggestion.place_id, session },
      {
        onSuccess: (place) => handlePick(field, place),
      },
    );
  }

  function handlePick(field: Field, s: PlaceSuggestion) {
    // Any pick ends the typing session (Google bills one per session), so the next search starts fresh.
    setSession(Crypto.randomUUID());
    const place = { label: s.label, latitude: Number(s.latitude), longitude: Number(s.longitude) };
    if (field === "pickup") {
      pickupChosenRef.current = true;
      setPickupStatus("ready");
    }
    setters[field](place);
    // Move on to the next empty field, or close the editor. A rental has no drop.
    const next = field === "pickup" && !drop && !rental ? "drop" : null;
    activate(next);
    if (next === null) Keyboard.dismiss();
  }

  function closeMap() {
    setMapMode(false);
    setMapReady(false);
    setPin(null);
    centeredRef.current = false;
  }

  // The map field: the one being typed into, else the drop (a rental only has a pickup).
  const mapField: Field = active ?? (rental ? "pickup" : "drop");
  // A tap places the pin and looks up its street address; Confirm location then uses it.
  const [pin, setPin] = useState<Place | null>(null);

  function handleMapPress(e: MapPressEvent) {
    const { latitude, longitude } = e.nativeEvent.coordinate;
    setPin({ latitude, longitude, label: "Pinned location" });
    reverse.mutate(
      { latitude: latitude.toFixed(6), longitude: longitude.toFixed(6) },
      {
        onSuccess: (res) =>
          setPin((p) =>
            p && p.latitude === latitude && p.longitude === longitude ? { ...p, label: res.formatted_address || p.label } : p,
          ),
      },
    );
  }

  function confirmPin() {
    if (!pin) return;
    setSession(Crypto.randomUUID());
    if (mapField === "pickup") {
      pickupChosenRef.current = true;
      setPickupStatus("ready");
    }
    setters[mapField](pin);
    activate(null);
    closeMap();
  }

  function openMap() {
    Keyboard.dismiss();
    centeredRef.current = false;
    hadInitialRegionRef.current = mapCenter !== null;
    setMapReady(false);
    setMapMode(true);
  }

  // The preview's "Swap locations", under the route once both ends are chosen.
  function swap() {
    setPickup(drop);
    setDrop(pickup);
    setSession(Crypto.randomUUID());
  }

  // "Use current location": the phone's place as the pickup, asking for permission if needed.
  async function locateMe() {
    Keyboard.dismiss();
    try {
      const { coords } = await getCurrentPosition({ prompt: true, maxAgeMs: 60_000, timeoutMs: 15_000 });
      pickupChosenRef.current = true;
      setDeviceCoords({ latitude: coords.latitude, longitude: coords.longitude });
      placeAt("pickup", coords.latitude, coords.longitude, "Your location");
      setPickupStatus("ready");
      activate(!drop && !rental ? "drop" : null);
    } catch (error) {
      const code = typeof error === "object" && error !== null && "code" in error ? error.code : null;
      setPickupStatus(code === PERMISSION_DENIED ? "denied" : "failed");
    }
  }

  function next() {
    const later = {
      ...(limits && pickupAt ? { pickupAt: pickupAt.toISOString() } : {}),
      ...(vehicle ? { vehicle } : {}),
    };
    if (rental && pickup && chosenHours !== null) {
      router.push({
        pathname: "/rides/choose-ride",
        params: {
          pickupLat: String(pickup.latitude),
          pickupLng: String(pickup.longitude),
          pickupLabel: pickup.label,
          rentalHours: String(chosenHours),
          ...later,
        },
      });
      return;
    }
    if (!pickup || !drop) return;
    router.push({
      pathname: parcel ? "/rides/parcel/choose" : "/rides/choose-ride",
      params: {
        pickupLat: String(pickup.latitude),
        pickupLng: String(pickup.longitude),
        pickupLabel: pickup.label,
        dropLat: String(drop.latitude),
        dropLng: String(drop.longitude),
        dropLabel: drop.label,
        ...later,
        ...(outstation ? { outstation: "1" } : {}),
        ...(outstation && roundTrip && returnTime ? { roundTrip: "1", returnAt: returnTime.toISOString() } : {}),
      },
    });
  }

  if (mapMode) {
    return (
      <View className="flex-1 bg-canvas">
        <Header
          title={mapField === "pickup" ? "Set pickup" : "Set destination"}
          onBack={closeMap}
          backLabel="Back to search"
        />
        <View style={{ paddingBottom: Math.max(insets.bottom, 16) }} className="flex-1 gap-3 px-4 pt-3">
        <View className="min-h-40 flex-1 overflow-hidden rounded-[20px]">
          <MapView
            ref={mapRef}
            provider={Platform.OS === "android" ? PROVIDER_GOOGLE : PROVIDER_DEFAULT}
            style={{ flex: 1 }}
            initialRegion={
              mapCenter
                ? {
                    latitude: mapCenter.latitude,
                    longitude: mapCenter.longitude,
                    latitudeDelta: AREA_DELTA,
                    longitudeDelta: AREA_DELTA,
                  }
                : undefined
            }
            onMapReady={() => setMapReady(true)}
            onUserLocationChange={(event) => {
              const coord = event.nativeEvent.coordinate;
              if (!coord) return;
              setDeviceCoords((prev) => prev ?? { latitude: coord.latitude, longitude: coord.longitude });
            }}
            onPress={handleMapPress}
            userInterfaceStyle="light"
            customMapStyle={mapStyle}
            showsUserLocation
            showsMyLocationButton
          >
            {pickup && mapField !== "pickup" && <Marker coordinate={pickup} title="Pickup" pinColor={COLOR_TOKENS.success} />}
            {drop && mapField !== "drop" && <Marker coordinate={drop} title="Drop" pinColor={SIGNAL} />}
            {pin && <Marker coordinate={pin} title={mapField === "pickup" ? "Pickup" : "Drop"} pinColor={SIGNAL} />}
          </MapView>
        </View>
        <View className="gap-1.5 rounded-[20px] bg-surface p-4 shadow-md">
          <LineClamp lines={2} className="text-lg font-extrabold text-text">
            {pin ? pin.label : "No pin yet"}
          </LineClamp>
          <Text className="text-sm text-text-muted">Tap to place the pin. Drag the map to explore or pinch to zoom.</Text>
          <MainButton disabled={!pin} onPress={confirmPin} className="mt-2">
            Confirm location
          </MainButton>
        </View>
        </View>
      </View>
    );
  }

  // The preview's markers: a green dot for the pickup, an orange square for the drop.
  function fieldMark(field: Field) {
    return field === "pickup" ? (
      <View className="h-3 w-3 rounded-full border-2 border-success bg-success-surface" />
    ) : (
      <View className="h-3 w-3 rounded-sm bg-action" />
    );
  }

  function clearField(field: Field) {
    if (active === field && query !== "") {
      setQuery("");
      setDebounced("");
      return;
    }
    // A pickup can only be cleared once one is set, so the first location fix has already come.
    if (field === "pickup") setPickupStatus("ready");
    setters[field](null);
    activate(field);
  }

  function renderField(field: Field, value: Place | null, placeholder: string) {
    const clearable = active === field ? query !== "" : value !== null;
    const clear = clearable ? (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Clear ${placeholder}`}
        hitSlop={6}
        onPress={() => clearField(field)}
        className="h-9 w-9 items-center justify-center rounded-full bg-surface-sunken active:bg-surface-hover"
      >
        <X size={16} color={MUTED} />
      </Pressable>
    ) : null;
    if (active === field) {
      return (
        <View>
          <View className="min-h-touch flex-row items-center gap-3 px-3">
            {fieldMark(field)}
            <TextInput
              ref={fieldRef}
              autoFocus
              value={query}
              onChangeText={setQuery}
              placeholder={voicePlaceholder(voice.listening, placeholder, "Hanamkonda")}
              placeholderTextColor={MUTED}
              autoCorrect={false}
              returnKeyType="search"
              accessibilityLabel={placeholder}
              style={{ fontSize: fieldSize }}
              className="flex-1 py-3 text-base font-semibold text-text"
            />
            <VoiceMicButton voice={voice} />
            {clear}
          </View>
          <VoiceMessage voice={voice} />
        </View>
      );
    }
    return (
      <View className="min-h-touch flex-row items-center gap-3 px-3">
        {fieldMark(field)}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={placeholder}
          onPress={() => activate(field)}
          className="flex-1 justify-center py-3 active:opacity-70"
        >
          <LineClamp className={value ? "text-base font-semibold text-text" : "text-base text-text-muted"}>
            {value?.label ?? placeholder}
          </LineClamp>
        </Pressable>
        {clear}
      </View>
    );
  }

  // The drop is the pickup: the preview asks for another drop before going on.
  const samePlace =
    pickup !== null &&
    drop !== null &&
    !rental &&
    Math.abs(pickup.latitude - drop.latitude) < 1e-5 &&
    Math.abs(pickup.longitude - drop.longitude) < 1e-5;
  const ready =
    pickup !== null &&
    !notHere &&
    !samePlace &&
    (rental ? chosenHours !== null : drop !== null && (!outstation || !roundTrip || returnTime !== null));
  // C2: with no usable pickup, the one thing left to do is choose one.
  const needsPickup = driverHire && (notHere || (!pickup && (pickupStatus === "denied" || pickupStatus === "failed")));
  const heading = rental ? "Rental" : outstation ? "Outstation" : parcel ? "Parcel locations" : "Plan your ride";
  const routeShown = pickup !== null && drop !== null && !rental && active === null;

  const activeName = active === "pickup" ? "pickup" : "drop-off";

  const typed = active !== null && query.trim() !== "";
  const shortcuts = (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Set location on map"
        onPress={openMap}
        className="flex-row items-center gap-3 px-4 py-3 active:bg-surface-hover"
      >
        <View className="h-10 w-10 items-center justify-center rounded-full bg-surface-sunken">
          <MapIcon size={20} color={NAVY} />
        </View>
        <Text className="flex-1 text-base font-semibold text-text">Set location on map</Text>
        <ChevronRight size={18} color={MUTED} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Use current location"
        onPress={() => void locateMe()}
        className="flex-row items-center gap-3 px-4 py-3 active:bg-surface-hover"
      >
        <View className="h-10 w-10 items-center justify-center rounded-full bg-surface-sunken">
          <LocateFixed size={20} color={NAVY} />
        </View>
        <Text className="flex-1 text-base font-semibold text-text">Use current location</Text>
        <ChevronRight size={18} color={MUTED} />
      </Pressable>
    </>
  );

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      className="flex-1 bg-canvas"
    >
      {embedded ? null : (
        <Header
          title={heading}
          // Opened by its address, with no page before it: back to the Pick up & Drop home, on this tab.
          onBack={() => goBackOr(router, { pathname: "/rides/start", params: { tab: parcel ? "PARCEL" : tab } } as never)}
        />
      )}

      {/* Everything under the header scrolls, as the preview's search page, so a short phone or
          large text never pushes Continue off the screen; only the footer stays. */}
      <ScrollView
        ref={scrollRef}
        className="flex-1"
        // Inside the home's tab, the space above the card is the scroller's, so its shadow shows.
        contentContainerClassName={embedded && !driverHire ? "pb-2 pt-2" : "pb-2"}
        keyboardShouldPersistTaps="handled"
      >
        {driverHire && active === null ? <Banner kind="withDriver" /> : null}
        <View className={driverHire ? (active === null ? "-mt-8" : "pt-2") : undefined}>
        {driverHire ? null : (
          <>
        {notHere ? (
          <Text accessibilityRole="alert" className="mx-4 mb-2 text-sm text-danger-text">
            {`${rental ? "Rental" : "Outstation"} isn't available at this pickup yet. Choose a different pickup.`}
          </Text>
        ) : null}

        {pickupStatus === "denied" && !pickup ? (
          <View className="mx-4 mb-3 gap-1 rounded-2xl border border-warning-line bg-warning-surface p-3">
            <View className="flex-row items-start gap-2">
              <Info size={16} color={COLOR_TOKENS.warningText} />
              <Text className="flex-1 text-sm text-text">
                Location permission denied. Enter a pickup manually or open settings.
              </Text>
            </View>
            <Pressable accessibilityRole="link" onPress={() => Linking.openSettings()} className="min-h-touch justify-center self-start">
              <Text className="text-sm font-bold text-text-link">Open location settings</Text>
            </Pressable>
          </View>
        ) : null}
        {pickupStatus === "failed" && !pickup ? (
          <View className="mx-4 mb-3 flex-row items-start gap-2 rounded-2xl border border-warning-line bg-warning-surface p-3">
            <Info size={16} color={COLOR_TOKENS.warningText} />
            <Text className="flex-1 text-sm text-text">We couldn&apos;t find your location. Type your pickup.</Text>
          </View>
        ) : null}
          </>
        )}

        <View className="mx-4 rounded-[20px] border border-line bg-surface py-1 shadow-sm">
          {pickupStatus === "locating" && active !== "pickup" ? (
            <View accessibilityRole="progressbar" className="min-h-touch flex-row items-center gap-3 px-3 py-3">
              <ActivityIndicator size="small" color={NAVY} />
              <Text className="text-base text-text-muted">Finding your location…</Text>
            </View>
          ) : (
            renderField("pickup", pickup, "Pickup location")
          )}
          {rental ? null : (
            <>
              <View className="ml-9 mr-3 h-px bg-line" />
              {renderField("drop", drop, question)}
            </>
          )}
          {driverHire && limits ? (
            <>
              <View className="mx-3 h-px bg-line" />
              <View className="flex-row flex-wrap items-center justify-between gap-2 px-3 py-2">
                <Text className="text-base font-bold text-text">Pickup time</Text>
                <Chips
                  label="Pickup time"
                  options={[
                    { value: "now", label: "Now" },
                    { value: "later", label: "Later" },
                  ]}
                  chosen={pickupAt ? "later" : "now"}
                  onChoose={(value) => {
                    Keyboard.dismiss();
                    if (value === "now") setPickupAt(null);
                    else setWhenOpen(true);
                  }}
                />
              </View>
              {pickupAt ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Scheduled pickup, ${whenLabel(pickupAt)}`}
                  onPress={() => setWhenOpen(true)}
                  className="min-h-touch flex-row items-center gap-3 px-3 active:opacity-70"
                >
                  <Clock size={20} color={NAVY} />
                  <Text className="flex-1 text-sm font-semibold text-text">{whenLabel(pickupAt)}</Text>
                  <ChevronRight size={18} color={MUTED} />
                </Pressable>
              ) : null}
            </>
          ) : null}
        </View>

        {driverHire ? (
          needsPickup ? (
            <View
              accessibilityRole="alert"
              className="mx-4 mt-3 flex-row items-start gap-2 rounded-2xl border border-warning-line bg-warning-surface p-3"
            >
              <Info size={16} color={COLOR_TOKENS.warningText} />
              <Text className="flex-1 text-sm text-text">
                {notHere
                  ? "No rentals at this pickup. Choose another location."
                  : "Location is off. Select a pickup point."}
              </Text>
            </View>
          ) : null
        ) : null}

        {limits && !driverHire ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Choose when"
            onPress={() => {
              Keyboard.dismiss();
              setWhenOpen(true);
            }}
            className="mx-4 mt-3 min-h-touch flex-row items-center gap-2 self-start rounded-full border border-line bg-surface px-4 active:bg-surface-hover"
          >
            <CalendarDays size={16} color={NAVY} />
            <Text className="text-sm font-semibold text-text">
              {`${outstation ? "Leave · " : ""}${pickupAt ? whenLabel(pickupAt) : "Now"}`}
            </Text>
            <ChevronDown size={16} color={MUTED} />
          </Pressable>
        ) : null}

        {samePlace ? (
          <Text accessibilityRole="alert" className="mx-4 mt-2 text-sm text-danger-text">
            Choose a different drop location.
          </Text>
        ) : null}

        {outstation ? (
          <View className="mx-4 mt-3 gap-2">
            <View className="flex-row gap-2">
              {[false, true].map((round) => (
                <Pressable
                  key={String(round)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: roundTrip === round }}
                  onPress={() => setRoundTrip(round)}
                  className={`min-h-11 flex-1 items-center justify-center rounded-full border ${
                    roundTrip === round ? "border-selected bg-action-surface" : "border-line bg-surface"
                  }`}
                >
                  <Text className="text-sm font-semibold text-text">{round ? "Round trip" : "One way"}</Text>
                </Pressable>
              ))}
            </View>
            {roundTrip && limits ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Choose return"
                onPress={() => {
                  Keyboard.dismiss();
                  setReturnOpen(true);
                }}
                className="min-h-11 flex-row items-center gap-2 rounded-control border border-line bg-surface px-3 active:bg-surface-hover"
              >
                <Clock size={16} color={NAVY} />
                <Text className="flex-1 text-sm font-semibold text-text">
                  {`Return · ${returnTime ? whenLabel(returnTime) : "Choose a time"}`}
                </Text>
                <ChevronDown size={16} color={MUTED} />
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {driverHire && packages.length > 0 ? (
          <View className="mx-4 mt-4">
            <Text accessibilityRole="header" className="text-xl font-extrabold text-text">
              Choose a package
            </Text>
            <Text className="mt-0.5 text-sm text-text-secondary">Stop as many times as you like.</Text>
          </View>
        ) : null}
        {rental ? (
          <View className="mx-4 mt-3 flex-row gap-2">
            {packages.map((pack) => {
              const selected = pack.hours === chosenHours;
              return (
                <Pressable
                  key={pack.hours}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  accessibilityLabel={`${pack.hours} hours, ${pack.km} km`}
                  onPress={() => setHours(pack.hours)}
                  className={
                    driverHire
                      ? `min-h-24 flex-1 items-center justify-center gap-1 rounded-[16px] border ${
                          selected ? "border-navy-700 bg-navy-700" : "border-line bg-surface"
                        }`
                      : `min-h-touch flex-1 items-center justify-center rounded-card border ${
                          selected ? "border-selected bg-action-surface" : "border-line bg-surface"
                        }`
                  }
                >
                  <Text className={`${driverHire ? "text-xl" : "text-base"} font-bold ${driverHire && selected ? "text-text-inverse" : "text-text"}`}>
                    {`${pack.hours} h`}
                  </Text>
                  <Text className={`text-xs ${driverHire && selected ? "text-text-inverse" : "text-text-muted"}`}>{`${pack.km} km`}</Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        {driverHire && packages.length > 0 ? (
          <View className="mx-4 mt-3">
            <Note icon={Clock}>Extra time and distance are charged separately.</Note>
          </View>
        ) : null}

        {pickupStatus === "locating" && !pickup ? (
          <Text className="mx-4 mt-3 text-xs text-text-muted">We use your location to find your pickup.</Text>
        ) : null}
        <View className="mt-2">
          {routeShown ? (
            <View className="mx-4 mb-2 mt-1 gap-2 rounded-[20px] border border-line bg-surface px-4 pb-2 pt-4">
              <View accessible accessibilityLabel={`Pickup ${pickup.label}. Drop ${drop.label}`}>
                <View className="flex-row items-center gap-3">
                  <View className="w-3 items-center">{fieldMark("pickup")}</View>
                  <LineClamp className="flex-1 text-sm font-semibold text-text">{pickup.label}</LineClamp>
                </View>
                <View className="ml-[5px] h-4 border-l border-dashed border-line-strong" />
                <View className="flex-row items-center gap-3">
                  <View className="w-3 items-center">{fieldMark("drop")}</View>
                  <LineClamp className="flex-1 text-sm font-semibold text-text">{drop.label}</LineClamp>
                </View>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Swap locations"
                onPress={swap}
                className="min-h-touch flex-row items-center gap-2 self-start active:opacity-70"
              >
                <ArrowUpDown size={16} color={COLOR_TOKENS.textLink} />
                <Text className="text-sm font-bold text-text-link">Swap locations</Text>
              </Pressable>
            </View>
          ) : null}

          {/* On the Rental tab they show once the pickup is being chosen. */}
          {typed || (driverHire && active === null && pickup !== null) ? null : shortcuts}

          {active && !showResults && query.trim() !== "" ? (
            <Text className="px-4 py-3 text-sm text-text-muted">
              {`Type at least ${MIN_SEARCH_CHARS} letters of the ${activeName} place.`}
            </Text>
          ) : null}

          {showSaved && savedAddresses.length > 0 ? (
            <View>
              <Text className="px-4 pb-1 pt-3 text-xs font-bold uppercase tracking-wide text-text-muted">Saved places</Text>
              {savedAddresses.map((address) => (
                <Pressable
                  key={address.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${address.label}, ${addressLine(address)}`}
                  onPress={() =>
                    active &&
                    handlePick(active, {
                      label: addressLine(address),
                      latitude: address.latitude,
                      longitude: address.longitude,
                    })
                  }
                  className="flex-row items-center gap-3 px-4 py-3 active:bg-surface-hover"
                >
                  <View className="h-10 w-10 items-center justify-center rounded-full bg-surface-sunken">
                    <SavedIcon label={address.label} />
                  </View>
                  <View className="flex-1 border-b border-line pb-3">
                    <LineClamp className="text-base font-semibold text-text">{address.label}</LineClamp>
                    <LineClamp className="text-sm text-text-muted">{addressLine(address)}</LineClamp>
                  </View>
                </Pressable>
              ))}
            </View>
          ) : null}

          {showRecent && recent.isError ? (
            <Text accessibilityRole="alert" className="px-4 py-3 text-sm text-danger-text">
              {describeError(recent.error, "read").message}
            </Text>
          ) : null}
          {showRecent && recentPlaces.length > 0 ? (
            <View>
              <Text className="px-4 pb-1 pt-3 text-xs font-bold uppercase tracking-wide text-text-muted">Recent destinations</Text>
              {recentPlaces.map((place, index) => {
                const { title, subtitle } = splitLabel(place.label);
                return (
                  <Pressable
                    key={`recent-${place.latitude},${place.longitude},${index}`}
                    accessibilityRole="button"
                    accessibilityLabel={place.label}
                    onPress={() => handlePick("drop", place)}
                    className="flex-row items-center gap-3 px-4 py-3 active:bg-surface-hover"
                  >
                    <View className="h-10 w-10 items-center justify-center rounded-full bg-surface-sunken">
                      <Clock size={20} color={NAVY} />
                    </View>
                    <View className="flex-1 border-b border-line pb-3">
                      <LineClamp className="text-base font-semibold text-text">{title}</LineClamp>
                      {subtitle ? <LineClamp className="text-sm text-text-muted">{subtitle}</LineClamp> : null}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          {details.isError ? (
            <Text accessibilityRole="alert" className="px-4 py-3 text-sm text-danger-text">
              {describeError(details.error, "read").message}
            </Text>
          ) : null}

          {showResults ? (
            search.isFetching && results.length === 0 ? (
              <View className="flex-row items-center gap-2 px-4 py-4">
                <ActivityIndicator size="small" color={NAVY} />
                <Text className="text-sm text-text-muted">Searching…</Text>
              </View>
            ) : search.isError ? (
              <Text accessibilityRole="alert" className="px-4 py-4 text-sm text-danger-text">
                {describeError(search.error, "read").message}
              </Text>
            ) : results.length === 0 ? (
              <Text className="px-4 py-4 text-sm text-text-muted">
                No matching place. Try a nearby landmark, or set it on the map.
              </Text>
            ) : (
              <View>
              <Text className="px-4 pb-1 pt-3 text-xs font-bold uppercase tracking-wide text-text-muted">Nearby matches</Text>
              {results.map((place) => (
                <Pressable
                  key={place.place_id}
                  accessibilityRole="button"
                  accessibilityLabel={`${place.main_text}, ${place.secondary_text}`}
                  disabled={details.isPending}
                  onPress={() => active && pickSuggestion(active, place)}
                  className="flex-row items-center gap-3 px-4 py-3 active:bg-surface-hover"
                >
                  <View className="h-10 w-10 items-center justify-center rounded-full bg-surface-sunken">
                    <MapPin size={20} color={NAVY} />
                  </View>
                  <View className="flex-1 flex-row items-center gap-2 border-b border-line pb-3">
                    <View className="flex-1">
                      <LineClamp className="text-base font-semibold text-text">{place.main_text}</LineClamp>
                      {place.secondary_text ? (
                        <LineClamp className="text-sm text-text-muted">{place.secondary_text}</LineClamp>
                      ) : null}
                    </View>
                    {place.distance_m !== null ? (
                      <Text className="text-sm text-text-muted">{distanceLabel(place.distance_m)}</Text>
                    ) : null}
                  </View>
                </Pressable>
              ))}
              </View>
            )
          ) : null}

          {/* With a place typed, the matches come first and these two follow them. */}
          {typed ? shortcuts : null}
        </View>
        </View>
      </ScrollView>

      {/* While the keyboard is open the matches take the room: Continue comes back with a place. */}
      {keyboardOpen ? null : (
        <View
          // The app's bottom bar sits under the home's tabs and takes the safe area there.
          style={{ paddingBottom: embedded ? 12 : insets.bottom + 12 }}
          className="gap-1 border-t border-line bg-surface px-4 pt-3"
        >
          <MainButton
            disabled={!ready && !needsPickup}
            onPress={needsPickup ? () => activate("pickup") : next}
            accessibilityLabel={needsPickup ? "Choose pickup" : "Continue"}
            icon={driverHire && !needsPickup ? <ArrowRight size={20} color={COLOR_TOKENS.actionText} /> : null}
          >
            {needsPickup ? "Choose pickup" : "Continue"}
          </MainButton>
          {embedded ? null : (
            <Pressable
              accessibilityRole="link"
              onPress={() => router.push("/rides/history" as never)}
              className="min-h-touch flex-row items-center justify-center gap-2 active:opacity-70"
            >
              <History size={16} color={COLOR_TOKENS.textLink} />
              <Text className="text-sm font-bold text-text-link">Your rides</Text>
            </Pressable>
          )}
        </View>
      )}

      {limits ? (
        <LaterSheet
          open={whenOpen}
          onOpenChange={setWhenOpen}
          limits={limits}
          value={pickupAt}
          onChange={setPickupAt}
          // C4: a hired cab is waited for, so the sheet talks about the car.
          title={rental ? "When do you need the car?" : undefined}
          nowLabel={rental ? "Pick me up now" : undefined}
        />
      ) : null}
      {limits && outstation ? (
        <LaterSheet
          open={returnOpen}
          onOpenChange={setReturnOpen}
          title="Return"
          // A return may be any step after leaving, up to the furthest day ahead.
          limits={{ ...limits, min_minutes: limits.step_minutes }}
          from={pickupAt ?? undefined}
          allowNow={false}
          value={returnTime}
          onChange={setReturnAt}
        />
      ) : null}
    </KeyboardAvoidingView>
  );
}
