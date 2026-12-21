import { fireEvent, render } from "@testing-library/react-native";
import { I18nProvider } from "@vsolve/mobile-ui";

import { catalogs } from "../../../i18n/catalogs";
import { StagePanel } from "./stage-panel";

const mockStart = jest.fn();

jest.mock("@/features/engagement/queries", () => ({
  useStartStage: () => ({ mutate: mockStart, isPending: false, isError: false, error: null }),
}));
jest.mock("@vsolve/query/native", () => ({
  ...jest.requireActual("@vsolve/query/native"),
  vendorStageCommands: () => ["start"],
  stageIsWaitingOnFunding: () => false,
  workMayStart: () => true,
  stageDeadline: () => null,
  reviewClock: () => "none",
  correctionRequested: () => null,
}));
jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("./project-completion-control", () => ({
  ProjectCompletionControl: () => {
    const { Text } = require("react-native");
    return <Text>END PROJECT CONTROL</Text>;
  },
}));

const wording = { one: "stage", many: "stages", parent: "project", parentMany: "projects" };
const engagement = { id: "e1", status: "ACTIVE", server_now: "2026-12-01T00:00:00Z", stages: [] } as never;
const stage = {
  id: "s1",
  label: "Foundation",
  position: 1,
  status: "PENDING",
  amount_paise: 250000,
  funding_state: "FUNDED",
  evidence: [],
  evidence_submitted_at: null,
} as never;

const show = () =>
  render(
    <I18nProvider locale="en-IN" catalog={catalogs["en-IN"]}>
      <StagePanel engagement={engagement} stage={stage} wording={wording} workspace="project" />
    </I18nProvider>,
  );

describe("StagePanel (project)", () => {
  it("shows the name, status in words and amount, and starts the stage", async () => {
    const view = await show();
    expect(view.getByText("Foundation")).toBeTruthy();
    expect(view.getByText("Not started")).toBeTruthy();
    expect(view.getByText(/2,500/)).toBeTruthy();
    await fireEvent.press(view.getByText("Start this stage"));
    expect(mockStart).toHaveBeenCalledWith({ stageId: "s1" });
  });

  it("has no photo or submit-for-review control and shows End project", async () => {
    const view = await show();
    expect(view.queryByText("Add a photo")).toBeNull();
    expect(view.queryByText(/Submit for review/i)).toBeNull();
    expect(view.getByText("END PROJECT CONTROL")).toBeTruthy();
  });
});
