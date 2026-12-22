import { fireEvent, render } from "@testing-library/react-native";
import { I18nProvider } from "@vsolve/mobile-ui";

import { catalogs } from "../../../i18n/catalogs";
import { MissedOffersScreen } from "./missed-offers-screen";

const mockPush = jest.fn();
const mockRefetch = jest.fn();
let mockQuery: Record<string, unknown> = {};

jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock("@/features/enquiry/queries", () => ({
  usePartnerEnquiries: () => mockQuery,
}));

function row(id: string, status: string) {
  return {
    id,
    status,
    service_name: `Service ${id}`,
    approximate_area: "Kukatpally",
    requested_start: "2026-08-22T04:00:00Z",
    responds_by: "2026-08-20T10:00:00Z",
  };
}

async function show() {
  return render(
    <I18nProvider locale="en-IN" catalog={catalogs["en-IN"]}>
      <MissedOffersScreen />
    </I18nProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockQuery = {
    isPending: false,
    isError: false,
    error: null,
    refetch: mockRefetch,
    hasNextPage: false,
    isFetchingNextPage: false,
    fetchNextPage: jest.fn(),
    data: { pages: [{ results: [] }] },
  };
});

describe("MissedOffersScreen", () => {
  it("shows loading", async () => {
    mockQuery = { ...mockQuery, isPending: true, data: undefined };
    const view = await show();
    expect(view.getByText("Loading your missed offers…")).toBeTruthy();
  });

  it("says when there are none", async () => {
    const view = await show();
    expect(view.getByText("No missed offers")).toBeTruthy();
  });

  it("lists expired and passed offers, and leaves open and answered ones out", async () => {
    mockQuery = {
      ...mockQuery,
      data: {
        pages: [
          {
            results: [
              row("a", "EXPIRED"),
              row("b", "WITHDRAWN"),
              row("c", "INVITED"),
              row("d", "QUOTED"),
            ],
          },
        ],
      },
    };
    const view = await show();
    expect(view.getByText("Service a")).toBeTruthy();
    expect(view.getByText("Service b")).toBeTruthy();
    expect(view.getByText("Expired")).toBeTruthy();
    expect(view.getByText("Passed")).toBeTruthy();
    expect(view.queryByText("Service c")).toBeNull();
    expect(view.queryByText("Service d")).toBeNull();
  });

  it("opens the enquiry page when a row is tapped", async () => {
    mockQuery = { ...mockQuery, data: { pages: [{ results: [row("a", "EXPIRED")] }] } };
    const view = await show();
    await fireEvent.press(view.getByText("Service a"));
    expect(mockPush).toHaveBeenCalledWith("/work/enquiries/a");
  });

  it("shows an error with a retry", async () => {
    mockQuery = { ...mockQuery, isError: true, error: new Error("boom"), data: undefined };
    const view = await show();
    expect(view.getByText("We could not load your missed offers")).toBeTruthy();
    await fireEvent.press(view.getByText("Try again"));
    expect(mockRefetch).toHaveBeenCalled();
  });
});
