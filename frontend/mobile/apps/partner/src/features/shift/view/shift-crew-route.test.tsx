import { fireEvent, render, screen } from "@testing-library/react-native";
import { ShiftDayScreen } from "./shift-day-screen";

const mockReplace = jest.fn();
const mockRefetch = jest.fn();
let mockGrantError = false;

jest.mock("expo-router", () => ({ useRouter: () => ({ replace: mockReplace }) }));
jest.mock("@/features/engagement/queries", () => ({ usePartnerEngagement: () => ({ data: null }) }));
jest.mock("@/features/workspace/queries", () => ({
  usePartnerWorkspaceGrants: () => ({
    isError: mockGrantError,
    grants: mockGrantError ? null : [{ workspaceKey: "A3_TIME_BLOCK", actions: ["crew.assign"] }],
    refetch: mockRefetch,
  }),
}));
jest.mock("../queries", () => ({
  useShiftDay: () => ({ data: { position: 1, scheduled_on: null, day_label: "", crew: [] } }),
}));
jest.mock("./crew-panel", () => ({
  CrewPanel: ({ onSaved }: { onSaved: () => void }) => {
    const { Pressable, Text } = jest.requireActual("react-native");
    return <Pressable accessibilityRole="button" onPress={onSaved}><Text>Save crew</Text></Pressable>;
  },
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockGrantError = false;
});

it("opens crew selection and returns to the matching day after saving", async () => {
  await render(<ShiftDayScreen engagementId="job-1" stageId="day-1" crewOnly />);
  expect(screen.getByRole("header", { name: "Change crew" })).toBeTruthy();
  await fireEvent.press(screen.getByRole("button", { name: "Save crew" }));
  expect(mockReplace).toHaveBeenCalledWith("/work/jobs/job-1/days/day-1");
});

it("shows a retry instead of crew controls when access could not be verified", async () => {
  mockGrantError = true;
  await render(<ShiftDayScreen engagementId="job-1" stageId="day-1" crewOnly />);
  expect(screen.queryByRole("button", { name: "Save crew" })).toBeNull();
  await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
  expect(mockRefetch).toHaveBeenCalledTimes(1);
});
