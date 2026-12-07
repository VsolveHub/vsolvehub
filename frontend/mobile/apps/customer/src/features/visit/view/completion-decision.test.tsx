// Ported from frontend/apps/customer/features/visit/view/completion-decision.test.tsx
import type { Schemas } from "@vsolve/api-client";
import { fireEvent, render } from "@testing-library/react-native";

import { useConfirmCompletion, type Visit } from "../queries";
import { CompletionDecision, outcomeRows } from "./completion-decision";

const mockConfirm = { mutate: jest.fn(), isPending: false, isError: false };
const mockDispute = { mutate: jest.fn(), isPending: false, isError: false };

jest.mock("../queries", () => ({
  useConfirmCompletion: () => mockConfirm,
  useDisputeCompletion: () => mockDispute,
}));

/** As the visit panel mounts it: the panel owns the confirm. */
function Decision({ visit }: { visit: Visit }) {
  return <CompletionDecision visit={visit} confirm={useConfirmCompletion()} />;
}

function task(id: string, label: string) {
  return { id, label, quantity: 1 } as Visit["work_tasks"][number];
}

function outcome(
  id: string,
  workTaskId: string,
  kind: Schemas["WorkOutcomeEnum"],
  extra: { quantity?: number; reason?: string } = {},
): Schemas["WorkOutcome"] {
  return { id, work_task_id: workTaskId, outcome: kind, quantity: extra.quantity ?? 1, reason: extra.reason ?? "" };
}

function submitted(overrides: Partial<NonNullable<Visit["completion"]>> = {}): Visit {
  return {
    id: "booking-1",
    status: "COMPLETION_SUBMITTED",
    version: 4,
    partner_display_name: "Rohith",
    work_tasks: [task("t-1", "Cupboard / Hinge Repair"), task("t-2", "Door alignment")],
    completion: {
      id: "c-1",
      notes: "Replaced 2 hinges, door aligned.",
      safety_damage_declared: false,
      submitted_at: "2026-12-04T09:22:00.000Z",
      responds_by: "2026-12-05T09:22:00.000Z",
      outcomes: [outcome("o-1", "t-1", "COMPLETED", { quantity: 2 })],
      response: null,
      ...overrides,
    },
  } as Visit;
}

beforeEach(() => {
  mockConfirm.mutate.mockReset();
  mockDispute.mutate.mockReset();
});

describe("outcomeRows", () => {
  it("gives each reported job its word, and the reason for one that could not be done", () => {
    const visit = submitted({
      outcomes: [
        outcome("o-1", "t-1", "COMPLETED"),
        outcome("o-2", "t-1", "PARTIAL"),
        outcome("o-3", "t-1", "NOT_STARTED"),
        outcome("o-4", "t-2", "BLOCKED", { reason: "No power at the socket" }),
        outcome("o-5", "t-2", "NOT_APPLICABLE"),
      ],
    });

    expect(outcomeRows(visit).map((row) => [row.word, row.reason])).toEqual([
      ["Done", ""],
      ["Part done", ""],
      ["Not done", ""],
      ["Couldn't do", "No power at the socket"],
      ["Not needed", ""],
    ]);
  });

  it("never invents a job: an outcome with no matching job is left out", () => {
    expect(outcomeRows(submitted({ outcomes: [outcome("o-1", "missing", "COMPLETED")] }))).toEqual([]);
  });
});

describe("CompletionDecision", () => {
  it("leads with the decision, what was done, the note and the server's deadline", async () => {
    const screen = await render(<Decision visit={submitted()} />);

    expect(screen.getByRole("header", { name: "Rohith says the work is done" })).toBeTruthy();
    expect(screen.getByText("What was done")).toBeTruthy();
    expect(screen.getByText(/Cupboard \/ Hinge Repair/)).toBeTruthy();
    expect(screen.getByText("Done")).toBeTruthy();
    expect(screen.getByText("Note from Rohith")).toBeTruthy();
    expect(screen.getByText("“Replaced 2 hinges, door aligned.”")).toBeTruthy();
    // From `responds_by`, never a hard-coded "24 hours".
    expect(screen.getByText(/No answer by .*5 Dec.*\? We confirm it for you\./)).toBeTruthy();
    expect(screen.queryByText(/24 hours/)).toBeNull();
    expect(screen.getByRole("button", { name: "Yes, the work is done" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Something is not right" })).toBeTruthy();
  });

  it("hides what was done and the note when the server sent neither", async () => {
    const screen = await render(<Decision visit={submitted({ outcomes: [], notes: "" })} />);

    expect(screen.queryByText("What was done")).toBeNull();
    expect(screen.queryByText(/Note from/)).toBeNull();
    expect(screen.queryByText("Done")).toBeNull();
  });

  it("confirms with the version the customer saw", async () => {
    const screen = await render(<Decision visit={submitted()} />);

    await fireEvent.press(screen.getByRole("button", { name: "Yes, the work is done" }));

    expect(mockConfirm.mutate).toHaveBeenCalledWith({ bookingId: "booking-1", expectedVersion: 4 });
  });

  it("opens Something is not right with Send off until a problem is picked", async () => {
    const screen = await render(<Decision visit={submitted()} />);

    await fireEvent.press(screen.getByRole("button", { name: "Something is not right" }));

    expect(await screen.findByText("Tap all that apply.")).toBeTruthy();
    expect(screen.getByText("We hold Rohith's payment until we sort this out with you.")).toBeTruthy();
    // One job: no "Which job?".
    expect(screen.queryByText("Which job?")).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Send report" }));
    expect(mockDispute.mutate).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole("checkbox", { name: "Not working" }));
    await fireEvent.press(screen.getByRole("button", { name: "Send report" }));
    expect(mockDispute.mutate).toHaveBeenCalled();
  });

  it("sends the picked problems, the note and the chosen jobs, within 240 characters", async () => {
    const visit = submitted({
      outcomes: [outcome("o-1", "t-1", "COMPLETED"), outcome("o-2", "t-2", "PARTIAL")],
    });
    const screen = await render(<Decision visit={visit} />);

    await fireEvent.press(screen.getByRole("button", { name: "Something is not right" }));
    expect((await screen.findAllByText("Which job?")).length).toBeGreaterThan(0);
    await fireEvent.press(screen.getByRole("checkbox", { name: "Poor quality" }));
    await fireEvent.press(screen.getByRole("checkbox", { name: "Not finished" }));
    await fireEvent.press(screen.getByRole("checkbox", { name: "Door alignment" }));
    await fireEvent.changeText(screen.getByLabelText("Anything else? (optional)"), "z".repeat(400));
    await fireEvent.press(screen.getByRole("button", { name: "Send report" }));

    const [payload] = mockDispute.mutate.mock.calls[0]!;
    expect(payload.expectedVersion).toBe(4);
    expect(payload.disputedOutcomeIds).toEqual(["o-2"]);
    expect(payload.disputeReason.startsWith("Not finished, Poor quality — z")).toBe(true);
    expect(payload.disputeReason.length).toBeLessThanOrEqual(240);
  });
});
