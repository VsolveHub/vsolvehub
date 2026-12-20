import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ContactPackages } from "./contact-packages";

const client = vi.hoisted(() => ({ GET: vi.fn() }));
vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));

it("shows purchased contacts and the invoice download", async () => {
  client.GET.mockResolvedValue({
    data: [{
      id: "purchase", package: "Starter", contacts_left: 2, is_usable: true, expires_at: "2027-01-17T10:00:00Z", amount_paise: 23482,
      paid_at: "2026-12-17T10:00:00Z",
      documents: [{ id: "invoice", number: "STY-2026-27-1", kind: "INVOICE" }],
    }],
    response: new Response(),
  });
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={cache}><ContactPackages enabled /></QueryClientProvider>);
  expect(await screen.findByText(/2 contacts left/)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /Download invoice/ })).toHaveAttribute(
    "href", expect.stringContaining("/api/v1/me/stays/documents/invoice/pdf"),
  );
});

it("does not offer unused credits of an expired package", async () => {
  client.GET.mockResolvedValue({
    data: [{
      id: "old", package: "Starter", contacts_left: 0, is_usable: false,
      expires_at: "2026-11-01T10:00:00Z", amount_paise: 23482, paid_at: "2026-10-01T10:00:00Z",
      documents: [],
    }],
    response: new Response(),
  });
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={cache}><ContactPackages enabled /></QueryClientProvider>);
  expect(await screen.findByText(/Expired · no contacts left to use/)).toBeInTheDocument();
  expect(screen.queryByText(/contacts left$/)).toBeNull();
});
