import { render } from "@testing-library/react-native";
import { I18nProvider } from "@vsolve/mobile-ui";

import { catalogs } from "../../../i18n/catalogs";
import { EngagementStageScreen } from "./engagement-stage-screen";

let mockQuery: Record<string, unknown>;

jest.mock("@/features/engagement/queries", () => ({ usePartnerEngagement: () => mockQuery }));
jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("@vsolve/query/native", () => ({
  ...jest.requireActual("@vsolve/query/native"),
  orderedStages: (e: { stages: unknown[] }) => e.stages,
}));
jest.mock("@/features/work-stack/view/booking-support", () => ({ BookingSupport: () => null }));
jest.mock("@/features/work-stack/view/completion-rating", () => ({ CompletionRating: () => null }));
jest.mock("./stage-panel", () => ({
  StagePanel: ({ workspace }: { workspace: string }) => {
    const { Text } = require("react-native");
    return <Text>{`STAGE PANEL ${workspace}`}</Text>;
  },
}));
jest.mock("./agreement-panel", () => ({ AgreementPanel: () => null }));
jest.mock("./payout-panel", () => ({ PayoutPanel: () => null }));
jest.mock("./amendment-panel", () => ({ AmendmentPanel: () => null }));
jest.mock("./engagement-history", () => ({ EngagementHistory: () => null }));

const show = () =>
  render(
    <I18nProvider locale="en-IN" catalog={catalogs["en-IN"]}>
      <EngagementStageScreen engagementId="e1" stageId="s1" />
    </I18nProvider>,
  );

describe("EngagementStageScreen", () => {
  it("shows the loading state", async () => {
    mockQuery = { isPending: true, isError: false };
    const view = await show();
    expect(view.getByText("All projects")).toBeTruthy();
  });

  it("shows an error with a retry", async () => {
    mockQuery = { isPending: false, isError: true, error: new Error("boom"), refetch: jest.fn() };
    const view = await show();
    expect(view.getByText("Try again")).toBeTruthy();
  });

  it("says when the stage is not part of the job", async () => {
    mockQuery = { isPending: false, isError: false, data: { id: "e1", status: "ACTIVE", stages: [] } };
    const view = await show();
    expect(view.getByText("This stage is not part of the job")).toBeTruthy();
  });

  it("renders the workspace, the stage and the three sections", async () => {
    mockQuery = {
      isPending: false,
      isError: false,
      data: { id: "e1", status: "ACTIVE", stages: [{ id: "s1" }] },
    };
    const view = await show();
    expect(view.getByText("Stage workspace")).toBeTruthy();
    expect(view.getByText("STAGE PANEL project")).toBeTruthy();
    expect(view.getByText("Agreement and payment")).toBeTruthy();
    expect(view.getByText("Change the agreed work")).toBeTruthy();
    expect(view.getByText("Job history")).toBeTruthy();
  });
});
