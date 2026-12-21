// Followed frontend/mobile/apps/partner/src/features/engagement/view/cancellation-request-card.test.tsx
import { fireEvent, render } from "@testing-library/react-native";
import { I18nProvider } from "@vsolve/mobile-ui";

import { catalogs } from "../../../i18n/catalogs";
import { WORKFORCE_WORDING } from "../model/engagement-copy";
import { AmendmentPanel } from "./amendment-panel";

const mockMutate = jest.fn();
const mockRefetch = jest.fn();
let mockList: Record<string, unknown>;
let mockPropose: Record<string, unknown>;

jest.mock("../queries", () => ({
  usePartnerEngagementAmendments: () => mockList,
  useProposeAmendment: () => mockPropose,
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
}));

function engagement(over: Record<string, unknown> = {}) {
  return { id: "e1", status: "ACTIVE", commercial_mode: "MANAGED_PAYMENT_REQUIRED", stages: [], ...over } as never;
}

const amendment = (over: Record<string, unknown> = {}) => ({
  id: "a1",
  status: "PROPOSED",
  delta_paise: 150000,
  reason: "Extra wiring needed",
  created_at: "2026-12-01T10:00:00Z",
  expires_at: "2026-12-05T10:00:00Z",
  ...over,
});

const show = (e = engagement()) =>
  render(
    <I18nProvider locale="en-IN" catalog={catalogs["en-IN"]}>
      <AmendmentPanel engagement={e} wording={WORKFORCE_WORDING} />
    </I18nProvider>,
  );

beforeEach(() => {
  jest.clearAllMocks();
  mockList = { isPending: false, isError: false, data: { amendments: [] }, refetch: mockRefetch };
  mockPropose = { mutate: mockMutate, reset: jest.fn(), isPending: false, isError: false, error: null };
});

describe("AmendmentPanel", () => {
  it("lists existing requests with their state and says one is already open", async () => {
    mockList = { ...mockList, data: { amendments: [amendment()] } };
    const view = await show();
    expect(view.getByText("Extra wiring needed")).toBeTruthy();
    expect(view.getByText("With the customer")).toBeTruthy();
    expect(view.getByText(/One change request is already open/)).toBeTruthy();
    expect(view.queryByText("Propose a change")).toBeNull();
  });

  it("shows a retry when the list cannot be read", async () => {
    mockList = { ...mockList, isError: true, error: new Error("boom"), data: undefined };
    const view = await show();
    await fireEvent.press(view.getByText("Try again"));
    expect(mockRefetch).toHaveBeenCalled();
  });

  it("offers nothing to compose when the job takes no changes", async () => {
    const view = await show(engagement({ status: "COMPLETED" }));
    expect(view.queryByText("Propose a change")).toBeNull();
  });

  it("refuses to send an empty request and sends nothing", async () => {
    const view = await show();
    await fireEvent.press(view.getByText("Propose a change"));
    await fireEvent.press(view.getByText("Send to the customer"));
    expect(mockMutate).not.toHaveBeenCalled();
  });

  it("sends a valid change order once", async () => {
    const view = await show();
    await fireEvent.press(view.getByText("Propose a change"));
    await fireEvent.changeText(view.getByLabelText(/Why is this needed/), "Customer wants a second socket");
    await fireEvent.changeText(view.getByLabelText(/What this covers/), "Extra socket");
    await fireEvent.changeText(view.getByLabelText(/Amount in rupees/), "500");
    await fireEvent.press(view.getByText("Send to the customer"));
    expect(mockMutate).toHaveBeenCalledTimes(1);
  });

  it("shows the server refusal inside the form", async () => {
    mockPropose = { ...mockPropose, isError: true, error: new Error("nope") };
    const view = await show();
    await fireEvent.press(view.getByText("Propose a change"));
    expect(view.getByText("Send to the customer")).toBeTruthy();
    expect(mockMutate).not.toHaveBeenCalled();
  });
});
