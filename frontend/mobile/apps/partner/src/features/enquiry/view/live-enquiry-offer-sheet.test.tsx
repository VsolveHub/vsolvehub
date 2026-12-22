import { fireEvent, render } from "@testing-library/react-native";
import { I18nProvider } from "@vsolve/mobile-ui";

import { catalogs } from "../../../i18n/catalogs";
import { LiveEnquiryOfferSheet, pickLiveEnquiryOffer } from "./live-enquiry-offer-sheet";

const mockPush = jest.fn();
let mockPathname = "/home";
jest.mock("expo-router", () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({ push: mockPush, replace: jest.fn() }),
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
const mockCancelAlert = jest.fn();
jest.mock("@/features/job-alerts/native", () => ({
  cancelJobAlert: (key: string) => mockCancelAlert(key),
  hasNativeJobAlerts: () => true,
}));
jest.mock("@/features/notifications/use-offer-ringtone", () => ({
  useOfferRingtone: () => ({ silenced: false, silence: jest.fn() }),
}));

const mockAccept = jest.fn();
const mockDecline = jest.fn();
let mockRows: unknown[] = [];
jest.mock("../queries", () => ({
  usePartnerEnquiries: () => ({ data: { pages: [{ results: mockRows }] }, refetch: jest.fn() }),
  useAcceptEnquiry: () => ({ mutate: mockAccept, isPending: false, isError: false, error: null }),
  useDeclineEnquiry: () => ({ mutate: mockDecline, isPending: false, isError: false, error: null }),
  isSlotsExhausted: () => false,
  isEnquiryExpired: () => false,
}));

function row(id: string, respondsBy: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    status: "INVITED",
    service_name: "Deep cleaning",
    approximate_area: "Kondapur",
    responds_by: respondsBy,
    fixed_visit_start: "2099-01-02T04:30:00Z",
    fixed_visit_duration_minutes: 60,
    fixed_visit_earning_paise: 45_000,
    ...extra,
  };
}

function renderSheet() {
  return render(
    <I18nProvider locale="en-IN" catalog={catalogs["en-IN"]}>
      <LiveEnquiryOfferSheet />
    </I18nProvider>,
  );
}

describe("pickLiveEnquiryOffer", () => {
  it("picks the offer that runs out first and skips hidden, answered and past ones", () => {
    const rows = [
      row("late", "2099-01-01T12:00:00Z"),
      row("soon", "2099-01-01T10:00:00Z"),
      row("hidden", "2099-01-01T09:00:00Z"),
      row("accepted", "2099-01-01T08:00:00Z", { status: "ACCEPTED" }),
      row("past", "2000-01-01T08:00:00Z"),
    ] as never[];
    expect(pickLiveEnquiryOffer(rows, new Set(["hidden"]))?.id).toBe("soon");
  });
});

describe("LiveEnquiryOfferSheet", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPathname = "/home";
    mockRows = [row("enq-1", "2099-01-01T10:00:00Z")];
  });

  it("rings over Home with the visit, the earning and a one-tap take", async () => {
    const { getByText } = await renderSheet();
    expect(getByText("New visit request")).toBeTruthy();
    expect(getByText("Deep cleaning")).toBeTruthy();
    expect(getByText("Take this visit")).toBeTruthy();
    expect(getByText("Pass on this one")).toBeTruthy();
  });

  it("takes the visit, clears the phone alert and opens the enquiry", async () => {
    mockAccept.mockImplementation((_arg: unknown, options: { onSuccess: () => void }) => options.onSuccess());
    const { getByText } = await renderSheet();
    await fireEvent.press(getByText("Take this visit"));
    expect(mockCancelAlert).toHaveBeenCalledWith("enq-1");
    expect(mockPush).toHaveBeenCalledWith("/work/enquiries/enq-1");
  });

  it("asks why before passing, then declines with the reason", async () => {
    mockDecline.mockImplementation((_arg: unknown, options: { onSuccess: () => void }) => options.onSuccess());
    const { getByText } = await renderSheet();
    await fireEvent.press(getByText("Pass on this one"));
    expect(getByText("Why pass?")).toBeTruthy();
    await fireEvent.press(getByText("Too far"));
    expect(mockDecline.mock.calls[0]?.[0]).toEqual({ reasonCode: "TOO_FAR" });
    expect(mockCancelAlert).toHaveBeenCalledWith("enq-1");
  });

  it("does not pop up on the enquiry's own screen or when nothing is open", async () => {
    mockPathname = "/work/enquiries/enq-1";
    const own = await renderSheet();
    expect(own.queryByText("Take this visit")).toBeNull();
    mockPathname = "/home";
    mockRows = [row("enq-2", "2000-01-01T10:00:00Z")];
    const none = await renderSheet();
    expect(none.queryByText("Take this visit")).toBeNull();
  });
});
