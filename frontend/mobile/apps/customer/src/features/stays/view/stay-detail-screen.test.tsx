import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Text as MockText } from "@vsolve/mobile-ui";

import type { StayProperty } from "../model";
import { StayDetailScreen } from "./stay-detail-screen";
import { mockProperty } from "./stay-test-data";

let mockParams: Record<string, string> = {};
let mockProp: StayProperty;
const mockReviews = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }),
  useLocalSearchParams: () => mockParams,
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@/lib/responsive", () => ({ useIsDesktop: () => false }));
jest.mock("../queries", () => ({
  fetchStayProperty: () => Promise.resolve(mockProp),
  fetchStays: () => Promise.resolve([]),
  fetchStayReviewsPage: (...args: unknown[]) => mockReviews(...args),
}));
jest.mock("./area-map", () => ({
  AreaMap: ({ title }: { title: string }) => {
    const { Text } = jest.requireActual("react-native");
    return <Text>{`map:${title}`}</Text>;
  },
}));
jest.mock("./stay-image-gallery", () => ({ StayImageGallery: () => null }));
jest.mock("./stay-review-sheet", () => ({
  StayReviewSheet: ({ open }: { open: boolean }) => (open ? <MockText>review-sheet-open</MockText> : null),
}));
jest.mock("./stay-action-panel", () => ({
  StayActionSheet: (props: { open: boolean; initialMode?: string; initialUnitId?: string; initialLookId?: string }) =>
    props.open ? (
      <MockText>{`sheet:${props.initialMode}:${props.initialUnitId ?? "none"}:${props.initialLookId ?? "none"}`}</MockText>
    ) : null,
}));
jest.mock("@vsolve/mobile-ui", () => {
  const actual = jest.requireActual("@vsolve/mobile-ui");
  const { Text } = jest.requireActual("react-native");
  return {
    ...actual,
    PhotoViewer: ({ photos, index }: { photos: unknown[]; index: number }) => (
      <Text>{`viewer:${photos.length}:${index}`}</Text>
    ),
  };
});

let client: QueryClient;

async function renderScreen(property: StayProperty, params: Record<string, string> = {}) {
  mockProp = property;
  mockParams = params;
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = await render(
    <QueryClientProvider client={client}>
      <StayDetailScreen slug="demo-pg" />
    </QueryClientProvider>,
  );
  await screen.findByText("Room types");
  return view;
}

function twoRooms(overrides: Partial<StayProperty> = {}): StayProperty {
  const base = mockProperty(overrides);
  const first = base.units[0];
  return {
    ...base,
    units: [
      { ...first, id: "unit-1", name: "Double sharing", custom_features: ["Balcony"] },
      {
        ...first,
        id: "unit-2",
        name: "Single room",
        sharing_count: 1,
        max_guests: 1,
        nightly_rate_paise: 1_500_000,
        prices: [{ period: "MONTH", amount_paise: 1_500_000 }],
        deposit_paise: 500_000,
        custom_features: ["Attached bath"],
      },
    ],
  } as StayProperty;
}

afterEach(() => client.clear());

describe("StayDetailScreen", () => {
  it("shows each room with its own price, deposit and facilities", async () => {
    await renderScreen(twoRooms());
    expect(screen.getByText("Balcony")).toBeTruthy();
    expect(screen.getByText("Attached bath")).toBeTruthy();
    expect(screen.getByText(/15,000/)).toBeTruthy();
    expect(screen.getByText(/Deposit/)).toBeTruthy();
    expect(screen.getAllByText(/9,000/).length).toBeGreaterThan(0);
  });

  it("opens the sheet on the room whose Enquire was pressed", async () => {
    await renderScreen(twoRooms());
    const buttons = screen.getAllByText("Enquire");
    // Each room keeps its own enquiry action in the property content.
    await fireEvent.press(buttons[1]);
    expect(screen.getByText(/^sheet:enquire:unit-2:/)).toBeTruthy();
  });

  it("opens the Visit tab from a ?action=visit link", async () => {
    await renderScreen(twoRooms({ visits_offered: true }), { action: "visit" });
    expect(screen.getByText(/^sheet:visit:/)).toBeTruthy();
  });

  it("selects the room from a ?room= link", async () => {
    await renderScreen(twoRooms(), { room: "unit-2" });
    const buttons = screen.getAllByText("Enquire");
    await fireEvent.press(buttons[buttons.length - 1]);
    expect(screen.getByText(/^sheet:enquire:unit-2:/)).toBeTruthy();
  });

  it("opens the review sheet from ?review=1 only when the guest can review", async () => {
    await renderScreen(twoRooms({ can_review: true }), { review: "1" });
    expect(screen.getByText("review-sheet-open")).toBeTruthy();
    client.clear();
    await renderScreen(twoRooms({ can_review: false }), { review: "1" });
    expect(screen.queryByText("review-sheet-open")).toBeNull();
  });

  it("keeps Contact Owner available for the selected room when visits are disabled", async () => {
    await renderScreen(twoRooms({ visits_offered: false }), { room: "unit-2" });
    expect(screen.getAllByText("Enquire")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Visit" })).toBeDisabled();
    expect(screen.queryByText(/^sheet:visit/)).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Contact Owner" }));
    expect(screen.getByText(/^sheet:enquire:unit-2:/)).toBeTruthy();
  });

  it("opens the visit sheet from the property bar when visits are offered", async () => {
    await renderScreen(twoRooms({ visits_offered: true }), { room: "unit-1" });
    await fireEvent.press(screen.getByRole("button", { name: "Visit" }));
    expect(screen.getByText(/^sheet:visit:unit-1:/)).toBeTruthy();
  });

  it("shows the review action for an eligible customer and opens its dialog", async () => {
    await renderScreen(twoRooms({ can_review: true }));
    await fireEvent.press(screen.getByText("Write a review"));
    expect(screen.getByText("review-sheet-open")).toBeTruthy();
    client.clear();
    await renderScreen(twoRooms({ can_review: false }));
    expect(screen.queryByText("Write a review")).toBeNull();
  });

  it("lists visiting hours when offered", async () => {
    const property = twoRooms({
      visits_offered: true,
      visit_slots: [{ id: "s1", weekday: 0, start_time: "10:00:00", end_time: "12:00:00" }],
    } as Partial<StayProperty>);
    await renderScreen(property);
    expect(screen.getByText("Monday")).toBeTruthy();
  });

  it("shows custom amenities", async () => {
    await renderScreen(twoRooms({ custom_amenities: ["Rooftop garden"] } as Partial<StayProperty>));
    expect(screen.getByText("Rooftop garden")).toBeTruthy();
  });

  it("draws the area map only when the stay has coordinates", async () => {
    await renderScreen(twoRooms());
    expect(screen.queryByText(/^map:/)).toBeNull();
    client.clear();
    await renderScreen(twoRooms({ area_latitude: "17.4", area_longitude: "78.3" } as Partial<StayProperty>));
    await waitFor(() => expect(screen.getByText(/^map:/)).toBeTruthy());
  });

  it("waits for Show more reviews, follows the cursor and skips duplicate reviews", async () => {
    const latest = { id: "r1", rating: 5, comment: "Nice", customer_name: "Asha", image_urls: [] };
    const property = twoRooms({ reviews: [latest], review_count: 3 } as unknown as Partial<StayProperty>);
    mockReviews.mockResolvedValueOnce({ next: "https://example.org/?cursor=older", results: [latest, { ...latest, id: "r2", comment: "Quiet" }] })
      .mockResolvedValueOnce({ next: null, results: [{ ...latest, id: "r3", comment: "Clean" }] });
    await renderScreen(property);
    expect(mockReviews).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText("Show more reviews"));
    expect(await screen.findByText("Quiet")).toBeTruthy();
    expect(screen.getAllByText("Nice")).toHaveLength(1);
    await fireEvent.press(screen.getByText("Show more reviews"));
    expect(await screen.findByText("Clean")).toBeTruthy();
    expect(mockReviews).toHaveBeenLastCalledWith(property.id, "older");
    expect(screen.queryByText("Show more reviews")).toBeNull();
  });

  it("opens a review photo in the viewer", async () => {
    const property = twoRooms({
      reviews: [
        { id: "r1", rating: 5, comment: "Nice", customer_name: "Asha", image_urls: ["https://x/a.jpg", "https://x/b.jpg"] },
      ],
    } as unknown as Partial<StayProperty>);
    await renderScreen(property);
    await fireEvent.press(screen.getByLabelText("Open guest photo 2 of 2"));
    expect(screen.getByText("viewer:2:1")).toBeTruthy();
  });
});
