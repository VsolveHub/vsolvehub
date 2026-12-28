import type { JobAlertPhoneStatus, JobAlertSettingsPage } from "../native";

/**
 * What the job-alert setup checks on this phone, and what fixes each item.
 *
 * Built from what the phone itself reports (`JobAlertPhoneStatus`, the native module) and, on a
 * build without that module, from the push permission alone. An item the phone cannot report is
 * `unknown`, never assumed fine and never assumed broken: the setup still lists it, the silent
 * go-online check stays quiet about it.
 */
export type JobAlertCheckId = "notifications" | "ring_on_silent" | "full_screen" | "overlay" | "autostart" | "popups";

export type JobAlertCheckState = "ok" | "fix" | "unknown";

export interface JobAlertCheck {
  readonly id: JobAlertCheckId;
  readonly state: JobAlertCheckState;
  /** The settings page that fixes it. `permission` = ask for the notification permission itself. */
  readonly fix: JobAlertSettingsPage | "permission";
  /** Without this the phone gets no job alerts at all, not just quieter ones. */
  readonly critical: boolean;
}

export type PushPermissionState = "granted" | "denied" | "undetermined" | "unavailable";

export function jobAlertChecks({
  permission,
  phone,
  autostartPhone,
  popupPhone = false,
}: {
  readonly permission: PushPermissionState;
  readonly phone: JobAlertPhoneStatus | null;
  /** This phone's maker also needs "Autostart" (`needsAutostart`). */
  readonly autostartPhone: boolean;
  /** This phone's maker also asks for background pop-ups (`needsBackgroundPopups`). */
  readonly popupPhone?: boolean;
}): JobAlertCheck[] {
  const notificationsOn = phone ? phone.notifications : permission === "granted";
  const checks: JobAlertCheck[] = [
    {
      id: "notifications",
      state: permission === "unavailable" && phone === null ? "unknown" : notificationsOn ? "ok" : "fix",
      // Not yet asked: ask. Refused before: only the settings page can turn it back on.
      fix: permission === "undetermined" ? "permission" : "notifications",
      critical: true,
    },
    {
      id: "ring_on_silent",
      state: phone === null ? "unknown" : phone.ringOnSilent ? "ok" : "fix",
      fix: phone !== null && phone.channelOn && !phone.alarmVolume ? "alarm_volume" : "channel",
      critical: false,
    },
    {
      id: "full_screen",
      state: phone === null ? "unknown" : phone.fullScreen ? "ok" : "fix",
      fix: "full_screen",
      critical: false,
    },
    // No battery-saver item. Android puts every app under battery optimisation by default, so it
    // read "fix" on nearly every phone and nagged on Home for good, while job offers come as
    // high-priority pushes that battery optimisation lets through. What does stop them on some
    // phone makers is Autostart, below. The phone's answer still goes to the server
    // (`checksPayload`), for support to read; it is just not put to the Partner.
  ];
  // The floating card over other apps (1.5.3). Only a build that has it reports the setting.
  if (phone?.overlay !== undefined) {
    checks.push({ id: "overlay", state: phone.overlay ? "ok" : "fix", fix: "overlay", critical: false });
  }
  if (autostartPhone) {
    // No app can read this setting; the setup can only open the page and ask.
    checks.push({ id: "autostart", state: "unknown", fix: "autostart", critical: false });
  }
  if (popupPhone && phone?.overlay !== undefined) {
    // Xiaomi's own permission, which no app can read: both offer cards need it there.
    checks.push({ id: "popups", state: "unknown", fix: "popups", critical: false });
  }
  return checks;
}

/**
 * The one thing the silent go-online check speaks up about, or null when there is nothing.
 *
 * Only a setting the phone itself reports as wrong: never an `unknown` one, which would nag on
 * every go-online about something nobody can see. A critical item wins.
 */
export function firstProblem(checks: readonly JobAlertCheck[]): JobAlertCheck | null {
  const broken = checks.filter((check) => check.state === "fix");
  return broken.find((check) => check.critical) ?? broken[0] ?? null;
}

/** The phone's answers as the server keeps them with the setup (`JobAlertChecks`). */
export function checksPayload(checks: readonly JobAlertCheck[], phone: JobAlertPhoneStatus | null) {
  const answer = (id: JobAlertCheckId): boolean | null => {
    const check = checks.find((item) => item.id === id);
    return check === undefined || check.state === "unknown" ? null : check.state === "ok";
  };
  return {
    notifications: answer("notifications"),
    ring_on_silent: answer("ring_on_silent"),
    full_screen: answer("full_screen"),
    battery_unrestricted: phone === null ? null : phone.batteryUnrestricted,
    alarm_volume: phone === null ? null : phone.alarmVolume,
  };
}
