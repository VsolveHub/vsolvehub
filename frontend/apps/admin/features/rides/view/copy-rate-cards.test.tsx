import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ok } from "@/features/shared/fixtures";

const client = { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() };

vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));

const { CopyRateCardsDialog } = await import("./copy-rate-cards");

let queryClient: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

const AREAS = [
  { id: "a-1", name: "Gachibowli" },
  { id: "a-2", name: "Kondapur" },
  { id: "a-3", name: "Madhapur" },
];

const card = (area: string, outcome: string, vehicle = "BIKE", kind = "RIDE") => ({
  service_area_id: area,
  service_area_name: area === "a-2" ? "Kondapur" : "Madhapur",
  vehicle_type: vehicle,
  kind,
  outcome,
});

function result(confirmed: boolean, cards: ReturnType<typeof card>[]) {
  const made = cards.filter((c) => c.outcome !== "exists").length;
  return ok({ confirmed, created: made, skipped: cards.length - made, cards });
}

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  for (const method of Object.values(client)) method.mockReset();
  client.GET.mockResolvedValue(ok(AREAS));
});

afterEach(() => {
  queryClient.clear();
});

async function open() {
  render(<CopyRateCardsDialog onClose={vi.fn()} />, { wrapper });
  const dialog = await screen.findByRole("dialog");
  await within(dialog).findByLabelText(/^Copy from/);
  return dialog;
}

function choose(dialog: HTMLElement, from: string, to: string[]) {
  fireEvent.change(within(dialog).getByLabelText(/^Copy from/), { target: { value: from } });
  for (const name of to) fireEvent.click(within(dialog).getByRole("checkbox", { name }));
}

describe("Copy rate cards to other areas", () => {
  it("needs a source and a target before it can preview", async () => {
    const dialog = await open();
    expect(within(dialog).getByRole("button", { name: "Preview" })).toBeDisabled();

    choose(dialog, "a-1", ["Kondapur"]);

    expect(within(dialog).getByRole("button", { name: "Preview" })).toBeEnabled();
  });

  it("does not offer the source area as a target", async () => {
    const dialog = await open();
    choose(dialog, "a-1", []);

    expect(within(dialog).queryByRole("checkbox", { name: "Gachibowli" })).not.toBeInTheDocument();
    expect(within(dialog).getByRole("checkbox", { name: "Kondapur" })).toBeInTheDocument();
  });

  it("previews first, writing nothing, then copies only after Copy is pressed", async () => {
    client.POST.mockResolvedValueOnce(result(false, [card("a-2", "will_create"), card("a-2", "exists", "SUV")]));
    const dialog = await open();
    choose(dialog, "a-1", ["Kondapur"]);

    fireEvent.click(within(dialog).getByRole("button", { name: "Preview" }));

    expect(await within(dialog).findByText("1 to create, 1 already there.")).toBeInTheDocument();
    expect(client.POST.mock.calls[0]![1].body).toEqual({
      source_area_id: "a-1",
      target_area_ids: ["a-2"],
      confirm: false,
    });
    expect(within(dialog).getByText("Already there, kept")).toBeInTheDocument();

    client.POST.mockResolvedValueOnce(result(true, [card("a-2", "created"), card("a-2", "exists", "SUV")]));
    fireEvent.click(within(dialog).getByRole("button", { name: "Copy 1 card" }));

    expect(await within(dialog).findByText("Done: 1 created, 1 already there.")).toBeInTheDocument();
    expect(client.POST.mock.calls[1]![1].body.confirm).toBe(true);
    expect(within(dialog).getByRole("button", { name: "Done" })).toBeInTheDocument();
  });

  it("says so, and offers no Copy, when every card is already there", async () => {
    client.POST.mockResolvedValueOnce(result(false, [card("a-2", "exists")]));
    const dialog = await open();
    choose(dialog, "a-1", ["Kondapur"]);

    fireEvent.click(within(dialog).getByRole("button", { name: "Preview" }));

    expect(await within(dialog).findByText("Nothing to copy: every card is already there.")).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: /^Copy \d/ })).not.toBeInTheDocument();
  });

  it("clears the preview when the choice changes, so Copy never runs on a stale preview", async () => {
    client.POST.mockResolvedValueOnce(result(false, [card("a-2", "will_create")]));
    const dialog = await open();
    choose(dialog, "a-1", ["Kondapur"]);
    fireEvent.click(within(dialog).getByRole("button", { name: "Preview" }));
    await within(dialog).findByText("1 to create, 0 already there.");

    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Madhapur" }));

    expect(within(dialog).queryByText(/to create/)).not.toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Preview" })).toBeInTheDocument();
  });

  it("shows the server's refusal instead of a fake success", async () => {
    client.POST.mockResolvedValueOnce({
      data: undefined,
      error: { error: { code: "validation_error", message: "This area has no active rate cards to copy." } },
      response: new Response(null, { status: 400 }),
    });
    const dialog = await open();
    choose(dialog, "a-1", ["Kondapur"]);

    fireEvent.click(within(dialog).getByRole("button", { name: "Preview" }));

    await waitFor(() => expect(within(dialog).getByRole("alert")).toBeInTheDocument());
    expect(within(dialog).queryByText(/to create/)).not.toBeInTheDocument();
  });
});
