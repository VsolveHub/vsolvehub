import { fireEvent, render } from "@testing-library/react-native";

import { group, money, unit, unitLine } from "../fixtures";
import { GroupDetail } from "./group-detail";

const mockCancel = jest.fn();
let mockGroupQuery: Record<string, unknown> = {};

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }),
  Link: ({ children }: { children: unknown }) => children,
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("lottie-react-native", () => () => null);
jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn(() => Promise.resolve(true)) }));
jest.mock("./visit-start-code", () => ({ VisitStartCode: () => null }));

jest.mock("../queries", () => ({
  ...jest.requireActual("../queries"),
  useBookingGroup: () => mockGroupQuery,
  useCancelBookingGroup: () => ({ mutate: mockCancel, reset: jest.fn(), isPending: false, isError: false, error: null }),
}));

function minutesFromNow(minutes: number): string {
  return new Date(Date.now() + minutes * 60_000).toISOString();
}

function showing(data: ReturnType<typeof group>) {
  mockGroupQuery = { data, isPending: false, isError: false, error: null, refetch: jest.fn() };
  return render(<GroupDetail groupId={data.id} />);
}

beforeEach(() => mockCancel.mockClear());

test("searching: names the service, says when we stop trying, and offers no fake status or refresh", async () => {
  const view = await showing(
    group({ status: "CONFIRMED", created_at: minutesFromNow(-1), expires_at: minutesFromNow(4) }),
  );

  // The page title, the visit card and the payment line all name the service.
  expect(view.getAllByText("Fan installation")).toHaveLength(3);
  expect(view.getByRole("header", { name: "Finding your professional" })).toBeTruthy();
  expect(view.getByText(/We'll keep trying until/)).toBeTruthy();
  expect(view.getByText("Not charged yet — you pay once a professional is found.")).toBeTruthy();
  expect(view.getByText("Requested")).toBeTruthy();
  // The old screen said "Confirmed" while still looking, and asked to be refreshed by hand.
  expect(view.queryByText("Confirmed")).toBeNull();
  expect(view.queryByText("Refresh now")).toBeNull();
  expect(view.getByText("Booking ref #GROUP-1 · Tap to copy")).toBeTruthy();
});

test("pay: the professional is reserved, the hold counts down, and one Pay now is pinned", async () => {
  const view = await showing(
    group({
      status: "PAYMENT_PENDING",
      recovery_action: "PAYMENT_REQUIRED",
      units: [
        unit({
          status: "PAYMENT_PENDING",
          state_deadline: minutesFromNow(5),
          lines: [
            unitLine(),
            unitLine({ id: "top-up", kind: "MINIMUM_VISIT_ADJUSTMENT", label: "Minimum visit charge top-up", amount: money(0) }),
          ],
        }),
      ],
    }),
  );

  expect(view.getByRole("header", { name: "Professional found" })).toBeTruthy();
  expect(view.getByText(/Held for you for/)).toBeTruthy();
  expect(view.getByText("Professional reserved")).toBeTruthy();
  expect(view.getAllByText("Pay now")).toHaveLength(1);
  expect(view.queryByText("Minimum visit charge")).toBeNull();
});

test("booked: the real professional, when they arrive, paid and the receipt; no cancel or pay", async () => {
  const view = await showing(
    group({
      status: "BOOKED",
      order_id: "order-1",
      recovery_action: "NONE",
      units: [
        unit({
          status: "BOOKED",
          booking_id: "booking-1",
          booking_status: "CONFIRMED",
          professional: { display_name: "Ravi Kumar", headline: "Carpenter", experience_years: 6 },
        }),
      ],
    }),
  );

  expect(view.getByText(/You're booked for/)).toBeTruthy();
  expect(view.getByText(/Ravi Kumar will arrive between/)).toBeTruthy();
  // The tracker's done step and the payment card's chip.
  expect(view.getAllByText("Paid")).toHaveLength(2);
  expect(view.getByText("View receipt")).toBeTruthy();
  expect(view.getByText("Track this visit")).toBeTruthy();
  expect(view.queryByText("Cancel booking")).toBeNull();
  expect(view.queryByText("Pay now")).toBeNull();
});

test("held but not yet asked to pay: no Pay button until the server asks", async () => {
  const view = await showing(group({ status: "ALL_UNITS_HELD", recovery_action: "WAIT" }));

  expect(view.getByRole("header", { name: "Professional found" })).toBeTruthy();
  expect(view.queryByText("Pay now")).toBeNull();
});

test("a paid booking that was cancelled points to its receipt, not 'nothing has been charged'", async () => {
  const view = await showing(group({ status: "CANCELLED", recovery_action: "NONE", order_id: "order-1" }));

  expect(view.getByText("Booking cancelled")).toBeTruthy();
  expect(view.queryByText(/Nothing has been charged/)).toBeNull();
  expect(view.getAllByText("View receipt").length).toBeGreaterThan(0);
});

test("expired: says so plainly, offers a way on, and shows no tracker", async () => {
  const view = await showing(group({ status: "EXPIRED", recovery_action: "NONE" }));

  expect(view.getByText("No professional was free in time")).toBeTruthy();
  expect(view.getByText("Browse services")).toBeTruthy();
  expect(view.queryByText("Requested")).toBeNull();
  expect(view.queryByText("Cancel booking")).toBeNull();
});

test("cancelling needs a reason, then sends it with the note and the version the customer saw", async () => {
  const view = await showing(group({ status: "MATCHING", version: 7 }));

  await fireEvent.press(view.getByText("Cancel booking"));
  expect(view.getByText("Cancel this booking?")).toBeTruthy();
  expect(view.getByText("Choose a reason to continue.")).toBeTruthy();

  // No reason chosen yet: nothing is sent.
  const confirm = () => {
    const buttons = view.getAllByText("Cancel booking");
    return buttons[buttons.length - 1]!;
  };
  await fireEvent.press(confirm());
  expect(mockCancel).not.toHaveBeenCalled();

  await fireEvent.press(view.getByText("Pricing or budget concerns"));
  await fireEvent.changeText(view.getByPlaceholderText("Tell us what went wrong"), "Cheaper elsewhere");
  await fireEvent.press(confirm());

  expect(mockCancel).toHaveBeenCalledWith(
    { groupId: "group-1", expectedVersion: 7, reason: "PRICE", feedback: "Cheaper elsewhere" },
    expect.anything(),
  );
});

test("help for this booking is on the page", async () => {
  const view = await showing(group({ status: "MATCHING" }));

  expect(view.getByText("Need help with this booking?")).toBeTruthy();
});
