import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import { NewPropertyFlow } from "./property-create-form";

const mockReplace = jest.fn();
const mockCreate = jest.fn().mockResolvedValue({ id: "new-property" });
const mockRouter = { push: jest.fn(), replace: (...args: unknown[]) => mockReplace(...args) };

jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  useFocusEffect: (effect: () => void) => jest.requireActual("react").useEffect(effect, [effect]),
}));
jest.mock("@vsolve/mobile-core", () => ({ getApiClient: jest.fn() }));
jest.mock("@/features/application/view/employer-business-step", () => ({ FindOnMap: () => null }));
jest.mock("../queries", () => ({
  createPartnerStayProperty: (input: unknown) => mockCreate(input),
  fetchPartnerDefaultLocation: jest.fn().mockResolvedValue("Gachibowli, Hyderabad"),
  fetchPartnerStayProperties: jest.fn().mockResolvedValue([]),
  fetchStayTaxonomy: jest.fn().mockResolvedValue([
    {
      id: "hostel",
      name: "Hostel",
      services: [{ id: "s", name: "Beds", variants: [{ id: "variant-1", amenity_options: [{ key: "wifi_available", label: "WiFi" }], property_schema: { properties: { food: { type: "boolean" } }, required: ["food"] } }] }],
    },
  ]),
}));
jest.mock("../room-management-queries", () => ({
  refreshRooms: jest.fn().mockResolvedValue(undefined),
  roomsPath: (id: string) => `/stays/properties/${id}/rooms`,
  uploadConfigurationPhoto: jest.fn(),
}));

it("asks one thing per page and sends the property on the last one", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  await render(<QueryClientProvider client={client}><NewPropertyFlow /></QueryClientProvider>);

  await fireEvent.press(await screen.findByText("Hostel"));
  await fireEvent.press(screen.getByText("Continue"));

  // The name page will not move on without a name; the area comes from the partner's profile.
  await fireEvent.press(screen.getByText("Continue"));
  expect(screen.getByRole("alert")).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText(/^Property name/), "Lakeview Hostel");
  await fireEvent.press(screen.getByText("Continue"));

  // The category's required question holds the page until answered.
  await fireEvent.press(screen.getByText("Continue"));
  expect(screen.getByRole("alert")).toBeTruthy();
  await fireEvent.press(screen.getAllByText("Yes")[0]!);
  // So do the six house-rule questions below it: food first, then curfew ... security guard.
  await fireEvent.press(screen.getByText("Continue"));
  expect(screen.getByRole("alert")).toBeTruthy();
  expect(screen.getByText("Is there a security guard?")).toBeTruthy();
  for (let index = 1; index <= 6; index += 1) {
    await fireEvent.press(screen.getAllByText(index === 4 ? "Yes" : "No")[index]!);
  }
  // The stays this type usually takes come ticked; the host adds daily stays too, and
  // unticking them all would hold the page.
  expect(screen.getByRole("checkbox", { name: "Monthly" }).props.accessibilityState).toMatchObject({ checked: true });
  await fireEvent.press(screen.getByRole("checkbox", { name: "Daily" }));
  await fireEvent.press(screen.getByText("Continue"));

  await fireEvent.press(screen.getByText("WiFi"));
  await fireEvent.press(screen.getByText("Continue"));
  await fireEvent.press(screen.getByText("Save & continue"));

  await waitFor(() => expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({
    variant_id: "variant-1",
    title: "Lakeview Hostel",
    location_text: "Gachibowli, Hyderabad",
    structured_fields: {
      food: true,
      wifi_available: true,
      curfew: false,
      visitors: false,
      smoking: false,
      pets: true,
      alcohol: false,
      security_guard: false,
      accepted_stays: ["DAY", "MONTH", "LONG"],
    },
    image_urls: [],
    custom_amenities: [],
    pin: null,
  })));
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/stays/properties/new-property/setup?step=floors"));
});
