import { fireEvent, render } from "@testing-library/react-native";

import { AddressStage, type AddressStageProps } from "./address-stage";

/**
 * The website's address dialog on a phone. Highlighting a saved address stages it and only
 * "Use this address" commits; "Add a new address" opens the map, and the confirmed pin fills the
 * form, which saves with the coordinates and is chosen outright.
 */

jest.mock("react-native-safe-area-context", () => ({
  ...jest.requireActual("react-native-safe-area-context"),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

// The map picker has its own test; here it is a pin that confirms on a tap.
jest.mock("@/features/addresses/view/location-picker", () => {
  const { Pressable, Text } = jest.requireActual("react-native");
  return {
    LocationPicker: ({ onConfirm }: { onConfirm: (location: unknown) => void }) => (
      <Pressable
        onPress={() =>
          onConfirm({
            formatted_address: "Road No. 12, Banjara Hills, Hyderabad 500034",
            line1: "500034 Road No. 12",
            locality: "Banjara Hills",
            city: "Hyderabad",
            state: "Telangana",
            postal_code: "500034",
            country_code: "IN",
            latitude: "17.412345",
            longitude: "78.443210",
            provider: "google",
          })
        }
      >
        <Text>Pin confirmed</Text>
      </Pressable>
    ),
  };
});

const HOME = {
  id: "address-home",
  label: "Home",
  line1: "Flat 4B, Lake View",
  line2: "",
  landmark: "Opposite the park",
  locality: "Madhapur",
  city: "Hyderabad",
  state: "Telangana",
  postal_code: "500081",
  latitude: "17.448000",
  longitude: "78.391000",
  is_default: true,
} as unknown as AddressStageProps["addresses"][number];

const SITE = {
  ...HOME,
  id: "address-site",
  label: "Site",
  line1: "Plot 22",
  landmark: "",
  locality: "Kondapur",
  latitude: "",
  longitude: "",
  is_default: false,
} as unknown as AddressStageProps["addresses"][number];

function props(overrides: Partial<AddressStageProps> = {}): AddressStageProps {
  return {
    addresses: [HOME, SITE],
    isLoading: false,
    serviceability: null,
    isCheckingServiceability: false,
    onSelect: jest.fn(),
    onUseCurrentLocation: jest.fn(),
    isUsingCurrentLocation: false,
    onUpdateAddress: jest.fn(),
    isUpdatingAddress: false,
    selectedAddressId: "address-home",
    presentation: "none",
    openSignal: 0,
    addNew: {
      onCreate: jest.fn(async () => ({ ...HOME, id: "address-new" })),
      isCreating: false,
      createError: null,
      onPostalCodeChange: jest.fn(),
      draftServiceability: null,
      isCheckingDraftServiceability: false,
    },
    ...overrides,
  };
}

test("a highlighted address is only a choice once 'Use this address' is pressed", async () => {
  const base = props();
  const screen = await render(<AddressStage {...base} />);
  await screen.rerender(<AddressStage {...base} openSignal={1} />);

  expect(screen.getByText("Where is the work?")).toBeTruthy();
  expect(screen.getByText("Not pinned on map")).toBeTruthy();
  expect(screen.getByText("Default")).toBeTruthy();

  await fireEvent.press(screen.getByTestId("address-address-site"));
  expect(base.onSelect).not.toHaveBeenCalled();

  await fireEvent.press(screen.getByText("Use this address"));
  expect(base.onSelect).toHaveBeenCalledWith(SITE);
});

test("adding an address goes map → form, saves the pinned coordinates, and selects it", async () => {
  const base = props();
  const screen = await render(<AddressStage {...base} />);
  await screen.rerender(<AddressStage {...base} openSignal={1} />);

  await fireEvent.press(screen.getByText("Add a new address"));
  expect(screen.getByText("Set the location")).toBeTruthy();

  await fireEvent.press(screen.getByText("Pin confirmed"));
  expect(screen.getByText("Location pinned")).toBeTruthy();
  expect(screen.getByText("Road No. 12, Banjara Hills, Hyderabad 500034")).toBeTruthy();

  // The flat is never guessed from the pin.
  await fireEvent.press(screen.getByText("Save and use"));
  expect(screen.getByText("Add the flat, plot or building.")).toBeTruthy();
  expect(base.addNew?.onCreate).not.toHaveBeenCalled();

  await fireEvent.changeText(screen.getByLabelText(/Flat, plot or building/), "Villa 7");
  await fireEvent.press(screen.getByText("Save and use"));

  expect(base.addNew?.onCreate).toHaveBeenCalledWith(
    expect.objectContaining({
      label: "Home",
      line1: "Villa 7",
      locality: "Banjara Hills",
      city: "Hyderabad",
      state: "Telangana",
      postal_code: "500034",
      latitude: "17.412345",
      longitude: "78.443210",
      source: "REVERSE_GEOCODED",
    }),
  );
  expect(base.onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: "address-new" }));
});

test("coverage for the chosen address is said under the trigger, never blocking", async () => {
  const screen = await render(
    <AddressStage {...props({ serviceability: { is_serviceable: false, reason_code: "SERVICE_AREA_PAUSED" } as never })} />,
  );

  expect(screen.getByText("Bookings are paused in this area")).toBeTruthy();
});

test("a saved edit returns to the list; a failed one stays and says why", async () => {
  const onUpdateAddress = jest.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  const base = props({ onUpdateAddress, updateError: "This PIN code is invalid." });
  const screen = await render(<AddressStage {...base} />);
  await screen.rerender(<AddressStage {...base} openSignal={1} />);

  await fireEvent.press(screen.getByLabelText("Edit Home"));
  await fireEvent.press(screen.getByText("Save address"));
  expect(screen.getByText("Edit this address")).toBeTruthy();
  expect(screen.getByText("This PIN code is invalid.")).toBeTruthy();

  await fireEvent.press(screen.getByText("Save address"));
  expect(await screen.findByText("Where is the work?")).toBeTruthy();
  expect(base.onSelect).not.toHaveBeenCalled();
});
