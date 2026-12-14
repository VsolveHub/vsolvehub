import { I18nProvider } from "@vsolve/ui";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { catalogs } from "@/i18n/catalogs";
import type { ShiftDay } from "../queries";
import { EveningClose } from "./evening-close";

const commands = vi.hoisted(() => ({
  record: vi.fn().mockResolvedValue({}),
  propose: vi.fn(),
  proposeAsync: vi.fn().mockResolvedValue({}),
}));

vi.mock("../queries", () => ({
  useRecordShiftAttendance: () => ({ mutateAsync: commands.record, isPending: false, isError: false }),
  useProposeShiftExtra: () => ({ mutate: commands.propose, mutateAsync: commands.proposeAsync, isPending: false, isError: false, isSuccess: false }),
}));

const day: ShiftDay = {
  stage_id: "stage-1",
  engagement_id: "job-1",
  position: 1,
  day_label: "Day 1",
  scheduled_on: "2026-12-14",
  stage_status: "RELEASED",
  day_state: null,
  crew: ["Supervisor Ravi", "Helper Kumar"].map((name, index) => ({
    membership_id: `member-${index}`,
    display_name: name,
    phone_masked: "",
    is_supervisor: index === 0,
    is_verified: false,
    verified_at: null,
    status: "ASSIGNED",
    assigned_at: "2026-12-14T06:00:00Z",
    role_code: "helper",
  })),
  role_fulfilment: [{ role_code: "helper", role_label: "Helpers", wanted_men: 2, wanted_women: 0, named_men: 0, named_women: 0, is_met: false, gap: "2 helpers" }],
  attendance: null,
  settlement: null,
  per_worker_paise: 85000,
  standard_day_hours: 8,
  overtime_hourly_paise: 12000,
  add_on_rates: { packing_materials_per_worker_day: 10000, no_lift_per_worker_day: 7500 },
  server_now: "2026-12-14T12:00:00Z",
};

function renderClose() {
  return render(
    <I18nProvider locale="en-IN" catalog={catalogs["en-IN"]}>
      <EveningClose day={day} scope={{ engagementId: "job-1", stageId: "stage-1" }} canConfirm canPropose customerFirstName="Ravi" onBusy={vi.fn()} />
    </I18nProvider>,
  );
}

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("professional day-close summary", () => {
  it("separates base wages from overtime requiring approval and retains the two-step submission", async () => {
    renderClose();
    fireEvent.click(screen.getByRole("radio", { name: "2 h" }));

    expect(screen.getByText("Base day amount")).toBeInTheDocument();
    expect(screen.getAllByText("Requires customer approval")).toHaveLength(2);
    expect(screen.queryByText(/Collect from/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Confirmed amount/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Send day summary" }));
    await waitFor(() => expect(commands.proposeAsync).toHaveBeenCalledWith(expect.objectContaining({ kind: "OVERTIME", hours: 2 })));
    expect(commands.record).toHaveBeenCalledWith({ presentCount: 2, shiftEndedAt: null });
    expect(commands.record.mock.invocationCallOrder[0]).toBeLessThan(commands.proposeAsync.mock.invocationCallOrder[0]!);
  });

  it("requests the chosen add-on separately with its original code and worker-days", () => {
    renderClose();
    fireEvent.click(screen.getByText("Additional work"));
    fireEvent.click(screen.getByRole("radio", { name: /Packing materials/ }));
    fireEvent.click(within(screen.getByRole("group", { name: "Worker-days" })).getByRole("button", { name: "One more" }));
    fireEvent.click(screen.getByRole("button", { name: /Request approval/ }));

    expect(commands.propose).toHaveBeenCalledWith(expect.objectContaining({
      kind: "ADD_ON",
      addOnCode: "packing_materials_per_worker_day",
      workerDays: 2,
      hours: 0,
    }), expect.any(Object));
    expect(commands.record).not.toHaveBeenCalled();
    expect(commands.proposeAsync).not.toHaveBeenCalled();
  });
});
