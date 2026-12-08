import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ pathname: "/stays" }));
const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));

vi.mock("next/navigation", () => ({
  usePathname: () => state.pathname,
  useRouter: () => router,
}));
vi.mock("@/lib/api/browser", () => ({ getApiClient: () => ({}) }));
vi.mock("@vsolve/query", async (importOriginal) => ({
  ...await importOriginal<typeof import("@vsolve/query")>(),
  hasRole: () => true,
  useCurrentSession: () => ({ isPending: false, data: { user: { id: "host-1" } } }),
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

beforeEach(() => { state.pathname = "/stays"; });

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
