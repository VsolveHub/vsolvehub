import { fireEvent, render } from "@testing-library/react-native";
import { router } from "expo-router";
import { EstimateDetail } from "./estimate-detail";

const mockCard = {
  proposalId: "p1", revision: 1, siteVisitId: "v1", payablePaise: 450000, payableLabel: "₹4,500",
  vendorName: "A professional with a long business name", isVerified: true, vendorType: null,
  trust: { ratingAverage: null, ratingCount: 0, jobsCompleted: 0, activeSinceLabel: null },
  status: "SUBMITTED", isSelectable: true, isExpired: false, completionDays: 3,
  validityDaysLeft: 15, itemLines: [{ title: "Testing", amountLabel: "₹4,500", quantityLabel: null }],
  labourLines: [], otherCharges: [], stages: [], questions: [], inclusions: [], exclusions: [],
  materials: [], materialList: [], revisionRequest: null, rateLabel: null,
  scopeSummary: null, discountPaise: 0, taxLabel: "₹0", taxBasis: "INCLUSIVE",
};
let mockCards: (Omit<typeof mockCard, "revisionRequest"> & { revisionRequest: object | null })[];
let mockChosen = false;
let mockPending = false;
let mockError: Error | null = null;
const mockSend = jest.fn();
jest.mock("../queries", () => ({
  useEntitledQuoteList: () => ({ entitled: true, isPending: mockPending, list: { cards: mockCards } }),
  useSelection: () => ({ isSuccess: true, data: mockChosen ? { status: "CONFIRMED", proposal: "p1", engagement_id: "job" } : null }),
  useRejectQuote: () => ({}),
  useRevalidateQuote: () => ({}),
  useRequestRevision: () => ({ mutate: mockSend, error: mockError, reset: () => { mockError = null; } }),
}));
jest.mock("@/features/requirement/queries", () => ({ useRequirement: () => ({}) }));
jest.mock("@/features/support/view/talk-to-us", () => ({ TalkToUs: () => null, requestSupportMessage: () => "" }));
jest.mock("./shopping-list-card", () => ({ ShoppingListCard: () => null }));

const screen = () => <EstimateDetail requirementId="r" proposalId="p1" />;

beforeEach(() => {
  mockCards = [mockCard];
  mockPending = false;
  mockChosen = false;
  mockSend.mockClear();
  mockError = null;
});

it("shows loading and recovery instead of presenting an unrelated offer", async () => {
  mockPending = true;
  const view = await render(screen());
  expect(view.queryByText("Choose")).toBeNull();
  mockPending = false;
  mockCards = [{ ...mockCard, proposalId: "other", siteVisitId: "elsewhere" }];
  await view.rerender(screen());
  expect(view.getByText("See all estimates")).toBeTruthy();
  expect(view.queryByText("Choose")).toBeNull();
});

it("closes a pending edit when a replacement arrives and uses its ID for review and chat", async () => {
  const push = jest.spyOn(router, "push");
  const view = await render(screen());
  expect(view.getByText("Verified")).toBeTruthy();
  expect(view.getByText("Testing")).toBeTruthy();
  await fireEvent.press(view.getByText("Ask for a change"));
  await fireEvent.press(view.getByText("5%"));
  expect(view.getByText("₹4,275")).toBeTruthy();
  mockCards = [{ ...mockCard, proposalId: "p2", revision: 2, payablePaise: 427500, payableLabel: "₹4,275" }];
  await view.rerender(screen());
  expect(view.queryByText("Send request")).toBeNull();
  expect(view.getByText("Previously ₹4,500")).toBeTruthy();
  await fireEvent.press(view.getByText("Choose revised estimate"));
  expect(push).toHaveBeenCalledWith("/requests/r/quotes/p2/confirm");
  await fireEvent.press(view.getByLabelText("Open chat with professional"));
  expect(push).toHaveBeenCalledWith("/requests/r/quotes/p2/questions");
  expect(mockSend).not.toHaveBeenCalled();
  push.mockRestore();
});

it("sends a discount as basis points and suppresses a second request while pending", async () => {
  const view = await render(screen());
  await fireEvent.press(view.getByText("Ask for a change"));
  await fireEvent.press(view.getByText("5%"));
  await fireEvent.press(view.getByText("Send request"));
  expect(mockSend).toHaveBeenCalledWith(expect.objectContaining({ proposalId: "p1", requestedDiscountBps: 500 }), expect.anything());
  mockCards = [{ ...mockCard, revisionRequest: { status: "OPEN", isPriceAsk: true, requestedDiscountPercent: 5, excludedItems: [], note: null, declineNote: null } }];
  await view.rerender(screen());
  expect(view.queryByText("Ask for a change")).toBeNull();
  expect(view.getByText("Choose at ₹4,500")).toBeTruthy();
});

it("keeps scope edits separate from discounts and requires a line or note", async () => {
  const view = await render(screen());
  await fireEvent.press(view.getByText("Ask for a change"));
  await fireEvent.press(view.getByText("Scope"));
  expect(view.getByRole("button", { name: "Send request" })).toBeDisabled();
  await fireEvent.press(view.getByRole("checkbox", { name: /Testing/ }));
  await fireEvent.press(view.getByText("Send request"));
  expect(mockSend).toHaveBeenCalledWith(expect.objectContaining({
    reasonCode: "LEAVE_OUT", excludedItems: ["Testing"], requestedDiscountBps: null,
  }), expect.anything());
});

it("keeps the requested discount available after a send failure and clears the error on close", async () => {
  const view = await render(screen());
  await fireEvent.press(view.getByText("Ask for a change"));
  await fireEvent.press(view.getByText("5%"));
  await fireEvent.press(view.getByText("Send request"));
  mockError = new Error("Failed");
  await view.rerender(screen());
  expect(view.getByText("Something went wrong")).toBeTruthy();
  expect(view.getByText("₹4,275")).toBeTruthy();
  await fireEvent.press(view.getByText("Send request"));
  expect(mockSend).toHaveBeenCalledTimes(2);
  expect(mockSend.mock.calls[1][0]).toEqual(mockSend.mock.calls[0][0]);
  await fireEvent.press(view.getByLabelText("Close"));
  expect(view.queryByText("Something went wrong")).toBeNull();
});

it("shows only the project action after selection", async () => {
  mockChosen = true;
  mockCards = [{ ...mockCard, status: "ACCEPTED", isSelectable: false }];
  const view = await render(screen());
  expect(view.getByText("View project")).toBeTruthy();
  expect(view.queryByText("Ask for a change")).toBeNull();
  expect(view.queryByText("Decline estimate")).toBeNull();
});
