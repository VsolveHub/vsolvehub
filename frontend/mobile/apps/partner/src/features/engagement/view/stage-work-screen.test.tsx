import { render } from "@testing-library/react-native";

import { StageScreen } from "./stage-work-screen";

jest.mock("./engagement-stage-screen", () => ({
  EngagementStageScreen: ({ engagementId, stageId }: { engagementId: string; stageId: string }) => {
    const { Text } = require("react-native");
    return <Text>{`${engagementId}/${stageId}`}</Text>;
  },
}));

it("renders the engagement stage screen with its ids", async () => {
  const view = await render(<StageScreen engagementId="e1" stageId="s1" />);
  expect(view.getByText("e1/s1")).toBeTruthy();
});
