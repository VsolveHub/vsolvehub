import { requireOptionalNativeModule } from "expo";
import { Linking, Platform } from "react-native";

/**
 * The phone's job-alert settings, as the native `VsolveJobAlerts` module reads them
 * (`modules/vsolve-job-alerts`, Android only).
 *
 * Optional on purpose. A build from before the module (1.2.0 and older) has no native side, and an
 * over-the-air update must still run on it: there `jobAlertsNative` is null, the phone rings the
 * way OneSignal's notification does, and the setup can check only what JavaScript can see
 * (whether notifications are allowed). Every caller handles null; none of them crash on it.
 */
export interface JobAlertPhoneStatus {
  readonly notifications: boolean;
  readonly channelOn: boolean;
  /** The ring plays on the alarm stream: on silent it needs the alarm volume, not the ringer. */
  readonly ringOnSilent: boolean;
  readonly alarmVolume: boolean;
  readonly fullScreen: boolean;
  readonly batteryUnrestricted: boolean;
  /** `Build.MANUFACTURER`, lower case: which phones also need "Autostart" switched on. */
  readonly manufacturer: string;
  /**
   * "Display over other apps", for the floating offer card while the phone is in use. 1.5.3 and
   * later; missing on older builds, which have no floating card.
   */
  readonly overlay?: boolean;
}

export type JobAlertSettingsPage =
  | "notifications"
  | "channel"
  | "full_screen"
  | "battery"
  | "alarm_volume"
  | "autostart"
  | "overlay"
  | "popups";

export interface JobAlertReceipt {
  readonly offer_id: string;
  readonly alerted_at: string;
}

interface NativeJobAlerts {
  getStatus(): JobAlertPhoneStatus;
  openSettings(kind: JobAlertSettingsPage): boolean;
  takeReceipts(): JobAlertReceipt[];
  cancelAlert(key: string): void;
  /** 1.5.2 and later: rings for every push the server marks `ring`. Missing on older builds. */
  ringsMarkedAlerts?(): boolean;
  /** 1.5.3 and later: draws the offer cards (full screen, floating). Missing on older builds. */
  drawsOfferCards?(): boolean;
}

export const jobAlertsNative: NativeJobAlerts | null =
  Platform.OS === "android" ? requireOptionalNativeModule<NativeJobAlerts>("VsolveJobAlerts") : null;

/** Whether this build rings by itself (alarm sound, full-screen alert, ring receipts). */
export function hasNativeJobAlerts(): boolean {
  return jobAlertsNative !== null;
}

/**
 * Whether this build rings by itself for **every** kind of job offer (1.5.2 and later), so a
 * screen's own ring would only ring twice. Older builds ring for visit and ride offers only:
 * there an enquiry or crew offer screen rings itself while it is open.
 */
export function ringsEveryJobOffer(): boolean {
  try {
    return jobAlertsNative?.ringsMarkedAlerts?.() === true;
  } catch {
    return false;
  }
}

export function readPhoneStatus(): JobAlertPhoneStatus | null {
  try {
    return jobAlertsNative?.getStatus() ?? null;
  } catch {
    return null;
  }
}

/** Opens the page that fixes `kind`; without the native module, the app's own settings page. */
export async function openJobAlertSettings(kind: JobAlertSettingsPage): Promise<void> {
  try {
    if (jobAlertsNative?.openSettings(kind)) return;
  } catch {
    // Fall through to the app's own page.
  }
  await Linking.openSettings();
}

/** Every ring waiting to be reported, removed as handed over. Empty without the native module. */
export function takeAlertReceipts(): JobAlertReceipt[] {
  try {
    return jobAlertsNative?.takeReceipts() ?? [];
  } catch {
    return [];
  }
}

/** Stops the ring for one offer once it is answered in the app. A no-op without the module. */
export function cancelJobAlert(key: string): void {
  try {
    jobAlertsNative?.cancelAlert(key);
  } catch {
    // Nothing is ringing that this build drew.
  }
}

/** The phone makers whose battery managers also need "Autostart" on for a push to wake the app. */
const AUTOSTART_MAKERS = ["xiaomi", "redmi", "poco", "oppo", "realme", "oneplus", "vivo", "iqoo", "huawei", "honor"];

export function needsAutostart(manufacturer: string): boolean {
  return AUTOSTART_MAKERS.some((maker) => manufacturer.includes(maker));
}

/** Xiaomi, Redmi and Poco also ask for "Display pop-up windows while running in the background". */
const POPUP_MAKERS = ["xiaomi", "redmi", "poco"];

export function needsBackgroundPopups(manufacturer: string): boolean {
  return POPUP_MAKERS.some((maker) => manufacturer.includes(maker));
}
