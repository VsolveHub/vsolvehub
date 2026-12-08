import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Schemas } from "@vsolve/api-client";

import type { Visit } from "../queries";

const client = { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() };

vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));

const { CompletionDecision, outcomeRows } = await import("./completion-decision");
const { useConfirmCompletion } = await import("../queries");

/** As the visit panel mounts it: the panel owns the confirm. */
function Decision({ visit }: { visit: Visit }) {
  return <CompletionDecision visit={visit} confirm={useConfirmCompletion()} />;
}

function ok<T>(data: T) {
  return { data, error: undefined, response: new Response(null, { status: 200 }) };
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

let queryClient: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  for (const method of Object.values(client)) method.mockReset();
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
  it("leads with the decision, what was done, the note and the server's deadline", () => {
    render(<Decision visit={submitted()} />, { wrapper });

    expect(screen.getByRole("heading", { name: "Rohith says the work is done" })).toBeInTheDocument();
    expect(screen.getByText("What was done")).toBeInTheDocument();
    expect(screen.getByText("Cupboard / Hinge Repair")).toBeInTheDocument();
    expect(screen.getByText("× 2")).toBeInTheDocument();
    expect(screen.getByText("Done")).toBeInTheDocument();
    expect(screen.getByText("Note from Rohith")).toBeInTheDocument();
    expect(screen.getByText("“Replaced 2 hinges, door aligned.”")).toBeInTheDocument();
    // From `responds_by`, never a hard-coded "24 hours".
    expect(screen.getByText(/No answer by .*Sat, 5 Dec.*\? We confirm it for you\./)).toBeInTheDocument();
    expect(screen.queryByText(/24 hours/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Yes, the work is done" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Something is not right" })).toBeInTheDocument();
  });

  it("hides what was done and the note when the server sent neither", () => {
    render(<Decision visit={submitted({ outcomes: [], notes: "" })} />, { wrapper });

    expect(screen.queryByText("What was done")).not.toBeInTheDocument();
    expect(screen.queryByText(/Note from/)).not.toBeInTheDocument();
    expect(screen.queryByText("Done")).not.toBeInTheDocument();
  });

  it("confirms with the version the customer saw", async () => {
    client.POST.mockResolvedValue(ok({ ...submitted(), status: "COMPLETED" }));
    render(<Decision visit={submitted()} />, { wrapper });

    fireEvent.click(screen.getByRole("button", { name: "Yes, the work is done" }));

    await waitFor(() => expect(client.POST).toHaveBeenCalled());
    const [, init] = client.POST.mock.calls[0]!;
    expect(init.body).toEqual({ expected_version: 4 });
  });

  it("opens Something is not right with Send off until a problem is picked", async () => {
    render(<Decision visit={submitted()} />, { wrapper });

    fireEvent.click(screen.getByRole("button", { name: "Something is not right" }));

    expect(await screen.findByRole("heading", { name: "What is not right?" })).toBeInTheDocument();
    expect(screen.getByText("We hold Rohith's payment until we sort this out with you.")).toBeInTheDocument();
    // One job: no "Which job?".
    expect(screen.queryByText("Which job?")).not.toBeInTheDocument();
    const send = screen.getByRole("button", { name: "Send report" });
    expect(send).toBeDisabled();

    fireEvent.click(screen.getByRole("checkbox", { name: "Not working" }));
    expect(send).toBeEnabled();
  });

  it("sends the picked problems, the note and the chosen jobs, within 240 characters", async () => {
    client.POST.mockResolvedValue(ok({ ...submitted(), status: "DISPUTED" }));
    const visit = submitted({
      outcomes: [outcome("o-1", "t-1", "COMPLETED"), outcome("o-2", "t-2", "PARTIAL")],
    });
    render(<Decision visit={visit} />, { wrapper });

    fireEvent.click(screen.getByRole("button", { name: "Something is not right" }));
    expect(await screen.findByText("Which job?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "Poor quality" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Not finished" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Door alignment" }));
    fireEvent.change(screen.getByLabelText("Anything else? (optional)"), { target: { value: "z".repeat(400) } });
    fireEvent.click(screen.getByRole("button", { name: "Send report" }));

    await waitFor(() => expect(client.POST).toHaveBeenCalled());
    const [, init] = client.POST.mock.calls[0]!;
    expect(init.body.expected_version).toBe(4);
    expect(init.body.disputed_outcome_ids).toEqual(["o-2"]);
    expect(init.body.dispute_reason.startsWith("Not finished, Poor quality — z")).toBe(true);
    expect(init.body.dispute_reason.length).toBeLessThanOrEqual(240);
  });

  it("says why a report was refused, from the server, instead of asking to try again", async () => {
    client.POST.mockResolvedValue({
      data: undefined,
      error: {
        error: {
          code: "completion_already_answered",
          message: "This visit was already confirmed.",
          details: null,
          retryable: false,
          request_id: "req_1",
        },
      },
      response: new Response(null, { status: 409 }),
    });
    client.GET.mockResolvedValue(ok(submitted()));
    render(<Decision visit={submitted()} />, { wrapper });

    fireEvent.click(screen.getByRole("button", { name: "Something is not right" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Not working" }));
    fireEvent.click(screen.getByRole("button", { name: "Send report" }));

    expect(await screen.findByText(/This visit was already confirmed\./)).toBeInTheDocument();
    expect(screen.queryByText(/try again/)).not.toBeInTheDocument();
  });
});
