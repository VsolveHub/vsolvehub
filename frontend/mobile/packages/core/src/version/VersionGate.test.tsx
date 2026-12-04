import AsyncStorage from "@react-native-async-storage/async-storage";
import { render, waitFor } from "@testing-library/react-native";
import { Linking, Platform, Text } from "react-native";

import { getApiClient } from "../api/client";
import { openAppStore, VersionGate, type RequiredUpdate } from "./VersionGate";

jest.mock("../api/client", () => ({
  getApiClient: jest.fn(),
}));

jest.mock("expo-constants", () => ({
  __esModule: true,
  default: { expoConfig: { version: "1.0.0", android: { package: "com.vsolvehub.customer" } } },
}));

const REMEMBERED = "vsolve.kv.version-gate.required";
const STORE = "https://play.google.com/store/apps/details?id=com.vsolvehub.customer";

function serverSays(config: { update_required: boolean; minimum_version?: string; latest_version?: string }) {
  const get = jest.fn().mockResolvedValue({
    data: { minimum_version: "1.1.0", latest_version: "1.2.0", store_url: STORE, ...config },
    error: undefined,
    response: { ok: true, status: 200 } as unknown as Response,
  });
  (getApiClient as jest.Mock).mockReturnValue({ GET: get });
  return get;
}

function serverUnreachable() {
  (getApiClient as jest.Mock).mockReturnValue({
    GET: jest.fn().mockRejectedValue(new TypeError("Network request failed")),
  });
}

function onPlatform(os: "android" | "ios") {
  Object.defineProperty(Platform, "OS", { configurable: true, get: () => os });
}

async function renderGate() {
  const shown: RequiredUpdate[] = [];
  const view = await render(
    <VersionGate
      renderUpdate={(update) => {
        shown.push(update);
        return <Text>Update screen</Text>;
      }}
    >
      <Text>The app</Text>
    </VersionGate>,
  );
  return { view, shown };
}

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  onPlatform("android");
});

describe("VersionGate", () => {
  it("keeps the app open when this build is current", async () => {
    const get = serverSays({ update_required: false });
    const { view } = await renderGate();

    await waitFor(() => expect(view.getByText("The app")).toBeTruthy());
    expect(view.queryByText("Update screen")).toBeNull();
    expect(get).toHaveBeenCalledWith("/api/v1/mobile/app-config/", {
      params: { query: { app: "customer", platform: "android", version: "1.0.0" } },
    });
  });

  it("shows the update screen with this version and the newest one, and remembers it", async () => {
    serverSays({ update_required: true });
    const { view, shown } = await renderGate();

    await waitFor(() => expect(view.getByText("Update screen")).toBeTruthy());
    expect(view.queryByText("The app")).toBeNull();
    expect(shown.at(-1)).toEqual({ installedVersion: "1.0.0", newestVersion: "1.2.0", storeUrl: STORE });
    await waitFor(async () => expect(await AsyncStorage.getItem(REMEMBERED)).not.toBeNull());
  });

  it("names the minimum version when the server's latest is older than it", async () => {
    serverSays({ update_required: true, minimum_version: "1.1.0", latest_version: "1.0.0" });
    const { view, shown } = await renderGate();

    await waitFor(() => expect(view.getByText("Update screen")).toBeTruthy());
    expect(shown.at(-1)?.newestVersion).toBe("1.1.0");
  });

  it("shows the update screen on the next launch of an outdated build, even offline", async () => {
    await AsyncStorage.setItem(
      REMEMBERED,
      JSON.stringify({ installedVersion: "1.0.0", newestVersion: "1.2.0", storeUrl: STORE }),
    );
    serverUnreachable();
    const { view, shown } = await renderGate();

    await waitFor(() => expect(view.getByText("Update screen")).toBeTruthy());
    expect(view.queryByText("The app")).toBeNull();
    expect(shown.at(-1)).toEqual({ installedVersion: "1.0.0", newestVersion: "1.2.0", storeUrl: STORE });
  });

  it("never blocks a newer build with an answer remembered by an older one", async () => {
    await AsyncStorage.setItem(
      REMEMBERED,
      JSON.stringify({ installedVersion: "0.9.0", newestVersion: "1.0.0", storeUrl: STORE }),
    );
    serverUnreachable();
    const { view } = await renderGate();

    await waitFor(() => expect(view.getByText("The app")).toBeTruthy());
    expect(view.queryByText("Update screen")).toBeNull();
  });

  it("lets the app back in and forgets the answer when the server lowers the minimum", async () => {
    await AsyncStorage.setItem(
      REMEMBERED,
      JSON.stringify({ installedVersion: "1.0.0", newestVersion: "1.2.0", storeUrl: STORE }),
    );
    serverSays({ update_required: false });
    const { view } = await renderGate();

    await waitFor(() => expect(view.getByText("The app")).toBeTruthy());
    expect(view.queryByText("Update screen")).toBeNull();
    await waitFor(async () => expect(await AsyncStorage.getItem(REMEMBERED)).toBeNull());
  });

  it("keeps the app open on a first launch with no connection", async () => {
    serverUnreachable();
    const { view } = await renderGate();

    await waitFor(() => expect(view.getByText("The app")).toBeTruthy());
    expect(view.queryByText("Update screen")).toBeNull();
  });
});

describe("openAppStore", () => {
  it("opens the store page the server names", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);

    await expect(openAppStore(STORE)).resolves.toBe(true);
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(STORE);
  });

  it("opens this app's Play page when the server names none", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);

    await expect(openAppStore("")).resolves.toBe(true);
    expect(open).toHaveBeenCalledWith("market://details?id=com.vsolvehub.customer");
  });

  it("falls back to the Play website when the Play app cannot be opened", async () => {
    const open = jest
      .spyOn(Linking, "openURL")
      .mockRejectedValueOnce(new Error("No activity found"))
      .mockResolvedValue(undefined);

    await expect(openAppStore("")).resolves.toBe(true);
    expect(open).toHaveBeenLastCalledWith("https://play.google.com/store/apps/details?id=com.vsolvehub.customer");
  });

  it("says so when no store page can be opened", async () => {
    onPlatform("ios");
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);

    await expect(openAppStore("")).resolves.toBe(false);
    expect(open).not.toHaveBeenCalled();
  });
});
