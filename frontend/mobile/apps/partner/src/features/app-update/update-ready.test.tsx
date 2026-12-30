import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { AppState, type AppStateStatus } from "react-native";

import { UpdateReady } from "./update-ready";

let mockPending = true;
let mockPath = "/home";
let mockCaptain: unknown = undefined;
let mockRide: unknown = null;
let mockJobs: { isPending: boolean; data?: { status: string }[] } = { isPending: false, data: [] };
const mockReload = jest.fn();
const mockCheck = jest.fn();
const mockFetch = jest.fn();

jest.mock("expo-updates", () => ({
  isEnabled: true,
  useUpdates: () => ({ isUpdatePending: mockPending }),
  reloadAsync: () => mockReload(),
  checkForUpdateAsync: () => mockCheck(),
  fetchUpdateAsync: () => mockFetch(),
}));
jest.mock("expo-router", () => ({ usePathname: () => mockPath }));
jest.mock("@/features/rides/model/shell", () => ({ isCaptainShell: (data: unknown) => Boolean(data) }));
jest.mock("@/features/rides/queries", () => ({
  useCaptainStatus: () => ({ isPending: false, data: mockCaptain }),
  useCurrentRide: () => ({ isPending: false, data: { ride: mockRide } }),
}));
jest.mock("@/features/work/queries", () => ({ usePartnerJobs: () => mockJobs }));

const TITLE = "A new update is ready";

beforeEach(() => {
  jest.clearAllMocks();
  mockPending = true;
  mockPath = "/home";
  mockCaptain = undefined;
  mockRide = null;
  mockJobs = { isPending: false, data: [] };
  mockReload.mockResolvedValue(undefined);
});

it("restarts into the downloaded update only when the partner taps", async () => {
  await render(<UpdateReady />);
  expect(screen.getByText(TITLE)).toBeTruthy();
  expect(mockReload).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText("Restart now"));
  expect(mockReload).toHaveBeenCalledTimes(1);
});

it("says so when the restart fails", async () => {
  mockReload.mockRejectedValue(new Error("no runtime"));
  await render(<UpdateReady />);
  await fireEvent.press(screen.getByText("Restart now"));
  expect(await screen.findByText("The app didn't restart. Please try again.")).toBeTruthy();
});

it("shows nothing without a downloaded update, or away from Home and Me", async () => {
  mockPending = false;
  const first = await render(<UpdateReady />);
  expect(screen.queryByText(TITLE)).toBeNull();
  await first.unmount();
  mockPending = true;
  mockPath = "/rides/wallet";
  await render(<UpdateReady />);
  expect(screen.queryByText(TITLE)).toBeNull();
});

it.each(["EN_ROUTE", "ARRIVED", "IN_PROGRESS"])("stays hidden while a job is %s", async (status) => {
  mockJobs = { isPending: false, data: [{ status }] };
  await render(<UpdateReady />);
  expect(screen.queryByText(TITLE)).toBeNull();
});

it("still shows with only a later booking, and waits until the jobs are known", async () => {
  mockJobs = { isPending: true };
  const first = await render(<UpdateReady />);
  expect(screen.queryByText(TITLE)).toBeNull();
  await first.unmount();
  mockJobs = { isPending: false, data: [{ status: "CONFIRMED" }] };
  await render(<UpdateReady />);
  expect(screen.getByText(TITLE)).toBeTruthy();
});

it("stays hidden while a captain has a ride", async () => {
  mockPath = "/rides";
  mockCaptain = { on_duty: true };
  mockRide = { id: "ride-1" };
  await render(<UpdateReady />);
  expect(screen.queryByText(TITLE)).toBeNull();
});

it("looks for an update when the app is opened again, not on every switch", async () => {
  let change: (state: AppStateStatus) => void = () => undefined;
  const listen = jest.spyOn(AppState, "addEventListener").mockImplementation((_event, handler) => {
    change = handler as typeof change;
    return { remove: jest.fn() } as never;
  });
  mockCheck.mockResolvedValue({ isAvailable: true });
  mockPending = false;
  try {
    await render(<UpdateReady />);
    await act(async () => change("background"));
    expect(mockCheck).not.toHaveBeenCalled();
    await act(async () => change("active"));
    await act(async () => change("active"));
    expect(mockCheck).toHaveBeenCalledTimes(1);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  } finally {
    listen.mockRestore();
  }
});
