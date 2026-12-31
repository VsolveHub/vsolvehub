import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const client = { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() };
vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));

const { VehicleApprovals } = await import("./vehicle-approvals");

const ok = (data: unknown) => ({ data, response: new Response(null, { status: 200 }) });
const DECISION = "/api/v1/ops/rentals/vehicles/{vehicle_id}/decision";

const paper = (kind: string, name: string) => ({
  kind,
  name,
  state: "CHECKING",
  paper_id: `paper-${kind}`,
  expires_on: "2099-05-31",
  reason: "",
  view_url: `https://files.test/${kind}`,
  content_type: "application/pdf",
});

const creta = {
  id: "creta",
  title: "Hyundai Creta",
  kind: "CAR",
  make: "Hyundai",
  model: "Creta",
  year: 2025,
  registration_number: "TS 09 AB 1234",
  colour: "White",
  fuel: "PETROL",
  gearbox: "AUTOMATIC",
  body_type: "SUV",
  seats: 5,
  engine_cc: null,
  features: [],
  helmet_count: 0,
  helmet_sizes: "",
  photos: [{ url: "https://img.test/front.jpg", angle: "FRONT" }],
  description: "",
  daily_rate_paise: 250000,
  deposit_paise: 300000,
  km_limit_per_day: 300,
  extra_km_paise: 1200,
  late_fee_per_hour_paise: 15000,
  location_text: "Madhapur",
  pickup_address_line: "12, Main Road",
  pickup_area: "Madhapur",
  pickup_city: "Hyderabad",
  pickup_pincode: "500081",
  pickup_latitude: null,
  pickup_longitude: null,
  delivery_available: false,
  go_live_when_approved: true,
  submitted_at: "2026-12-01T00:00:00Z",
  revision: 4,
  partner_id: "p1",
  partner_name: "Sri Sai Rentals",
  partner_phone: "+919000000001",
  papers: [
    paper("REGISTRATION", "Registration certificate"),
    paper("INSURANCE", "Insurance"),
    paper("POLLUTION", "Pollution certificate"),
    paper("PERMIT", "Rental permit"),
  ],
};
const page = (...results: unknown[]) => ok({ next: null, previous: null, results });

function renderQueue() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <VehicleApprovals />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  for (const method of Object.values(client)) method.mockReset();
  client.POST.mockResolvedValue({ data: undefined, response: new Response(null, { status: 204 }) });
});

describe("vehicle approvals", () => {
  it("approves only after all four papers are ticked, with the version that was checked", async () => {
    client.GET.mockResolvedValueOnce(page(creta)).mockResolvedValue(page());
    renderQueue();

    const approve = await screen.findByRole("button", { name: "Approve vehicle" });
    const boxes = screen.getAllByRole("checkbox");
    boxes.slice(0, 3).forEach((box) => fireEvent.click(box));
    expect(approve).toBeDisabled();
    fireEvent.click(boxes[3]!);
    fireEvent.click(approve);

    await waitFor(() =>
      expect(client.POST).toHaveBeenCalledWith(DECISION, {
        params: { path: { vehicle_id: "creta" } },
        body: { action: "approve", reason: "", message: "", revision: 4 },
      }),
    );
    expect(await screen.findByText("No vehicles waiting")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Vehicle approved");
  });

  it("rejects with a reason, and asks for a message when the reason is Other", async () => {
    client.GET.mockResolvedValue(page(creta));
    renderQueue();

    fireEvent.click(await screen.findByRole("button", { name: "Reject" }));
    const dialog = await screen.findByRole("dialog", { name: "Reject this vehicle" });
    const send = within(dialog).getByRole("button", { name: "Reject vehicle" });
    expect(send).toBeDisabled();
    fireEvent.click(within(dialog).getByRole("radio", { name: "Other" }));
    expect(send).toBeDisabled();
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "Retake the photos" } });
    fireEvent.click(send);

    await waitFor(() =>
      expect(client.POST).toHaveBeenCalledWith(DECISION, {
        params: { path: { vehicle_id: "creta" } },
        body: { action: "reject", reason: "Other", message: "Retake the photos", revision: 4 },
      }),
    );
  });

  it("asks for one new paper", async () => {
    client.GET.mockResolvedValue(page(creta));
    renderQueue();

    fireEvent.click(await screen.findByRole("button", { name: "Ask for a new paper" }));
    const dialog = await screen.findByRole("dialog", { name: "Ask for a new paper" });
    fireEvent.click(within(dialog).getByRole("radio", { name: "Insurance" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Send request" }));

    await waitFor(() =>
      expect(client.POST).toHaveBeenCalledWith(DECISION, {
        params: { path: { vehicle_id: "creta" } },
        body: {
          action: "ask-for-paper",
          reason: "",
          paper_kinds: ["INSURANCE"],
          message: "",
          revision: 4,
        },
      }),
    );
  });

  it("does not let a paper that cannot be opened be ticked", async () => {
    const [first, ...rest] = creta.papers;
    client.GET.mockResolvedValue(page({ ...creta, papers: [{ ...first, view_url: null }, ...rest] }));
    renderQueue();

    expect(await screen.findByText("Can’t be opened right now")).toBeInTheDocument();
    expect(screen.getAllByRole("checkbox")[0]).toBeDisabled();
  });
});
