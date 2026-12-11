import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";

import type { StayProperty } from "../model";
import { partnerStayPropertyAction } from "../queries";
import { PropertyCard } from "./property-card";

jest.mock("../queries", () => ({ partnerStayPropertyAction: jest.fn() }));

const live = {
  id: "property",
  title: "Lakeview",
  location_text: "Hyderabad",
  price_period: "MONTH",
  listing_status: "LIVE",
  moderation_status: "APPROVED",
  units: [{ id: "single", name: "Single Room", nightly_rate_paise: 850000, quantity: 2, available_count: 2 }],
  media: [],
} as unknown as StayProperty;

async function renderCard(property: StayProperty) {
  const handlers = {
    onEditDetails: jest.fn(),
    onManageRooms: jest.fn(),
    onVisitingHours: jest.fn(),
    onManagePhotos: jest.fn(),
  };
  await render(
    <QueryClientProvider client={new QueryClient()}>
      <PropertyCard property={property} {...handlers} />
    </QueryClientProvider>,
  );
  return handlers;
}

it("shows Rooms, and the other actions under Manage", async () => {
  const handlers = await renderCard(live);
  await fireEvent.press(screen.getByText("Rooms"));
  expect(handlers.onManageRooms).toHaveBeenCalledWith(live);
  expect(screen.queryByText("Edit details")).toBeNull();

  await fireEvent.press(screen.getByText("Manage"));
  expect(screen.getByText("Pause")).toBeTruthy();
  await fireEvent.press(screen.getByText("Edit details"));
  expect(handlers.onEditDetails).toHaveBeenCalledWith(live);
  expect(screen.queryByText("Archive")).toBeNull();
});

it("pauses from the menu", async () => {
  jest.mocked(partnerStayPropertyAction).mockResolvedValue(live);
  await renderCard(live);
  await fireEvent.press(screen.getByText("Manage"));
  await fireEvent.press(screen.getByText("Pause"));
  expect(partnerStayPropertyAction).toHaveBeenCalledWith("property", "pause");
});

it("offers only Restore on an archived property", async () => {
  await renderCard({ ...live, listing_status: "ARCHIVED" });
  expect(screen.getByText("Restore")).toBeTruthy();
  expect(screen.queryByText("Manage")).toBeNull();
});

it("opens a photo full screen with its counter and closes it again", async () => {
  const media = [
    { id: "a", url: "https://x/a.jpg", display_order: 0 },
    { id: "b", url: "https://x/b.jpg", display_order: 1 },
  ];
  await renderCard({ ...live, media } as unknown as StayProperty);
  await fireEvent.press(screen.getByLabelText("Open photo 1 of 2 full screen"));
  expect(screen.getByLabelText("Close photos")).toBeTruthy();
  expect(screen.getAllByText("1 / 2").length).toBeGreaterThan(0);
  await fireEvent.press(screen.getByLabelText("Show photo 2"));
  expect(screen.getAllByText("2 / 2").length).toBeGreaterThan(0);
});
