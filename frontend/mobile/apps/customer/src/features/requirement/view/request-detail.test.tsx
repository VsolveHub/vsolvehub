import { fireEvent, render } from "@testing-library/react-native";

import { RequestDetail } from "./request-detail";

const draft = {
  id: "r1",
  status: "CLOSED_CANCELLED",
  category_slug: "construction-helpers",
  service_name: "Construction helpers",
  inferred_lifecycle: "A3_TIME_BLOCK",
  engagement_id: null,
  address_id: null,
  service_by: "2026-08-24",
  budget_min_paise: null,
  budget_max_paise: null,
  attachments: [],
};
const timeline = {
  server_now: "2026-08-12T10:00:00Z",
  events: [{ id: "e1", at: "2026-08-12T09:31:02Z", type: "MATCHING_WAVE_SENT", detail: { vendors_invited: 3 } }],
};

jest.mock("expo-router", () => ({
  useRouter: () => ({ replace: jest.fn() }),
  Link: ({ children }: { children: unknown }) => children,
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
  SafeAreaView: ({ children }: { children: unknown }) => children,
}));
jest.mock("@/features/requirement/queries", () => ({
  useRequirement: () => ({ data: draft, isPending: false, error: null, refetch: jest.fn() }),
  useRequirementTimeline: () => ({ data: timeline, isPending: false, error: null, refetch: jest.fn() }),
}));
jest.mock("@/features/addresses/queries", () => ({ useAddresses: () => ({ data: [] }) }));
jest.mock("@/features/engagement/queries", () => ({ useEngagements: () => ({ data: undefined }) }));
jest.mock("@/features/access/queries", () => ({ useQuoteTeasers: () => ({ data: undefined }) }));
jest.mock("@/features/crew/queries", () => ({ useRateCardState: () => ({ data: undefined }) }));
jest.mock("@/features/crew/view/crew-dispatch-panel", () => ({
  CrewDispatchPanel: () => null,
  isFullScreenCrewPhase: () => false,
}));
jest.mock("@/features/access/view/request-access-panel", () => ({ RequestAccessPanel: () => null }));
jest.mock("@/features/quotes/view/question-inbox", () => ({ QuestionInbox: () => null }));
jest.mock("@/features/support/view/talk-to-us", () => ({
  TalkToUs: () => null,
  requestSupportMessage: () => "",
}));
jest.mock("@/features/requirement/view/cancel-section", () => ({ CancelSection: () => null }));

describe("RequestDetail", () => {
  // Regression: the line under a timeline event was passed as a bare string into a View,
  // which React Native refuses on a phone (the browser accepts it).
  it("shows a timeline event's detail line", async () => {
    const screen = await render(<RequestDetail requirementId="r1" />);

    expect(screen.getByText("3 professionals invited")).toBeTruthy();
  });

  it("opens and closes the request details", async () => {
    const screen = await render(<RequestDetail requirementId="r1" />);
    expect(screen.queryByText("Needed by")).toBeNull();

    await fireEvent.press(screen.getByText("Request details"));
    expect(screen.getByText("Needed by")).toBeTruthy();

    await fireEvent.press(screen.getByText("Request details"));
    expect(screen.queryByText("Needed by")).toBeNull();
  });
});
