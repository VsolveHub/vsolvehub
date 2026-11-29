import { getCurrentPosition } from "@vsolve/mobile-core";
import { fireEvent, render, waitFor } from "@testing-library/react-native";

import { LocationPicker } from "./location-picker";

/**
 * The website's map picker on a phone: no pin until the person places one, the address text from
 * the server for the coordinate the pin settled on, and Confirm handing that back.
 */

const mockReverseGeocode = jest.fn();

jest.mock("@vsolve/mobile-core", () => ({
  getCurrentPosition: jest.fn(),
  usePlaceSearch: () => ({ data: undefined, isError: false }),
}));

jest.mock("../queries", () => ({
  useReverseGeocode: () => ({ mutateAsync: mockReverseGeocode }),
}));

const currentPosition = getCurrentPosition as jest.Mock;

const RESOLVED = {
  formatted_address: "Road No. 12, Banjara Hills, Hyderabad 500034",
  line1: "Road No. 12",
  locality: "Banjara Hills",
  city: "Hyderabad",
  state: "Telangana",
  postal_code: "500034",
  country_code: "IN",
  latitude: "17.412345",
  longitude: "78.443210",
  provider: "google",
};

beforeEach(() => {
  mockReverseGeocode.mockReset();
  currentPosition.mockReset();
});

test("the city view is not an answer: Confirm waits for a pin", async () => {
  const screen = await render(<LocationPicker onConfirm={jest.fn()} />);

  expect(screen.getByText("Search for the area or drag the map to put the pin on the door.")).toBeTruthy();
  expect(screen.getByText("Confirm location")).toBeDisabled();
});

test("the device's location is named by the server and confirmed as that answer", async () => {
  currentPosition.mockResolvedValue({ coords: { latitude: 17.4123451, longitude: 78.4432099, accuracy: 10 }, timestamp: 1 });
  mockReverseGeocode.mockResolvedValue(RESOLVED);
  const onConfirm = jest.fn();
  const screen = await render(<LocationPicker onConfirm={onConfirm} />);

  await fireEvent.press(screen.getByText("Use my current location"));

  await waitFor(() => expect(screen.getByText(RESOLVED.formatted_address)).toBeTruthy());
  expect(mockReverseGeocode).toHaveBeenCalledWith({ latitude: "17.412345", longitude: "78.443210" });

  await fireEvent.press(screen.getByText("Confirm location"));
  expect(onConfirm).toHaveBeenCalledWith(RESOLVED);
});

test("a refused permission says how to fix it, and nothing is pinned", async () => {
  currentPosition.mockRejectedValue({ code: 1, message: "denied" });
  const screen = await render(<LocationPicker onConfirm={jest.fn()} />);

  await fireEvent.press(screen.getByText("Use my current location"));

  await waitFor(() =>
    expect(
      screen.getByText(
        "Location permission is off for this app. Turn it on in your phone's settings, or search for the place instead.",
      ),
    ).toBeTruthy(),
  );
  expect(screen.getByText("Confirm location")).toBeDisabled();
});
