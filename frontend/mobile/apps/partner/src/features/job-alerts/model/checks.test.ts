import type { JobAlertPhoneStatus } from "../native";
import { checksPayload, firstProblem, jobAlertChecks } from "./checks";

const healthy: JobAlertPhoneStatus = {
  notifications: true,
  channelOn: true,
  ringOnSilent: true,
  alarmVolume: true,
  fullScreen: true,
  batteryUnrestricted: true,
  manufacturer: "google",
};

describe("jobAlertChecks", () => {
  it("passes a phone that reports everything set up", () => {
    const checks = jobAlertChecks({ permission: "granted", phone: healthy, autostartPhone: false });

    expect(checks.map((check) => check.state)).toEqual(["ok", "ok", "ok"]);
    expect(firstProblem(checks)).toBeNull();
  });

  it("stays quiet about battery optimisation, which is on by default on every phone", () => {
    const checks = jobAlertChecks({
      permission: "granted",
      phone: { ...healthy, batteryUnrestricted: false },
      autostartPhone: false,
    });

    expect(checks.map((check) => check.id)).not.toContain("battery");
    expect(firstProblem(checks)).toBeNull();
  });

  it("puts notifications switched off ahead of anything else", () => {
    const checks = jobAlertChecks({
      permission: "denied",
      phone: { ...healthy, notifications: false, batteryUnrestricted: false },
      autostartPhone: false,
    });

    expect(firstProblem(checks)).toMatchObject({ id: "notifications", critical: true, fix: "notifications" });
  });

  it("asks for the permission itself when it was never asked", () => {
    const [notifications] = jobAlertChecks({ permission: "undetermined", phone: null, autostartPhone: false });

    expect(notifications).toMatchObject({ state: "fix", fix: "permission" });
  });

  it("sends an alarm turned all the way down to the volume page, not the channel", () => {
    const checks = jobAlertChecks({
      permission: "granted",
      phone: { ...healthy, alarmVolume: false, ringOnSilent: false },
      autostartPhone: false,
    });

    expect(checks.find((check) => check.id === "ring_on_silent")).toMatchObject({ state: "fix", fix: "alarm_volume" });
  });

  it("never guesses on a build that cannot read the phone, and never nags about it", () => {
    const checks = jobAlertChecks({ permission: "granted", phone: null, autostartPhone: false });

    expect(checks.map((check) => check.state)).toEqual(["ok", "unknown", "unknown"]);
    expect(firstProblem(checks)).toBeNull();
  });

  it("lists Autostart on the phones that need it, as something to check by hand", () => {
    const checks = jobAlertChecks({ permission: "granted", phone: healthy, autostartPhone: true });

    expect(checks.at(-1)).toMatchObject({ id: "autostart", state: "unknown" });
    expect(firstProblem(checks)).toBeNull();
  });
});

describe("checksPayload", () => {
  it("reports what the phone said, and null for what it could not", () => {
    const checks = jobAlertChecks({ permission: "granted", phone: null, autostartPhone: false });

    expect(checksPayload(checks, null)).toEqual({
      notifications: true,
      ring_on_silent: null,
      full_screen: null,
      battery_unrestricted: null,
      alarm_volume: null,
    });
  });

  it("still sends the phone's battery answer, for support, without asking the Partner", () => {
    const phone = { ...healthy, batteryUnrestricted: false };
    const checks = jobAlertChecks({ permission: "granted", phone, autostartPhone: false });

    expect(checksPayload(checks, phone)).toMatchObject({ battery_unrestricted: false });
  });
});

// 1.5.3: the floating offer card over other apps needs "Display over other apps".
describe("the floating card's checks", () => {
  it("asks for display over other apps on a build that reports it", () => {
    const off = jobAlertChecks({ permission: "granted", phone: { ...healthy, overlay: false }, autostartPhone: false });
    const on = jobAlertChecks({ permission: "granted", phone: { ...healthy, overlay: true }, autostartPhone: false });

    expect(off.find((check) => check.id === "overlay")).toMatchObject({ state: "fix", fix: "overlay", critical: false });
    expect(firstProblem(off)).toMatchObject({ id: "overlay" });
    expect(on.find((check) => check.id === "overlay")).toMatchObject({ state: "ok" });
    expect(firstProblem(on)).toBeNull();
  });

  it("says nothing about it on a build without the floating card", () => {
    const checks = jobAlertChecks({ permission: "granted", phone: healthy, autostartPhone: false, popupPhone: true });

    expect(checks.map((check) => check.id)).not.toContain("overlay");
    expect(checks.map((check) => check.id)).not.toContain("popups");
  });

  it("lists Xiaomi's background pop-ups as one to check by hand, never as a problem", () => {
    const checks = jobAlertChecks({
      permission: "granted",
      phone: { ...healthy, overlay: true, manufacturer: "xiaomi" },
      autostartPhone: true,
      popupPhone: true,
    });

    expect(checks.find((check) => check.id === "popups")).toMatchObject({ state: "unknown", fix: "popups" });
    expect(firstProblem(checks)).toBeNull();
  });
});
