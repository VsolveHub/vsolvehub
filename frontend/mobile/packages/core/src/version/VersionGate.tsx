import { useEffect, useState, type ReactNode } from "react";
import { AppState, Linking, Platform } from "react-native";
import Constants from "expo-constants";
import { request, type Schemas } from "@vsolve/api-client";

import { getApiClient } from "../api/client";
import { appKind } from "../config";
import { kvGet, kvRemove, kvSet } from "../storage/kv";
import { versionIsBelow } from "./compare";

/** What the update screen shows: the server's answer for this build. */
export interface RequiredUpdate {
  /** This build, as the phone reports it: "1.0.0". */
  installedVersion: string;
  /** What the store installs: the server's latest version, or its minimum when that is newer. */
  newestVersion: string;
  /** The store page the server names. Blank when the server has none: `openAppStore` copes. */
  storeUrl: string;
}

/** Last answer for an outdated build, so the next launch shows the update screen straight away. */
const REMEMBERED_KEY = "version-gate.required";

type AppConfig = Schemas["AppConfig"];

function installedVersion(): string {
  return Constants.expoConfig?.version ?? "1.0.0";
}

function newestVersion(config: AppConfig): string {
  try {
    return versionIsBelow(config.latest_version, config.minimum_version)
      ? config.minimum_version
      : config.latest_version;
  } catch {
    return config.minimum_version;
  }
}

/** The server's answer: an update, none needed (null), or "unknown" when it could not be asked. */
async function askServer(installed: string): Promise<RequiredUpdate | null | "unknown"> {
  try {
    const platform = Platform.OS === "ios" ? "ios" : "android";
    const config = await request(() =>
      getApiClient().GET("/api/v1/mobile/app-config/", {
        params: { query: { app: appKind(), platform, version: installed } },
      }),
    );
    if (!config.update_required) return null;
    return { installedVersion: installed, newestVersion: newestVersion(config), storeUrl: config.store_url };
  } catch {
    return "unknown";
  }
}

async function readRemembered(installed: string): Promise<RequiredUpdate | null> {
  try {
    const raw = await kvGet(REMEMBERED_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as Partial<RequiredUpdate>;
    // Saved by an older build: this one may be new enough, so only the server can say.
    if (saved.installedVersion !== installed) return null;
    return {
      installedVersion: installed,
      newestVersion: typeof saved.newestVersion === "string" ? saved.newestVersion : "",
      storeUrl: typeof saved.storeUrl === "string" ? saved.storeUrl : "",
    };
  } catch {
    return null;
  }
}

async function remember(update: RequiredUpdate | null): Promise<void> {
  try {
    if (update) await kvSet(REMEMBERED_KEY, JSON.stringify(update));
    else await kvRemove(REMEMBERED_KEY);
  } catch {
    // Only a faster next launch is lost; the server is asked again then.
  }
}

/**
 * Store pages to try, best first: the one the server names, then this app's own Play page
 * (from its package name) for when the server has none or the phone cannot open it.
 */
function storeLinks(storeUrl: string): string[] {
  const links = storeUrl.trim() ? [storeUrl.trim()] : [];
  const androidPackage = Constants.expoConfig?.android?.package;
  if (Platform.OS === "android" && androidPackage) {
    links.push(
      `market://details?id=${androidPackage}`,
      `https://play.google.com/store/apps/details?id=${androidPackage}`,
    );
  }
  return links;
}

/** Opens this app's store page. False when no page could be opened, so the screen can say so. */
export async function openAppStore(storeUrl: string): Promise<boolean> {
  for (const link of storeLinks(storeUrl)) {
    try {
      await Linking.openURL(link);
      return true;
    } catch {
      // Try the next one.
    }
  }
  return false;
}

/**
 * Blocks the app only when the server says this build is too old. The answer is remembered, so an
 * outdated build shows the update screen from the first frame of its next launch, offline too.
 * With no answer yet (first launch offline) nothing is blocked: the person keeps working.
 */
export function VersionGate({
  children,
  renderUpdate,
}: {
  children: ReactNode;
  /** The app's own update screen: its words, its support links. */
  renderUpdate: (update: RequiredUpdate) => ReactNode;
}) {
  const [update, setUpdate] = useState<RequiredUpdate | null>(null);
  // Held for the one local read, so an outdated build never shows the app and then snatches it away.
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    let answered = false;
    const installed = installedVersion();

    void readRemembered(installed).then((remembered) => {
      if (!active) return;
      if (remembered && !answered) setUpdate(remembered);
      setReady(true);
    });

    const refresh = () => {
      void askServer(installed).then((answer) => {
        if (!active || answer === "unknown") return;
        answered = true;
        setUpdate(answer);
        void remember(answer);
      });
    };
    refresh();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") refresh();
    });
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  if (update) return renderUpdate(update);
  if (!ready) return null;
  return children;
}
