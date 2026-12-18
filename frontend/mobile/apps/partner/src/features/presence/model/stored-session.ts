// Ported from frontend/apps/partner/features/presence/model/stored-session.ts
import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * The presence session id for this install: the one place the app keeps "which session am I".
 *
 * The server is still the authority — the provider confirms a stored id with a heartbeat before
 * anything calls the Partner online — but every screen reads the id from here, through
 * `subscribeStoredSession`. The presence panel used to keep its own copy in component state, so
 * a panel that was remounted while "Go online" was in flight (the Android permission dialog
 * pauses the app) came back showing Offline until the app was restarted.
 */
export const STORAGE_KEY = "vsolve.partner.presence";
/** Why the server ended the last session (`PartnerOnlineSession.EndReason`), until the next one. */
export const ENDED_KEY = "vsolve.partner.presence.ended";

let current: string | null = null;
let endReason: string | null = null;
/** An id the server has just answered for (a fresh `online`), so it needs no second check. */
let confirmed: string | null = null;
let hydrated = false;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

export function subscribeStoredSession(onStoreChange: () => void): () => void {
  listeners.add(onStoreChange);
  return () => {
    listeners.delete(onStoreChange);
  };
}

export function readStoredSession(): string | null {
  return current;
}

/** False until the stored id has been read back from the phone's storage after a launch. */
export function isStoredSessionHydrated(): boolean {
  return hydrated;
}

export function isConfirmedSession(sessionId: string): boolean {
  return confirmed === sessionId;
}

/**
 * Why the server ended this phone's last session (`MISSED_OFFERS`, `PRESENCE_EXPIRED`, ...), so
 * the panel can say so. Null after going offline by choice, and once the Partner goes online again.
 */
export function readEndReason(): string | null {
  return endReason;
}

/**
 * The stored id without waiting for the screens: the background location task can run in a
 * JavaScript context where nothing has hydrated this store.
 */
export async function readPersistedSession(): Promise<string | null> {
  if (current !== null) return current;
  try {
    return (await AsyncStorage.getItem(STORAGE_KEY)) || null;
  } catch {
    return null;
  }
}

export function hydrateStoredSession(): void {
  void Promise.all([AsyncStorage.getItem(STORAGE_KEY), AsyncStorage.getItem(ENDED_KEY)])
    .then(([value, ended]) => {
      // A session written while storage was still being read is newer than what was on disk.
      if (current === null) {
        current = value || null;
        if (current === null && endReason === null) endReason = ended || null;
      }
    })
    .catch((err) => {
      console.warn("[stored-session] Failed to read presence session from storage:", err);
    })
    .finally(() => {
      hydrated = true;
      notify();
    });
}

export function writeStoredSession(sessionId: string, options: { confirmed?: boolean } = {}): void {
  current = sessionId;
  confirmed = options.confirmed ? sessionId : null;
  endReason = null;
  hydrated = true;
  notify();
  void AsyncStorage.setItem(STORAGE_KEY, sessionId).catch((err) => {
    console.warn("[stored-session] Failed to persist presence session:", err);
  });
  void AsyncStorage.removeItem(ENDED_KEY).catch(() => undefined);
}

/**
 * Forget the session. `endReason` is the server's reason when it ended the session itself;
 * leave it out when the Partner went offline by choice.
 */
export function clearStoredSession(options: { endReason?: string | null } = {}): void {
  current = null;
  confirmed = null;
  endReason = options.endReason ?? null;
  notify();
  void AsyncStorage.removeItem(STORAGE_KEY).catch((err) => {
    console.warn("[stored-session] Failed to remove presence session:", err);
  });
  const remembered = endReason;
  void (remembered === null ? AsyncStorage.removeItem(ENDED_KEY) : AsyncStorage.setItem(ENDED_KEY, remembered)).catch(
    () => undefined,
  );
}
