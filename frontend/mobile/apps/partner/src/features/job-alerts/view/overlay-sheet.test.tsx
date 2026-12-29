import { act, fireEvent, render, renderHook } from "@testing-library/react-native";
import { I18nProvider } from "@vsolve/mobile-ui";
import { Linking } from "react-native";

import { catalogs } from "../../../i18n/catalogs";
import type { JobAlertCheck } from "../model/checks";
import { OverlaySheet, useOverlaySheet } from "./overlay-sheet";

const mockOpenSettings = jest.fn();

jest.mock("../native", () => ({
  ...jest.requireActual("../native"),
  openJobAlertSettings: (page: string) => mockOpenSettings(page),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

async function renderSheet(manufacturer: string, onOpenChange = jest.fn()) {
  const view = await render(
    <I18nProvider locale="en-IN" catalog={catalogs["en-IN"]}>
      <OverlaySheet open onOpenChange={onOpenChange} manufacturer={manufacturer} />
    </I18nProvider>,
  );
  return { ...view, onOpenChange };
}

describe("OverlaySheet", () => {
  let openAppInfo: jest.SpyInstance;
  beforeEach(() => {
    mockOpenSettings.mockReset();
    openAppInfo = jest.spyOn(Linking, "openSettings").mockResolvedValue(undefined);
    // Jest hands back the same spy each time: start every test with no calls on it.
    openAppInfo.mockClear();
  });
  afterEach(() => jest.restoreAllMocks());

  it("says why and gives the three steps, in full", async () => {
    const { getByText } = await renderSheet("google");

    expect(getByText("Show new jobs over other apps")).toBeTruthy();
    expect(getByText(/a new job pops up on top, so you can accept it at once/)).toBeTruthy();
    expect(getByText("Tap Open settings below.")).toBeTruthy();
    expect(getByText(/Display over other apps".*"Appear on top".*"Pop-up windows"/)).toBeTruthy();
    expect(getByText("Turn it on, then come back to this app.")).toBeTruthy();
  });

  it("opens this app's own page (App info), not the list of every app", async () => {
    const { getByText } = await renderSheet("samsung");

    await fireEvent.press(getByText("Open settings"));

    expect(openAppInfo).toHaveBeenCalledTimes(1);
    expect(mockOpenSettings).not.toHaveBeenCalled();
  });

  it("opens Xiaomi's permission page there, which holds the switch itself", async () => {
    const { getByText } = await renderSheet("xiaomi");

    await fireEvent.press(getByText("Open settings"));

    expect(mockOpenSettings).toHaveBeenCalledWith("popups");
    expect(openAppInfo).not.toHaveBeenCalled();
  });

  it("keeps the full list one tap away, and Not now closes it", async () => {
    const { getByText, onOpenChange } = await renderSheet("google");

    await fireEvent.press(getByText("Can't find it? Open the list of apps"));
    expect(mockOpenSettings).toHaveBeenCalledWith("overlay");

    await fireEvent.press(getByText("Not now"));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe("useOverlaySheet", () => {
  const off: JobAlertCheck[] = [{ id: "overlay", state: "fix", fix: "overlay", critical: false }];
  const on: JobAlertCheck[] = [{ id: "overlay", state: "ok", fix: "overlay", critical: false }];

  it("opens while the setting is off and closes by itself once it is on", async () => {
    const { result, rerender } = await renderHook(
      ({ checks }: { checks: readonly JobAlertCheck[] | null }) => useOverlaySheet(checks),
      { initialProps: { checks: off } },
    );

    await act(async () => result.current.setOpen(true));
    expect(result.current.open).toBe(true);

    // Back from settings with it switched on: the checks are read again.
    await rerender({ checks: on });
    expect(result.current.open).toBe(false);

    // Switched off again later: it stays closed until asked again.
    await rerender({ checks: off });
    expect(result.current.open).toBe(false);
  });

  it("never opens with nothing to fix", async () => {
    const { result } = await renderHook(() => useOverlaySheet(on));

    await act(async () => result.current.setOpen(true));
    expect(result.current.open).toBe(false);
  });
});
