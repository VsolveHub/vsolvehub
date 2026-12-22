// The Pick up & Drop home (docs/rides-v3/DECISIONS.md V1-V4, V9, V11): four top tabs, each only
// where the server says it runs. Rides and Parcel are the preview's screens; Rental and Outstation
// show today's booking screen until their own phase.
import { getCurrentPosition, useAuthStore, useReverseGeocode } from "@vsolve/mobile-core";
import { COLOR_TOKENS, Text, useKeyboardHeight } from "@vsolve/mobile-ui";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ArrowLeft, Bell, History, MapPin } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { requestOpenNotifications } from "@/features/notifications/alerts-bus";
import { unreadBadgeDisplay, unreadBadgeLabel } from "@/features/notifications/model/feed";
import { useUnreadNotificationCount } from "@/features/notifications/queries";

import { FitLabel } from "../fit-label";
import { titleSize } from "../fluid-type";
import { goBackOr } from "../go-back";
import type { ParcelMode } from "../parcel/model";
import { isOpenRide, useAvailability, useRideHistory } from "../queries";
import { WhereToScreen } from "../screens/WhereToScreen";
import { homeAvailability } from "../use-home-availability";
import { QuickBook, type HomePlace } from "./QuickBook";
import { ServiceTabBar } from "./ServiceTabBar";
import { serviceTabs, shownTab, tabFromParam, type ServiceTab } from "./service-tabs";

/**
 * Where the rider is, as the pickup: asked for once on open, as the Where-to screen does (it says
 * why there). No fallback city: unknown stays unknown, and every tab shows (V3).
 */
function usePickupHere() {
  const reverse = useReverseGeocode();
  const [pickup, setPickup] = useState<HomePlace | null>(null);
  const [locating, setLocating] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { coords } = await getCurrentPosition({ prompt: true, maxAgeMs: 60_000, timeoutMs: 15_000 });
        if (cancelled) return;
        const place = { latitude: coords.latitude, longitude: coords.longitude, label: "Your location" };
        setPickup(place);
        reverse.mutate(
          { latitude: coords.latitude.toFixed(6), longitude: coords.longitude.toFixed(6) },
          { onSuccess: (res) => !cancelled && setPickup((p) => (p ? { ...p, label: res.formatted_address || p.label } : p)) },
        );
      } catch {
        // Location off or not found: the pickup row asks the rider to choose one.
      } finally {
        if (!cancelled) setLocating(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // Runs once on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { pickup, locating };
}

export function PickupDropHome() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // The title follows the screen's width, as the preview's, so it fits one line on a small phone (V24).
  const titlePoints = titleSize(useWindowDimensions().width);
  const params = useLocalSearchParams<{ tab?: string }>();
  const signedIn = useAuthStore((state) => state.status) === "signedIn";
  const { pickup, locating } = usePickupHere();
  const availability = useAvailability(pickup);
  const tabs = serviceTabs(homeAvailability(availability.data));
  const [wanted, setWanted] = useState<ServiceTab>(() => tabFromParam(params.tab));
  // A screen that sends the rider back here with a tab (Rides history's Plan a ride) opens it,
  // even though this page is already open.
  const [tabParam, setTabParam] = useState(params.tab);
  if (params.tab !== tabParam) {
    setTabParam(params.tab);
    if (params.tab) setWanted(tabFromParam(params.tab));
  }
  const tab = shownTab(wanted, tabs);
  // Both kept while the rider moves between tabs (V6 and the parcel draft decision).
  const [pickupAt, setPickupAt] = useState<Date | null>(null);
  const [mode, setMode] = useState<ParcelMode>("SEND");

  const history = useRideHistory();
  const open = history.data?.results.find((ride) => isOpenRide(ride.state)) ?? null;
  const unread = useUnreadNotificationCount(signedIn);
  const badge = unreadBadgeDisplay(unread.data?.unread ?? null);
  // Typing a Rental or Outstation place, the search takes the whole screen, as its own page does:
  // the header and the tabs fold away until the keyboard closes, so the matches are not pushed off.
  const keyboardOpen = useKeyboardHeight() > 0;
  const searching = keyboardOpen && tab !== null && tab !== "RIDE" && tab !== "PARCEL";

  return (
    <View style={{ paddingTop: insets.top }} className="flex-1 bg-surface">
      <View style={searching ? { display: "none" } : undefined} className="flex-row items-center gap-1 px-4 py-2">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to home"
          hitSlop={6}
          onPress={() => goBackOr(router, "/" as never)}
          className="h-10 w-10 items-center justify-center rounded-full bg-surface-sunken active:opacity-80"
        >
          <ArrowLeft size={21} color={COLOR_TOKENS.text} />
        </Pressable>
        {/* One line on any phone: large text grows it only while it fits beside the buttons (V24). */}
        <FitLabel
          containerClassName="ml-1.5"
          style={{ fontSize: titlePoints, lineHeight: Math.round(titlePoints * 1.25), letterSpacing: -0.047 * titlePoints }}
          className="font-extrabold text-text"
        >
          Pick up &amp; Drop
        </FitLabel>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={unreadBadgeLabel(unread.data?.unread ?? null)}
          onPress={requestOpenNotifications}
          className="min-h-touch min-w-touch items-center justify-center active:opacity-80"
        >
          <Bell size={22} color={COLOR_TOKENS.text} />
          {badge ? (
            <View className="absolute right-1.5 top-1.5 min-w-4 items-center rounded-full bg-action px-1">
              <Text className="text-xs font-bold text-action-text">{badge}</Text>
            </View>
          ) : null}
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Your rides"
          onPress={() => router.push("/rides/history" as never)}
          className="min-h-touch min-w-touch items-center justify-center active:opacity-80"
        >
          <History size={22} color={COLOR_TOKENS.text} />
        </Pressable>
      </View>

      {!searching && tabs.length > 1 && tab ? <ServiceTabBar tabs={tabs} selected={tab} onSelect={setWanted} /> : null}

      {tab === null ? (
        <View className="flex-1 items-center justify-center gap-3 px-6">
          <View className="h-16 w-16 items-center justify-center rounded-full bg-info-surface">
            <MapPin size={28} color={COLOR_TOKENS.info} />
          </View>
          <Text className="text-center text-xl font-extrabold text-text">Pick up &amp; Drop isn&apos;t available here yet</Text>
          <Text className="text-center text-sm text-text-muted">Choose a different pickup to see available services.</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: "/rides", params: { focus: "pickup" } } as never)}
            className="mt-2 min-h-touch items-center justify-center self-stretch rounded-control bg-navy-900 px-4 active:opacity-90"
          >
            <Text className="text-base font-bold text-text-inverse">Change pickup</Text>
          </Pressable>
        </View>
      ) : tab === "RIDE" || tab === "PARCEL" ? (
        <ScrollView className="flex-1" contentContainerClassName="pt-2" keyboardShouldPersistTaps="handled">
          <QuickBook
            key={tab}
            kind={tab}
            pickup={pickup}
            locating={locating}
            availability={availability.data}
            pickupAt={pickupAt}
            onPickupAt={setPickupAt}
            mode={mode}
            onMode={setMode}
            openRideId={open?.id ?? null}
            openRideIsParcel={open?.kind === "PARCEL"}
          />
        </ScrollView>
      ) : (
        // Option A (V4): today's Rental and Outstation screen, under the new tabs.
        <WhereToScreen key={tab} embedded initialTab={tab} />
      )}
    </View>
  );
}
