import { fireEvent, render } from "@testing-library/react-native";

import { StageReview } from "./stage-review";

/**
 * The stage review's decision, in the website's words: what approving does to money is read off
 * the agreement's commercial mode, a correction moves no money, and an unknown mode says nothing
 * about money at all.
 */

const mockEngagement = { current: null as unknown };
const mockStage = { current: null as unknown };
const mockApprove = jest.fn();
const mockCorrect = jest.fn();

jest.mock("../queries", () => {
  const idle = () => ({ mutate: jest.fn(), isPending: false, error: null });
  return {
    useEngagement: () => ({ isPending: false, data: mockEngagement.current ?? undefined, error: null, refetch: jest.fn() }),
    useStage: () => ({ isPending: false, data: mockStage.current ?? undefined, error: null, refetch: jest.fn() }),
    useEngagementAmendments: () => ({ data: undefined, refetch: jest.fn() }),
    useApproveStage: () => ({ mutate: mockApprove, isPending: false, error: null }),
    useRequestCorrection: () => ({ mutate: mockCorrect, isPending: false, error: null }),
    useDisputeStage: idle,
  };
});

jest.mock("@/features/shift-day/queries", () => ({
  useShiftDay: () => ({ data: undefined, refetch: jest.fn() }),
}));

// The adapters have their own tests; this screen reads finished views.
jest.mock("../adapters", () => ({
  toEngagementView: (view: unknown) => view,
  toStandaloneStageView: (view: unknown) => view,
  toAmendmentsView: (view: unknown) => view,
}));

jest.mock("react-native-safe-area-context", () => ({
  ...jest.requireActual("react-native-safe-area-context"),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

function stage(overrides: Record<string, unknown> = {}) {
  return {
    stageId: "stage-1",
    label: "Tiling the bathroom",
    kind: "work",
    status: "AWAITING_REVIEW",
    scheduledOn: null,
    amountLabel: "₹12,000",
    fundedLabel: "₹12,000",
    approvedLabel: "₹0",
    releasedLabel: "₹0",
    refundedLabel: "₹0",
    hasRefund: false,
    payoutReleaseDeadlineLabel: null,
    clock: "not_running",
    autoApprovalDeadline: null,
    autoApprovalDeadlineLabel: null,
    evidence: [],
    correctionNote: null,
    disputedAt: null,
    canApprove: true,
    canRequestCorrection: true,
    canDispute: true,
    ...overrides,
  };
}

function engagement(commercialMode: string | null, mode = "managed") {
  return { engagementId: "eng-1", requirementId: "req-1", mode, commercialMode };
}

beforeEach(() => {
  mockApprove.mockReset();
  mockCorrect.mockReset();
  mockEngagement.current = engagement("MANAGED_PAYMENT_REQUIRED");
  mockStage.current = stage();
});

test("on a managed agreement approving says the money is set aside for the professional", async () => {
  const screen = await render(<StageReview engagementId="eng-1" stageId="stage-1" />);

  expect(screen.getByText("What do you want to do?")).toBeTruthy();
  expect(
    screen.getByText(
      "₹12,000 is approved and set aside for the professional. Once the hold period ends it is theirs, and you cannot take it back from this screen.",
    ),
  ).toBeTruthy();
  expect(screen.getByText("Approve this stage")).toBeTruthy();
});

test("an agreement whose mode this app cannot read says nothing about money", async () => {
  mockEngagement.current = engagement(null, "unknown");
  const screen = await render(<StageReview engagementId="eng-1" stageId="stage-1" />);

  expect(
    screen.getByText(
      "This app cannot describe how this agreement is paid for, so we will not tell you what this does to your money. Please contact support before approving.",
    ),
  ).toBeTruthy();
});

test("a correction needs words first, then sends them as written", async () => {
  const screen = await render(<StageReview engagementId="eng-1" stageId="stage-1" />);

  expect(screen.getByText("Say what needs doing first — a stage sent back with no instruction helps nobody.")).toBeTruthy();

  await fireEvent.changeText(
    screen.getByPlaceholderText("The second coat was missed on the back wall."),
    "  Grout is missing by the door.  ",
  );
  await fireEvent.press(screen.getByText("Ask for it to be corrected"));

  expect(mockCorrect).toHaveBeenCalledWith(
    { engagementId: "eng-1", stageId: "stage-1", note: "Grout is missing by the door." },
    expect.anything(),
  );
});

test("with nothing to decide the screen says so instead of showing empty space", async () => {
  mockStage.current = stage({ canApprove: false, canRequestCorrection: false, canDispute: false });
  const screen = await render(<StageReview engagementId="eng-1" stageId="stage-1" />);

  expect(screen.getByText("There is nothing to decide on this stage right now.")).toBeTruthy();
  expect(screen.getByText("Back to your project")).toBeTruthy();
});
