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
  await fireEvent.press(screen.getByText("Rooms"));
  expect(onManageRooms).toHaveBeenCalledWith(property);
  await fireEvent.press(screen.getByText("Edit details"));
  expect(onEditDetails).toHaveBeenCalledWith(property);
});
