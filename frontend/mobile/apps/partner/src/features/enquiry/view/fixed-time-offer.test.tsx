import { fireEvent, render } from "@testing-library/react-native";
import { I18nProvider } from "@vsolve/mobile-ui";

import type { EnquiryRecord } from "@/features/enquiry/model/wire";

import { catalogs } from "../../../i18n/catalogs";
import { FixedTimeOffer } from "./fixed-time-offer";

jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn() }) }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@/features/job-alerts/native", () => ({ cancelJobAlert: jest.fn(), ringsEveryJobOffer: () => true }));
jest.mock("@/features/notifications/use-offer-ringtone", () => ({
  useOfferRingtone: () => ({ silenced: false, silence: jest.fn() }),
}));
const mockAccept = jest.fn();
jest.mock("@/features/enquiry/queries", () => ({
  useAcceptEnquiry: () => ({ mutate: mockAccept, isPending: false, isError: false, error: null }),
  useDeclineEnquiry: () => ({ mutate: jest.fn(), isPending: false, isError: false, error: null }),
  isSlotsExhausted: () => false,
  isEnquiryExpired: () => false,
  isKycRequired: () => false,
}));

const enquiry = {
  id: "enq-1",
  status: "INVITED",
  serviceName: "Shell and core completion with a very long name that must wrap on a small phone",
  approximateArea: "Kondapur",
  respondsBy: "2099-01-01T10:00:00Z",
  fixedVisitStart: "2099-01-02T04:30:00Z",
  fixedVisitDurationMinutes: 60,
  fixedVisitEarningPaise: 45_000,
  brief: [{ code: "scope", question: "Scope", value: "x".repeat(200) }],
} as unknown as EnquiryRecord;

function renderOffer() {
  return render(
    <I18nProvider locale="en-IN" catalog={catalogs["en-IN"]}>
      <FixedTimeOffer enquiry={enquiry} onMessage={jest.fn()} />
    </I18nProvider>,
  );
}

describe("FixedTimeOffer", () => {
  afterEach(() => jest.clearAllMocks());

  it("shows everything needed to decide, with Take then Pass", async () => {
    const { getByText } = await renderOffer();
    expect(getByText(/Shell and core completion/)).toBeTruthy();
    expect(getByText("Kondapur")).toBeTruthy();
    expect(getByText("More")).toBeTruthy();
    expect(getByText("Take this visit")).toBeTruthy();
    expect(getByText("Pass on this one")).toBeTruthy();
  });

  it("takes the visit in one tap and opens the location note from the area", async () => {
    const { getByText } = await renderOffer();
    await fireEvent.press(getByText("Take this visit"));
    expect(mockAccept).toHaveBeenCalled();
    await fireEvent.press(getByText("Kondapur"));
    expect(getByText("Location details")).toBeTruthy();
  });
});
