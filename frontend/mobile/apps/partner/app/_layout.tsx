import "@vsolve/mobile-core/polyfills";
import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
  useFonts,
} from "@expo-google-fonts/plus-jakarta-sans";
import {
  Mukta_400Regular,
  Mukta_500Medium,
  Mukta_600SemiBold,
  Mukta_700Bold,
  Mukta_800ExtraBold,
} from "@expo-google-fonts/mukta";
import {
  HindGuntur_400Regular,
  HindGuntur_500Medium,
  HindGuntur_600SemiBold,
  HindGuntur_700Bold,
} from "@expo-google-fonts/hind-guntur";

import {
  configureCore,
  linkPushUser,
  MobileQueryProvider,
  onPushReceived,
  onPushTap,
  ProviderCheckoutHost,
  reportError,
  startCrashReporting,
  startPush,
  useAuthStore,
  VersionGate,
} from "@vsolve/mobile-core";
import { ConfirmProvider, ErrorState, I18nProvider, ScreenType, ToastProvider, useT } from "@vsolve/mobile-ui";
import { queryKeys } from "@vsolve/query/native";
import { useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter, type ErrorBoundaryProps } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";

import { catalogs } from "@/i18n/catalogs";
import { useLocaleStore } from "@/i18n/locale-store";
import { announceTestAlertArrived } from "@/features/job-alerts/model/test-alert-bus";
import { PartnerUpdateRequired } from "@/features/app-update/update-required";
import { isJobAlertTestPush, isOfferPush, resolvePartnerPushData } from "@/features/notifications/push-routing";
import { requestOpenAlerts } from "@/features/notifications/alerts-bus";
// The shared location service (Rides duty, shared trips and Services presence): its task and every
// consumer are registered at start-up, so they exist when Android wakes the app without a screen (Rides brief
// §5.13). Each consumer registers itself on import; the lifecycle is installed below.
import { installLocationLifecycle } from "@/features/location/tracking";
import "@/features/rides/location-task";
import "@/features/presence/model/background-location";
import "@/features/shared-rides/trip-location";

import { LogBox, Platform, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { configureReanimatedLogger, ReanimatedLogLevel } from "react-native-reanimated";

import "../global.css";

configureReanimatedLogger({
  level: ReanimatedLogLevel.warn,
  strict: false,
});

LogBox.ignoreAllLogs();
configureCore({ appKind: "partner" });
startCrashReporting();
startPush();
installLocationLifecycle();
SplashScreen.preventAutoHideAsync();

/**
 * Shown in place of a screen that crashed while rendering, word for word the web's error page,
 * so a crash is a recoverable screen instead of a closed app. The error goes to Crashlytics.
 * It renders outside the app's providers, so it uses nothing that needs one.
 */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const t = useT();
  useEffect(() => {
    reportError(error, "root error boundary");
  }, [error]);
  return (
    <View style={{ flex: 1, justifyContent: "center", padding: 24, backgroundColor: "#FAF9F7" }}>
      <ErrorState
        title={t("common.somethingWentWrong")}
        message={t("screens.thePageRanIntoAnUnexpected")}
        actionLabel={t("common.tryAgain")}
        onAction={() => void retry()}
      />
    </View>
  );
}

export default function RootLayout() {
  const status = useAuthStore((state) => state.status);
  const hydrate = useAuthStore((state) => state.hydrate);
  const locale = useLocaleStore((state) => state.locale);
  const isLocaleHydrated = useLocaleStore((state) => state.isHydrated);
  const hydrateLocale = useLocaleStore((state) => state.hydrate);

  const [loaded, error] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
    Mukta_400Regular,
    Mukta_500Medium,
    Mukta_600SemiBold,
    Mukta_700Bold,
    Mukta_800ExtraBold,
    HindGuntur_400Regular,
    HindGuntur_500Medium,
    HindGuntur_600SemiBold,
    HindGuntur_700Bold,
  });

  useEffect(() => {
    void hydrate();
    void hydrateLocale();
  }, [hydrate, hydrateLocale]);

  useEffect(() => {
    if ((loaded || error) && status !== "loading" && isLocaleHydrated) {
      void SplashScreen.hideAsync();
    }
  }, [loaded, error, status, isLocaleHydrated]);

  if ((!loaded && !error) || status === "loading" || !isLocaleHydrated) {
    return null;
  }

  return (
    <SafeAreaProvider>
      {/* Every kit Text and field follows the screen's width, 88% to 115% on phones and tablets,
          the sizes the screens set in their styles too; the desktop layout keeps its own. */}
      <ScreenType ownSizes>
      <MobileQueryProvider>
        <I18nProvider locale={locale} catalog={catalogs[locale] ?? catalogs["en-IN"]} source={catalogs["en-IN"]}>
          <ToastProvider>
            <ConfirmProvider>
              {/* Dark status-bar icons (time, network, battery) on our light screens, whatever the
                  phone's theme: left to Android, dark mode drew white icons on our white header.
                  Screens with a dark top set light icons while they are open. Outside the gate, so
                  the update screen gets them too. */}
              <StatusBar style="dark" />
              <VersionGate renderUpdate={(update) => <PartnerUpdateRequired update={update} />}>
                <PushRouting />
                <ProviderCheckoutHost>
                  <Stack screenOptions={{ headerShown: false }} />
                </ProviderCheckoutHost>
              </VersionGate>
            </ConfirmProvider>
          </ToastProvider>
        </I18nProvider>
      </MobileQueryProvider>
      </ScreenType>
    </SafeAreaProvider>
  );
}

/** Push taps and arrivals only exist on a phone; the web preview renders nothing here. */
function PushRouting() {
  if (Platform.OS === "web") return null;
  return <NativePushRouting />;
}

function NativePushRouting() {
  const status = useAuthStore((state) => state.status);
  const router = useRouter();
  const queryClient = useQueryClient();

  // Link this phone to the signed-in partner in OneSignal (the web does the same), ask for
  // permission once, and report the subscription so dispatch counts this phone as reachable.
  useEffect(() => {
    if (status !== "signedIn") return;
    void linkPushUser({ appKind: "partner" });
  }, [status]);

  useEffect(() => {
    // No-ops in Expo Go and the browser, where OneSignal cannot run. A tap that launched the app
    // is delivered here too, once this listener is attached.
    const offTap = onPushTap((data, actionId) => {
      const destination = resolvePartnerPushData(data, actionId);
      if (destination.type !== "route") requestOpenAlerts();
      // `navigate` reuses a ride request that is already on screen instead of stacking a copy.
      else if (destination.href.startsWith("/rides/")) router.navigate(destination.href as never);
      else router.push(destination.href as never);
    });
    const offReceived = onPushReceived((data) => {
      if (isOfferPush(data)) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.partner.offers() });
        void queryClient.invalidateQueries({ queryKey: ["partner", "dispatch-offers"] });
      }
      // The test alert arrived while the setup screen is open: it can ask "Did it ring?" at once.
      if (isJobAlertTestPush(data)) announceTestAlertArrived();
    });
    return () => {
      offTap();
      offReceived();
    };
  }, [queryClient, router]);

  return null;
}
