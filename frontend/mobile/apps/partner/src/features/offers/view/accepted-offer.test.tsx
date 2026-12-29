import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react-native";
import { ToastProvider } from "@vsolve/mobile-ui";

import { offer, offerPage as mockOfferPage } from "../fixtures";
import { isAwaitingPayment, isOfferSettled, type Offer } from "../queries";
import { OfferInbox } from "./offer-inbox";

const mockRouter = { push: jest.fn(), replace: jest.fn() };
let mockPathname = "/work/offers";
jest.mock("expo-router", () => ({ useRouter: () => mockRouter, usePathname: () => mockPathname }));
jest.mock("@/features/job-alerts/native", () => ({ cancelJobAlert: jest.fn() }));

let mockOffer: Offer;
jest.mock("../queries", () => ({
  ...jest.requireActual("../queries"),
  usePartnerOffers: () => ({
    data: { pages: [mockOfferPage({ results: [mockOffer] })], pageParams: [""] },
    isPending: false,
    isError: false,
    isFetching: false,
    refetch: jest.fn(),
  }),
  useOfferCommand: () => ({ mutate: jest.fn(), isPending: false, isError: false }),
}));

const waiting = (overrides: Partial<Offer> = {}) =>
  offer({
    status: "COMMITTED",
    payment_due_at: new Date(Date.now() + 9 * 60_000).toISOString(),
    starts_at: "2026-08-03T10:00:00Z",
    server_now: "2026-08-03T09:00:00Z",
    ...overrides,
  });

const tree = () => (
  <QueryClientProvider client={new QueryClient()}>
    <ToastProvider>
      <OfferInbox />
    </ToastProvider>
  </QueryClientProvider>
);

beforeEach(() => {
  mockRouter.replace.mockClear();
  mockPathname = "/work/offers";
});

it("keeps watching an accepted offer only until it is paid", () => {
  expect(isOfferSettled(waiting())).toBe(false);
  expect(isOfferSettled(waiting({ booking_id: "b-1", payment_due_at: null }))).toBe(true);
  expect(isAwaitingPayment(offer({ status: "OFFERED" }))).toBe(false);
});

it("says to wait for payment, and drops the list's own refresh", async () => {
  mockOffer = waiting();
  await render(tree());
  expect(screen.getByText("Waiting for the customer to pay")).toBeTruthy();
  expect(screen.getByText("Do not travel yet")).toBeTruthy();
  expect(screen.getByText("Full address and customer number open after payment.")).toBeTruthy();
  expect(screen.queryByText("Refresh")).toBeNull();
});

it("says when the address of a later visit opens", async () => {
  mockOffer = waiting({ starts_at: "2026-08-05T10:00:00Z" });
  await render(tree());
  expect(screen.getByText(/2 hours before the visit/)).toBeTruthy();
});

it("opens the job when the customer pays, once the Partner is on this screen", async () => {
  mockOffer = waiting();
  const view = await render(tree());
  mockPathname = "/home";
  mockOffer = waiting({ booking_id: "b-1", payment_due_at: null });
  await view.rerender(tree());
  expect(mockRouter.replace).not.toHaveBeenCalled();
  mockPathname = "/work/offers";
  await view.rerender(tree());
  expect(mockRouter.replace).toHaveBeenCalledWith("/work/jobs/b-1");
});

it("does not jump to a job that was already paid when the list opened", async () => {
  mockOffer = waiting({ booking_id: "b-1", payment_due_at: null });
  await render(tree());
  expect(mockRouter.replace).not.toHaveBeenCalled();
});
