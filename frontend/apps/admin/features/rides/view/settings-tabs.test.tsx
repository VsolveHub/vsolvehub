import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ok } from "@/features/shared/fixtures";

const client = { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() };

vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));

const { RateCards } = await import("./rate-cards");
const { DailyFee } = await import("./daily-fee");

let queryClient: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

const CARD = {
  id: "card-1",
  service_area_id: "area-1",
  service_area_name: "Alappuzha",
  vehicle_type: "BIKE",
  base_fare_paise: 1500,
  included_distance_m: 1000,
  per_km_paise: 600,
  per_minute_paise: 100,
  minimum_fare_paise: 2500,
  free_waiting_minutes: 3,
  waiting_per_minute_paise: 100,
  is_active: true,
  version: 1,
  created_at: "2026-11-06T10:00:00Z",
};

const SLABS = [
  { vehicle_type: "BIKE", from_paise: 100, fee_paise: 900 },
  { vehicle_type: "BIKE", from_paise: 10100, fee_paise: 1900 },
  { vehicle_type: "CAB", from_paise: 100, fee_paise: 2900 },
];

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  for (const method of Object.values(client)) method.mockReset();
});

afterEach(() => {
  queryClient.clear();
});

describe("rate cards", () => {
  it("an edit sends only the changed price, as a new version", async () => {
    client.GET.mockResolvedValue(ok([CARD]));
    client.PATCH.mockResolvedValue(ok({ ...CARD, id: "card-2", per_km_paise: 700, version: 2 }));
    render(<RateCards />, { wrapper });

    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText(/Per km after that/), { target: { value: "7" } });
    fireEvent.click(screen.getByRole("button", { name: "Save new version" }));

    await waitFor(() => expect(client.PATCH).toHaveBeenCalledTimes(1));
    const [path, init] = client.PATCH.mock.calls[0]!;
    expect(path).toBe("/api/v1/operations/rides/rate-cards/{card_id}/");
    expect(init.body).toEqual({ per_km_paise: 700 });
  });

  it("switching off sends only is_active false", async () => {
    client.GET.mockResolvedValue(ok([CARD]));
    client.PATCH.mockResolvedValue(ok({ ...CARD, is_active: false }));
    render(<RateCards />, { wrapper });

    fireEvent.click(await screen.findByRole("button", { name: "Switch off" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Switch off" }).at(-1)!);

    await waitFor(() => expect(client.PATCH).toHaveBeenCalledTimes(1));
    expect(client.PATCH.mock.calls[0]![1].body).toEqual({ is_active: false });
  });
});

describe("daily fee", () => {
  it("shows each vehicle's own slabs, and no fee where there are none", async () => {
    client.GET.mockResolvedValue(ok(SLABS));
    render(<DailyFee />, { wrapper });

    const bike = (await screen.findByText("Bike")).closest("tr")!;
    expect(within(bike).getAllByRole("listitem").map((slab) => slab.textContent)).toEqual([
      "₹1 to ₹101: ₹9",
      "₹101 and above: ₹19",
    ]);
    expect(within(screen.getByText("Auto").closest("tr")!).getByText("No fee")).toBeInTheDocument();
  });

  it("saves one vehicle's whole table in paise", async () => {
    client.GET.mockResolvedValue(ok(SLABS));
    client.PUT.mockResolvedValue(ok([]));
    render(<DailyFee />, { wrapper });

    fireEvent.click(await screen.findByRole("button", { name: "Edit Bike" }));
    fireEvent.change(screen.getAllByLabelText(/^Fee/)[0]!, { target: { value: "12" } });
    fireEvent.click(screen.getByRole("button", { name: "Add slab" }));
    fireEvent.change(screen.getAllByLabelText(/^Earned at least/)[2]!, { target: { value: "501" } });
    fireEvent.change(screen.getAllByLabelText(/^Fee/)[2]!, { target: { value: "29" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(client.PUT).toHaveBeenCalledTimes(1));
    const [path, init] = client.PUT.mock.calls[0]!;
    expect(path).toBe("/api/v1/operations/rides/fee-slabs/{vehicle_type}/");
    expect(init).toMatchObject({ params: { path: { vehicle_type: "BIKE" } } });
    expect(init.body).toEqual({
      slabs: [
        { from_paise: 100, fee_paise: 1200 },
        { from_paise: 10100, fee_paise: 1900 },
        { from_paise: 50100, fee_paise: 2900 },
      ],
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("shows what is wrong under each box, and saves nothing", async () => {
    client.GET.mockResolvedValue(ok(SLABS));
    render(<DailyFee />, { wrapper });

    fireEvent.click(await screen.findByRole("button", { name: "Edit Bike" }));
    fireEvent.change(screen.getAllByLabelText(/^Fee/)[0]!, { target: { value: "0.5" } });
    fireEvent.change(screen.getAllByLabelText(/^Earned at least/)[1]!, { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Add slab" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(screen.getByText("A fee is ₹0 or at least ₹1.")).toBeInTheDocument();
    expect(screen.getByText("Another slab starts at this amount.")).toBeInTheDocument();
    expect(screen.getByText("Enter the earnings in rupees.")).toBeInTheDocument();
    expect(screen.getByText("Enter the fee in rupees.")).toBeInTheDocument();
    expect(client.PUT).not.toHaveBeenCalled();
  });

  it("removing every slab saves an empty table, which means no fee", async () => {
    client.GET.mockResolvedValue(ok(SLABS));
    client.PUT.mockResolvedValue(ok([]));
    render(<DailyFee />, { wrapper });

    fireEvent.click(await screen.findByRole("button", { name: "Edit Cab" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove slab 1" }));
    expect(screen.getByText("No slabs. Captains with this vehicle will pay no fee.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(client.PUT).toHaveBeenCalledTimes(1));
    expect(client.PUT.mock.calls[0]![1].body).toEqual({ slabs: [] });
  });

  it("closes from the close button only, and saves nothing", async () => {
    client.GET.mockResolvedValue(ok(SLABS));
    render(<DailyFee />, { wrapper });

    fireEvent.click(await screen.findByRole("button", { name: "Edit Cab" }));
    fireEvent.click(screen.getByRole("dialog"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(client.PUT).not.toHaveBeenCalled();
  });

  it("keeps the dialog open with the server's refusal", async () => {
    client.GET.mockResolvedValue(ok(SLABS));
    client.PUT.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<DailyFee />, { wrapper });

    fireEvent.click(await screen.findByRole("button", { name: "Edit Cab" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});
