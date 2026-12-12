import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "@vsolve/ui";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const client = {
  GET: vi.fn(),
  POST: vi.fn(),
  PATCH: vi.fn(),
  PUT: vi.fn(),
  DELETE: vi.fn(),
};

const nav = vi.hoisted(() => ({
  search: "",
  pathname: "/operations/partners",
  replace: vi.fn(),
}));

vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(nav.search),
  usePathname: () => nav.pathname,
  useRouter: () => ({ replace: nav.replace }),
}));

vi.mock("@/features/partners/view/partner-activity", () => ({
  PartnerActivity: ({ partnerId }: { partnerId: string }) => (
    <div data-testid="partner-activity">Activity for {partnerId}</div>
  ),
}));
vi.mock("@/features/partners/view/tax-profile", () => ({
  TaxProfileSection: ({ partnerId }: { partnerId: string }) => (
    <div data-testid="tax-profile">Tax profile for {partnerId}</div>
  ),
}));
vi.mock("@/features/partner-availability/view/partner-hours", () => ({
  PartnerHours: ({ partnerId }: { partnerId: string }) => (
    <div data-testid="partner-hours">Hours for {partnerId}</div>
  ),
}));

const { UnifiedPartnersWorkspace } = await import("./unified-partners-workspace");

const ME_ID = "11111111-1111-1111-1111-111111111111";

const QUEUE_ROWS = [
  {
    id: "app-1",
    status: "UNDER_REVIEW",
    track: "SERVICES",
    version: 3,
    display_name: "Ramesh Verma",
    submitted_at: "2026-12-01T08:40:00Z",
    review_assigned_to_id: ME_ID,
    review_assigned_at: "2026-12-01T09:00:00Z",
    updated_at: "2026-12-01T09:00:00Z",
    area_pending: false,
    area_tag: "Madhapur",
  },
  {
    id: "app-2",
    status: "SUBMITTED",
    track: "EMPLOYER",
    version: 1,
    display_name: "Apex Care Facilities",
    submitted_at: "2026-12-01T09:10:00Z",
    review_assigned_to_id: null,
    review_assigned_at: null,
    updated_at: "2026-12-01T09:10:00Z",
    area_pending: false,
    area_tag: "Banjara Hills",
  },
];

const DIRECTORY_ROWS = [
  {
    id: "partner-5",
    display_name: "Kiran Electricals",
    phone_number: "+919849011223",
    experience_years: 9,
    application_id: "app-5",
    application_status: "APPROVED",
    submitted_at: "2026-11-12T09:00:00Z",
    reviewed_at: "2026-11-13T11:30:00Z",
    skills: [{ code: "electrical", name: "Electrical Wiring" }],
    service_count: 3,
    service_area_count: 2,
    created_at: "2026-11-12T09:00:00Z",
  },
];

const CREW_LEADS = [
  {
    id: "cap-1",
    partner_id: "partner-5",
    partner_name: "Kiran Electricals",
    variant_id: "variant-1",
    trade_name: "Standard",
    service_name: "Mason",
    group_name: "Construction labour",
    category_name: "Construction",
    archetype: "A3_TIME_BLOCK",
    status: "UNDER_REVIEW",
    areas: [{ id: "area-1", name: "Hyderabad 500032" }],
    crew_size: 4,
    max_crew_size: 10,
    max_project_value_paise: null,
    application_status: "APPROVED",
    review_notes: "",
    requested_at: "2026-12-01T09:10:00Z",
    reviewed_at: null,
  },
];

function ok(data: unknown) {
  return Promise.resolve({ data, error: undefined, response: new Response(null, { status: 200 }) });
}

let queryClient: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  nav.search = "";
  nav.replace.mockReset();
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  window.matchMedia = vi.fn().mockImplementation((media: string) => ({
    matches: true,
    media,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;

  client.GET.mockImplementation((path: string, init?: { params?: { path?: Record<string, string>; query?: Record<string, unknown> } }) => {
    if (path === "/api/v1/auth/session/") {
      return ok({ user: { id: ME_ID, roles: ["operations"] }, active_role: "operations" });
    }
    if (path === "/api/v1/operations/partner-applications/") {
      const unassigned = init?.params?.query?.unassigned;
      return ok({
        next: null,
        previous: null,
        results: unassigned ? QUEUE_ROWS.filter((r) => !r.review_assigned_to_id) : QUEUE_ROWS,
      });
    }
    if (path === "/api/v1/operations/partner-applications/{application_id}/") {
      const appId = init?.params?.path?.application_id;
      if (appId === "app-1") {
        return ok({
          id: "app-1",
          partner_id: "partner-1",
          status: "UNDER_REVIEW",
          track: "SERVICES",
          version: 3,
          display_name: "Ramesh Verma",
          biography: "AC specialist",
          experience_years: 7,
          skill_codes: ["ac_repair"],
          service_variant_ids: ["v-1"],
          service_area_ids: ["area-1"],
          requested_postal_codes: ["500081"],
          area_requests: [
            {
              id: "ar-1",
              postal_code: "500081",
              status: "READY",
              covering_area_id: "area-1",
              covering_area_name: "Madhapur",
              place: "Madhapur",
            },
          ],
          area_details: [
            {
              service_area_id: "area-1",
              name: "Madhapur",
              zone: "West",
              hours_set: true,
              offers_partner_trades: true,
            },
          ],
          services_not_offered: [],
          change_request_message: "",
          submitted_at: "2026-12-01T08:40:00Z",
          review_assigned_to_id: ME_ID,
          review_assigned_at: "2026-12-01T09:00:00Z",
          reviewed_at: null,
          consents: [{ id: "c-1" }],
          documents: [
            {
              id: "doc-1",
              kind: "GOVERNMENT_ID",
              version: 1,
              status: "PENDING",
              content_type: "image/jpeg",
              uploaded_at: "2026-12-01T08:30:00Z",
              review_reason: "",
            },
          ],
          transitions: [],
          employer: null,
          employer_hints: [],
          employer_checks: [],
        });
      }
      if (appId === "app-2") {
        return ok({
          id: "app-2",
          partner_id: "partner-2",
          status: "SUBMITTED",
          track: "EMPLOYER",
          version: 1,
          display_name: "Apex Care Facilities",
          biography: "",
          experience_years: 5,
          skill_codes: [],
          service_variant_ids: [],
          service_area_ids: [],
          requested_postal_codes: [],
          area_requests: [],
          area_details: [],
          services_not_offered: [],
          change_request_message: "",
          submitted_at: "2026-12-01T09:10:00Z",
          review_assigned_to_id: null,
          review_assigned_at: null,
          reviewed_at: null,
          consents: [{ id: "c-2" }],
          documents: [],
          transitions: [],
          employer: null,
          employer_hints: [],
          employer_checks: [],
        });
      }
      return ok({
        id: "app-5",
        partner_id: "partner-5",
        status: "APPROVED",
        track: "SERVICES",
        version: 6,
        display_name: "Kiran Electricals",
        biography: "Certified crew",
        experience_years: 9,
        skill_codes: ["electrical"],
        service_variant_ids: ["v-1"],
        service_area_ids: ["area-1"],
        requested_postal_codes: [],
        area_requests: [],
        area_details: [],
        services_not_offered: [],
        change_request_message: "",
        submitted_at: "2026-11-12T09:00:00Z",
        review_assigned_to_id: null,
        review_assigned_at: null,
        reviewed_at: "2026-11-13T11:30:00Z",
        consents: [{ id: "c-1" }],
        documents: [
          {
            id: "doc-5",
            kind: "GOVERNMENT_ID",
            version: 1,
            status: "APPROVED",
            content_type: "image/jpeg",
            uploaded_at: "2026-11-12T08:50:00Z",
            review_reason: "",
          },
        ],
        transitions: [],
        employer: null,
        employer_hints: [],
        employer_checks: [],
      });
    }
    if (path === "/api/v1/operations/partners/") {
      return ok({ next: null, previous: null, results: DIRECTORY_ROWS });
    }
    if (path === "/api/v1/operations/partners/{partner_id}/") {
      const pid = init?.params?.path?.partner_id;
      return ok({
        id: pid,
        display_name:
          pid === "partner-1"
            ? "Ramesh Verma"
            : pid === "partner-2"
              ? "Apex Care Facilities"
              : "Kiran Electricals",
        phone_number: "+919849011223",
        biography: "Certified crew",
        experience_years: 9,
        application_id: pid === "partner-1" ? "app-1" : pid === "partner-2" ? "app-2" : "app-5",
        application_status:
          pid === "partner-1" ? "UNDER_REVIEW" : pid === "partner-2" ? "SUBMITTED" : "APPROVED",
        application_version: pid === "partner-1" ? 3 : pid === "partner-2" ? 1 : 6,
        change_request_message: "",
        submitted_at: "2026-11-12T09:00:00Z",
        reviewed_at: "2026-11-13T11:30:00Z",
        skills: [{ code: "electrical", name: "Electrical Wiring" }],
        services: [{ code: "mcb-db", name: "MCB Panel Upgrade" }],
        service_areas: [{ code: "madhapur", name: "Madhapur" }],
        documents: [],
        transitions: [],
        business_profile: null,
      });
    }
    if (path === "/api/v1/partner/skills/") {
      return ok([{ code: "electrical", name: "Electrical Wiring" }]);
    }
    if (path === "/api/v1/operations/capability-requests/") {
      const status = init?.params?.query?.status;
      return ok({ results: status === "UNDER_REVIEW" ? CREW_LEADS : [] });
    }
    if (path === "/api/v1/service-areas/") {
      return ok([]);
    }
    return ok({});
  });
});

afterEach(() => {
  queryClient.clear();
  vi.clearAllMocks();
});

describe("UnifiedPartnersWorkspace", () => {
  it("opens on Needs review by default, auto-selects first queue row, and bridges into the 4-tab inspector", async () => {
    nav.search = "";
    render(<UnifiedPartnersWorkspace />, { wrapper });

    expect(await screen.findByText("Ramesh Verma")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /awaiting review/i })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Review queue filter" })).toHaveValue("all");
    expect(screen.getByRole("option", { name: "Unassigned" })).toBeInTheDocument();

    // Auto-selects first queue item immediately and displays Readiness gates on KYC tab
    expect(await screen.findByText("Audited KYC documents")).toBeInTheDocument();
    expect(screen.getByText(/Readiness gates:/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Approve" })).toBeDisabled();

    // Selecting another item shows visible disabled decisions until claimed
    fireEvent.click(screen.getByRole("button", { name: /Apex Care Facilities/i }));
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Apex Care Facilities" })).toBeInTheDocument();
    });
    expect(screen.getAllByRole("button", { name: "Claim to review" }).length).toBeGreaterThanOrEqual(
      1,
    );
    expect(screen.getByRole("button", { name: "Start review" })).toBeDisabled();

    // Return to Ramesh Verma and switch through Overview & Work tabs
    fireEvent.click(screen.getByRole("button", { name: /Ramesh Verma/i }));
    fireEvent.click(screen.getByRole("tab", { name: /Overview & Trade/i }));
    expect(await screen.findByText(/Requested PIN 500081 is now live in Madhapur/i)).toBeInTheDocument();
    expect(screen.getByText("MCB Panel Upgrade")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Work & Money/i }));
    expect(await screen.findByTestId("partner-activity")).toHaveTextContent("partner-1");
  });

  it("opens directly to a partner record from ?partner= deep link and reveals KYC + standing controls", async () => {
    nav.search = "partner=partner-5";
    render(<UnifiedPartnersWorkspace />, { wrapper });

    const heading = await screen.findByRole("heading", { name: "Kiran Electricals" });
    expect(heading).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Call/i })).toHaveAttribute("href", "tel:+919849011223");
    expect(screen.getByRole("button", { name: "Suspend" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /KYC & Verification/i }));
    expect(await screen.findByText("Audited KYC documents")).toBeInTheDocument();
  });

  it("lists the crew leads waiting for approval and jumps to the agency partner inspector", async () => {
    nav.search = "mode=crew-leads";
    render(<UnifiedPartnersWorkspace />, { wrapper });

    // Who, which trade, where, and how many people are on the roster today.
    expect(await screen.findByText("Mason")).toBeInTheDocument();
    expect(screen.getByText("Hyderabad 500032")).toBeInTheDocument();
    expect(screen.getByText(/4 people on the roster/)).toBeInTheDocument();
    expect(screen.getByText(/says up to 10/)).toBeInTheDocument();
    // Operations no longer checks crew documents.
    expect(screen.queryByRole("tab", { name: /crew documents/i })).toBeNull();

    fireEvent.click(await screen.findByRole("button", { name: /Kiran Electricals →/i }));

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Kiran Electricals" })).toBeInTheDocument();
    });
    expect(
      within(screen.getByRole("tablist", { name: /Partner workspace modes/i })).getByRole("tab", {
        name: /All partners/i,
      }),
    ).toHaveAttribute("aria-selected", "true");
  });

  it("approves a crew lead in one tap through the decision endpoint", async () => {
    nav.search = "mode=crew-leads";
    client.POST.mockImplementation(() =>
      Promise.resolve({
        data: { ...CREW_LEADS[0], status: "APPROVED" },
        error: undefined,
        response: new Response(null, { status: 200 }),
      }),
    );
    render(<UnifiedPartnersWorkspace />, { wrapper });

    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));

    await waitFor(() => {
      expect(client.POST).toHaveBeenCalledWith(
        "/api/v1/operations/capability-requests/{capability_id}/decision/",
        expect.objectContaining({
          params: { path: { capability_id: "cap-1" } },
          body: { action: "approve", note: "" },
        }),
      );
    });
  });

  it("asks why before asking for changes, rejecting or suspending, and sends the note", async () => {
    nav.search = "mode=crew-leads";
    client.POST.mockImplementation(() =>
      Promise.resolve({
        data: { ...CREW_LEADS[0], status: "CHANGES_REQUIRED" },
        error: undefined,
        response: new Response(null, { status: 200 }),
      }),
    );
    render(<UnifiedPartnersWorkspace />, { wrapper });

    fireEvent.click(await screen.findByRole("button", { name: "Ask for changes" }));
    const send = await screen.findByRole("button", { name: "Send to partner" });
    // The server refuses a blank note, so the button waits for one instead of failing.
    expect(send).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/What should they change/i), {
      target: { value: "Add the areas you cover" },
    });
    expect(send).toBeEnabled();
    fireEvent.click(send);

    await waitFor(() => {
      expect(client.POST).toHaveBeenCalledWith(
        "/api/v1/operations/capability-requests/{capability_id}/decision/",
        expect.objectContaining({
          body: { action: "request_changes", note: "Add the areas you cover" },
        }),
      );
    });
  });
});
