import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import { ListingSetup } from "./listing-setup";

const mockRouter = { push: jest.fn(), replace: jest.fn() };
let mockParams: Record<string, string> = {};
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
  useFocusEffect: () => undefined,
}));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

const mockFetch = jest.fn();
const mockFloors = jest.fn();
const mockUpdate = jest.fn();
jest.mock("../room-management-queries", () => ({
  ...jest.requireActual("../room-management-queries"),
  fetchRoomProperties: () => mockFetch(),
  setRoomFloors: (...args: unknown[]) => mockFloors(...args),
  updateSetupProperty: (...args: unknown[]) => mockUpdate(...args),
}));
const mockAction = jest.fn();
jest.mock("../queries", () => ({
  ...jest.requireActual("../queries"),
  partnerStayPropertyAction: (...args: unknown[]) => mockAction(...args),
  fetchStayTaxonomy: () => Promise.resolve([]),
}));

const draft = {
  id: "p1",
  title: "Lakeview Hostel",
  location_text: "Gachibowli",
  moderation_status: "DRAFT",
  listing_status: "DRAFT",
  managed_floors: [] as string[],
  units: [] as unknown[],
};
const ready = {
  ...draft,
  managed_floors: ["Ground floor"],
  units: [
    {
      id: "u1",
      name: "Single",
      nightly_rate_paise: 700000,
      media: [{ id: "m1", url: "https://example.com/room.jpg" }],
      rooms: [{ id: "r1", number: "101", floor: "Ground floor" }],
    },
  ],
};
const withoutPhoto = { ...ready, units: [{ ...ready.units[0], media: [] }] };

async function open(property: unknown, step: string) {
  mockParams = { propertyId: "p1", step };
  mockFetch.mockResolvedValue([property]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await render(
    <QueryClientProvider client={client}>
      <ListingSetup />
    </QueryClientProvider>,
  );
}

beforeEach(() => jest.clearAllMocks());

it("saves a floor as soon as it is tapped", async () => {
  mockFloors.mockResolvedValue({ ...draft, managed_floors: ["Ground floor"] });
  await open(draft, "floors");

  await fireEvent.press(await screen.findByRole("button", { name: /Ground floor/ }));

  await waitFor(() => expect(mockFloors).toHaveBeenCalledWith("p1", ["Ground floor"]));
});

it("publishes only after the host confirms the details", async () => {
  mockAction.mockResolvedValue({ ...ready, moderation_status: "PENDING" });
  await open(ready, "review");

  const publish = await screen.findByRole("button", { name: /Publish/ });
  await fireEvent.press(publish);
  expect(mockAction).not.toHaveBeenCalled();

  await fireEvent.press(screen.getByRole("checkbox"));
  await fireEvent.press(screen.getByRole("button", { name: /Publish/ }));

  await waitFor(() => expect(mockAction).toHaveBeenCalledWith("p1", "publish"));
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/stays/properties/p1/setup?step=done"));
});

it("will not publish while a room type with rooms has no photo", async () => {
  await open(withoutPhoto, "review");

  expect(await screen.findByText(/Single has no room photo yet/)).toBeTruthy();
  await fireEvent.press(screen.getByRole("checkbox"));
  await fireEvent.press(screen.getByRole("button", { name: /Publish/ }));

  expect(mockAction).not.toHaveBeenCalled();
});

it("saves only what the name page shows", async () => {
  mockUpdate.mockResolvedValue(draft);
  await open(draft, "name");

  await fireEvent.changeText(await screen.findByDisplayValue("Lakeview Hostel"), "Lakeview PG");
  await fireEvent.press(screen.getByRole("button", { name: /Save & continue/ }));

  await waitFor(() => expect(mockUpdate).toHaveBeenCalledWith("p1", { title: "Lakeview PG", location_text: "Gachibowli" }));
});
