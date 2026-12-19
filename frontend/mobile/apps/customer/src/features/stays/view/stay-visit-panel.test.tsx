import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import { addDaysIso, todayIso } from "../pickup-time";
import { StayVisitPanel } from "./stay-visit-panel";
import { mockProperty, refusal } from "./stay-test-data";

const mockPush = jest.fn();
let mockStatus = "signedIn";
const mockSlots = jest.fn();
const mockVisit = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn() }),
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@vsolve/mobile-core", () => ({
  useAuthStore: (selector: (state: { status: string }) => unknown) => selector({ status: mockStatus }),
}));
jest.mock("@/features/session/customer-login-sheet", () => ({ CustomerLoginSheet: () => null }));
jest.mock("../queries", () => ({
  fetchVisitSlots: (id: string) => mockSlots(id),
  createStayVisit: (payload: unknown) => mockVisit(payload),
}));

const tomorrow = addDaysIso(todayIso(), 1);
const SLOT = { id: "slot-1", start_time: "10:00:00", end_time: "12:00:00" };
const DAYS = [
  { date: tomorrow, slots: [SLOT, { id: "slot-2", start_time: "17:00:00", end_time: "19:00:00" }] },
  { date: addDaysIso(todayIso(), 3), slots: [{ id: "slot-3", start_time: "09:00:00", end_time: "10:00:00" }] },
];

let client: QueryClient;

async function renderPanel(property = mockProperty({ visits_offered: true })) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <StayVisitPanel property={property} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockStatus = "signedIn";
  mockSlots.mockResolvedValue(DAYS);
});
afterEach(() => client.clear());

describe("StayVisitPanel", () => {
  it("picks the first open day up front, so its times show straight away", async () => {
    await renderPanel();
    expect(await screen.findByText("Pick a day")).toBeTruthy();
    expect(screen.getByText("10 AM – 12 PM")).toBeTruthy();
    expect(screen.getByText("5 PM – 7 PM")).toBeTruthy();
  });

  it("says so when the owner has no visiting times", async () => {
    mockSlots.mockResolvedValue([]);
    await renderPanel();
    expect(
      await screen.findByText(/The owner has no visiting times in the next two weeks\. Send an enquiry instead/),
    ).toBeTruthy();
  });

  it("asks for a day and a time before sending", async () => {
    await renderPanel();
    await fireEvent.press(await screen.findByText("Request visit"));
    expect(await screen.findByText("Pick a day and a time.")).toBeTruthy();
    expect(mockVisit).not.toHaveBeenCalled();
  });

  it("requests the chosen slot and confirms with the day and time", async () => {
    mockVisit.mockResolvedValue({ id: "v1", visit_date: tomorrow, start_time: SLOT.start_time, end_time: SLOT.end_time });
    await renderPanel();
    await fireEvent.press(await screen.findByText("10 AM – 12 PM"));
    await fireEvent.press(screen.getByText("Request visit"));

    await waitFor(() => expect(mockVisit).toHaveBeenCalled());
    expect(mockVisit.mock.calls[0]![0]).toMatchObject({
      property_id: "prop-1",
      slot_id: "slot-1",
      visit_date: tomorrow,
      unit_id: null,
      look_id: null,
    });
    expect(await screen.findByText("Visit requested")).toBeTruthy();
    expect(screen.getByText(/10 AM – 12 PM\. The owner will confirm/)).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("See my visits"));
    expect(mockPush).toHaveBeenCalledWith("/stays/mine");
  });

  it.each([
    ["duplicate_visit", "You already have a visit here that day."],
    ["slot_passed", "That time has passed. Pick another slot."],
    ["slot_unavailable", "The owner no longer offers that time. Pick another."],
    ["visit_date_blocked", "The owner isn't taking visits that day."],
  ])("explains a refused visit (%s)", async (code, text) => {
    mockVisit.mockRejectedValue(refusal(code, 409));
    await renderPanel();
    await fireEvent.press(await screen.findByText("10 AM – 12 PM"));
    await fireEvent.press(screen.getByText("Request visit"));
    expect(await screen.findByText(text)).toBeTruthy();
  });

  it("shows a signed-out guest a sign-in card instead of Request visit", async () => {
    mockStatus = "signedOut";
    await renderPanel();
    expect(await screen.findByText("Sign in to request a visit")).toBeTruthy();
    expect(screen.queryByText("Request visit")).toBeNull();
  });

  it("says the session ended instead of the raw 401 message", async () => {
    mockVisit.mockRejectedValue(refusal("not_authenticated", 401, "Authentication credentials were not provided."));
    await renderPanel();
    await fireEvent.press(await screen.findByText("10 AM – 12 PM"));
    await fireEvent.press(screen.getByText("Request visit"));
    expect(await screen.findByText("Your session ended. Sign in again")).toBeTruthy();
    expect(screen.queryByText(/Authentication credentials/)).toBeNull();
  });

  it("offers a room to ask about only when the stay has more than one", async () => {
    await renderPanel();
    await screen.findByText("Pick a day");
    expect(screen.queryByText("Room you're interested in (optional)")).toBeNull();
  });

  it("opens the optional room choices as a dropdown and closes on an outside tap", async () => {
    const base = mockProperty({ visits_offered: true });
    await renderPanel(mockProperty({ visits_offered: true, units: [base.units[0]!, { ...base.units[0]!, id: "unit-2", name: "Private room" }] }));
    await screen.findByText("Pick a day");
    await fireEvent.press(screen.getByText("Any room"));
    expect(screen.getByTestId("select-dropdown")).toBeTruthy();
    expect(screen.getByText(/Private room/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Close options"));
    expect(screen.queryByTestId("select-dropdown")).toBeNull();
  });
});
