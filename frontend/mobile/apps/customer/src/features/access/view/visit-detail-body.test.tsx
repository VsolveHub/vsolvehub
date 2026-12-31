import { fireEvent, render } from "@testing-library/react-native";
import type { VisitSlotRow } from "../adapters";
import { VisitDetailPrimary } from "./visit-detail-body";

const row: VisitSlotRow = {
  id: "s", position: 1, visitId: "visit", state: "completed", scheduledFor: null, timeZone: null,
  vendorName: null, vendor: null, estimateDueAt: null, canConfirmArrival: false, canReportNoShow: false,
  money: { kind: "earned", amountLabel: "₹100", vendorPayoutLabel: "₹90" },
};
let mockAllowed = true;
let mockQuotes: { data?: object; isPending?: boolean; error?: Error };
jest.mock("../queries", () => ({
  useVisitPlan: () => ({ data: { can_read_full_estimates: mockAllowed } }),
}));
jest.mock("@/features/quotes/queries", () => ({ useCustomerQuotes: () => mockQuotes }));
jest.mock("@/features/quotes/adapters", () => ({
  toQuoteListView: () => ({ cards: [
    { siteVisitId: "other", vendorName: "Different visit" },
    { siteVisitId: "visit", proposalId: "p", revision: 2, vendorName: "Home Electrical Services",
      isVerified: true, completionDays: 3, payableLabel: "₹4,234.05" },
  ] }),
}));

const screen = () => <VisitDetailPrimary row={row} planSize={1} requirementId="r" />;

it("puts the matching estimate first once it arrives and keeps history available", async () => {
  mockAllowed = true;
  mockQuotes = { isPending: true };
  const view = await render(screen());
  expect(view.queryByText("View estimate")).toBeNull();
  mockQuotes = { error: new Error("Failed") };
  await view.rerender(screen());
  expect(view.getByText("Something went wrong")).toBeTruthy();
  mockQuotes = { data: {} };
  await view.rerender(screen());
  expect(view.getByText("Verified")).toBeTruthy();
  expect(view.getByText("₹4,234.05")).toBeTruthy();
  expect(view.queryByText("Different visit")).toBeNull();
  expect(view.queryByText("Estimate received")).toBeNull();
  await fireEvent.press(view.getByText("Site visit"));
  expect(view.getByText("Estimate received")).toBeTruthy();
  expect(view.getByText("Revision 2")).toBeTruthy();
});

it("keeps cached estimate details hidden without read access", async () => {
  mockAllowed = false;
  mockQuotes = { data: {} };
  const view = await render(screen());
  expect(view.queryByText("₹4,234.05")).toBeNull();
  expect(view.queryByText("View estimate")).toBeNull();
});
