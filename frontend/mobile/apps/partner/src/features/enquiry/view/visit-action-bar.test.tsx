import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { I18nProvider } from "@vsolve/mobile-ui";

import type { EnquiryRecord } from "@/features/enquiry/model/wire";

import { catalogs } from "../../../i18n/catalogs";
import type { VisitDayControls } from "./use-visit-day";
import { VisitActionBar } from "./visit-action-bar";

const mockPush = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const mockIsAvailable = jest.fn(() => Promise.resolve(true));
const mockShare = jest.fn((..._args: unknown[]) => Promise.resolve());
jest.mock("expo-sharing", () => ({
  isAvailableAsync: () => mockIsAvailable(),
  shareAsync: (...args: unknown[]) => mockShare(...args),
}));
const mockWrite = jest.fn();
jest.mock("expo-file-system", () => ({
  Paths: { cache: "cache" },
  File: function (_dir: string, name: string) {
    return { uri: `file:///cache/${name}`, create: jest.fn(), write: mockWrite };
  },
}));

const visit = {
  id: "abcdef12-0000-0000-0000-000000000000",
  status: "SCHEDULED",
  scheduled_for: "2026-12-22T02:30:00Z",
  duration_minutes: 60,
};

function controlsFor(overrides: Partial<Record<string, unknown>> = {}): VisitDayControls {
  return {
    visit,
    permissions: { canComplete: false, canEstimate: false, canReportCustomerNoShow: false },
    timing: null,
    pending: false,
    askingForCode: false,
    setAskingForCode: jest.fn(),
    canStartArrival: false,
    complete: { mutate: jest.fn(), isPending: false },
    noShow: { mutate: jest.fn(), isPending: false },
    ...overrides,
  } as unknown as VisitDayControls;
}

const enquiry = {
  serviceName: "Kitchen repair",
  approximateArea: "Madhapur",
  siteAddress: null,
} as unknown as EnquiryRecord;

function renderBar(controls: VisitDayControls, props: { estimateSubmitted?: boolean } = {}) {
  return render(
    <I18nProvider locale="en-IN" catalog={catalogs["en-IN"]}>
      <VisitActionBar controls={controls} enquiry={enquiry} estimateHref="/estimate" arrivalHref="/arrival" {...props} />
    </I18nProvider>,
  );
}

describe("VisitActionBar", () => {
  afterEach(() => jest.clearAllMocks());

  it("offers Add to my calendar on a scheduled visit with no other action, and shares the .ics file", async () => {
    const { getByText } = await renderBar(controlsFor());

    await fireEvent.press(getByText("Add to my calendar"));

    await waitFor(() => expect(mockShare).toHaveBeenCalled());
    expect(String(mockWrite.mock.calls[0]?.[0])).toContain("BEGIN:VCALENDAR");
    expect(mockShare.mock.calls[0]?.[0]).toBe("file:///cache/vsolve-visit-abcdef12.ics");
    expect(mockShare.mock.calls[0]?.[1]).toMatchObject({ mimeType: "text/calendar" });
  });

  it("shows an honest error when the phone cannot share the file", async () => {
    mockIsAvailable.mockResolvedValueOnce(false);
    const { getByText, findByText } = await renderBar(controlsFor());

    await fireEvent.press(getByText("Add to my calendar"));

    expect(await findByText("Something went wrong")).toBeTruthy();
    expect(mockShare).not.toHaveBeenCalled();
  });

  it("does not offer the calendar when the estimate is the next action, and uses the catalog labels", async () => {
    const controls = controlsFor({
      permissions: { canComplete: false, canEstimate: true, canReportCustomerNoShow: false },
    });
    const { getByText, queryByText, rerender } = await renderBar(controls);
    expect(getByText("Write the estimate")).toBeTruthy();
    expect(queryByText("Add to my calendar")).toBeNull();

    await rerender(
      <I18nProvider locale="en-IN" catalog={catalogs["en-IN"]}>
        <VisitActionBar controls={controls} enquiry={enquiry} estimateHref="/estimate" arrivalHref="/arrival" estimateSubmitted />
      </I18nProvider>,
    );
    expect(getByText("Revise estimate")).toBeTruthy();
  });

  it("does not offer the calendar on a visit that is not scheduled", async () => {
    const { queryByText } = await renderBar(controlsFor({ visit: { ...visit, status: "COMPLETED" } }));
    expect(queryByText("Add to my calendar")).toBeNull();
  });
});
