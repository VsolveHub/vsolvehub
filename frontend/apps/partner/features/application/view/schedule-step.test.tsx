import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { withI18n } from "@/i18n/test-utils";
import { ScheduleStep } from "./schedule-step";
const mocks = vi.hoisted(() => ({ referenceRetry: vi.fn(), applicationRetry: vi.fn(), availabilityRetry: vi.fn() }));
vi.mock("../queries", () => ({
  usePartnerApplication: () => ({ data: { service_area_ids: ["area"] }, refetch: mocks.applicationRetry }),
  usePartnerAvailability: () => ({ data: { rules: [], exceptions: [] }, refetch: mocks.availabilityRetry }),
  useUpdateAvailability: () => ({ mutate: vi.fn() }),
  // Saving the work choice and taking days off, on the same screen since the hours step gained them.
  useUpdateApplication: () => ({ mutateAsync: vi.fn(), isPending: false, error: null }),
  useTimeOff: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false, error: null }),
}));
vi.mock("../../profile/queries", () => ({
  useUpdatePartnerProfile: () => ({ mutateAsync: vi.fn(), isPending: false, error: null }),
}));
vi.mock("../reference-queries", () => ({ useApplicationReference: () => ({ serviceAreas: [], isError: true, refetch: mocks.referenceRetry }) }));
vi.mock("./availability-editor", () => ({ AvailabilityEditor: () => <div>Hours form</div> }));
it("shows a reference failure without losing the form and retries all reads", () => {
  render(withI18n(<ScheduleStep profileMode />));
  expect(screen.getByText("Hours form")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(mocks.referenceRetry).toHaveBeenCalledTimes(1);
  expect(mocks.availabilityRetry).toHaveBeenCalledTimes(1);
  expect(mocks.applicationRetry).toHaveBeenCalledTimes(1);
});
