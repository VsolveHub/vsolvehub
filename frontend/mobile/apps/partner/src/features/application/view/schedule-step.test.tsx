import { fireEvent, render } from "@testing-library/react-native";
import { ScheduleStep } from "./schedule-step";
const mockReferenceRetry = jest.fn();
const mockAvailabilityRetry = jest.fn();
const mockApplicationRetry = jest.fn();
jest.mock("../queries", () => ({
  usePartnerApplication: () => ({ data: { service_area_ids: ["area"] }, refetch: mockApplicationRetry }),
  usePartnerAvailability: () => ({ data: { rules: [], exceptions: [] }, refetch: mockAvailabilityRetry }),
  useUpdateAvailability: () => ({ mutate: jest.fn() }),
  useUpdateApplication: () => ({ mutateAsync: jest.fn(), isPending: false, error: null }),
  useTimeOff: () => ({ mutate: jest.fn(), mutateAsync: jest.fn(), isPending: false, error: null }),
}));
jest.mock("../../profile/queries", () => ({
  useUpdatePartnerProfile: () => ({ mutateAsync: jest.fn(), isPending: false, error: null }),
}));
jest.mock("../reference-queries", () => ({ useApplicationReference: () => ({ serviceAreas: [], isError: true, refetch: mockReferenceRetry }) }));
jest.mock("./availability-editor", () => {
  const { Text } = jest.requireActual("react-native");
  return { AvailabilityEditor: () => <Text>Hours form</Text> };
});
it("shows a reference failure without losing the form and retries all reads", async () => {
  const view = await render(<ScheduleStep profileMode />);
  expect(view.getByText("Hours form")).toBeTruthy();
  await fireEvent.press(view.getByText("Try again"));
  expect(mockReferenceRetry).toHaveBeenCalledTimes(1);
  expect(mockAvailabilityRetry).toHaveBeenCalledTimes(1);
  expect(mockApplicationRetry).toHaveBeenCalledTimes(1);
});
