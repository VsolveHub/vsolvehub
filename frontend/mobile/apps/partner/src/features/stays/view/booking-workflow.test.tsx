// Ported from frontend/apps/partner/features/stays/view/stay-bookings-list.test.tsx.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { AddBookingDialog } from "./stay-bookings-list";
import { canConfirmBooking, emptyBookingDraft, todayIso } from "./booking-fields";
import { dayAfter, IsoDateField } from "./booking-date";
import { roomsKey } from "../room-management-queries";

const mockCreate = jest.fn();
jest.mock("../queries", () => ({ createPartnerManualBooking: (body: unknown) => mockCreate(body) }));

const rooms = [
  { id: "closed", number: "100", status: "UNAVAILABLE" },
  { id: "shared", number: "101", status: "AVAILABLE", bed_count: 2 },
  { id: "taken", number: "102", status: "BOOKED" },
];
const properties = ["MONTH", "NIGHT"].map(period => ({
  id: period, title: period + " property", price_period: period, listing_status: "LIVE",
  units: [{ id: "u", name: "Twin", rooms }],
}));
const client = new QueryClient({ defaultOptions: {
  queries: { retry: false, gcTime: Infinity, staleTime: Infinity }, mutations: { gcTime: Infinity },
} });
afterEach(async () => { await cleanup(); client.clear(); jest.clearAllMocks(); });

async function mount(fixed = false) {
  client.setQueryData(roomsKey, properties);
  await render(<QueryClientProvider client={client}>
    <AddBookingDialog open onOpenChange={jest.fn()} propertyId={fixed ? "MONTH" : undefined}
      roomId={fixed ? "shared" : undefined} />
  </QueryClientProvider>);
  await fireEvent.changeText(screen.getByLabelText(/^Guest name/), "  Asha  ");
  await fireEvent.changeText(screen.getByLabelText(/^Guest mobile number/), "+91 90000 00001");
  await fireEvent.changeText(screen.getByLabelText(/^Note/), "  Gate 2  ");
}

it("starts a shared room on a single bed, saves the selected bed and refreshes availability", async () => {
  await mount(true);
  const refresh = jest.spyOn(client, "invalidateQueries");
  await fireEvent.press(screen.getByText("Bed A"));
  await fireEvent.press(screen.getByText("Bed B"));
  await fireEvent.press(screen.getByText("Save booking"));
  await waitFor(() => expect(mockCreate).toHaveBeenCalledWith({
    property_id: "MONTH", guest_name: "Asha", guest_phone: "9000000001", note: "Gate 2",
    room_id: "shared", bed: 2, check_in: todayIso(), check_out: null,
  }));
  await waitFor(() => expect(refresh).toHaveBeenCalledWith({ queryKey: ["partner-stays"] }));
  expect(refresh).toHaveBeenCalledWith({ queryKey: ["partner-stay-properties"] });
  refresh.mockRestore();
});

it("allows later bookings in occupied rooms and excludes switched-off rooms", async () => {
  await mount();
  await fireEvent.press(screen.getByText(/101 .* Twin/));
  expect(screen.getByText(/102 .*\(booked today\)/i)).toBeTruthy();
  expect(screen.queryByText(/100 .* Twin/)).toBeNull();
});

it("does not carry the open-ended monthly switch into a nightly property", async () => {
  await mount();
  await fireEvent(screen.getByLabelText("No move-out date yet"), "valueChange", true);
  await fireEvent.press(screen.getByText("MONTH property"));
  await fireEvent.press(screen.getByText("NIGHT property"));
  expect(screen.queryByText("No move-out date yet")).toBeNull();
  await fireEvent.press(screen.getByText("Save booking"));
  expect(mockCreate).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Move-out" })).toBeEnabled();
});

it("allows longer stays and disables the day before the earliest departure", async () => {
  const change = jest.fn();
  await render(<IsoDateField label="Move-out" value="2030-01-09" min="2030-01-09" onChange={change} />);
  await fireEvent.press(screen.getByRole("button", { name: "Move-out" }));
  expect(screen.getByRole("button", { name: "08/01/2030" })).toBeDisabled();
  await fireEvent.press(screen.getByRole("button", { name: "February 2030" }));
  await fireEvent.press(screen.getByRole("button", { name: "March 2030" }));
  await fireEvent.press(screen.getByRole("button", { name: "20/03/2030" }));
  expect(change).toHaveBeenCalledWith("2030-03-20");
  expect(dayAfter("2028-02-28")).toBe("2028-02-29");
  expect(dayAfter("2026-12-31")).toBe("2027-01-01");
});

it("requires valid dates and a bookable room for manual and visit bookings", () => {
  const draft = { ...emptyBookingDraft("2027-01-03"), roomId: "shared" };
  const options = [{ id: "shared", label: "101" }];
  expect(canConfirmBooking(draft, [], true)).toBe(false);
  expect(canConfirmBooking(draft, options, false)).toBe(false);
  expect(canConfirmBooking({ ...draft, openEnded: true }, options, false)).toBe(false);
  expect(canConfirmBooking({ ...draft, checkOut: draft.checkIn }, options, true)).toBe(false);
  expect(canConfirmBooking({ ...draft, checkOut: "2027-01-04" }, options, false)).toBe(true);
});
