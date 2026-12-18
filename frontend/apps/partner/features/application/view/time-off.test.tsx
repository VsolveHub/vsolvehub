import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { withI18n } from "@/i18n/test-utils";
import { TimeOff } from "./time-off";

const leave = vi.fn();
const profile = vi.fn();
vi.mock("../queries", () => ({ useTimeOff: () => ({ reset: vi.fn(), mutate: leave }) }));
vi.mock("../../profile/queries", () => ({ useUpdatePartnerProfile: () => ({ mutate: profile }) }));

beforeEach(() => { vi.clearAllMocks(); });

it("pauses only scheduled jobs and sends the same local date twice for one day off", () => {
  render(withI18n(<TimeOff schedule={{ rules: [], exceptions: [] }} scheduled paused={false} disabled={false} />));
  fireEvent.click(screen.getByRole("button", { name: "Pause new scheduled jobs" }));
  expect(profile).toHaveBeenCalledWith({ scheduled_paused: true });
  fireEvent.click(screen.getByRole("button", { name: "Manage days off" }));
  fireEvent.change(screen.getByLabelText("First day off"), { target: { value: "2027-03-01" } });
  fireEvent.click(screen.getByRole("button", { name: "Take time off" }));
  expect(leave).toHaveBeenCalledWith({ starts_on: "2027-03-01", ends_on: "2027-03-01", on_leave: true });
  fireEvent.click(screen.getByRole("button", { name: /Clear days off/ }));
  expect(leave).toHaveBeenLastCalledWith({ starts_on: "2027-03-01", ends_on: "2027-03-01", on_leave: false });
});

it("keeps special hours intact and lets a paused partner resume", () => {
  const special = { id: "e", service_area_id: "a", date: "2027-02-14", is_available: true,
    starts_at: "12:00:00", ends_at: "14:00:00", ends_next_day: false, reason: "" };
  render(withI18n(<TimeOff schedule={{ rules: [], exceptions: [special] }} scheduled paused disabled={false} agreed />));
  fireEvent.click(screen.getByRole("button", { name: "Resume scheduled jobs" }));
  expect(profile).toHaveBeenCalledWith({ scheduled_paused: false });
  fireEvent.click(screen.getByRole("button", { name: "Manage days off" }));
  fireEvent.change(screen.getByLabelText("First day off"), { target: { value: special.date } });
  expect(screen.getByRole("button", { name: "Take time off" })).toBeDisabled();
  expect(leave).not.toHaveBeenCalled();
});

it("asks for the agreement before a paused partner can resume scheduled jobs", () => {
  render(withI18n(<TimeOff schedule={{ rules: [], exceptions: [] }} scheduled paused disabled={false} />));
  const resume = screen.getByRole("button", { name: "Resume scheduled jobs" });
  expect(resume).toBeDisabled();
  expect(screen.getByText(/Tick the box to get scheduled jobs/)).toBeInTheDocument();
  fireEvent.click(resume);
  expect(profile).not.toHaveBeenCalled();
});
