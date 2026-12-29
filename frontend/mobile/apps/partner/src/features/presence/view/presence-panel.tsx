// Ported from frontend/apps/partner/features/presence/view/presence-panel.tsx
import { ApiRequestError } from "@vsolve/api-client";
import { describeError } from "@vsolve/query/native";
import { useAreaPins } from "@vsolve/query/partner-area-pins";
import { measuredAccuracy } from "@vsolve/query/partner-preferences";
import {
  getApiClient,
  getCurrentPosition,
  hasLocationPermission,
  PERMISSION_DENIED,
  SERVICES_DISABLED,
  TIMEOUT,
} from "@vsolve/mobile-core";
import { Button, COLOR_TOKENS, Card, Dialog, ErrorState, Text, useT } from "@vsolve/mobile-ui";
import { onlineManager } from "@tanstack/react-query";
import { ChevronRight, MapPin, Plus } from "lucide-react-native";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AppState, Linking, Platform, Pressable, View } from "react-native";

import { locationSwitchOn, turnOnLocation } from "@/features/location/device";
import { usePartnerProfile } from "@/features/profile/queries";
import { openSupportWhatsApp } from "@/features/support/contact";

import { availabilityCopyKeys, availabilityState } from "../model/availability";
import {
  backgroundPresenceSupported,
  endReasonOf,
  startBackgroundPresence,
  stopBackgroundPresence,
} from "../model/background-location";
import { announceHeartbeat, claimRecurringHeartbeat, onHeartbeat } from "../model/heartbeat-lease";
import { capturedAtOf, locationRefresh, rememberLocationConsent } from "../model/location-refresh";
import { HEARTBEAT_INTERVAL_MS, type PresenceStatus } from "../model/presence";
import {
  clearStoredSession,
  readEndReason,
  subscribeStoredSession,
  writeStoredSession,
} from "../model/stored-session";
import { sessionIsGone } from "../model/use-partner-receiving-offers";
import { useGoOffline, useGoOnline, useHeartbeat, usePresenceSnapshot } from "../queries";
import { AddPinSheet } from "./add-pin-sheet";
import { usePartnerPresence } from "./partner-presence-provider";

function GoOnlineFailure({ error }: { error: unknown }) {
  const failure = describeError(error, "mutation");
  return (
    <ErrorState inline title={failure.title} message={failure.message} severity={failure.severity} reference={failure.reference} />
  );
}

/** Sent to the support desk, which reads English, so it is not translated. */
const ADD_AREA_MESSAGE = "Hi VsolveHub Partner Support, I want to add a working area.";

/**
 * Where the Partner works, read-only.
 *
 * There used to be an area picker here. It listed every open area on the platform, not the
 * Partner's own, and pre-selected the first one, so Going online failed for anyone who did not
 * work there. Offers reach a Partner from every area they hold, and the server records the session
 * in one of them (`presence.go_online`), so there is nothing to choose: tapping lists the areas
 * and says how to ask for another.
 */
function WorkingIn({ areas, onPress }: { areas: readonly string[]; onPress: () => void }) {
  const t = useT();
  const summary =
    areas.length > 1 ? `${areas[0]} ${t("presence.areas.more", { count: areas.length - 1 })}` : areas[0];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${t("screens.workingIn")}: ${areas.join(", ")}`}
      onPress={onPress}
      className="w-full flex-row items-center justify-between gap-2 rounded-2xl border border-line bg-surface px-4 py-3 shadow-xs active:bg-surface-sunken"
    >
      <View className="min-w-0 flex-1 flex-row items-center gap-2.5">
        <MapPin size={18} color={COLOR_TOKENS.textMuted} className="shrink-0" />
        <View className="min-w-0 flex-1">
          <Text className="text-xs font-bold uppercase tracking-[0.06em] text-text-muted">
            {t("screens.workingIn")}
          </Text>
          <Text className="text-sm font-bold text-text">{summary}</Text>
        </View>
      </View>
      <ChevronRight size={18} color={COLOR_TOKENS.textMuted} className="shrink-0" />
    </Pressable>
  );
}

/**
 * A Partner with no area yet: said before the tap, not after it. A service Partner adds a PIN code
 * here (`onAddPin`), and a PIN already saved says so instead; anyone else asks on WhatsApp.
 */
function NoWorkingArea({ onAddPin }: { onAddPin?: () => void }) {
  const t = useT();
  if (onAddPin) return <AddPinNotice onAddPin={onAddPin} />;
  return (
    <ErrorState
      inline
      severity="warning"
      title={t("presence.areas.none.title")}
      message={t("presence.areas.none.message")}
      actionLabel={t("screens.chatOnWhatsapp")}
      onAction={() => openSupportWhatsApp(ADD_AREA_MESSAGE)}
    />
  );
}

/** The service Partner's notice: "Add PIN code", or the PIN codes already waiting on us. */
function AddPinNotice({ onAddPin }: { onAddPin: () => void }) {
  const t = useT();
  const pins = useAreaPins(getApiClient);
  // The server says this Partner may not add one (409): WhatsApp, never a dead button.
  if (pins.error instanceof ApiRequestError && pins.error.code === "partner_not_approved") return <NoWorkingArea />;
  const waiting = pins.data?.requests.map((row) => row.postal_code) ?? [];
  return (
    <ErrorState
      inline
      severity={waiting.length > 0 ? "info" : "warning"}
      title={t(waiting.length > 0 ? "presence.pins.waiting.title" : "presence.areas.none.title")}
      message={
        waiting.length > 0
          ? t("presence.pins.waiting.message", { pins: waiting.join(", ") })
          : t("presence.areas.none.message")
      }
      actionLabel={t("presence.pins.add")}
      onAction={onAddPin}
      secondaryLabel={t("screens.chatOnWhatsapp")}
      onSecondary={() => openSupportWhatsApp(ADD_AREA_MESSAGE)}
    />
  );
}

type LocationProblem = "denied" | "off" | "slow" | "unavailable";

const LOCATION_PROBLEM_KEYS: Record<LocationProblem, { title: string; message: string }> = {
  denied: { title: "presence.state.permissionMissing.title", message: "presence.problem.denied.message" },
  off: { title: "presence.problem.off.title", message: "presence.problem.off.message" },
  slow: { title: "presence.problem.notFound.title", message: "presence.problem.slow.message" },
  unavailable: { title: "presence.problem.notFound.title", message: "presence.problem.unavailable.message" },
};

function locationProblemOf(error: unknown): LocationProblem {
  const code = typeof error === "object" && error !== null && "code" in error ? error.code : null;
  if (code === PERMISSION_DENIED) return "denied";
  if (code === SERVICES_DISABLED) return "off";
  if (code === TIMEOUT) return "slow";
  return "unavailable";
}

/** Whether background presence could not start: still offline (undone), or online without it. */
type StartFailure = "offline" | "online";

/**
 * While online: may the app read the location, and is the phone's location switch on? Checked when
 * the panel shows, after each heartbeat the server acknowledged, and on every return to the app;
 * never on a timer of its own. Null until checked.
 */
function useDeviceLocation(active: boolean): {
  permission: boolean | null;
  switchOn: boolean | null;
  recheck: () => void;
} {
  const [state, setState] = useState<{ permission: boolean | null; switchOn: boolean | null }>({
    permission: null,
    switchOn: null,
  });
  const [checks, setChecks] = useState(0);
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const check = () => {
      void Promise.all([hasLocationPermission(), locationSwitchOn()]).then(([permission, switchOn]) => {
        if (!cancelled) setState({ permission, switchOn });
      });
    };
    check();
    const unsubscribe = onHeartbeat(check);
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") check();
    });
    return () => {
      cancelled = true;
      unsubscribe();
      subscription.remove();
    };
  }, [active, checks]);
  const recheck = () => setChecks((count) => count + 1);
  // Not online: nothing was checked for this session, so nothing is claimed.
  return active ? { ...state, recheck } : { permission: null, switchOn: null, recheck };
}

function useNetworkOnline(): boolean {
  return useSyncExternalStore(
    (onChange) => onlineManager.subscribe(onChange),
    () => onlineManager.isOnline(),
    () => true,
  );
}

export function PresencePanel({
  consentVersion,
  variant = "default",
  canAddPins = false,
}: {
  consentVersion: string | null;
  /** Layout only: Home's bottom-sheet look ("driver") or the plain card. Says nothing about the track. */
  variant?: "default" | "driver";
  /** An approved service Partner, who adds PIN codes themselves; anyone else asks on WhatsApp. */
  canAddPins?: boolean;
}) {
  const t = useT();
  const profile = usePartnerProfile();
  const presence = usePartnerPresence();
  const goOnline = useGoOnline();
  const goOffline = useGoOffline();
  const heartbeat = useHeartbeat();
  const [showAreas, setShowAreas] = useState(false);
  const [showAddPin, setShowAddPin] = useState(false);
  const [explainLocation, setExplainLocation] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationProblem, setLocationProblem] = useState<LocationProblem | null>(null);
  const [offlineFailed, setOfflineFailed] = useState<unknown>(null);
  const [startFailed, setStartFailed] = useState<StartFailure | null>(null);
  const endReason = useSyncExternalStore(subscribeStoredSession, readEndReason, () => null);
  const networkOnline = useNetworkOnline();

  // The provider owns the session: the same answer on Home, on Me, and after a remount.
  const sessionId = presence.sessionId;
  const isRestoring = presence.status === "checking";
  const presenceStatus: PresenceStatus =
    locationProblem === "denied"
      ? "location_denied"
      : locating || goOnline.isPending
        ? "connecting"
        : presence.status;
  const snapshot = usePresenceSnapshot(sessionId);
  const device = useDeviceLocation(sessionId !== null);
  const state = availabilityState({
    presence: presenceStatus,
    hasSession: sessionId !== null,
    endReason,
    blockReason: snapshot?.instant_block_reason,
    networkOnline,
    locationPermission: device.permission,
    locationSwitchOn: device.switchOn,
  });
  const copy = availabilityCopyKeys(state);

  const heartbeatRef = useRef(heartbeat);
  useEffect(() => {
    heartbeatRef.current = heartbeat;
  }, [heartbeat]);

  // The app-wide keep-alive sends the same location consent when this panel is off screen.
  useEffect(() => {
    rememberLocationConsent(consentVersion);
  }, [consentVersion]);

  // While this panel is on screen it refreshes the Partner's position with each heartbeat; the
  // provider's keep-alive stands down for as long as the lease is held.
  useEffect(() => {
    if (sessionId === null) return;
    const releaseLease = claimRecurringHeartbeat();
    let beat: ReturnType<typeof setInterval> | null = null;
    const send = async () => {
      if (AppState.currentState !== "active") return;
      // Never a prompt here: this runs on a timer, not on a tap. Django takes a location refresh
      // only whole — all four fields, consent included — and only inside its accuracy limit; a
      // fix that cannot be sent whole is left out and the beat still keeps the session alive.
      const refresh = await locationRefresh(consentVersion);
      try {
        await heartbeatRef.current.mutateAsync({ session_id: sessionId, ...refresh });
        announceHeartbeat();
      } catch (error) {
        if (sessionIsGone(error)) clearStoredSession({ endReason: endReasonOf(error) ?? "ENDED" });
      }
    };
    const start = () => {
      if (beat !== null) return;
      void send();
      beat = setInterval(() => void send(), HEARTBEAT_INTERVAL_MS);
    };
    const stop = () => {
      if (beat !== null) clearInterval(beat);
      beat = null;
    };
    if (AppState.currentState === "active") start();
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") start();
      else stop();
    });
    return () => {
      releaseLease();
      stop();
      subscription.remove();
    };
  }, [sessionId, consentVersion]);

  /**
   * Go Online, in order: the phone's location switch, a current location (permission was settled
   * before this runs), the server's session, then the background location service. If Android will
   * not start the service, the session is undone, so the server never offers work to a phone that
   * stops reporting the moment its screen goes off.
   */
  async function placeOnline() {
    setLocationProblem(null);
    setStartFailed(null);
    if (!consentVersion) return;
    setLocating(true);
    let position;
    try {
      if (!(await locationSwitchOn())) {
        // Android's own one-tap "Turn on device location?" pop-up, as Rides uses.
        await turnOnLocation();
        if (!(await locationSwitchOn())) {
          setLocationProblem("off");
          return;
        }
      }
      position = await getCurrentPosition();
    } catch (error) {
      setLocationProblem(locationProblemOf(error));
      return;
    } finally {
      setLocating(false);
    }
    const accuracy = position.coords.accuracy;
    if (!measuredAccuracy(accuracy)) {
      setLocationProblem("unavailable");
      return;
    }
    const capturedAt = await capturedAtOf(position.timestamp);
    // No area: the server records the session in one of the Partner's own (`presence.go_online`).
    const session = await goOnline
      .mutateAsync({
        latitude: position.coords.latitude.toFixed(6),
        longitude: position.coords.longitude.toFixed(6),
        accuracy_m: Math.ceil(accuracy),
        consent_version: consentVersion,
        ...(capturedAt === null ? {} : { captured_at: capturedAt }),
      })
      .catch((err) => {
        console.warn("[presence] goOnline mutation failed:", err);
        return null;
      });
    if (!session) return;
    if (session.background_reachable && backgroundPresenceSupported()) {
      try {
        await startBackgroundPresence({
          consentVersion,
          sent: { latitude: position.coords.latitude, longitude: position.coords.longitude },
        });
      } catch {
        const undone = await goOffline.mutateAsync({ session_id: session.id }).then(
          () => true,
          (error: unknown) => sessionIsGone(error),
        );
        if (undone) {
          setStartFailed("offline");
          return;
        }
        // Still online on the server: say so, rather than show an offline that is not true.
        setStartFailed("online");
      }
    }
    // Written to the shared store, already confirmed: every screen shows Online at once.
    writeStoredSession(session.id, { confirmed: true });
    announceHeartbeat();
  }

  async function handleGoOnline() {
    setLocationProblem(null);
    // Explain before the system prompt only the first time; after that one tap goes online.
    if (await hasLocationPermission()) {
      void placeOnline();
      return;
    }
    setExplainLocation(true);
  }

  async function handleGoOffline() {
    if (sessionId === null) return;
    setOfflineFailed(null);
    setStartFailed(null);
    // The phone stops reporting first, so no report still on its way can outlive Go Offline.
    await stopBackgroundPresence();
    try {
      await goOffline.mutateAsync({ session_id: sessionId });
    } catch (error) {
      // With background presence the server would keep offering work for hours, so a failed
      // "Go offline" must not look like a successful one. A session the server already ended
      // is offline either way.
      if (!sessionIsGone(error)) {
        setOfflineFailed(error);
        return;
      }
    }
    clearStoredSession();
  }

  // `service_areas` is the Partner's own active areas, exactly the ones going online counts.
  const areas = profile.data?.service_areas ?? [];
  const noWorkingArea = profile.data !== undefined && areas.length === 0;
  // A service Partner adds a PIN code themselves (contract 1.162.0); captains ask on WhatsApp.
  const addsPins = canAddPins;
  const canGoOnline = areas.length > 0 && consentVersion !== null && !goOnline.isPending && !locating;
  const goingOnline = locating || goOnline.isPending;
  // Online, but no push reaches this phone: the session lasts only while the app is open.
  const foregroundOnly = state === "online" && snapshot?.background_reachable === false;
  // An iPhone cannot send its location with the app closed, and the server stops offering instant
  // jobs once the last one is 30 minutes old (`PARTNER_LOCATION_STALE_SECONDS`).
  const pausesWhenClosed = state === "online" && !foregroundOnly && Platform.OS === "ios";

  const areasBlock = profile.isError ? (
    <ErrorState
      inline
      title={t("presence.panel.areasError.title")}
      message={t("presence.panel.areasError.message")}
      actionLabel={t("common.tryAgain")}
      onAction={() => void profile.refetch()}
    />
  ) : noWorkingArea ? (
    <NoWorkingArea onAddPin={addsPins ? () => setShowAddPin(true) : undefined} />
  ) : null;
  const workingIn = areas.length > 0 ? <WorkingIn areas={areas} onPress={() => setShowAreas(true)} /> : null;

  const locationBlock =
    locationProblem !== null ? (
      <ErrorState
        inline
        title={t(LOCATION_PROBLEM_KEYS[locationProblem].title)}
        message={t(LOCATION_PROBLEM_KEYS[locationProblem].message)}
        actionLabel={locationProblem === "denied" ? t("screens.openSettings") : t("common.tryAgain")}
        onAction={() => void (locationProblem === "denied" ? Linking.openSettings() : placeOnline())}
      />
    ) : startFailed !== null ? (
      <ErrorState
        inline
        severity="warning"
        title={t("presence.panel.startFailed.title")}
        message={t(startFailed === "offline" ? "presence.panel.startFailed.message" : "presence.panel.startFailedOnline.message")}
      />
    ) : offlineFailed !== null ? (
      <GoOnlineFailure error={offlineFailed} />
    ) : null;

  // While online, the one thing the Partner can do about what is in the way.
  const fixAction =
    sessionId === null ? null : state === "permission_missing" ? (
      <Button variant="outline" block onPress={() => void Linking.openSettings()}>
        {t("screens.openSettings")}
      </Button>
    ) : state === "gps_disabled" ? (
      <Button variant="outline" block onPress={() => void turnOnLocation().then(device.recheck)}>
        {t("presence.action.turnOnLocation")}
      </Button>
    ) : null;

  const action =
    sessionId === null ? (
      <Button
        size="xl"
        block
        {...(goingOnline ? {} : { accessibilityLabel: t("presence.panel.goOnline") })}
        disabled={!canGoOnline}
        loading={goingOnline}
        loadingLabel={locating ? t("presence.panel.locating") : t("presence.panel.goingOnline")}
        onPress={() => void handleGoOnline()}
      >
        {t("presence.panel.goOnline")}
      </Button>
    ) : (
      <Button
        variant="outline"
        size="lg"
        block
        {...(goOffline.isPending ? {} : { accessibilityLabel: t("presence.panel.goOffline") })}
        loading={goOffline.isPending}
        loadingLabel={t("presence.panel.goingOffline")}
        onPress={() => void handleGoOffline()}
      >
        {t("presence.panel.goOffline")}
      </Button>
    );

  const body = (
    <View className="gap-3">
      <View className="gap-1">
        <Text className="text-xs font-bold uppercase tracking-wider text-text-muted">
          {t("presence.driver.availabilityLabel")}
        </Text>
        <Text accessibilityRole="header" className="text-lg font-bold text-text">
          {t(copy.title)}
        </Text>
        <Text className="text-sm leading-6 text-text-secondary">{t(copy.detail)}</Text>
        {foregroundOnly ? <Text className="text-sm leading-6 text-text-secondary">{t("prefs.foreground")}</Text> : null}
        {pausesWhenClosed ? (
          <Text className="text-sm leading-6 text-text-secondary">{t("presence.state.online.iphone")}</Text>
        ) : null}
      </View>
      {consentVersion === null ? (
        <Text className="rounded-card border border-line bg-surface-sunken p-3 text-sm text-text-secondary">
          {t(variant === "driver" ? "presence.driver.consentNotice" : "presence.panel.consentNotice")}
        </Text>
      ) : null}
      {areasBlock}
      {goOnline.isError ? <GoOnlineFailure error={goOnline.error} /> : null}
      {locationBlock}
      {isRestoring ? (
        <Text className="py-4 text-center text-sm text-text-secondary">{t("presence.panel.restoring")}</Text>
      ) : (
        <View className="gap-3">
          {sessionId === null ? workingIn : null}
          {fixAction}
          {action}
        </View>
      )}
    </View>
  );

  return (
    <View>
      {variant === "driver" ? (
        body
      ) : (
        <Card className="p-5">
          {body}
          <Text className="mt-3 text-xs leading-5 text-text-muted">{t("presence.panel.locationNote")}</Text>
        </Card>
      )}

      <Dialog
        open={explainLocation}
        onOpenChange={setExplainLocation}
        title={t("screens.allowLocation")}
        description={t("screens.weUseYourLocationToOffer")}
        footer={
          <>
            <Button variant="outline" onPress={() => setExplainLocation(false)}>
              {t("work.jobAlerts.notNow")}
            </Button>
            <Button
              onPress={() => {
                setExplainLocation(false);
                // Android drops a permission prompt raised while a dialog is still closing.
                setTimeout(() => void placeOnline(), 350);
              }}
            >
              {t("screens.allowLocation")}
            </Button>
          </>
        }
      >
        <Text className="text-sm text-text-secondary">{t("screens.yourLocationIsUsedOnlyWhile")}</Text>
      </Dialog>

      <Dialog
        open={showAreas}
        onOpenChange={setShowAreas}
        title={t("presence.areas.dialogTitle")}
        description={t("presence.areas.dialogDescription")}
        footer={
          <>
            <Button variant="outline" className="max-w-full grow" onPress={() => openSupportWhatsApp(ADD_AREA_MESSAGE)}>
              {t("screens.chatOnWhatsapp")}
            </Button>
            {addsPins ? (
              <Button
                className="max-w-full grow"
                icon={<Plus size={18} color={COLOR_TOKENS.actionText} />}
                onPress={() => {
                  setShowAreas(false);
                  // Android drops a modal raised while another one is still closing.
                  setTimeout(() => setShowAddPin(true), 350);
                }}
              >
                {t("presence.pins.add")}
              </Button>
            ) : null}
          </>
        }
      >
        <View className="gap-2">
          {areas.map((name) => (
            <View key={name} className="flex-row items-start gap-2.5 rounded-card border border-line p-3">
              <MapPin size={18} color={COLOR_TOKENS.textMuted} className="mt-0.5 shrink-0" />
              <Text className="min-w-0 flex-1 text-sm font-bold text-text">{name}</Text>
            </View>
          ))}
          {addsPins ? null : <Text className="pt-1 text-sm text-text-secondary">{t("presence.areas.needAnother")}</Text>}
        </View>
      </Dialog>

      {addsPins ? (
        <AddPinSheet
          open={showAddPin}
          onOpenChange={setShowAddPin}
          onChat={() => openSupportWhatsApp(ADD_AREA_MESSAGE)}
        />
      ) : null}
    </View>
  );
}
