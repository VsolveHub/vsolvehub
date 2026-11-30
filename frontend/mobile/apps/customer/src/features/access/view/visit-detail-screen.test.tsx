import { render } from "@testing-library/react-native";

import { VisitDetailScreen } from "./visit-detail-screen";

/**
 * One site visit on its own page, found in the plan read: loading, the honest "not found" for a
 * stale link, and the breadcrumb that says which visit of the plan this is.
 */

const mockPlan = { current: { isPending: false, data: undefined as unknown, error: null as unknown } };

jest.mock("../queries", () => ({
  useVisitPlan: () => ({ ...mockPlan.current, refetch: jest.fn() }),
}));

jest.mock("../adapters", () => ({
  toVisitTrackerView: (plan: unknown) => plan,
}));

// The visit body has its own reads (arrival code, estimates); this file tests the page around it.
jest.mock("./visit-detail-body", () => {
  const { Text } = jest.requireActual("react-native");
  return {
    VisitDetailPrimary: ({ row }: { row: { visitId: string } }) => <Text>{`Primary ${row.visitId}`}</Text>,
    VisitDetailAside: ({ row }: { row: { visitId: string } }) => <Text>{`Aside ${row.visitId}`}</Text>,
  };
});

const PLAN = {
  planSize: 3,
  rows: [
    { visitId: "visit-1", position: 1 },
    { visitId: "visit-2", position: 2 },
  ],
};

test("shows a loading state while the plan is read", async () => {
  mockPlan.current = { isPending: true, data: undefined, error: null };
  const screen = await render(<VisitDetailScreen requirementId="req-1" siteVisitId="visit-2" />);

  expect(screen.getByLabelText("Loading this visit")).toBeTruthy();
});

test("a visit that is not on the plan points back to the request", async () => {
  mockPlan.current = { isPending: false, data: PLAN, error: null };
  const screen = await render(<VisitDetailScreen requirementId="req-1" siteVisitId="gone" />);

  expect(screen.getByText("We could not find that visit")).toBeTruthy();
  expect(screen.getByText("Back to your request")).toBeTruthy();
});

test("names the visit's place in the plan and renders its record and arrival rail", async () => {
  mockPlan.current = { isPending: false, data: PLAN, error: null };
  const screen = await render(<VisitDetailScreen requirementId="req-1" siteVisitId="visit-2" />);

  expect(screen.getByText("Visit 2 of 3")).toBeTruthy();
  expect(screen.getByText("Bookings")).toBeTruthy();
  expect(screen.getByText("Your request")).toBeTruthy();
  expect(screen.getByText("Primary visit-2")).toBeTruthy();
  expect(screen.getByText("Aside visit-2")).toBeTruthy();
});
