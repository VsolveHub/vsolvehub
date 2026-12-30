// The Pick up & Drop home (docs/rides-v3/DECISIONS.md V1-V4, V9, V11): four top tabs, each only
// where the server says it runs. Rides and Parcel are the preview's screens, Outstation is its own
// home (shared and private trips); Rental shows today's booking screen until its own phase.
import { getCurrentPosition, useAuthStore, useReverseGeocode } from "@vsolve/mobile-core";
import { COLOR_TOKENS, Text, useKeyboardHeight } from "@vsolve/mobile-ui";
import { SELF_DRIVE_PATH, shortPlace } from "@vsolve/query/self-drive";
import { BOOKINGS_PATH } from "@vsolve/query/vehicle-booking";
import { updateSearch } from "@vsolve/query/self-drive-api";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ArrowLeft, Bell, Headset, History, MapPin } from "lucide-react-native";
import { useEffect, useState } from "react";
import { BackHandler, Linking, Platform, Pressable, ScrollView, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Banner, MainButton } from "@/features/pickup-drop";
import { requestOpenNotifications } from "@/features/notifications/alerts-bus";
import { unreadBadgeDisplay, unreadBadgeLabel } from "@/features/notifications/model/feed";
import { useUnreadNotificationCount } from "@/features/notifications/queries";
import { useSharedHome } from "@/features/outstation/api";
import { OutstationHome } from "@/features/outstation/home";
import { BOOKINGS_PATH as OUTSTATION_BOOKINGS_PATH } from "@/features/outstation/routes";
import { CurrentRental } from "@/features/self-drive/current-rental";
import { cameIntoSelfDriveFrom } from "@/features/self-drive/navigation";
import { RentalChooser } from "@/features/self-drive/rental-chooser";
import { useCustomerSelfDrive } from "@/features/self-drive/self-drive-gate";
import { talkToUsUrl } from "@/lib/support";

import { FitLabel } from "../fit-label";
import { titleSize } from "../fluid-type";
import { goBackOr } from "../go-back";
import type { ParcelMode } from "../parcel/model";
import { isOpenRide, useAvailability, useRideHistory } from "../queries";
import { WhereToScreen } from "../screens/WhereToScreen";
import { homeAvailability } from "../use-home-availability";
import { QuickBook, type HomePlace } from "./QuickBook";
import { RateReminder } from "./RateReminder";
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
  const here = homeAvailability(availability.data);
  // Self-drive does not depend on captains, so with it the Rental tab shows wherever the rider is.
  const selfDrive = useCustomerSelfDrive() === "open";
  // Seats in other people's cars don't depend on captains either.
  const sharedTrips = useSharedHome().data?.open === true;
  const tabs = serviceTabs({ ...here, rental: here.rental || selfDrive, outstation: here.outstation || sharedTrips });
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

  // The Rental tab opens with a choice of rental (C1) once there are two kinds of it.
  const [withDriver, setWithDriver] = useState(false);
  const choosing = tab === "RENTAL" && selfDrive && !withDriver;
  // On Rental the header leads to self-drive's own rentals and help, not to rides (C1, C2).
  const renting = tab === "RENTAL" && selfDrive;
  const canReturnToChoice = tab === "RENTAL" && selfDrive && withDriver;
  useEffect(() => {
    if (!canReturnToChoice || Platform.OS === "web") return;
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      setWithDriver(false);
      return true;
    });
    return () => back.remove();
  }, [canReturnToChoice]);
  const openSelfDrive = () => {
    if (pickup) updateSearch({ place: { ...pickup, name: shortPlace(pickup.label) }, sort: "recommended" });
    cameIntoSelfDriveFrom("rides");
    router.push(SELF_DRIVE_PATH as never);
  };

  const history = useRideHistory();
  const open = history.data?.results.find((ride) => isOpenRide(ride.state)) ?? null;
  const unread = useUnreadNotificationCount(signedIn);
  const badge = unreadBadgeDisplay(unread.data?.unread ?? null);
  // Typing a Rental place, the search takes the whole screen, as its own page does:
  // the header and the tabs fold away until the keyboard closes, so the matches are not pushed off.
  const keyboardOpen = useKeyboardHeight() > 0;
  const searching = keyboardOpen && !choosing && tab === "RENTAL";

  return (
    <View style={{ paddingTop: insets.top }} className="flex-1 bg-surface">
      <View style={searching ? { display: "none" } : undefined} className="flex-row items-center gap-1 px-4 py-2">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={canReturnToChoice ? "Back to rental types" : "Back to home"}
          hitSlop={6}
          onPress={() => (canReturnToChoice ? setWithDriver(false) : goBackOr(router, "/" as never))}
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
        {renting ? (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="My rentals"
              onPress={() => router.push(BOOKINGS_PATH as never)}
              className="min-h-touch min-w-touch items-center justify-center active:opacity-80"
            >
              <History size={22} color={COLOR_TOKENS.text} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Help and support"
              onPress={() => void Linking.openURL(talkToUsUrl("Hi, I need help with a rental."))}
              className="min-h-touch min-w-touch items-center justify-center active:opacity-80"
            >
              <Headset size={22} color={COLOR_TOKENS.text} />
            </Pressable>
          </>
        ) : (
          <>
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
            onPress={() => router.push((tab === "OUTSTATION" ? OUTSTATION_BOOKINGS_PATH : "/rides/history") as never)}
            className="min-h-touch min-w-touch items-center justify-center active:opacity-80"
          >
            <History size={22} color={COLOR_TOKENS.text} />
          </Pressable>
          </>
        )}
      </View>

      {!searching && tabs.length > 1 && tab ? (
        <ServiceTabBar
          tabs={tabs}
          selected={tab}
          onSelect={(next) => {
            setWanted(next);
            setWithDriver(false);
            // The page's address follows the tab, so a later "open on Rides" is seen as a change.
            router.setParams({ tab: next });
          }}
        />
      ) : null}

      {tab === null ? (
        <View className="flex-1 items-center justify-center gap-3 px-6">
          <View className="h-16 w-16 items-center justify-center rounded-full bg-info-surface">
            <MapPin size={28} color={COLOR_TOKENS.info} />
          </View>
          <Text className="text-center text-xl font-extrabold text-text">Pick up &amp; Drop isn&apos;t available here yet</Text>
          <Text className="text-center text-sm text-text-muted">Choose a different pickup to see available services.</Text>
          <MainButton
            onPress={() => router.push({ pathname: "/rides", params: { focus: "pickup" } } as never)}
            className="mt-2"
          >
            Change pickup
          </MainButton>
        </View>
      ) : tab === "RIDE" || tab === "PARCEL" ? (
        <ScrollView className="flex-1" keyboardShouldPersistTaps="handled">
          <Banner kind={tab === "PARCEL" ? "parcel" : "rides"} />
          <View className="-mt-8">
          {/* A trip the rider skipped rating, for 3 days after it (V28). */}
          {signedIn && history.data ? <RateReminder rows={history.data.results} /> : null}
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
          </View>
        </ScrollView>
      ) : choosing ? (
        <ScrollView className="flex-1 bg-canvas">
          <RentalChooser
            withDriver={here.rental}
            selfDrive
            onWithDriver={() => setWithDriver(true)}
            onSelfDrive={openSelfDrive}
          />
          <CurrentRental />
        </ScrollView>
      ) : tab === "OUTSTATION" ? (
        <ScrollView className="flex-1 bg-canvas" keyboardShouldPersistTaps="handled">
          <OutstationHome pickup={pickup} />
        </ScrollView>
      ) : (
        // Option A (V4): today's Rental screen, under the new tabs.
        <WhereToScreen key={tab} embedded initialTab={tab} />
      )}
    </View>
  );
}
