import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ok, refusal, sessionState } from "@/features/shared/fixtures";

/**
 * The Operations shell.
 *
 * The branch worth testing is the one between *holding* a grant and *acting* as
 * it. Django's permissions ask the second question — `IsOperationsUser` and
 * `HasRecentOperationsStepUp` both compare `UserSession.active_role` — so a user
 * with an Operations grant signed in as Customer is refused by every endpoint. A
 * shell that rendered on the grant alone would show a working console where
 * every action returns 403; one that showed "no access" to somebody a
 * role-switch away is how a reviewer concludes their account is broken.
 *
 * That branch is also the front door, not a corner case:
 * `create_authenticated_session` takes the alphabetically first grant and
 * `verify_login_otp` re-grants `customer` on every login, so `customer` beats
 * `operations` for everybody, every time.
 */

const client = { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() };

vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));

/** The route the shell believes it is on. Set per test. */
const route = vi.hoisted(() => ({ pathname: "/", push: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => route.pathname,
  useRouter: () => ({ push: route.push }),
}));

const { OperationsShell } = await import("./operations-shell");

let queryClient: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

function renderShell() {
  return render(
    <OperationsShell>
      <p>Queue</p>
    </OperationsShell>,
    { wrapper },
  );
}

/** A session acting as `role`, granted everything in `grants`. */
function acting(role: string, grants: string[]) {
  return ok(
    sessionState({
      active_role: role,
      user: { ...sessionState().user!, roles: grants },
    }),
  );
}

beforeEach(() => {
  route.pathname = "/";
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  for (const method of Object.values(client)) method.mockReset();
});

afterEach(() => {
  queryClient.clear();
});

describe("acting as the role, not merely holding it", () => {
  it("renders the console when Django has Operations selected", async () => {
    client.GET.mockResolvedValue(ok(sessionState()));
    renderShell();

    expect(await screen.findByText("Queue")).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: /Operations workspaces/i })).toBeInTheDocument();
  });

  it("offers the switch when the grant is held but another role is active", async () => {
    client.GET.mockResolvedValue(acting("customer", ["customer", "operations"]));
    renderShell();

    expect(
      await screen.findByRole("button", { name: /switch to operations/i }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Queue")).not.toBeInTheDocument();
  });

  it("refuses outright when the grant is not held at all", async () => {
    client.GET.mockResolvedValue(acting("customer", ["customer"]));
    renderShell();

    expect(await screen.findByText(/do not have access/i)).toBeInTheDocument();
    expect(screen.getByText(/granted per account/i)).toBeInTheDocument();
    // Offering a switch to a role they do not hold would be a button that
    // cannot work.
    expect(screen.queryByRole("button", { name: /switch to/i })).not.toBeInTheDocument();
  });

  it("shows the sign-in and nothing about what is behind it", async () => {
    client.GET.mockResolvedValue(refusal("not_authenticated", 403));
    renderShell();

    expect(await screen.findByRole("heading", { name: "Operations" })).toBeInTheDocument();
    // The nav is inside the authenticated branch on purpose.
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    expect(screen.queryByText(/compatibility rules|dispatch recovery|refunds/i)).not.toBeInTheDocument();
  });
});

describe("the workspaces", () => {
  it("reaches every route this console owns, refunds included", async () => {
    // A page with no link to it is the defect this list exists to prevent —
    // refunds used to sit behind a `finance` role nobody was granted, which was
    // the same problem wearing a permission.
    //
    // Asserted as an exact ordered list rather than a subset, deliberately: a
    // `toContain` check would pass while a newly built workspace sat unreachable,
    // which is precisely how `/operations/*` shipped once already.
    client.GET.mockResolvedValue(ok(sessionState()));
    renderShell();

    const nav = await screen.findByRole("navigation", { name: /Operations workspaces/i });
    const hrefs = Array.from(nav.querySelectorAll("a")).map((link) => link.getAttribute("href"));

    expect(hrefs).toEqual([
      // Today
      "/",
      "/operations/cases",
      // Services: one workspace per service
      "/operations/home-services",
      "/operations/requests",
      "/operations/rentals",
      "/operations/stays",
      "/operations/rides",
      "/operations/listings",
      // Partners (Applications, All partners and Crew documents are unified on /operations/partners)
      "/operations/partners",
      "/operations/areas",
      "/operations/area-requests",
      "/operations/coverage",
      "/operations/partners/import",
      // Customers
      "/operations/customers",
      "/operations/stories",
      "/operations/loyalty",
      "/operations/feedback",
      "/operations/account-deletions",
      // Money
      "/finance",
      "/operations/payouts",
      "/operations/commercial-policy",
      // Insights
      "/operations/dashboards/overview",
      "/operations/reports",
      // System
      "/operations/kill-switches",
      "/operations/notification-health",
      "/operations/profile",
    ]);
  });

  it("marks the workspace being looked at, and only that one", async () => {
    route.pathname = "/operations/home-services";
    client.GET.mockResolvedValue(ok(sessionState()));
    renderShell();

    const current = await screen.findAllByRole("link", { current: "page" });
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveAttribute("href", "/operations/home-services");
  });

  it("marks a workspace on its sub-routes too", async () => {
    route.pathname = "/operations/partners";
    client.GET.mockResolvedValue(ok(sessionState()));
    renderShell();

    const current = await screen.findAllByRole("link", { current: "page" });
    expect(current[0]).toHaveAttribute("href", "/operations/partners");
  });
});

describe("the header", () => {
  it("names the signed-in account, never a placeholder person", async () => {
    // It used to print "Priya Nair (Dispatch)" for a 9999999999 or blank number.
    client.GET.mockResolvedValue(
      ok(
        sessionState({
          user: { ...sessionState().user!, phone_number: "9999999999", display_name: "", full_name: "" },
        }),
      ),
    );
    renderShell();

    expect(await screen.findByRole("link", { name: "9999999999" })).toHaveAttribute(
      "href",
      "/operations/profile",
    );
    expect(screen.queryByText(/Priya/)).not.toBeInTheDocument();
  });

  it("prefers the account's own name", async () => {
    client.GET.mockResolvedValue(ok(sessionState()));
    renderShell();

    expect(await screen.findByRole("link", { name: "Ops Reviewer" })).toBeInTheDocument();
  });
});

describe("the top bar", () => {
  beforeEach(() => {
    if (!HTMLDialogElement.prototype.showModal) {
      HTMLDialogElement.prototype.showModal = function showModal() {
        this.setAttribute("open", "");
      };
    }
    if (!HTMLDialogElement.prototype.close) {
      HTMLDialogElement.prototype.close = function close() {
        this.removeAttribute("open");
      };
    }
    route.push.mockReset();
  });

  it("opens the quick search from the search field and jumps on Enter", async () => {
    client.GET.mockResolvedValue(ok(sessionState()));
    renderShell();

    fireEvent.click(await screen.findByRole("button", { name: /Find a screen, Ctrl K/i }));
    const searchInput = await screen.findByRole("textbox", { name: "Find an Operations screen" });
    fireEvent.change(searchInput, { target: { value: "Coverage" } });
    fireEvent.keyDown(searchInput, { key: "Enter" });

    expect(route.push).toHaveBeenCalledWith("/operations/coverage");
  });

  it("moves through the quick-search results with the arrow keys", async () => {
    client.GET.mockResolvedValue(ok(sessionState()));
    renderShell();

    fireEvent.click(await screen.findByRole("button", { name: /Find a screen, Ctrl K/i }));
    const searchInput = await screen.findByRole("textbox", { name: "Find an Operations screen" });
    fireEvent.change(searchInput, { target: { value: "a" } });
    const dialog = screen.getByRole("dialog");
    const links = within(dialog).getAllByRole("link");
    expect(links[0]).toHaveAttribute("aria-current", "true");

    fireEvent.keyDown(searchInput, { key: "ArrowDown" });
    expect(within(dialog).getAllByRole("link")[1]).toHaveAttribute("aria-current", "true");
    fireEvent.keyDown(searchInput, { key: "ArrowUp" });
    expect(within(dialog).getAllByRole("link")[0]).toHaveAttribute("aria-current", "true");
  });

  it("opens the quick search with Ctrl K from any page", async () => {
    client.GET.mockResolvedValue(ok(sessionState()));
    renderShell();
    await screen.findByText("Queue");

    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(await screen.findByRole("textbox", { name: "Find an Operations screen" })).toBeInTheDocument();
  });

  it("keeps the account menu closed until asked, then offers profile and sign out", async () => {
    client.GET.mockResolvedValue(ok(sessionState()));
    renderShell();

    const trigger = await screen.findByRole("button", { name: "Account menu" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    fireEvent.click(trigger);
    const menu = screen.getByRole("menu");
    expect(within(menu).getByRole("menuitem", { name: /my profile/i })).toHaveAttribute(
      "href",
      "/operations/profile",
    );
    expect(within(menu).getByRole("menuitem", { name: /sign out/i })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("splits Operations (dev) into two lines and renders light-mode controls only", async () => {
    client.GET.mockResolvedValue(
      ok(
        sessionState({
          user: {
            ...sessionState().user!,
            display_name: "Operations (dev)",
            full_name: "Nikhil",
          },
        }),
      ),
    );
    renderShell();

    const trigger = await screen.findByRole("button", { name: "Account menu" });
    expect(within(trigger).getByText("N")).toBeInTheDocument();
    expect(within(trigger).getByText("Operations")).toBeInTheDocument();
    expect(within(trigger).getByText("dev")).toBeInTheDocument();

    expect(
      screen.queryByRole("button", { name: /switch to dark mode|switch to light mode/i }),
    ).not.toBeInTheDocument();
  });
});

describe("the phone menu", () => {
  it("opens as a named dialog, closes on Escape and on a link", async () => {
    client.GET.mockResolvedValue(ok(sessionState()));
    renderShell();

    fireEvent.click(await screen.findByRole("button", { name: "Open navigation menu" }));
    const drawer = screen.getByRole("dialog", { name: /navigation menu/i });
    expect(within(drawer).getByRole("button", { name: "Close navigation menu" })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Open navigation menu" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("link", { name: "Kill switches" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
