import { ApiRequestError } from "@vsolve/api-client";
import { fireEvent, render } from "@testing-library/react-native";
import type { ReactElement } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { enquiryDetail, planVisit } from "@/features/enquiry/fixtures";

import { VisitScreen } from "./visit-screen";

const initialMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

const mockRouter = { push: jest.fn(), replace: jest.fn() };
const mockComplete = { mutate: jest.fn(), reset: jest.fn(), isPending: false, error: null };
const mockNoShow = { mutate: jest.fn(), reset: jest.fn(), isPending: false, error: null };
const mockEnquiry = {
  data: undefined as unknown,
  error: null as unknown,
  isPending: false,
  isError: false,
  isFetching: false,
  refetch: jest.fn(),
};
const mockEnquiryArgs: unknown[][] = [];

jest.mock("@vsolve/query/native", () => ({
  describeError: () => ({ title: "Something went wrong", message: "Try again soon.", severity: "error" }),
  useServerCountdown: () => null,
}));

jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
}));

jest.mock("@/features/enquiry/queries", () => ({
  isEnquiryForbidden: (error: unknown) =>
    error instanceof Error && "status" in error && ((error as { status: number }).status === 403 || (error as { status: number }).status === 404),
  usePartnerEnquiry: (...args: unknown[]) => {
    mockEnquiryArgs.push(args);
    return mockEnquiry;
  },
}));

jest.mock("@/features/visit/queries", () => ({
  useCompleteVisit: () => mockComplete,
  useReportCustomerNoShow: () => mockNoShow,
  useConfirmVisitArrivalWithCode: () => ({ mutate: jest.fn(), reset: jest.fn(), isPending: false, error: null }),
}));

function renderScreen(ui: ReactElement) {
  return render(<SafeAreaProvider initialMetrics={initialMetrics}>{ui}</SafeAreaProvider>);
}

function showEnquiry(data: unknown) {
  mockEnquiry.data = data;
  mockEnquiry.error = null;
  mockEnquiry.isPending = false;
  mockEnquiry.isError = false;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockEnquiryArgs.length = 0;
});

test("watches the held visit and shows the loading copy", async () => {
  mockEnquiry.isPending = true;
  const view = await renderScreen(<VisitScreen invitationId="invite-1" />);
  expect(view.getByText("Loading your visit…")).toBeTruthy();
  expect(mockEnquiryArgs[0]).toEqual(["invite-1", true, { watchHeldVisit: true }]);
});

test("a visit on another account offers Work", async () => {
  mockEnquiry.isPending = false;
  mockEnquiry.isError = true;
  mockEnquiry.data = undefined;
  mockEnquiry.error = new ApiRequestError(404, {
    code: "not_found",
    message: "Not found.",
    details: {},
    retryable: false,
    request_id: "req-1",
  });
  const view = await renderScreen(<VisitScreen invitationId="invite-1" />);
  expect(view.getByText("This visit is not on your account")).toBeTruthy();
  await fireEvent.press(view.getByRole("button", { name: "Open Work" }));
  expect(mockRouter.replace).toHaveBeenCalledWith("/work");
});

test("no plan visit sends the partner back to the enquiry", async () => {
  showEnquiry(enquiryDetail({ archetype: "A5_CUSTOM_PROJECT", site_visits: [] }));
  const view = await renderScreen(<VisitScreen invitationId="invite-1" />);
  expect(view.getByText("No visit booked yet")).toBeTruthy();
  await fireEvent.press(view.getByRole("button", { name: "Choose a time" }));
  expect(mockRouter.replace).toHaveBeenCalledWith(`/work/enquiries/${enquiryDetail().id}`);
  expect(view.getByText("View enquiry details")).toBeTruthy();
});

test("finishing the visit asks for confirmation first", async () => {
  showEnquiry(
    enquiryDetail({
      archetype: "A5_CUSTOM_PROJECT",
      site_visits: [planVisit({ status: "IN_PROGRESS", arrival_confirmed_at: "2026-08-18T04:35:00Z" })],
    }),
  );
  const view = await renderScreen(<VisitScreen invitationId="invite-1" />);
  await fireEvent.press(view.getByRole("button", { name: "Finish the visit" }));
  expect(mockComplete.mutate).not.toHaveBeenCalled();
  expect(view.getByText("Finish this visit")).toBeTruthy();
});
