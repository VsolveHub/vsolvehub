"use client";

import { describeError } from "@vsolve/query";
import { Badge, Button, Card, Dialog, ErrorState, Spinner, buttonStyles, cn, useT } from "@vsolve/ui";
import { ChevronRight, MapPin, MessageCircle, Plus, Power } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import { usePartnerProfile } from "@/features/profile/queries";
import { ApiRequestError } from "@vsolve/api-client";
import { useAreaPins } from "@vsolve/query/partner-area-pins";
import { getApiClient } from "@/lib/api/browser";
import { AddPinDialog } from "./add-pin-dialog";
import { PARTNER_SUPPORT_PHONE } from "@/features/support/contact";

import {
  HEARTBEAT_INTERVAL_MS,
  presenceCopy,
  presenceStatus,
  type PresenceCopy,
  type PresenceStatus,
} from "../model/presence";
import { announceHeartbeat, claimRecurringHeartbeat } from "../model/heartbeat-lease";
import { clearStoredSession, readStoredSession, writeStoredSession } from "../model/stored-session";
import { prepareBookingAlertsFromGesture } from "@/features/notifications/view/booking-alert-audio";
import { measuredAccuracy, presenceMessage } from "@vsolve/query/partner-preferences";
import { useGoOffline, useGoOnline, useHeartbeat, usePresenceSnapshot } from "../queries";
import { rememberLocationConsent } from "../model/location-refresh";

/**
 * Going online, and staying honest about whether it worked.
 *
 * ## The rule this screen exists to keep
 *
 * It never says "online" on its own authority. The badge reflects a session
 * Django created and a heartbeat Django acknowledged; anything else is
 * `connecting`, `stale` or `unknown`. A Partner who believes they are receiving
 * offers while the dispatcher has passed them over is the failure mode, and it
 * is invisible unless the UI is built to admit doubt.
 *
 * ## Location
 *
 * Coarse location is required by Django to place the Partner in an area, so the
 * browser prompt is triggered by an explicit "Go online" press rather than on
 * mount — a permission dialog nobody asked for is usually denied, and a denial
 * is sticky.
 *
 * ## Background tabs
 *
 * The heartbeat keeps running when the tab is hidden, because a Partner driving
 * with their phone locked is still working. It stops on unmount and when the
 * session ends. Browsers throttle background timers, which is exactly why the
 * status is derived from the last acknowledged beat rather than from whether
 * the interval is scheduled.
 */

/** Asks the support desk, which reads English, for another working area. */
const ADD_AREA_WHATSAPP = `https://wa.me/${PARTNER_SUPPORT_PHONE.slice(1)}?text=${encodeURIComponent(
  "Hi VsolveHub Partner Support, I want to add a working area.",
)}`;

const LOCATION_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  maximumAge: 30_000,
  timeout: 15_000,
};

/**
 * Storage is only read at mount, so there is nothing to subscribe to.
 *
 * Module scope, not inline: `useSyncExternalStore` resubscribes whenever this
 * identity changes, and a new closure each render would resubscribe forever.
 */
function subscribeToNothing(): () => void {
  return () => {};
}

function currentPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject(new Error("unsupported"));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, reject, LOCATION_OPTIONS);
  });
}

const TONE: Record<PresenceStatus, "neutral" | "success" | "warning" | "danger"> = {
  checking: "neutral",
  offline: "neutral",
  connecting: "neutral",
  online: "success",
  stale: "warning",
  location_denied: "danger",
  unknown: "warning",
};

/**
 * The server's own words about why going online was refused.
 *
 * `describeError` is used rather than hand-written copy because the interesting
 * refusals here are eligibility decisions Django alone knows about — an
 * unapproved document, a suspended account, an area that stopped accepting
 * Partners. Any message written on this side would be a guess at which one.
 *
 * No retry button: every refusal this endpoint returns is `retryable: false`,
 * and offering to resend a request the server has already decided against just
 * repeats the refusal.
 */
function GoOnlineFailure({ error }: { error: unknown }) {
  // A non-financial write: going online changes availability, never money, so
  // the reassurance copy must not talk about charges.
  const failure = describeError(error, "mutation");

  return (
    <ErrorState
      inline
      className="mt-4"
      title={failure.title}
      message={failure.message}
      severity={failure.severity}
      reference={failure.reference}
    />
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
  const goOnline = useGoOnline();
  const goOffline = useGoOffline();
  const heartbeat = useHeartbeat();

  /**
   * Where the Partner works, read-only: `service_areas` is their own active areas, exactly the
   * ones going online counts. There used to be an area picker here, listing every open area on the
   * platform rather than the Partner's own. Offers reach a Partner from every area they hold and
   * the server records the session in one of them (`presence.go_online`), so nothing is chosen.
   */
  const areas = profile.data?.service_areas ?? [];
  const noWorkingArea = profile.data !== undefined && areas.length === 0;
  const [showAreas, setShowAreas] = useState(false);
  const [showAddPin, setShowAddPin] = useState(false);
  /**
   * A service Partner adds a PIN code themselves (contract 1.162.0). Captains still ask on
   * WhatsApp, and so does anyone the server says may not (409), never a dead button.
   */
  const waitingPins = useAreaPins(getApiClient, { enabled: canAddPins && noWorkingArea });
  const addsPins =
    canAddPins &&
    !(waitingPins.error instanceof ApiRequestError && waitingPins.error.code === "partner_not_approved");
  const waiting = waitingPins.data?.requests.map((row) => row.postal_code) ?? [];
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [lastBeatAt, setLastBeatAt] = useState<number | null>(null);
  const [locationDenied, setLocationDenied] = useState(false);
  /**
   * The clock, held in state rather than read during render.
   *
   * Freshness has to be recomputed as time passes even when nothing else
   * changes, but reading `Date.now()` in the render body makes the component
   * non-idempotent — the same props would produce a different tree on a re-render
   * React did for its own reasons. The interval below advances this instead.
   */
  const [now, setNow] = useState(() => Date.now());
  /**
   * Whether a previous load left a session behind, read hydration-safely.
   *
   * `useSyncExternalStore` because browser storage is exactly the external store
   * it exists for: the server snapshot is `null` — it has no storage to read —
   * and React reconciles the client's real value after hydration without a
   * mismatch. Reading storage in a `useState` initialiser instead made the two
   * sides disagree, so the first paint asserted "Offline" and corrected itself a
   * moment later. That is the flicker a reloading Partner saw as their
   * availability dropping and coming back.
   */
  const storedSession = useSyncExternalStore(subscribeToNothing, readStoredSession, () => null);
  /**
   * Starts true when nothing is stored, because then there is nothing to probe.
   *
   * Not `useState(false)` corrected by the effect below: `storedSession`
   * re-reads storage on every render, so the id written by a successful "Go
   * online" turns it non-null mid-session — and with this still false the
   * panel froze on "Checking" until a reload. Reading storage in the
   * initialiser is hydration-safe here because `isRestoring` also needs
   * `storedSession`, which is `null` on the server pass either way.
   */
  const [hasProbedStoredSession, setHasProbedStoredSession] = useState(
    () => readStoredSession() === null,
  );
  /** True only while a stored session exists and Django has not answered about it. */
  const isRestoring = storedSession !== null && !hasProbedStoredSession;

  const status = presenceStatus({
    hasSession: sessionId !== null,
    msSinceHeartbeat: lastBeatAt === null ? null : now - lastBeatAt,
    isConnecting: goOnline.isPending,
    locationDenied,
    hasFailed: goOnline.isError,
    isChecking: isRestoring,
  });

  const sendHeartbeat = useCallback(
    async (id: string) => {
      try {
        const position = await currentPosition().catch(() => null);
        await heartbeat.mutateAsync({
          session_id: id,
          ...(position && consentVersion && measuredAccuracy(position.coords.accuracy)
            ? {
                latitude: position.coords.latitude.toFixed(6),
                longitude: position.coords.longitude.toFixed(6),
                accuracy_m: Math.ceil(position.coords.accuracy),
                consent_version: consentVersion,
              }
            : {}),
        });
        setLastBeatAt(Date.now());
        announceHeartbeat();
      } catch {
        // Left for the status to report as `stale`. Retrying immediately would
        // hammer a server that is already struggling, and pretending it
        // succeeded is the one thing this screen must not do.
      }
    },
    [heartbeat, consentVersion],
  );

  // The app-wide keep-alive sends the same location consent when this panel is off screen.
  useEffect(() => {
    rememberLocationConsent(consentVersion);
  }, [consentVersion]);

  const sendHeartbeatRef = useRef(sendHeartbeat);
  useEffect(() => {
    sendHeartbeatRef.current = sendHeartbeat;
  }, [sendHeartbeat]);

  /**
   * Reattaches to the session this browser left behind.
   *
   * A heartbeat, deliberately, not a second `online` call: `go_online` ends the
   * live session and records a fresh location, so restoring with it would move
   * the Partner's recorded position on every refresh and churn the dispatch
   * pool. A heartbeat carrying only the session id asks Django whether that
   * session is still live and changes nothing if it is.
   *
   * Runs once. Django's answer is what decides the screen: a refusal means the
   * session is gone — expired, replaced by another device, or ended — and the
   * stored id is dropped rather than retried.
   */
  const heartbeatRef = useRef(heartbeat);
  useEffect(() => {
    heartbeatRef.current = heartbeat;
  }, [heartbeat]);

  useEffect(() => {
    const stored = readStoredSession();
    // Nothing stored means nothing to confirm and no request to spend. The
    // screen already reads as offline, because `hasProbedStoredSession`
    // initialised to true when storage was empty.
    if (stored === null) return;

    let cancelled = false;
    void heartbeatRef.current
      .mutateAsync({ session_id: stored })
      .then((session) => {
        if (cancelled) return;
        setSessionId(session.id);
        // `Date.now()`, not the timestamp in the response. Django persists
        // `last_persisted_heartbeat_at` at most once every
        // `PARTNER_PRESENCE_DB_TOUCH_SECONDS` and serves presence from cache in
        // between, so a healthy session reports a time minutes old — well past
        // the ninety seconds that mean "stale". What the response proves is that
        // the server answered just now, which is what freshness is measured
        // from, and it keeps the comparison on a single local clock.
        setLastBeatAt(Date.now());
        announceHeartbeat();
      })
      .catch(() => {
        if (!cancelled) clearStoredSession();
      })
      .finally(() => {
        if (!cancelled) setHasProbedStoredSession(true);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (sessionId === null) return;

    // While this panel beats — with a location — the app-wide keep-alive in
    // `usePartnerReceivingOffers` stands down, so the server hears exactly one
    // cadence wherever the Partner is.
    const releaseLease = claimRecurringHeartbeat();
    const beat = setInterval(() => void sendHeartbeatRef.current(sessionId), HEARTBEAT_INTERVAL_MS);
    // Advances the clock, so "connection lost" appears on its own rather than
    // waiting for the next successful beat to re-render the screen.
    const refresh = setInterval(() => setNow(Date.now()), 5_000);

    return () => {
      releaseLease();
      clearInterval(beat);
      clearInterval(refresh);
    };
  }, [sessionId]);

  async function executeGoOnline() {
    setLocationDenied(false);

    let position: GeolocationPosition;
    try {
      position = await currentPosition();
      if (!measuredAccuracy(position.coords.accuracy)) throw new Error("accuracy");
    } catch {
      setLocationDenied(true);
      return;
    }

    if (!consentVersion) return;

    // No area: the server records the session in one of the Partner's own.
    const session = await goOnline
      .mutateAsync({
        latitude: position.coords.latitude.toFixed(6),
        longitude: position.coords.longitude.toFixed(6),
        accuracy_m: Math.ceil(position.coords.accuracy),
        consent_version: consentVersion,
      })
      .catch(() => null);

    if (session) {
      setSessionId(session.id);
      // Local clock here too, for the same reason the restore uses it: freshness
      // is an elapsed duration measured on one clock, and mixing a server
      // timestamp into it reintroduces device-clock skew as apparent staleness.
      setLastBeatAt(Date.now());
      writeStoredSession(session.id);
      announceHeartbeat();
    }
  }

  async function handleGoOnline(): Promise<void> {
    if (typeof window !== "undefined") {
      const detail = { onProceed: executeGoOnline, intercepted: false };
      window.dispatchEvent(
        new CustomEvent("vsh:open-job-alerts-prompt", {
          detail,
        }),
      );
      if (!detail.intercepted) {
        await executeGoOnline();
      }
    } else {
      await executeGoOnline();
    }
  }

  async function handleGoOffline() {
    if (sessionId === null) return;
    await goOffline.mutateAsync({ session_id: sessionId }).catch(() => null);
    setSessionId(null);
    setLastBeatAt(null);
    // Cleared on either outcome. If Django refused the request the session may
    // still be live server-side, but this browser no longer has any claim to it
    // and a stale id would only produce a confusing restore on the next load.
    clearStoredSession();
  }

  const baseCopy = presenceCopy(status, t);
  const snapshot = usePresenceSnapshot(sessionId);
  const notice = presenceMessage(snapshot, t);
  const copy = status !== "online" || !notice ? baseCopy : snapshot?.instant_block_reason
    ? { ...baseCopy, label: t("prefs.blocked"), detail: notice, tone: "warning" as const }
    : { ...baseCopy, detail: notice };
  const canGoOnline = areas.length > 0 && consentVersion !== null && !goOnline.isPending;
  const isOnline = sessionId !== null && (status === "online" || status === "stale");

  const areasNotice = (className?: string) =>
    profile.isError ? (
      <ErrorState
        inline
        className={className}
        title={t("presence.panel.areasError.title")}
        message={t("presence.panel.areasError.message")}
        actionLabel={t("common.tryAgain")}
        onAction={() => void profile.refetch()}
      />
    ) : noWorkingArea && addsPins ? (
      // Said before the tap, not as a refusal after it. A PIN already saved says so instead.
      <ErrorState
        inline
        className={className}
        severity={waiting.length > 0 ? "info" : "warning"}
        title={t(waiting.length > 0 ? "presence.pins.waiting.title" : "presence.areas.none.title")}
        message={
          waiting.length > 0
            ? t("presence.pins.waiting.message", { pins: waiting.join(", ") })
            : t("presence.areas.none.message")
        }
        actionLabel={t("presence.pins.add")}
        onAction={() => setShowAddPin(true)}
        secondaryLabel={t("presence.areas.whatsapp")}
        onSecondary={() => window.open(ADD_AREA_WHATSAPP, "_blank", "noopener,noreferrer")}
      />
    ) : noWorkingArea ? (
      <ErrorState
        inline
        className={className}
        severity="warning"
        title={t("presence.areas.none.title")}
        message={t("presence.areas.none.message")}
        actionLabel={t("presence.areas.whatsapp")}
        onAction={() => window.open(ADD_AREA_WHATSAPP, "_blank", "noopener,noreferrer")}
      />
    ) : null;
  const workingIn = areas.length > 0 ? <WorkingIn areas={areas} onClick={() => setShowAreas(true)} /> : null;
  const areasDialog = (
    <>
      <AreasDialog
        open={showAreas}
        onOpenChange={setShowAreas}
        areas={areas}
        onAddPin={
          addsPins
            ? () => {
                setShowAreas(false);
                setShowAddPin(true);
              }
            : undefined
        }
      />
      {addsPins ? <AddPinDialog open={showAddPin} onOpenChange={setShowAddPin} chatHref={ADD_AREA_WHATSAPP} /> : null}
    </>
  );

  if (variant === "driver") {
    return (
      <>
        <DriverPresenceControls
          status={status}
          copy={copy}
          tone={TONE[status]}
          consentVersion={consentVersion}
          areasNotice={areasNotice()}
          workingIn={workingIn}
          isRestoring={isRestoring}
          sessionId={sessionId}
          canGoOnline={canGoOnline}
          goOnline={goOnline}
          goOffline={goOffline}
          isOnline={isOnline}
          handleGoOnline={handleGoOnline}
          handleGoOffline={handleGoOffline}
        />
        {areasDialog}
      </>
    );
  }

  return (
    <>
      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-text">{t("presence.panel.heading")}</h2>
          <Badge tone={TONE[status]} dot>
            {copy.label}
          </Badge>
        </div>

        <p role="status" className="mt-2 text-sm leading-6 text-text-secondary">
          {copy.detail}
        </p>

        {consentVersion === null ? (
          <p className="mt-4 rounded-card border border-line bg-surface-sunken p-3 text-sm text-text-secondary">
            {t("presence.panel.consentNotice")}
          </p>
        ) : null}

        {areasNotice("mt-4")}

        {/*
          Why the refusal gets its own block rather than only the badge.

          Django refuses `presence/online` with a specific, actionable sentence —
          "Your required identity documents are not approved" is one a Partner can
          act on. Folding that into the status turned it into "Not sure: we could
          not confirm whether you are online", which is the copy for *doubt*. The
          server was not doubtful; it had decided, and said why. The badge still
          reports doubt, because a failed attempt genuinely leaves availability
          unconfirmed — this says what went wrong underneath it.
        */}
        {goOnline.isError ? <GoOnlineFailure error={goOnline.error} /> : null}

        {/* The controls wait for the same answer the badge does. Showing "Go
            online" and swapping it for "Go offline" a moment later is the same
            flicker, in the part of the card the Partner is reaching for. */}
        {isRestoring ? (
          <p className="mt-4 flex items-center gap-2 text-sm text-text-secondary">
            <Spinner size="sm" />
            {t("presence.panel.restoring")}
          </p>
        ) : sessionId === null ? (
          // DESKTOP ONLY: `lg:max-w-sm`. The "Working in" line and the go-online
          // button are stacked full-bleed, which is right in a 375px card and
          // becomes a ~900px-wide button once the shell stops pretending to be a
          // handset. Capping the stack keeps them a normal control size on a
          // wide screen; below `lg:` nothing changes.
          <div className="mt-4 flex flex-col gap-3 lg:max-w-sm">
            {workingIn}

            <Button
              onPointerDown={() => prepareBookingAlertsFromGesture()}
              onClick={() => void handleGoOnline()}
              disabled={!canGoOnline}
              loading={goOnline.isPending}
              loadingLabel={t("presence.panel.goingOnline")}
            >
              {t("presence.panel.goOnline")}
            </Button>
          </div>
        ) : (
          <div className="mt-4 lg:max-w-sm">
            <Button
              variant="outline"
              block
              icon={<Power size={16} />}
              onClick={() => void handleGoOffline()}
              loading={goOffline.isPending}
              loadingLabel={t("presence.panel.goingOffline")}
            >
              {t("presence.panel.goOffline")}
            </Button>
          </div>
        )}

        <p className="mt-3 text-xs leading-5 text-text-muted">
          {t("presence.panel.locationNote")}
        </p>
      </Card>

      {areasDialog}
    </>
  );
}

/**
 * Uber-inspired driver controls — where the Partner works + large GO toggle.
 *
 * Layout-only variant of `PresencePanel`. All session logic stays in the parent;
 * this component only decides how the same state is drawn on the home screen.
 */
function DriverPresenceControls({
  copy,
  tone,
  consentVersion,
  areasNotice,
  workingIn,
  isRestoring,
  sessionId,
  canGoOnline,
  goOnline,
  goOffline,
  isOnline,
  handleGoOnline,
  handleGoOffline,
}: {
  status: PresenceStatus;
  copy: PresenceCopy;
  tone: (typeof TONE)[PresenceStatus];
  consentVersion: string | null;
  areasNotice: ReactNode;
  workingIn: ReactNode;
  isRestoring: boolean;
  sessionId: string | null;
  canGoOnline: boolean;
  goOnline: ReturnType<typeof useGoOnline>;
  goOffline: ReturnType<typeof useGoOffline>;
  isOnline: boolean;
  handleGoOnline: () => Promise<void>;
  handleGoOffline: () => Promise<void>;
}) {
  const t = useT();

  return (
    // DESKTOP ONLY: capped. This is a phone panel whose header row is
    // `justify-between` — at full desktop width the "Availability" label and the
    // Offline badge end up ~1300px apart and stop reading as one control.
    <div className="flex flex-col gap-4 lg:max-w-3xl">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[0.6875rem] font-bold uppercase tracking-[0.08em] text-text-muted">
            {t("presence.driver.availabilityLabel")}
          </p>
          {/*
            Deliberately not `truncate`. This line is the whole instruction an
            offline Partner needs — "You will not be offered any jobs until you
            go online." clipped to "…until you go" at 375px, which reads as a
            statement of fact rather than a thing to act on. It wraps instead;
            the badge beside it keeps its width because the row is `items-start`.
          */}
          <p role="status" className="mt-0.5 text-sm font-medium text-text">
            {copy.detail}
          </p>
        </div>
        <Badge tone={tone} dot>
          {copy.label}
        </Badge>
      </div>

      {consentVersion === null ? (
        <p className="rounded-2xl border border-line bg-surface-sunken px-3 py-2.5 text-sm text-text-secondary">
          {t("presence.driver.consentNotice")}
        </p>
      ) : null}

      {areasNotice}

      {goOnline.isError ? <GoOnlineFailure error={goOnline.error} /> : null}

      {isRestoring ? (
        <p className="flex items-center justify-center gap-2 py-6 text-sm text-text-secondary">
          <Spinner size="sm" />
          {t("presence.panel.restoring")}
        </p>
      ) : (
        <div className="flex flex-col items-center gap-4">
          {workingIn}

          <button
            type="button"
            aria-label={isOnline ? t("presence.driver.goOfflineAria") : t("presence.driver.goOnlineAria")}
            disabled={
              isRestoring ||
              (sessionId === null && !canGoOnline) ||
              goOnline.isPending ||
              goOffline.isPending
            }
            onPointerDown={() => prepareBookingAlertsFromGesture()}
            onClick={() => void (sessionId === null ? handleGoOnline() : handleGoOffline())}
            className={cn(
              "relative grid size-[5.5rem] place-items-center rounded-full transition-all duration-300 ease-out",
              "focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-4 focus-visible:outline-action",
              "disabled:cursor-not-allowed disabled:opacity-50",
              isOnline
                ? "bg-[linear-gradient(145deg,#ef4444_0%,#dc2626_100%)] shadow-[0_8px_32px_color-mix(in_oklab,#dc2626_45%,transparent)]"
                : "bg-[linear-gradient(145deg,var(--color-success-text)_0%,#15803d_100%)] shadow-[0_8px_32px_color-mix(in_oklab,var(--color-success-text)_45%,transparent)]",
            )}
          >
            {goOnline.isPending || goOffline.isPending ? (
              <Spinner size="md" className="text-surface" />
            ) : (
              <Power
                size={36}
                strokeWidth={2.5}
                className="text-surface"
                aria-hidden
              />
            )}
            {isOnline ? (
              <span
                aria-hidden
                className="absolute inset-0 rounded-full border-2 border-red-500/30 animate-[vsh-ping_2.4s_ease-out_infinite] motion-reduce:animate-none"
              />
            ) : null}
          </button>

          <p className="text-center text-xs font-semibold uppercase tracking-[0.1em] text-text-muted">
            {isOnline ? t("presence.driver.tapToGoOffline") : t("presence.driver.tapToGoOnline")}
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * Where the Partner works, read-only: the first area, a count of the rest, and a
 * tap to see them all. Nothing to pick — see `areas` in `PresencePanel`.
 */
function WorkingIn({ areas, onClick }: { areas: readonly string[]; onClick: () => void }) {
  const t = useT();
  const summary =
    areas.length > 1 ? `${areas[0]} ${t("presence.areas.more", { count: areas.length - 1 })}` : areas[0];
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${t("presence.areas.workingIn")}: ${areas.join(", ")}`}
      className={cn(
        "flex w-full max-w-xs items-center justify-between gap-2 rounded-2xl border border-line bg-surface px-4 py-2.5 text-left shadow-xs transition-all",
        "hover:border-line-strong hover:bg-surface-sunken focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action",
      )}
    >
      <span className="flex min-w-0 items-center gap-2.5">
        <MapPin className="h-4 w-4 shrink-0 text-signal-600" aria-hidden />
        <span className="min-w-0">
          <span className="block text-[0.6875rem] font-bold uppercase tracking-[0.08em] text-text-muted">
            {t("presence.areas.workingIn")}
          </span>
          <span className="block text-sm font-bold text-navy-900">{summary}</span>
        </span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-text-muted" aria-hidden />
    </button>
  );
}

/**
 * Every area the Partner works in, and how to get another: a service Partner adds a PIN code
 * (`onAddPin`), anyone else asks on WhatsApp.
 */
function AreasDialog({
  open,
  onOpenChange,
  areas,
  onAddPin,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  areas: readonly string[];
  onAddPin?: () => void;
}) {
  const t = useT();
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("presence.areas.dialogTitle")}
      description={t("presence.areas.dialogDescription")}
      footer={
        <>
          <a
            href={ADD_AREA_WHATSAPP}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonStyles({ variant: "outline" })}
          >
            <MessageCircle size={17} aria-hidden /> {t("presence.areas.whatsapp")}
          </a>
          {onAddPin ? (
            <Button variant="primary" icon={<Plus size={17} aria-hidden />} onClick={onAddPin}>
              {t("presence.pins.add")}
            </Button>
          ) : null}
        </>
      }
    >
      <ul className="flex max-h-[60vh] flex-col gap-2 overflow-y-auto py-2">
        {areas.map((name) => (
          <li key={name} className="flex items-start gap-3 rounded-2xl border border-line bg-surface p-3.5">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-text-muted" aria-hidden />
            <span className="text-sm font-bold text-navy-900">{name}</span>
          </li>
        ))}
      </ul>
      {onAddPin ? null : <p className="pt-1 text-sm text-text-secondary">{t("presence.areas.needAnother")}</p>}
    </Dialog>
  );
}
