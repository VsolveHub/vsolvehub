import { act, fireEvent, render } from "@testing-library/react-native";
import { I18nProvider } from "@vsolve/mobile-ui";
import { router } from "expo-router";
import { BackHandler, Platform } from "react-native";

import { catalogs } from "../../i18n/catalogs";
import { handleFocusedBack } from "../session/focused-back";
import { DeleteAccountScreen } from "./delete-account-screen";

const mockMutate = jest.fn();
let mockPreventedNavigation: (() => void) | null = null;
const originalPlatform = Platform.OS;
jest.mock("expo-router", () => ({
  ...jest.requireActual("expo-router"),
  usePreventRemove: (prevent: boolean, callback: () => void) => {
    mockPreventedNavigation = prevent ? callback : null;
    return () => {};
  },
}));
let mockError: Error | null = null;
const mockSignOut = jest.fn(() => Promise.resolve());

jest.mock("./privacy-queries", () => ({
  useCreatePrivacyRequest: () => ({ mutate: mockMutate, isError: mockError !== null, error: mockError, reset: jest.fn() }),
}));
jest.mock("@vsolve/mobile-core", () => ({
  useMobileLogout: () => mockSignOut,
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
}));

let hardwareBack: (() => boolean | undefined) | null = null;

beforeEach(() => {
  jest.clearAllMocks();
  mockMutate.mockReset();
  mockError = null;
  hardwareBack = null;
  Platform.OS = "android";
  (router.canGoBack as jest.Mock).mockReturnValue(true);
  jest.spyOn(BackHandler, "addEventListener").mockImplementation((_event, listener) => {
    hardwareBack = () => listener({ type: "hardwareBackPress", timeStamp: 0 });
    return { remove: jest.fn() };
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  Platform.OS = originalPlatform;
});

async function open(showHeader?: boolean) {
  return render(
    <I18nProvider locale="en-IN" catalog={catalogs["en-IN"]}>
      {showHeader === undefined ? <DeleteAccountScreen /> : <DeleteAccountScreen showHeader={showHeader} />}
    </I18nProvider>,
  );
}

async function goToConfirmStep(view: Awaited<ReturnType<typeof open>>) {
  await fireEvent.press(view.getByLabelText("Continue to deletion"));
  expect(view.getByText("Type DELETE to confirm")).toBeTruthy();
}

describe("DeleteAccountScreen headers", () => {
  it("keeps its own header outside the tabs shell", async () => {
    const view = await open();
    expect(view.getByText("Delete account")).toBeTruthy();
  });

  it("leaves the header to the tabs shell under /me", async () => {
    const view = await open(false);
    expect(view.queryByText("Delete account")).toBeNull();
  });
});

describe("DeleteAccountScreen back", () => {
  it("the shell's back bar steps from confirm back to the warning, not out of the screen", async () => {
    const view = await open(false);
    await goToConfirmStep(view);
    const leave = jest.fn();

    await act(async () => handleFocusedBack(leave));

    expect(view.getByText("Delete your account?")).toBeTruthy();
    expect(leave).not.toHaveBeenCalled();
  });

  it("the shell's back bar leaves from the first step", async () => {
    await open(false);
    const leave = jest.fn();

    await act(async () => handleFocusedBack(leave));

    expect(leave).toHaveBeenCalledTimes(1);
  });

  it("stops steering the shell's back bar once it closes", async () => {
    const view = await open(false);
    await goToConfirmStep(view);
    await view.unmount();
    const leave = jest.fn();

    handleFocusedBack(leave);

    expect(leave).toHaveBeenCalledTimes(1);
  });

  it("its own header steps back too", async () => {
    const view = await open();
    await goToConfirmStep(view);

    await fireEvent.press(view.getByLabelText("Go back"));

    expect(view.getByText("Delete your account?")).toBeTruthy();
    expect(router.back).not.toHaveBeenCalled();
  });

  it("Android's back button steps back, then leaves", async () => {
    const view = await open(false);
    await goToConfirmStep(view);

    let handled: boolean | undefined;
    await act(async () => {
      handled = hardwareBack?.();
    });
    expect(handled).toBe(true);
    expect(view.getByText("Delete your account?")).toBeTruthy();

    expect(hardwareBack?.()).toBe(false);
  });

  it("back after the account is closed signs out like Done", async () => {
    mockMutate.mockImplementation((_kind: string, options: { onSuccess: (created: object) => void }) =>
      options.onSuccess({ scheduled_for: "2026-12-23T00:00:00Z" }),
    );
    const view = await open(false);
    await goToConfirmStep(view);
    await fireEvent.changeText(view.getByPlaceholderText("DELETE"), "DELETE");
    await fireEvent.press(view.getByLabelText("Delete my account"));
    expect(view.getByText("Your account is closed")).toBeTruthy();
    const leave = jest.fn();

    await act(async () => handleFocusedBack(leave));

    expect(leave).not.toHaveBeenCalled();
    expect(mockSignOut).toHaveBeenCalledTimes(1);
    expect(router.replace).toHaveBeenCalledWith("/login");
  });
});


it("requires DELETE and submits directly without a second dialog", async () => {
  const view = await open(false);
  expect(mockMutate).not.toHaveBeenCalled();
  await goToConfirmStep(view);
  await fireEvent.changeText(view.getByPlaceholderText("DELETE"), "wrong");
  await fireEvent.press(view.getByLabelText("Delete my account"));
  expect(mockMutate).not.toHaveBeenCalled();
  await fireEvent.changeText(view.getByPlaceholderText("DELETE"), "DELETE");
  await fireEvent.press(view.getByLabelText("Delete my account"));
  await fireEvent.press(view.getByLabelText("Delete my account"));
  expect(mockMutate).toHaveBeenCalledTimes(1);
  expect(mockMutate.mock.calls[0][0]).toBe("ERASURE");
  expect(hardwareBack?.()).toBe(true);
});

it("shows an inline error and never reports closure on failure", async () => {
  mockError = new Error("offline");
  const view = await open(false);
  await goToConfirmStep(view);
  expect(view.getByText("We could not send your request. Nothing has changed. Check your connection and try again.")).toBeTruthy();
  expect(view.queryByText("Your account is closed")).toBeNull();
});

it("does not invent a deletion date when the response has none", async () => {
  mockMutate.mockImplementation((_kind: string, options: { onSuccess: (created: object) => void }) => options.onSuccess({ scheduled_for: null }));
  const view = await open(false);
  await goToConfirmStep(view);
  await fireEvent.changeText(view.getByPlaceholderText("DELETE"), "DELETE");
  await fireEvent.press(view.getByLabelText("Delete my account"));
  expect(view.getByText("Your deletion request has been received. Contact support to confirm its scheduled date.")).toBeTruthy();
  await fireEvent.press(view.getByLabelText("Sign out"));
  expect(mockSignOut).toHaveBeenCalledTimes(1);
});

it("allows retry after a failed request and keeps the confirmation screen", async () => {
  const view = await open(false);
  await goToConfirmStep(view);
  await fireEvent.changeText(view.getByPlaceholderText("DELETE"), "DELETE");
  await fireEvent.press(view.getByLabelText("Delete my account"));
  await act(async () => mockMutate.mock.calls[0][1].onError(new Error("offline")));
  expect(view.queryByText("Your account is closed")).toBeNull();
  await fireEvent.press(view.getByLabelText("Delete my account"));
  expect(mockMutate).toHaveBeenCalledTimes(2);
});

it("does not register Android hardware Back on web", async () => {
  Platform.OS = "web";
  await open(false);
  expect(BackHandler.addEventListener).not.toHaveBeenCalled();
});
it("uses a known applicant destination when no navigator history exists", async () => {
  (router.canGoBack as jest.Mock).mockReturnValue(false);
  const view = await open();
  await fireEvent.press(view.getByLabelText("Keep my account"));
  expect(router.back).not.toHaveBeenCalled();
  expect(router.replace).toHaveBeenCalledWith("/apply");
});
it("browser navigation returns confirmation to the warning without leaving", async () => {
  Platform.OS = "web";
  const view = await open(false);
  await goToConfirmStep(view);
  expect(mockPreventedNavigation).not.toBeNull();
  await act(async () => mockPreventedNavigation?.());
  expect(view.getByText("Delete your account?")).toBeTruthy();
  expect(router.back).not.toHaveBeenCalled();
});
