import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { entryStatus, walletExportUrl, type WalletRow, type WalletSummary } from "../queries";

/** Operations could see one wallet total, but not who held the money or whose payment was stuck. */

const client = { GET: vi.fn() };
vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));

const { WalletsPanel } = await import("./wallets-panel");
const { WalletHistory } = await import("./wallet-history");

const ok = (data: unknown) => ({ data, response: new Response(null, { status: 200 }) });
const page = (results: unknown[]) => ok({ next: null, previous: null, results });

const summary: WalletSummary = {
  total_paise: 40_000,
  funded_customers: 1,
  added_this_month_paise: 50_000,
  added_this_month_customers: 1,
  spent_this_month_paise: 20_000,
  spent_this_month_customers: 1,
  on_hold_paise: 10_000,
  on_hold_customers: 1,
  pending_paise: 0,
  pending_payments: 0,
  attention_paise: 0,
  attention_payments: 0,
};

const row: WalletRow = {
  customer_id: "c1",
  full_name: "Asha Reddy",
  phone_number: "+919812345601",
  available_paise: 30_000,
  on_hold_paise: 10_000,
  added_paise: 50_000,
  spent_paise: 20_000,
  refunded_paise: 5_000,
  other_credits_paise: 5_000,
  last_activity_at: "2026-12-15T10:00:00Z",
};

function serve(totals: WalletSummary) {
  client.GET.mockImplementation((path: string = "") =>
    Promise.resolve(
      path.endsWith("/summary/")
        ? ok(totals)
        : path.endsWith("/policies/")
          ? ok([{ id: "p1", min_paise: 10_000, max_paise: 1_000_000, is_active: true }])
          : page([row]),
    ),
  );
}

function show(element: React.ReactElement) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={queryClient}>{element}</QueryClientProvider>);
}

beforeEach(() => client.GET.mockReset());

describe("wallets panel", () => {
  it("shows who holds the money in rupees and opens their record", async () => {
    serve(summary);
    show(<WalletsPanel />);

    expect(await screen.findByRole("link", { name: /Asha Reddy/ })).toHaveAttribute(
      "href",
      "/operations/customers/c1",
    );
    expect(await screen.findByText("₹400")).toBeInTheDocument();
    expect(screen.getByText("₹300")).toBeInTheDocument();
    expect(await screen.findByText("Customers can add ₹100 to ₹10,000 at once.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show them" })).not.toBeInTheDocument();
  });

  it("raises stuck payments, and filters both the list and the download to them", async () => {
    serve({ ...summary, attention_payments: 1, attention_paise: 10_000 });
    show(<WalletsPanel />);

    fireEvent.click(await screen.findByRole("button", { name: "Show them" }));

    await waitFor(() =>
      expect(client.GET).toHaveBeenCalledWith("/api/v1/operations/wallets/", {
        params: { query: { state: "attention" } },
      }),
    );
    expect(screen.getByRole("button", { name: "Needs attention" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("link", { name: /Download this list/ }).getAttribute("href")).toContain("state=attention");
  });
});

describe("wallet history", () => {
  const entry = {
    id: "t1",
    status: "CAPTURED",
    created_at: "2026-12-15T10:00:00Z",
    payment_reference: "",
    booking_id: null,
    failure_reason: "",
    needs_attention: false,
    adjusted_by: "",
    notes: "",
  };

  it("never shows an unpaid top-up as credited, and says why it failed", async () => {
    client.GET.mockResolvedValue(
      page([
        { ...entry, kind: "TOP_UP", status: "RELEASED", amount_paise: 10_000, failure_reason: "Not paid in time" },
      ]),
    );
    show(<WalletHistory customerId="c1" />);

    expect(await screen.findByText("Not paid in time")).toBeInTheDocument();
    expect(screen.getByText("Failed")).toBeInTheDocument();
    expect(screen.getByText("₹100")).toBeInTheDocument();
    expect(screen.queryByText("+₹100")).not.toBeInTheDocument();
  });

  it("names who made a manual change and links the booking a payment was for", async () => {
    client.GET.mockResolvedValue(
      page([
        { ...entry, kind: "ADJUSTMENT", amount_paise: 2_000, adjusted_by: "Ops Person", notes: "Late visit" },
        { ...entry, id: "t2", kind: "CHECKOUT_DEBIT", amount_paise: -20_000, booking_id: "b1" },
      ]),
    );
    show(<WalletHistory customerId="c1" />);

    expect(await screen.findByText("By Ops Person")).toBeInTheDocument();
    expect(screen.getByText("−₹200")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open booking" })).toHaveAttribute("href", "/operations/visits?id=b1");
  });
});

describe("wallet helpers", () => {
  it("puts needs attention ahead of the ledger status", () => {
    expect(entryStatus({ kind: "TOP_UP", status: "RESERVED", needs_attention: true })?.label).toBe("Needs attention");
    expect(entryStatus({ kind: "TOP_UP", status: "RESERVED", needs_attention: false })?.label).toBe("Processing");
  });

  it("exports the search as well as the filter", () => {
    expect(walletExportUrl("positive", "asha")).toContain("state=positive&q=asha");
  });
});
