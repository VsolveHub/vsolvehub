import { fireEvent, render, screen } from "@testing-library/react";
import type { Schemas } from "@vsolve/api-client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { withI18n } from "@/i18n/test-utils";

import { ProjectCompletionControl } from "./project-completion-control";

const mutate = vi.fn();

vi.mock("../queries", () => ({
  useCompleteProjectWithCode: () => ({
    isPending: false,
    isError: false,
    error: null,
    mutate,
    reset: vi.fn(),
  }),
}));

function engagement(status = "ACTIVE", fundingState = "FUNDED") {
  return {
    id: "engagement-1",
    status,
    completion_code_length: 4,
    stages: [{ id: "stage-1", status: "IN_PROGRESS", funding_state: fundingState }],
  } as unknown as Schemas["Engagement"];
}

describe("project completion control", () => {
  beforeEach(() => mutate.mockReset());

  it("offers one clear end-project action when all stages are funded", () => {
    render(withI18n(<ProjectCompletionControl engagement={engagement()} />));

    expect(screen.getByRole("button", { name: "End project" })).toBeInTheDocument();
    expect(screen.queryByText(/upload evidence/i)).not.toBeInTheDocument();
  });

  it("does not offer completion while a stage is unfunded", () => {
    render(withI18n(<ProjectCompletionControl engagement={engagement("ACTIVE", "REQUIRED")} />));

    expect(screen.queryByRole("button", { name: "End project" })).not.toBeInTheDocument();
  });

  it("draws the server's number of boxes and sends the code on the last digit", () => {
    render(withI18n(<ProjectCompletionControl engagement={engagement()} />));
    fireEvent.click(screen.getByRole("button", { name: "End project" }));

    const boxes = screen.getAllByLabelText(/^Digit \d of 4$/);
    expect(boxes).toHaveLength(4);
    "4719".split("").forEach((digit, index) => {
      fireEvent.change(boxes[index]!, { target: { value: digit } });
    });

    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate.mock.calls[0]?.[0]).toEqual({ code: "4719" });
  });

  it("fills every box from a pasted code", () => {
    render(withI18n(<ProjectCompletionControl engagement={engagement()} />));
    fireEvent.click(screen.getByRole("button", { name: "End project" }));

    const [first] = screen.getAllByLabelText(/^Digit \d of 4$/);
    fireEvent.paste(first!, { clipboardData: { getData: () => "8 2 6 1" } });

    expect(mutate.mock.calls[0]?.[0]).toEqual({ code: "8261" });
  });
});
