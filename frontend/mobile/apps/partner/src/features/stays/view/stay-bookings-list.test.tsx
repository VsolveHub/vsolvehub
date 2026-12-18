import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react-native";
import { StayBookingsList } from "./stay-bookings-list";

const mockAction = jest.fn();
jest.mock("../queries", () => ({
  fetchPartnerStayProperties: async () => [],
  fetchPartnerStayBookingsPage: async () => ({
    next: null,
    results: [
      {
        id: "hold-1",
        guest_name: "Ravi",
        source: "MANUAL",
        status: "BOOKED",
        phase: "UPCOMING",
        property_title: "Lakeview PG",
        room_number: "101",
        check_in: "2027-01-01",
        check_out: null,
        actions: ["set_move_out", "cancel"],
      },
    ],
  }),
  partnerStayBookingAction: (...args: unknown[]) => mockAction(...args),
}));
it("only shows server actions and confirms before cancelling an open-ended booking", async () => {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { gcTime: Infinity },
    },
  });
  await render(
    <QueryClientProvider client={client}>
      <StayBookingsList tab="current" />
    </QueryClientProvider>,
  );
  expect(await screen.findByText("Ravi")).toBeTruthy();
  expect(screen.getByText(/no move-out date/)).toBeTruthy();
  expect(screen.getByText("Set move-out")).toBeTruthy();
  expect(screen.queryByText("Complete stay")).toBeNull();
  await fireEvent.press(screen.getByText("Cancel booking"));
  expect(mockAction).not.toHaveBeenCalled();
  await fireEvent.press(screen.getAllByRole("button", { name: "Cancel booking" }).at(-1)!);
  await waitFor(() => expect(mockAction).toHaveBeenCalledWith("hold-1", "cancel", undefined));
  await cleanup();
  client.clear();
});
