/**
 * The Partner app's one background location service, shared by Rides duty, a shared trip under way
 * and Services presence.
 *
 * ## Why one service
 *
 * expo-location gives every task its own Android foreground service, its own notification and its
 * own location request, and drops a reading for a second task once the first has seen it
 * (`LocationTaskConsumer.sLastTimestamp`). So the app runs a single task and hands every batch of
 * readings to each domain that is using it. Each domain decides on its own what to send, how
 * often and to which endpoint; neither sees the other's sessions or payloads.
 *
 * ## Who decides the settings
 *
 * The highest-ranked active consumer's options run the service (Rides: every 5 s, high accuracy;
 * Services: a low-power reading every few minutes). When it leaves, the next one's options are
 * applied, but only while the app is on screen: Android refuses to start or reconfigure a
 * location foreground service from the background (`ForegroundServiceStartNotAllowedException`
 * in `LocationModule.startLocationUpdatesAsync`). Until then the service keeps its old settings
 * and the remaining consumer keeps receiving readings, so nothing is lost.
 *
 * ## What survives a restart
 *
 * The task callback can run without React and after the JavaScript was restarted, so the list of
 * active consumers lives in storage, never only in memory. A phone that was on Rides duty when
 * this version arrived has a running service and no list: that service is Rides'.
 *
 * Nothing here requests background-location permission: the service is started from a tap while
 * the app is visible, which Android treats as while-in-use access.
 */
import { kvGet, kvSet, onBeforeSignOut, useAuthStore } from "@vsolve/mobile-core";
import { COLOR_TOKENS } from "@vsolve/mobile-ui";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { AppState, Platform } from "react-native";

/** The Rides V1 task name, kept so a phone already on duty keeps its service across the update. */
export const LOCATION_TASK = "rides-location";
/** The brand orange of the service's notification icon tint (Android draws it, not a screen). */
export const BRAND_NOTIFICATION_COLOR = COLOR_TOKENS.action;

export type LocationConsumerId = "rides" | "shared-trip" | "services";

export interface LocationConsumer {
  /** Higher wins when more than one is active: its options run the one service. */
  readonly rank: number;
  readonly options: () => Location.LocationTaskOptions;
  /** Every batch of readings while this consumer is active. Must never throw. */
  readonly deliver: (locations: readonly Location.LocationObject[]) => Promise<unknown>;
  /** Server-side cleanup while the token still works, run before every sign-out. */
  readonly beforeSignOut?: () => Promise<void>;
  /** Local cleanup once the session is gone (signed out, or signed in as someone else). */
  readonly signedOut?: () => void | Promise<void>;
}

const ACTIVE_KEY = "location.activeConsumers";
const APPLIED_KEY = "location.appliedConsumer";
const CONSUMER_IDS: readonly LocationConsumerId[] = ["rides", "shared-trip", "services"];

const consumers = new Map<LocationConsumerId, LocationConsumer>();

export function registerLocationConsumer(id: LocationConsumerId, consumer: LocationConsumer): void {
  consumers.set(id, consumer);
}

function isConsumerId(value: unknown): value is LocationConsumerId {
  return CONSUMER_IDS.includes(value as LocationConsumerId);
}

function parseIds(raw: string | null): LocationConsumerId[] | null {
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isConsumerId) : [];
  } catch {
    return [];
  }
}

async function taskRunning(): Promise<boolean> {
  try {
    return await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK);
  } catch {
    return false;
  }
}

async function stopTask(): Promise<void> {
  try {
    await Location.stopLocationUpdatesAsync(LOCATION_TASK);
  } catch {
    // Already stopped, or never registered: nothing to stop.
  }
}

interface TrackingState {
  readonly active: LocationConsumerId[];
  readonly applied: LocationConsumerId | null;
  readonly running: boolean;
}

async function readState(): Promise<TrackingState> {
  const running = await taskRunning();
  // No record but a running service: started by Rides V1, before this list existed.
  const active = parseIds(await kvGet(ACTIVE_KEY)) ?? (running ? ["rides"] : []);
  const applied = await kvGet(APPLIED_KEY);
  return { active, applied: isConsumerId(applied) ? applied : running ? "rides" : null, running };
}

async function writeState(active: readonly LocationConsumerId[], applied: LocationConsumerId | null): Promise<void> {
  await kvSet(ACTIVE_KEY, JSON.stringify(active));
  await kvSet(APPLIED_KEY, applied ?? "");
}

function leadOf(ids: readonly LocationConsumerId[]): LocationConsumerId | null {
  let lead: LocationConsumerId | null = null;
  for (const id of ids) {
    const rank = consumers.get(id)?.rank;
    if (rank === undefined) continue;
    if (lead === null || rank > (consumers.get(lead)?.rank ?? -1)) lead = id;
  }
  return lead;
}

async function apply(lead: LocationConsumerId): Promise<void> {
  const consumer = consumers.get(lead);
  if (consumer === undefined) throw new Error(`No location consumer "${lead}" is registered.`);
  await Location.startLocationUpdatesAsync(LOCATION_TASK, consumer.options());
}

/* Start, stop and reconfigure one at a time: a tap, a return to the app and a server answer can
   all arrive together, and two overlapping starts would each think the service was off. */
let tail: Promise<unknown> = Promise.resolve();
function exclusive<T>(work: () => Promise<T>): Promise<T> {
  const run = tail.then(work, work);
  tail = run.catch(() => undefined);
  return run;
}

export type AttachResult = "started" | "reconfigured" | "unchanged";

/**
 * Start using the service for `id`. Must run while the app is on screen (a tap, or the app coming
 * to the front). Restarts the service only when it is off or another consumer's settings should
 * now run it. Throws when Android refuses; the caller then undoes its own server state.
 */
export function attachLocationConsumer(id: LocationConsumerId): Promise<AttachResult> {
  return exclusive(async () => {
    const { active, applied, running } = await readState();
    const next = active.includes(id) ? active : [...active, id];
    const lead = leadOf(next) ?? id;
    if (running && applied === lead) {
      await writeState(next, lead);
      return "unchanged";
    }
    try {
      await apply(lead);
    } catch (error) {
      // If the service is still running it runs as before; if nothing runs, nobody is receiving.
      if (!(await taskRunning())) await writeState([], null);
      throw error;
    }
    await writeState(next, lead);
    return running ? "reconfigured" : "started";
  });
}

/**
 * Stop using the service for `id`. The service stops when no consumer is left. Returns whether
 * anything changed: `id` was using it, or a service nobody was using was stopped.
 */
export function detachLocationConsumer(id: LocationConsumerId): Promise<boolean> {
  return exclusive(async () => {
    const { active, applied, running } = await readState();
    const wasActive = active.includes(id);
    const remaining = active.filter((other) => other !== id);
    const lead = leadOf(remaining);
    if (lead === null) {
      if (running) await stopTask();
      if (wasActive || running || active.length > 0) await writeState([], null);
      return wasActive || running;
    }
    if (wasActive) await writeState(remaining, applied);
    if (running && applied !== lead && AppState.currentState === "active") {
      try {
        await apply(lead);
        await writeState(remaining, lead);
      } catch {
        // The service keeps its current settings; the next return to the app tries again.
      }
    }
    return wasActive;
  });
}

/**
 * On every return to the app: stop a service nobody uses, and apply the right settings if a
 * consumer left while the app was in the background. It never starts the service from nothing:
 * each domain restarts its own use only after its server confirms it is still wanted.
 */
export function reconcileLocationTracking(): Promise<void> {
  return exclusive(async () => {
    const { active, applied, running } = await readState();
    const lead = leadOf(active);
    if (lead === null) {
      if (running) await stopTask();
      return;
    }
    if (running && applied !== lead) {
      try {
        await apply(lead);
        await writeState(active, lead);
      } catch {
        // Unchanged; tried again on the next return.
      }
    }
  });
}

/** Stop the service for everyone: signed out, or another account on this phone. */
export function stopAllLocationTracking(): Promise<void> {
  return exclusive(async () => {
    if (await taskRunning()) await stopTask();
    await writeState([], null);
  });
}

/** Whether a session token exists, reading it from secure storage first when the app just woke. */
export async function signedIn(): Promise<boolean> {
  if (!useAuthStore.getState().token) await useAuthStore.getState().hydrate();
  return Boolean(useAuthStore.getState().token);
}

/** The newest of the readings Android delivered together. */
export function newestLocation(
  locations: readonly Location.LocationObject[],
): Location.LocationObject | null {
  return locations.reduce<Location.LocationObject | null>(
    (newest, location) => (newest === null || location.timestamp > newest.timestamp ? location : newest),
    null,
  );
}

/** Hand one batch of readings to every active consumer. Runs without React. */
export async function deliverLocations(locations: readonly Location.LocationObject[]): Promise<void> {
  if (!(await signedIn())) {
    // A request without a token would sign the app out; nobody may be tracked without one.
    await stopAllLocationTracking();
    return;
  }
  const active = parseIds(await kvGet(ACTIVE_KEY)) ?? ["rides"];
  if (active.length === 0) {
    await stopAllLocationTracking();
    return;
  }
  await Promise.allSettled(
    active.map((id) => consumers.get(id)?.deliver(locations) ?? Promise.resolve()),
  );
}

let lifecycleInstalled = false;

/**
 * Called once from `app/_layout.tsx`. Not at import: it reaches into the auth store and AppState,
 * which tests of a single consumer do not set up.
 */
export function installLocationLifecycle(): void {
  if (lifecycleInstalled || Platform.OS === "web") return;
  lifecycleInstalled = true;
  AppState.addEventListener("change", (state) => {
    if (state === "active") void reconcileLocationTracking();
  });
  useAuthStore.subscribe((state, previous) => {
    if (previous.token && state.token !== previous.token) {
      void stopAllLocationTracking();
      for (const consumer of consumers.values()) void Promise.resolve(consumer.signedOut?.()).catch(() => undefined);
    }
  });
  onBeforeSignOut(async () => {
    await Promise.allSettled([...consumers.values()].map((consumer) => consumer.beforeSignOut?.()));
    await stopAllLocationTracking();
  });
}

/** Tests only: forget the registered consumers. */
export function resetLocationTrackingForTests(): void {
  consumers.clear();
  tail = Promise.resolve();
}

// Phones only: the partner website has no background tasks. Defined at module top level and
// imported from `app/_layout.tsx`, so Android can run it with no screen mounted.
if (Platform.OS !== "web") {
  TaskManager.defineTask<{ locations: Location.LocationObject[] }>(LOCATION_TASK, async ({ data, error }) => {
    if (error || !data) return;
    await deliverLocations(data.locations ?? []);
  });
}
