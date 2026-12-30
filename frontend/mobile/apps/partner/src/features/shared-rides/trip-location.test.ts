import { ApiRequestError } from "@vsolve/api-client";
import * as Location from "expo-location";
import { Platform } from "react-native";

import { attachLocationConsumer, detachLocationConsumer, registerLocationConsumer } from "@/features/location/tracking";

import { SEND_EVERY_MS, sendTripReading, startTripLocation, stopTripLocation } from "./trip-location";

const mockStore: Record<string, string> = {};
const mockSend = jest.fn();

jest.mock("./api", () => ({ sendPosition: (rideId: string, place: unknown) => mockSend(rideId, place) }));
jest.mock("@vsolve/mobile-core", () => ({
  kvGet: async (key: string) => mockStore[key] ?? null,
  kvSet: async (key: string, value: string) => {
    mockStore[key] = value;
  },
}));
jest.mock("expo-location", () => ({
  Accuracy: { High: 4 },
  getForegroundPermissionsAsync: jest.fn(),
  watchPositionAsync: jest.fn(),
}));
jest.mock("@/features/location/tracking", () => ({
  BRAND_NOTIFICATION_COLOR: "action",
  attachLocationConsumer: jest.fn(),
  detachLocationConsumer: jest.fn(),
  registerLocationConsumer: jest.fn(),
  newestLocation: (locations: readonly unknown[]) => locations[locations.length - 1] ?? null,
}));

const registration = (registerLocationConsumer as jest.Mock).mock.calls[0] as [
  string,
  { rank: number; options: () => { foregroundService: { notificationTitle: string } }; signedOut: () => Promise<void> },
];
const permission = Location.getForegroundPermissionsAsync as jest.Mock;
const watching = Location.watchPositionAsync as jest.Mock;
const attach = attachLocationConsumer as jest.Mock;
const detach = detachLocationConsumer as jest.Mock;

const reading = (heading: number | null = 90) =>
  [{ timestamp: 0, coords: { latitude: 17.4400004, longitude: 78.35, heading } }] as never;
const refusal = (status: number) =>
  Object.assign(Object.create(ApiRequestError.prototype) as ApiRequestError, { status });
const trip = () => mockStore["sharedTrip.tracking"];

let now = Date.parse("2027-01-14T04:00:00Z");
let restore: () => void;
beforeEach(async () => {
  now += 3_600_000;
  jest.spyOn(Date, "now").mockImplementation(() => now);
  restore = jest.replaceProperty(Platform, "OS", "android").restore;
  permission.mockResolvedValue({ granted: true });
  await stopTripLocation();
  attach.mockReset().mockResolvedValue("started");
  detach.mockReset().mockResolvedValue(true);
  mockSend.mockReset().mockResolvedValue({});
});
afterEach(() => {
  (Date.now as jest.Mock).mockRestore();
  restore();
});

it("is a user of the app's one location service, below Rides duty and above Services", () => {
  expect(registration[0]).toBe("shared-trip");
  expect(registration[1].rank).toBeGreaterThan(1);
  expect(registration[1].rank).toBeLessThan(2);
  expect(registration[1].options().foregroundService.notificationTitle).toBeTruthy();
});

it("keeps sending with no screen open, about every 10 seconds", async () => {
  expect(await startTripLocation("r1")).toBe(true);
  expect(attach).toHaveBeenCalledWith("shared-trip");
  await sendTripReading(reading());
  expect(mockSend).toHaveBeenCalledWith("r1", { latitude: "17.440000", longitude: "78.350000", heading: 90 });

  now += SEND_EVERY_MS / 2;
  await sendTripReading(reading());
  expect(mockSend).toHaveBeenCalledTimes(1);

  now += SEND_EVERY_MS / 2;
  await sendTripReading(reading(-1)); // no heading while standing still
  expect(mockSend).toHaveBeenLastCalledWith("r1", expect.objectContaining({ heading: null }));
});

it.each([401, 403, 404, 409])("stops when the server answers %i", async (status) => {
  await startTripLocation("r1");
  mockSend.mockRejectedValue(refusal(status));
  await sendTripReading(reading());
  expect(detach).toHaveBeenCalledWith("shared-trip");
  expect(trip()).toBe("");
});

it("goes on after a lost connection", async () => {
  await startTripLocation("r1");
  mockSend.mockRejectedValueOnce(new Error("offline"));
  await sendTripReading(reading());
  now += SEND_EVERY_MS;
  await sendTripReading(reading());
  expect(mockSend).toHaveBeenCalledTimes(2);
  expect(detach).not.toHaveBeenCalled();
});

it("stops the service when there is no trip", async () => {
  await sendTripReading(reading());
  expect(mockSend).not.toHaveBeenCalled();
  expect(detach).toHaveBeenCalledWith("shared-trip");
});

it("the end of another trip leaves this one alone", async () => {
  await startTripLocation("r1");
  await stopTripLocation("r2");
  expect(trip()).toBe("r1");
  expect(detach).not.toHaveBeenCalled();
});

it("says no when the driver has not allowed the location, or Android refuses", async () => {
  permission.mockResolvedValue({ granted: false });
  expect(await startTripLocation("r1")).toBe(false);
  expect(attach).not.toHaveBeenCalled();
  permission.mockResolvedValue({ granted: true });
  attach.mockRejectedValue(new Error("refused"));
  expect(await startTripLocation("r1")).toBe(false);
});

it("nobody is tracked after signing out", async () => {
  await startTripLocation("r1");
  await registration[1].signedOut();
  expect(trip()).toBe("");
});

it("watches from the open app on an iPhone, once", async () => {
  restore();
  restore = jest.replaceProperty(Platform, "OS", "ios").restore;
  const remove = jest.fn();
  watching.mockReset().mockResolvedValue({ remove });
  await startTripLocation("r1");
  await startTripLocation("r1");
  expect(watching).toHaveBeenCalledTimes(1);
  expect(attach).not.toHaveBeenCalled();
  await stopTripLocation("r1");
  expect(remove).toHaveBeenCalled();
});
