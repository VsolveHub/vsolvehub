import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render } from "@testing-library/react-native";

import { noRefundDue, refundDetail, refundSummary, tracking } from "@/features/payment/refund-fixtures";

import { group, money, unit, unitLine } from "../fixtures";
import { GroupDetail } from "./group-detail";

const mockCancel = jest.fn();
let mockGroupQuery: Record<string, unknown> = {};
let mockRefunds = tracking();

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }),
  Link: ({ children }: { children: unknown }) => children,
}));

jest.mock("react-native-safe-area-context", () => ({
  ...jest.requireActual("react-native-safe-area-context"),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("lottie-react-native", () => () => null);
jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn(() => Promise.resolve(true)) }));
jest.mock("./visit-start-code", () => ({ VisitStartCode: () => null }));

const mockHandlePay = jest.fn();
let mockPaymentState = "ready";

jest.mock("@/features/payment/use-booking-payment", () => ({
  useBookingPayment: () => ({
    handlePay: mockHandlePay,
    isPaying: false,
    payError: null,
    state: mockPaymentState,
    box: { ready: true, preview: { to_pay_paise: 32800 } },
    reference: { kind: "CHECKOUT", reference_id: "checkout-1" },
    profileDialog: null,
  }),
}));
jest.mock("@/features/payment/view/pay-box", () => ({ PayBox: () => null }));

let mockCartItems: { id: string }[] = [];
jest.mock("@/features/checkout/queries", () => ({
  useCart: () => ({ data: { version: 3, items: mockCartItems }, isPending: false }),
}));
jest.mock("@/features/booking/view/cancellation-ladder", () => ({ CancellationLadder: () => null }));

// The visit read the top card and the next-step bar use. Unset, nothing is read.
let mockVisit: Record<string, unknown> | undefined;
jest.mock("@/features/visit/queries", () => {
  const actual = jest.requireActual("@/features/visit/queries");
  const query = (bookingId: string | null) => ({
    queryKey: ["visit", bookingId],
    queryFn: () => Promise.resolve(mockVisit),
    enabled: mockVisit !== undefined,
  });
  const { useQuery } = jest.requireActual("@tanstack/react-query");
  return { ...actual, visitQuery: query, useVisit: (bookingId: string | null) => useQuery(query(bookingId)) };
});
jest.mock("@/features/ratings/queries", () => ({
  ...jest.requireActual("@/features/ratings/queries"),
  ratingsQuery: (_subject: string, id: string) => ({
    queryKey: ["ratings", id],
    queryFn: () => Promise.resolve({ can_rate: false }),
  }),
}));

// The rating questions have their own tests; here only whether the page asks, and about which visit.
jest.mock("@/features/ratings/view/service-feedback-dialog", () => {
  const { Text } = jest.requireActual("react-native");
  return { ServiceFeedbackDialog: ({ id }: { id: string }) => <Text>{`Rating questions for ${id}`}</Text> };
});

jest.mock("@/features/payment/refund-queries", () => ({ useBookingRefunds: () => mockRefunds }));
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
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <GroupDetail groupId={data.id} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockCancel.mockClear();
  mockRefunds = tracking();
  mockCartItems = [];
  mockVisit = undefined;
});

test("searching: names the service, says when we stop trying, and offers no fake status or refresh", async () => {
  const view = await showing(
    group({ status: "CONFIRMED", created_at: minutesFromNow(-1), expires_at: minutesFromNow(4) }),
  );

  // The page title, the visit card and the payment line all name the service.
  expect(view.getAllByText("Fan installation")).toHaveLength(3);
  expect(view.getByRole("header", { name: "Finding your professional" })).toBeTruthy();
  expect(view.getByText(/We'll keep trying until/)).toBeTruthy();
  expect(view.getByText("Not charged yet — you pay once a professional is found.")).toBeTruthy();
  // No tracker, stepper or timeline: the status card says where things are (owner decision).
  expect(view.queryByText("Requested")).toBeNull();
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
  expect(view.getByText("See cancellation fees")).toBeTruthy();
});

describe("Pay now goes straight to Razorpay", () => {
  const payable = () =>
    group({ status: "PAYMENT_PENDING", recovery_action: "PAYMENT_REQUIRED", units: [unit({ status: "PAYMENT_PENDING" })] });

  beforeEach(() => {
    mockHandlePay.mockClear();
    mockPaymentState = "ready";
  });

  test("once the hold has ended, Pay is gone and the screen says so", async () => {
    const view = await showing(
      group({
        status: "PAYMENT_PENDING",
        recovery_action: "PAYMENT_REQUIRED",
        units: [unit({ status: "PAYMENT_PENDING", state_deadline: minutesFromNow(-1) })],
      }),
    );

    expect(view.getByText(/The hold on your professional ended before payment/)).toBeTruthy();
    expect(view.queryByText("Pay now")).toBeNull();
    expect(view.queryByText(/Held for you for/)).toBeNull();
  });

  test("tapping Pay now pays from this page, with no payment page in between", async () => {
    const view = await showing(payable());

    await fireEvent.press(view.getByText("Pay now"));

    expect(mockHandlePay).toHaveBeenCalledTimes(1);
  });

  test("while a payment is being confirmed there is no Pay button", async () => {
    mockPaymentState = "confirming";
    const view = await showing(payable());

    expect(view.getByText("Confirming your payment…")).toBeTruthy();
    expect(view.getByText("Do not pay again.")).toBeTruthy();
    expect(view.queryByText("Pay now")).toBeNull();
  });

  test("an unclear outcome points to the payment details instead of Pay", async () => {
    mockPaymentState = "check";
    const view = await showing(payable());

    expect(view.getByText("Payment details")).toBeTruthy();
    expect(view.queryByText("Pay now")).toBeNull();
  });

  test("a failed payment offers to try again, without claiming no money moved", async () => {
    mockPaymentState = "not-charged";
    const view = await showing(payable());

    expect(
      view.getByText("That payment did not go through. If money left your account, it will be returned to you."),
    ).toBeTruthy();
    expect(view.queryByText(/not been charged/)).toBeNull();
    expect(view.getByText("Try again")).toBeTruthy();
  });
});

test("the title and lines leave out a quantity the label already carries", async () => {
  const view = await showing(
    group({ units: [unit({ lines: [unitLine({ label: "Cupboard / Hinge Repair x 1", quantity: 1 })] })] }),
  );

  expect(view.queryByText(/x 1/)).toBeNull();
  expect(view.getAllByText("Cupboard / Hinge Repair").length).toBeGreaterThan(0);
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
          professional: { display_name: "Ravi Kumar", headline: "Carpenter", experience_band: "", experience_years: 6 },
        }),
      ],
    }),
  );

  expect(view.getByText(/You're booked for/)).toBeTruthy();
  expect(view.getByText(/Ravi Kumar will arrive between/)).toBeTruthy();
  // The payment card's chip; there is no tracker any more.
  expect(view.getAllByText("Paid")).toHaveLength(1);
  expect(view.queryByLabelText(/^Step \d of \d$/)).toBeNull();
  expect(view.getByText("View receipt")).toBeTruthy();
  expect(view.getByText("Visit details")).toBeTruthy();
  expect(view.queryByText("Track this visit")).toBeNull();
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

describe("the refund of a cancelled booking", () => {
  const cancelled = () => unit({ status: "CANCELLED", booking_id: "booking-1", booking_status: "CANCELLED" });
  const cancelledBooking = () =>
    group({ status: "CANCELLED", recovery_action: "NONE", order_id: "order-1", units: [cancelled()] });

  test("shows by itself, and Paid is gone", async () => {
    mockRefunds = tracking({ summary: refundSummary(refundDetail()) });
    const view = await showing(cancelledBooking());

    expect(view.getByRole("header", { name: "Refund in progress" })).toBeTruthy();
    expect(view.getByText("Usually takes 5–7 working days.")).toBeTruthy();
    expect(view.getByText("Refresh")).toBeTruthy();
    expect(view.queryByText("Paid")).toBeNull();
  });

  test("does not say Paid while the refund is still being read", async () => {
    mockRefunds = tracking({ isPending: true });
    const view = await showing(cancelledBooking());

    expect(view.queryByText("Paid")).toBeNull();
  });

  test("offers a retry when the refund cannot be read", async () => {
    const refetch = jest.fn(() => Promise.resolve());
    mockRefunds = tracking({ isError: true, refetch });
    const view = await showing(cancelledBooking());

    expect(view.getByText("We could not load your refund details")).toBeTruthy();
    await fireEvent.press(view.getByText("Try again"));
    expect(refetch).toHaveBeenCalled();
  });

  test("names the cancelled visit and leaves the other one Paid", async () => {
    mockRefunds = tracking({ summary: refundSummary(refundDetail(), noRefundDue("fu-2")) });
    const view = await showing(
      group({
        status: "BOOKED",
        recovery_action: "NONE",
        order_id: "order-1",
        units: [cancelled(), unit({ id: "fu-2", status: "BOOKED", booking_id: "booking-2", booking_status: "CONFIRMED" })],
      }),
    );

    expect(view.getByText(/^Visit 1 · /)).toBeTruthy();
    expect(view.queryByText(/^Visit 2 · /)).toBeNull();
    expect(view.getAllByText("Paid")).toHaveLength(1);
  });
});

test("expired: says so plainly, offers a way on, and shows no tracker", async () => {
  const view = await showing(group({ status: "EXPIRED", recovery_action: "NONE" }));

  // Names neither cause: a search that ran out and a hold that ended unpaid both end here.
  expect(view.getByText("This booking expired")).toBeTruthy();
  expect(view.queryByText("Requested")).toBeNull();
  expect(view.queryByText("Cancel booking")).toBeNull();
});

describe("an unpaid booking that ended offers to book it again", () => {
  test("with its services still in the cart: Pick a new time, not Reschedule or Browse", async () => {
    mockCartItems = [{ id: "line-1" }];
    const view = await showing(group({ status: "EXPIRED", recovery_action: "NONE" }));

    expect(view.getByText("Pick a new time")).toBeTruthy();
    expect(view.getByText("Same service and address. Nothing is charged until you confirm.")).toBeTruthy();
    expect(view.queryByText("Browse services")).toBeNull();
    expect(view.queryByText(/Reschedule/)).toBeNull();
  });

  test("with the cart emptied since: there is nothing to book again, so Browse services", async () => {
    mockCartItems = [];
    const view = await showing(group({ status: "FAILED", recovery_action: "NONE" }));

    expect(view.getByText("Browse services")).toBeTruthy();
    expect(view.queryByText("Pick a new time")).toBeNull();
  });

  test("a paid booking that ended points to its receipt instead", async () => {
    mockCartItems = [{ id: "line-1" }];
    const view = await showing(group({ status: "CANCELLED", recovery_action: "NONE", order_id: "order-1" }));

    expect(view.queryByText("Pick a new time")).toBeNull();
    expect(view.getAllByText("View receipt").length).toBeGreaterThan(0);
  });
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

describe("work reported done", () => {
  const paidAt = (bookingStatus: "COMPLETION_SUBMITTED" | "DISPUTED") =>
    group({
      status: "BOOKED",
      recovery_action: "NONE",
      order_id: "order-1",
      units: [
        unit({
          status: "BOOKED",
          booking_id: "booking-1",
          booking_status: bookingStatus,
          professional: { display_name: "Ravi Kumar", headline: "Carpenter", experience_band: "", experience_years: 6 },
        }),
      ],
    });

  test("says Work finished with the server's times, never You're booked, and the bar leads to the answer", async () => {
    mockVisit = {
      id: "booking-1",
      status: "COMPLETION_SUBMITTED",
      partner_display_name: "Ravi Kumar",
      customer_choice_until: null,
      more_time: { pending: null, arriving_by: null },
      completion: {
        submitted_at: "2026-09-01T09:22:00.000Z",
        responds_by: "2026-09-02T09:22:00.000Z",
        outcomes: [],
        notes: "",
      },
    };
    const view = await showing(paidAt("COMPLETION_SUBMITTED"));

    expect(await view.findByText(/^Work finished at /)).toBeTruthy();
    expect(view.getByText(/Ravi Kumar marked the job done\. Auto-confirms /)).toBeTruthy();
    expect(view.queryByText(/You're booked/)).toBeNull();
    expect(view.getByLabelText("Check Ravi Kumar's work & confirm")).toBeTruthy();
    // The chip sits beside the service name in the card header.
    // The page title and the card header both name the service.
    expect(view.getAllByRole("header", { name: "Fan installation" })).toHaveLength(2);
    expect(view.getByText("Check work")).toBeTruthy();
  });

  test("says Work finished from the group read alone while the visit loads", async () => {
    const view = await showing(paidAt("COMPLETION_SUBMITTED"));

    expect(view.getByText("Work finished")).toBeTruthy();
    expect(view.getByLabelText("Check Ravi Kumar's work & confirm")).toBeTruthy();
  });

  test("says We're looking into it once the customer reported a problem", async () => {
    const view = await showing(paidAt("DISPUTED"));

    expect(view.getByText("We're looking into it")).toBeTruthy();
    expect(view.queryByText(/You're booked/)).toBeNull();
  });
});

describe("rating on the booking page", () => {
  const completedGroup = () =>
    group({
      status: "COMPLETED",
      recovery_action: "NONE",
      order_id: "order-1",
      units: [unit({ status: "COMPLETED", booking_id: "booking-1", booking_status: "COMPLETED" })],
    });

  test("a completed visit is asked about, as on the website", async () => {
    // The finished visit is read first, because its V Coins come before the rating (none here).
    mockVisit = {
      id: "booking-1",
      status: "COMPLETED",
      partner_display_name: "Ravi Kumar",
      customer_choice_until: null,
      more_time: { pending: null, arriving_by: null },
      completion: null,
      coins_reward: null,
    };
    const view = await showing(completedGroup());

    expect(await view.findByText("Rating questions for booking-1")).toBeTruthy();
  });

  test("the rating waits while the finished visit's coins are still unknown", async () => {
    const view = await showing(completedGroup());

    expect(view.queryByText(/Rating questions/)).toBeNull();
  });

  test("a visit not yet done is not asked about", async () => {
    const view = await showing(
      group({
        status: "BOOKED",
        recovery_action: "NONE",
        order_id: "order-1",
        units: [unit({ status: "BOOKED", booking_id: "booking-1", booking_status: "CONFIRMED" })],
      }),
    );

    expect(view.queryByText(/Rating questions/)).toBeNull();
  });
});
