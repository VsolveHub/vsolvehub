import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** Each Stays rule reads as a sentence, and its Change button saves only that rule. */

const client = { GET: vi.fn(), PATCH: vi.fn() };
vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));

const rules = await import("./stay-rules");
const ok = (data: unknown) => ({ data, response: new Response(null, { status: 200 }) });

const settings = {
  free_contacts: 2,
  daily_unlock_limit: 20,
  free_property_limit: 1,
  free_room_limit: 2,
  grace_days: 0,
  trial_plan: null as string | null,
  trial_days: 30,
  gst_enabled: true,
  gst_rate_bps: 1800,
  featured_slot_price_paise: 9900,
  featured_slot_days: 30,
  featured_short_price_paise: 9900,
  featured_short_days: 30,
  updated_at: "2026-12-17T10:00:00Z",
};
const plans = [{ id: "plan-1", name: "Starter", is_active: true }];

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function close(this: HTMLDialogElement) {
    this.open = false;
  };
});

beforeEach(() => {
  client.GET.mockReset();
  client.PATCH.mockReset();
  client.GET.mockImplementation((path: string) =>
    Promise.resolve(ok(path.includes("settings") ? settings : plans)),
  );
  client.PATCH.mockImplementation((_path: string, { body }: { body: object }) =>
    Promise.resolve(ok({ ...settings, ...body })),
  );
});

function show(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

const sent = () => client.PATCH.mock.calls[0]?.[1].body as unknown;

describe("stays rules as sentences", () => {
  it("says what a zero means", () => {
    expect(rules.freeContactsText(0)).toMatch(/^Nothing is free/);
    expect(rules.freeContactsText(1)).toContain("1 owner's number free");
    expect(rules.freeListingText(0, 2)).toMatch(/cannot list anything/);
    expect(rules.planEndText(0)).toContain("the same day");
    expect(rules.planEndText(3)).toContain("3 more days");
    expect(rules.trialText(null, 30)).toMatch(/^Off/);
    expect(rules.trialText("Starter", 30)).toContain("try Starter free for 30 days");
  });

  it("shows one featured price when both options are the same", () => {
    expect(rules.featuredText(settings, true).match(/\+ GST/g)).toHaveLength(1);
    const two = { ...settings, featured_short_price_paise: 4900, featured_short_days: 7 };
    expect(rules.featuredText(two, true).match(/\+ GST/g)).toHaveLength(2);
    expect(rules.featuredText(settings, false)).not.toContain("GST");
  });

  it("refuses a GST rate above 50% and a featured price of 0", () => {
    expect(rules.gstRateBps("18")).toBe(1800);
    expect(rules.gstRateBps("60")).toBeNull();
    const draft = { price: "99", days: "30", two: false, secondPrice: "", secondDays: "" };
    expect(rules.featuredBody({ ...draft, price: "0" })).toBeNull();
    expect(rules.featuredBody({ ...draft, two: true })).toBeNull();
  });
});

describe("changing a rule", () => {
  it("shows no inputs until Change, then saves only that rule", async () => {
    show(<rules.GuestContactRules />);
    const change = await screen.findByRole("button", { name: "Change free contacts" });
    expect(screen.queryByRole("textbox")).toBeNull();

    fireEvent.click(change);
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByRole("textbox"), { target: { value: "3" } });
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));

    expect(await screen.findByText(/sees 3 owners' numbers free/)).toBeTruthy();
    expect(sent()).toEqual({ free_contacts: 3 });
  });

  it("keeps a single featured option single", async () => {
    show(<rules.HostPlanRules />);
    fireEvent.click(await screen.findByRole("button", { name: "Change featured listing" }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByRole("textbox", { name: /^Price/ }), { target: { value: "149" } });
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(client.PATCH).toHaveBeenCalled());
    expect(sent()).toEqual({
      featured_slot_price_paise: 14900,
      featured_slot_days: 30,
      featured_short_price_paise: 14900,
      featured_short_days: 30,
    });
  });

  it("asks for trial days only when a plan is picked", async () => {
    show(<rules.HostPlanRules />);
    fireEvent.click(await screen.findByRole("button", { name: "Change free trial" }));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.queryByRole("textbox")).toBeNull();
    await dialog.findByRole("option", { name: "Starter" });
    fireEvent.change(dialog.getByRole("combobox"), { target: { value: "plan-1" } });
    expect(dialog.getByRole("textbox")).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));

    expect(await screen.findByText(/try Starter free for 30 days/)).toBeTruthy();
    expect(sent()).toEqual({ trial_plan: "plan-1", trial_days: 30 });
  });
});
