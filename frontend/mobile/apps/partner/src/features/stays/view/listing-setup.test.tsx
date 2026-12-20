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

it("has no floors page: an old link to it opens the first open step instead", async () => {
  await open(draft, "floors");

  // Each room is put on its floor in the rooms step, so floors are never asked on their own.
  await waitFor(() => expect(screen.queryByText("Which floors have guest rooms?")).toBeNull());
  expect(screen.queryByRole("button", { name: /^Ground floor$/ })).toBeNull();
  expect(mockFloors).not.toHaveBeenCalled();
});

it("publishes only after the host confirms the details", async () => {
  mockAction.mockResolvedValue({ ...ready, moderation_status: "PENDING" });
  await open({ ...ready, contact_consent_at: "2026-12-01T00:00:00Z" }, "review");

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
  for (const box of screen.getAllByRole("checkbox")) await fireEvent.press(box);
  await fireEvent.press(screen.getByRole("button", { name: /Publish/ }));

  expect(mockAction).not.toHaveBeenCalled();
});

it("asks to share the number on the first publish, for a host who has not agreed", async () => {
  mockAction.mockResolvedValue({ ...ready, moderation_status: "PENDING" });
  await open(ready, "review");

  await screen.findByRole("button", { name: /Publish/ });
  await fireEvent.press(screen.getAllByRole("checkbox")[0]!);
  await fireEvent.press(screen.getByRole("button", { name: /Publish/ }));
  expect(mockAction).not.toHaveBeenCalled();

  await fireEvent.press(screen.getAllByRole("checkbox")[1]!);
  await fireEvent.press(screen.getByRole("button", { name: /Publish/ }));

  await waitFor(() => expect(mockAction).toHaveBeenLastCalledWith("p1", "publish"));
  expect(mockAction).toHaveBeenNthCalledWith(1, "p1", "share-contact");
});

it("keeps the saved consent when publishing fails and the owner retries", async () => {
  const consented = { ...ready, contact_consent_at: "2026-12-01T00:00:00Z" };
  mockAction.mockImplementation(async (_id, action) => {
    if (action === "share-contact") {
      mockFetch.mockResolvedValue([consented]);
      return consented;
    }
    throw new Error("Publish failed");
  });
  await open(ready, "review");
  await screen.findByRole("button", { name: /Publish/ });
  const [confirmed, consent] = screen.getAllByRole("checkbox");
  await fireEvent.press(confirmed!);
  await fireEvent.press(consent!);
  await fireEvent.press(screen.getByRole("button", { name: /Publish/ }));

  await waitFor(() => expect(screen.getAllByRole("checkbox")).toHaveLength(1));
  await waitFor(() => expect(screen.getByRole("button", { name: /Publish/ })).toBeEnabled());
  mockAction.mockResolvedValue({ ...consented, moderation_status: "PENDING" });
  await fireEvent.press(screen.getByRole("button", { name: /Publish/ }));
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
  expect(mockAction.mock.calls.map(([, action]) => action)).toEqual(["share-contact", "publish", "publish"]);
});

it("saves only what the name page shows", async () => {
  mockUpdate.mockResolvedValue(draft);
  await open(draft, "name");

  await fireEvent.changeText(await screen.findByDisplayValue("Lakeview Hostel"), "Lakeview PG");
  await fireEvent.press(screen.getByRole("button", { name: /Save & continue/ }));

  await waitFor(() => expect(mockUpdate).toHaveBeenCalledWith("p1", { title: "Lakeview PG", location_text: "Gachibowli" }));
});
