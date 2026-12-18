// Ported from frontend/apps/partner/features/application/view/time-off.test.tsx
import { fireEvent, render, screen } from "@testing-library/react-native";
import { TimeOff } from "./time-off";

const mockLeave = jest.fn();
const mockProfile = jest.fn();
jest.mock("../queries", () => ({ useTimeOff: () => ({ reset: jest.fn(), mutate: mockLeave }) }));
jest.mock("../../profile/queries", () => ({ useUpdatePartnerProfile: () => ({ mutate: mockProfile }) }));

it("resumes scheduled work and lets a partner clear a single day off", async () => {
  await render(<TimeOff schedule={{ rules: [], exceptions: [] }} scheduled paused disabled={false} agreed />);
  await fireEvent.press(screen.getByText("Resume scheduled jobs"));
  expect(mockProfile).toHaveBeenCalledWith({ scheduled_paused: false });
  await fireEvent.press(screen.getByText("Manage days off"));
  await fireEvent.press(screen.getAllByText("Choose a date")[0]!);
  await fireEvent.press(screen.getByText("Confirm Date"));
  await fireEvent.press(screen.getByText("Take time off"));
  const day = mockLeave.mock.calls[0][0].starts_on;
  expect(day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(mockLeave).toHaveBeenCalledWith({ starts_on: day, ends_on: day, on_leave: true });
  await fireEvent.press(screen.getByText("Clear days off for these dates"));
  expect(mockLeave).toHaveBeenLastCalledWith({ starts_on: day, ends_on: day, on_leave: false });
});

it("asks for the agreement before a paused partner can resume scheduled jobs", async () => {
  mockProfile.mockClear();
  await render(<TimeOff schedule={{ rules: [], exceptions: [] }} scheduled paused disabled={false} />);
  expect(screen.getByText(/Tick the box to get scheduled jobs/)).toBeTruthy();
  await fireEvent.press(screen.getByText("Resume scheduled jobs"));
  expect(mockProfile).not.toHaveBeenCalled();
});
