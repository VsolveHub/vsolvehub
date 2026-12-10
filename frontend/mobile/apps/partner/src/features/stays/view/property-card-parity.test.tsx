import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { PropertyCard } from "./property-card";
import type { StayProperty } from "../model";

jest.mock("../queries", () => ({ partnerStayPropertyAction: jest.fn() }));
it("retains property actions when using the website's card layout", async () => {
  const onManageRooms = jest.fn();
  const onEditDetails = jest.fn();
  const property = { id: "property", title: "Lakeview", location_text: "Hyderabad", listing_status: "DRAFT", moderation_status: "DRAFT", units: [{ id: "single", name: "Single Room", nightly_rate_paise: 850000, quantity: 2, available_count: 2 }], media: [] } as StayProperty;
  const client = new QueryClient();
  await render(<QueryClientProvider client={client}><PropertyCard property={property} onManageRooms={onManageRooms} onEditDetails={onEditDetails} onVisitingHours={jest.fn()} /></QueryClientProvider>);
  expect(screen.getByText(/2 of 2 rooms available/)).toBeTruthy();
  // A draft's one clear next step is Publish; everything else lives under Manage.
  expect(screen.getByText("Publish")).toBeTruthy();
  await fireEvent.press(screen.getByText("Manage"));
  await fireEvent.press(screen.getByText("Room types & rooms"));
  expect(onManageRooms).toHaveBeenCalledWith(property);
  await fireEvent.press(screen.getByText("Manage"));
  await fireEvent.press(screen.getByText("Edit details"));
  expect(onEditDetails).toHaveBeenCalledWith(property);
});

it("opens a photo full screen with its counter and closes it again", async () => {
  const property = { id: "p2", title: "Lakeview", listing_status: "LIVE", moderation_status: "APPROVED", units: [], media: [{ id: "a", url: "https://x/a.jpg", display_order: 0 }, { id: "b", url: "https://x/b.jpg", display_order: 1 }] } as unknown as StayProperty;
  await render(<QueryClientProvider client={new QueryClient()}><PropertyCard property={property} onManageRooms={jest.fn()} onEditDetails={jest.fn()} onVisitingHours={jest.fn()} /></QueryClientProvider>);
  await fireEvent.press(screen.getByLabelText("Open photo 1 of 2 full screen"));
  expect(screen.getByLabelText("Close photos")).toBeTruthy();
  expect(screen.getAllByText("1 / 2").length).toBeGreaterThan(0);
  await fireEvent.press(screen.getByLabelText("Show photo 2"));
  expect(screen.getAllByText("2 / 2").length).toBeGreaterThan(0);
});
