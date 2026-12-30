import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Schemas } from "@vsolve/api-client";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ScopeAmendment } from "../queries";

const client = { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() };
vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));

const handoff = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock("@/features/payment/standalone-handoff", () => ({ completeOrOpenCheckout: handoff.open }));

const { ExtraWork } = await import("./extra-work");

const ok = (data: unknown) => ({ data, error: undefined, response: new Response(null, { status: 200 }) });

function amendment(overrides: Partial<ScopeAmendment> = {}): ScopeAmendment {
  return {
    id: "amend-1",
    status: "PROPOSED",
    reason: "A second tap needs replacing",
    total_paise: 50_000,
    lines: [{ id: "line-1", label: "Tap replacement", quantity: 2, amount_paise: 50_000 }],
    ...overrides,
  } as unknown as ScopeAmendment;
}

function preview(overrides: Partial<Schemas["PaymentPreview"]> = {}): Schemas["PaymentPreview"] {
  return {
    amount_paise: 50_000,
    price_paise: 50_000,
    taxes_and_fee_paise: 0,
    deposit_paise: 0,
    lines: [],
    payment_attempt_id: null,
    coupon: { code: "SAVE100", discount_paise: 10_000 },
    coupon_error: null,
    coins: {
      allowed: true, usable_coins: 0, saving_paise: 0, applied_coins: 0, discount_paise: 0,
      spendable_coins: 0, pending_coins: 0, next_unlock_coins: 0, next_unlock_at: null,
    },
    wallet: { allowed: true, balance_paise: 0, applied_paise: 0 },
    to_pay_paise: 40_000,
    ...overrides,
  };
}

function serve(price: Schemas["PaymentPreview"]) {
  client.POST.mockImplementation((path: string) =>
    Promise.resolve(ok(path === "/api/v1/customer/payment-preview/" ? price : { payment_attempt_id: "attempt-2" })),
  );
}

const approvals = () => client.POST.mock.calls.filter(([path]) => String(path).includes("approve"));

let queryClient: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);

beforeEach(() => {
  window.sessionStorage.clear();
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  for (const method of Object.values(client)) method.mockReset();
  handoff.open.mockReset();
  handoff.open.mockResolvedValue({ mode: "checkout" });
});
afterEach(() => queryClient.clear());

describe("ExtraWork", () => {
  it("prices the extra work apart and pays for it on its own", async () => {
    serve(preview());
    const onSettled = vi.fn();
    render(<ExtraWork amendment={amendment()} bookingId="b-1" onSettled={onSettled} />, { wrapper });

    expect(screen.getByText("Extra work requested")).toBeInTheDocument();
    expect(screen.getByText("Extra total").nextElementSibling).toHaveTextContent("₹500");
    fireEvent.click(await screen.findByRole("button", { name: "Approve and pay ₹400" }));

    await waitFor(() => expect(handoff.open).toHaveBeenCalledWith("attempt-2", expect.anything()));
    expect(approvals()).toHaveLength(1);
    expect(approvals()[0]![1].body).toMatchObject({ expected_to_pay_paise: 40_000 });
    await waitFor(() => expect(onSettled).toHaveBeenCalled());
  });

  it("asks for nothing online when the coupon covers it", async () => {
    serve(preview({ to_pay_paise: 0 }));
    render(<ExtraWork amendment={amendment()} bookingId="b-1" onSettled={vi.fn()} />, { wrapper });

    expect(await screen.findByRole("button", { name: "Approve and confirm" })).toBeEnabled();
  });

  it("keeps an approved but unpaid change open, and a dead payment starts a new one", async () => {
    serve(preview());
    render(<ExtraWork amendment={amendment({ status: "PAYMENT_PENDING" })} bookingId="b-1" onSettled={vi.fn()} />, {
      wrapper,
    });

    const pay = await screen.findByRole("button", { name: "Pay ₹400" });
    expect(screen.queryByRole("button", { name: "Decline" })).not.toBeInTheDocument();
    fireEvent.click(pay);
    await waitFor(() => expect(handoff.open).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(pay).toBeEnabled());
    fireEvent.click(pay);
    await waitFor(() => expect(approvals()).toHaveLength(2));

    // Two different payments: the first key would replay the payment that failed.
    const [first, second] = approvals().map(([, init]) => JSON.stringify(init.params ?? init.headers));
    expect(first).not.toBe(second);
  });

  it("is gone once the change is settled", () => {
    serve(preview());
    render(<ExtraWork amendment={amendment({ status: "APPLIED" as never })} bookingId="b-1" onSettled={vi.fn()} />, {
      wrapper,
    });
    expect(screen.queryByText("Extra work requested")).not.toBeInTheDocument();
  });
});
