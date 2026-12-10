import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { hydrateRoot, type Root } from "react-dom/client";

const state = vi.hoisted(() => ({ pathname: "/stays", sessionPending: false }));
const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));

vi.mock("next/navigation", () => ({
  usePathname: () => state.pathname,
  useRouter: () => router,
}));
vi.mock("@/lib/api/browser", () => ({ getApiClient: () => ({}) }));
vi.mock("@vsolve/query", async (importOriginal) => ({
  ...await importOriginal<typeof import("@vsolve/query")>(),
  hasRole: () => true,
  useCurrentSession: () => ({ isPending: state.sessionPending, data: { user: { id: "host-1" } } }),
  useAuthGuard: () => ({ status: "authenticated", user: { id: "host-1" } }),
  useLogout: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/features/application/queries", () => ({
  usePartnerApplication: () => ({ isPending: false, data: { status: "APPROVED", track: "STAY_HOST" } }),
}));
vi.mock("@/features/workspace/queries", () => ({
  usePartnerWorkspaceGrants: () => ({ grants: [{ workspaceKey: "A9_STAY", commercialMode: null, actions: [] }] }),
}));
vi.mock("@/features/crew-offer/view/live-offer-sheet", () => ({ LiveOfferSheet: () => null }));
vi.mock("@/features/notifications/view/notification-bell", () => ({
  NotificationNavTab: ({ label }: { label: string }) => <button type="button">{label}</button>,
}));
vi.mock("@/features/notifications/view/booking-alert-audio", () => ({ prepareBookingAlertsFromGesture: () => undefined }));

import { withI18n } from "@/i18n/test-utils";

import { PartnerShell } from "./partner-shell";

beforeEach(() => { state.pathname = "/stays"; state.sessionPending = false; });

describe("stay listing pages draw their own step frame", () => {
  it.each([
    "/stays/new",
    "/stays/properties/property-1/setup",
    "/stays/properties/property-1/rooms/new",
  ])("omits the global header and menu on %s", (pathname) => {
    state.pathname = pathname;
    render(withI18n(<PartnerShell requirePartnerRole><h1>Property setup</h1></PartnerShell>));

    expect(screen.getByRole("heading", { name: "Property setup" })).toBeInTheDocument();
    expect(screen.queryByRole("banner")).not.toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "V Solve Hub" })).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sign Out" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Account" })).not.toBeInTheDocument();
    expect(screen.queryByText("Details")).not.toBeInTheDocument();
  });

  it("keeps the dashboard header and menu on Stays home", () => {
    render(withI18n(<PartnerShell requirePartnerRole><h1>Your stays</h1></PartnerShell>));

    expect(screen.getByRole("banner")).toBeInTheDocument();
    // The wide header's menu and the phone's bottom bar both carry the name.
    expect(screen.getAllByRole("navigation", { name: "Partner navigation" }).length).toBeGreaterThan(0);
  });
});


it("hydrates consistently when another provider resolves the session before the shell", async () => {
  const ui = () => withI18n(<PartnerShell><h1>Account action</h1></PartnerShell>);
  state.sessionPending = true;
  const target = document.createElement("div");
  target.innerHTML = renderToString(ui());
  document.body.append(target);
  state.sessionPending = false;
  const recoverable = vi.fn();
  let root: Root | undefined;
  try {
    await act(async () => { root = hydrateRoot(target, ui(), { onRecoverableError: recoverable }); });
    expect(target.querySelector("h1")?.textContent).toBe("Account action");
    expect(recoverable).not.toHaveBeenCalled();
  } finally {
    await act(async () => root?.unmount());
    target.remove();
  }
});
