import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** V Coins and Referrals: each tab shows its totals, its list and its own rules in plain words. */

const client = { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn() };
vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));
vi.mock("@/features/finance/view/step-up-gate", () => ({ CompactStepUpGate: () => null }));

const { CoinsPanel } = await import("./coins-panel");
const { ReferralsPanel } = await import("./referrals-panel");
const { isEarning } = await import("./earn-rules-panel");

const ok = (data: unknown) => ({ data, response: new Response(null, { status: 200 }) });
const page = (results: unknown[]) => ({ next: null, previous: null, results });

const referral = {
  id: "r1",
  referrer_id: "c1",
  referrer_name: "Asha Reddy",
  referrer_phone: "+919812345601",
  referee_id: "c2",
  referee_name: "Ravi Kumar",
  referee_phone: "+919812345602",
  program_version_code: "v1",
  terms_snapshot: {},
  status: "QUALIFIED",
  attributed_at: "2026-12-10T10:00:00Z",
  qualified_at: "2026-12-14T10:00:00Z",
  reward_available_at: "2026-12-17T10:00:00Z",
  rewarded_at: null,
  reviewed_by_phone: null,
  reviewed_at: null,
  review_reason: "",
  rewards: [],
};

const offer = {
  id: "p1",
  version_code: "v1",
  reward_sides: "BOTH",
  is_active: true,
  effective_from: "2026-12-01T10:00:00Z",
  effective_until: null,
  referee_coins_amount: 100,
  referee_wallet_paise: 5_000,
  tiers: [{ min_qualified_referrals: 1, referrer_coins_amount: 100, referrer_wallet_paise: 0 }],
};

const rule = {
  id: "e1",
  name: "Festival coins",
  grant_trigger: "BOOKING_COMPLETED",
  earn_mode: "TIERED_ORDER_VALUE",
  customer_eligibility: "ALL_CUSTOMERS",
  is_active: true,
  expires_at: null as string | null,
  tiers: [{ min_order_paise: 0, max_order_paise: null, coins_amount: 5, max_coins_amount: 20 }],
};

function serve(rules: unknown[] = []) {
  const answers: Record<string, unknown> = {
    "/api/v1/operations/coins/summary/": {
      usable_coins: 1_500,
      usable_customers: 1,
      usable_value_paise: 15_000,
      waiting_coins: 0,
      waiting_customers: 0,
      expiring_coins: 0,
      expiring_customers: 0,
      given_this_month_coins: 0,
      given_this_month_customers: 0,
      used_this_month_coins: 0,
      used_this_month_customers: 0,
    },
    "/api/v1/operations/coins/": page([]),
    "/api/v1/operations/referrals/summary/": {
      joined: 1,
      waiting: 0,
      on_the_way: 1,
      paid: 0,
      paid_coins: 0,
      paid_wallet_paise: 0,
      rejected: 0,
      reversed: 0,
    },
    "/api/v1/ops/referral/attributions/": page([referral]),
    "/api/v1/ops/referral/programs/": [offer],
    "/api/v1/ops/loyalty/grant-rules/": rules,
    "/api/v1/ops/loyalty/burn-policies/": [{ id: "b1", max_burn_percent: 20, coin_value_paise: 10, is_active: true }],
    "/api/v1/ops/loyalty/settings/": {
      booking_coins_hold_working_days: 0,
      referral_hold_working_days: 3,
      referral_monthly_cap: 0,
    },
  };
  client.GET.mockImplementation((path: string) => Promise.resolve(ok(answers[path])));
}

function show(element: React.ReactElement) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={queryClient}>{element}</QueryClientProvider>);
}

beforeAll(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function close(this: HTMLDialogElement) {
    this.open = false;
  };
});

beforeEach(() => {
  client.GET.mockReset();
  client.POST.mockReset().mockResolvedValue(ok({}));
  client.PATCH.mockReset().mockResolvedValue(ok({}));
});

describe("V Coins tab", () => {
  it("says what coins are worth, and warns when bookings give none", async () => {
    serve();
    show(<CoinsPanel />);

    expect(await screen.findByText("Worth ₹150")).toBeInTheDocument();
    expect(await screen.findByText("100 coins = ₹10. Coins can pay up to 20% of an order.")).toBeInTheDocument();
    expect(await screen.findByText("Bookings give no coins right now")).toBeInTheDocument();
  });

  it("counts a rule past its end date as off, even when it was never switched off", async () => {
    serve([{ ...rule, expires_at: "2026-01-01T00:00:00Z" }]);
    show(<CoinsPanel />);

    expect(await screen.findByText("Bookings give no coins right now")).toBeInTheDocument();
    expect(screen.getByText("Ended")).toBeInTheDocument();
    expect(isEarning(rule)).toBe(true);
  });

  it("saves the waiting time without touching the referral settings", async () => {
    serve([rule]);
    show(<CoinsPanel />);

    const [, waiting] = await screen.findAllByRole("button", { name: "Change" });
    fireEvent.click(waiting!);
    fireEvent.change(screen.getByLabelText(/Working days to wait/), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(client.PATCH).toHaveBeenCalledWith("/api/v1/ops/loyalty/settings/", {
        body: { booking_coins_hold_working_days: 2 },
      }),
    );
  });
});

describe("Referrals tab", () => {
  it("shows the offer and the referral in plain words", async () => {
    serve();
    show(<ReferralsPanel />);

    expect(await screen.findByText("The inviter, for friend 1 onwards:")).toBeInTheDocument();
    expect(await screen.findByText(/3 working days after/)).toBeInTheDocument();
    const table = await screen.findByRole("table");
    expect(await within(table).findByText("Ravi Kumar")).toBeInTheDocument();
    expect(within(table).getByText("Reward on the way")).toBeInTheDocument();
    expect(within(table).getByText(/Pays from 17 Dec/)).toBeInTheDocument();
  });

  it("rejects an unpaid referral only with a reason", async () => {
    serve();
    show(<ReferralsPanel />);

    fireEvent.click(await screen.findByRole("button", { name: "Reject the referral of +919812345602" }));
    const confirm = screen.getByRole("button", { name: "Reject referral" });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "Same person" } });
    fireEvent.click(confirm);

    await waitFor(() =>
      expect(client.POST).toHaveBeenCalledWith("/api/v1/ops/referral/attributions/{attribution_id}/reject/", {
        params: { path: { attribution_id: "r1" } },
        body: { reason: "Same person" },
      }),
    );
  });

  it("pays no wallet money once that is unticked, although the old offer did", async () => {
    serve();
    show(<ReferralsPanel />);

    fireEvent.click(await screen.findByRole("button", { name: "Change offer" }));
    fireEvent.change(screen.getByLabelText(/Offer name/), { target: { value: "v2" } });
    fireEvent.click(screen.getByLabelText("Also give wallet money"));
    fireEvent.click(screen.getByRole("button", { name: "Save offer" }));

    await waitFor(() => expect(client.POST).toHaveBeenCalled());
    expect(client.POST.mock.calls[0]?.[1].body).toMatchObject({
      version_code: "v2",
      referee_coins_amount: 100,
      referee_wallet_paise: 0,
    });
  });
});
