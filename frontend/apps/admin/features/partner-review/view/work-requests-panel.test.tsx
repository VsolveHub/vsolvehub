import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "@vsolve/ui";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const client = { GET: vi.fn(), POST: vi.fn() };
vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));

const { WorkRequestsPanel } = await import("./work-requests-panel");

function row(id: string, service: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    variant_id: `v-${id}`,
    service_name: service,
    group_name: "Construction labour",
    category_name: "Construction",
    work_kind: "TEAM_WORK" as const,
    status: "UNDER_REVIEW" as const,
    max_crew_size: 12,
    max_project_value_paise: null,
    registration_answers: {},
    review_notes: "",
    requires_insurance: true,
    updated_at: "2026-12-12T10:00:00Z",
    ...overrides,
  };
}

function wrap(children: ReactNode) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
}

describe("work they asked for, on the application review", () => {
  beforeEach(() => {
    client.POST.mockReset();
    client.POST.mockResolvedValue({ data: {}, error: undefined, response: new Response(null, { status: 200 }) });
  });

  it("groups the services and approves every waiting one in one tap", async () => {
    render(
      wrap(
        <WorkRequestsPanel
          requests={[
            row("c1", "Mason"),
            row("c2", "Shuttering Carpenter"),
            row("c3", "Welding Worker", { status: "APPROVED" }),
          ]}
        />,
      ),
    );

    expect(screen.getByText(/Construction · Construction labour · Team work/)).toBeInTheDocument();
    expect(screen.getAllByText(/Team of up to 12/)).toHaveLength(3);

    fireEvent.click(screen.getByRole("button", { name: "Approve all waiting (2)" }));

    await waitFor(() => expect(client.POST).toHaveBeenCalledTimes(2));
    const approved = client.POST.mock.calls.map(
      ([, options]) => (options as { params: { path: { capability_id: string } } }).params.path.capability_id,
    );
    expect(approved).toEqual(["c1", "c2"]);
  });

  it("shows nothing when the partner asked for no team or project work", () => {
    render(wrap(<WorkRequestsPanel requests={[]} />));
    expect(screen.queryByText("Work they asked for")).toBeNull();
  });
});
