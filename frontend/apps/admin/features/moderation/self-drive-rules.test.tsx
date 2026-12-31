import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const client = { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() };
vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));

const { SelfDriveRules } = await import("./self-drive-rules");

const ok = (data: unknown) => ({ data, response: new Response(null, { status: 200 }) });

const v1 = {
  id: "v1",
  version: 1,
  grace_minutes: 60,
  late_fee_per_hour_paise: 15000,
  free_cancel_hours: 0,
  late_cancel_refund_percent: 0,
  minimum_age_car: 21,
  minimum_age_two_wheeler: 18,
  booking_gap_minutes: 120,
  inspection_hours: 8,
  charge_reply_hours: 24,
  effective_from: "2026-12-01T00:00:00Z",
  approval_reference: "OPS-01",
  created_by_name: "",
  created_at: "2026-12-01T00:00:00Z",
};
const v2 = { ...v1, id: "v2", version: 2, grace_minutes: 90, effective_from: "2099-01-31T18:30:00Z", approval_reference: "OPS-02" };
const inForce = { current: v1, upcoming: [], history: [] };
const RULES = "/api/v1/ops/rentals/vehicles/rules";

function renderRules() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <SelfDriveRules />
    </QueryClientProvider>,
  );
}

async function openEditor() {
  fireEvent.click(await screen.findByRole("button", { name: "New version" }));
  return screen.findByRole("dialog", { name: "New version of the rules" });
}

const type = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  for (const method of Object.values(client)) method.mockReset();
});

describe("self-drive rules", () => {
  it("shows the rules in force", async () => {
    client.GET.mockResolvedValue(ok(inForce));
    renderRules();

    expect(await screen.findByText(/Version 1 · From 1 Dec 2026 · Approval OPS-01/)).toBeInTheDocument();
    expect(screen.getByText("60 minutes")).toBeInTheDocument();
    expect(screen.getByText("Full refund any time before handover")).toBeInTheDocument();
  });

  it("schedules a new version from midnight in India, with the late fee in paise", async () => {
    client.GET.mockResolvedValue(ok(inForce));
    client.POST.mockResolvedValue(ok({ ...inForce, upcoming: [v2] }));
    renderRules();
    await openEditor();

    type(/Free time after the return time/, "90");
    type(/Starting late fee/, "200");
    type(/Starts on/, "2099-02-01");
    type(/Approval reference/, " OPS-02 ");
    fireEvent.click(screen.getByRole("button", { name: "Check changes" }));
    const confirm = await screen.findByRole("dialog", { name: "Check before saving" });
    expect(within(confirm).getByText(/Version 2 starts on 1 Feb 2099/)).toBeInTheDocument();
    fireEvent.click(within(confirm).getByRole("button", { name: "Save version" }));

    await waitFor(() =>
      expect(client.POST).toHaveBeenCalledWith(RULES, {
        body: expect.objectContaining({
          grace_minutes: 90,
          late_fee_per_hour_paise: 20000,
          booking_gap_minutes: 120,
          approval_reference: "OPS-02",
          effective_from: "2099-02-01T00:00:00+05:30",
        }),
      }),
    );
    expect(await screen.findByText("Scheduled version")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New version" })).toBeDisabled();
  });

  it("explains each wrong value and does not go on", async () => {
    client.GET.mockResolvedValue(ok(inForce));
    renderRules();
    await openEditor();

    type(/Free time after the return time/, "1.5");
    type(/Rent refunded after that/, "101");
    type(/Minimum age for a car/, "17");
    type(/Partner must inspect within/, "0");
    fireEvent.click(screen.getByRole("button", { name: "Check changes" }));

    expect(screen.getByText("Use a whole number, 0 or more.")).toBeInTheDocument();
    expect(screen.getByText("The refund can’t be more than 100%.")).toBeInTheDocument();
    expect(screen.getByText("The minimum age must be 18 or more.")).toBeInTheDocument();
    expect(screen.getByText("Give at least 1 hour.")).toBeInTheDocument();
    expect(screen.getByText("Choose a start date.")).toBeInTheDocument();
    expect(screen.getByText("Add the approval reference.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Check before saving" })).not.toBeInTheDocument();
  });

  it("withdraws a scheduled version", async () => {
    client.GET.mockResolvedValue(ok({ ...inForce, upcoming: [v2] }));
    client.DELETE.mockResolvedValue(ok(inForce));
    renderRules();

    fireEvent.click(await screen.findByRole("button", { name: "Withdraw" }));

    await waitFor(() =>
      expect(client.DELETE).toHaveBeenCalledWith(`${RULES}/{version_id}`, {
        params: { path: { version_id: "v2" } },
      }),
    );
    await waitFor(() => expect(screen.queryByText("Scheduled version")).not.toBeInTheDocument());
  });

  it("offers a retry when the rules cannot be loaded", async () => {
    client.GET.mockRejectedValue(new Error("offline"));
    renderRules();

    expect(await screen.findByText("The self-drive rules could not be loaded")).toBeInTheDocument();
  });
});
