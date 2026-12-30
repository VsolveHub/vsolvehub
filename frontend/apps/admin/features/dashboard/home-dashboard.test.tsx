import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HomeDashboard } from "./home-dashboard";

const client = { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() };

vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));
vi.mock("@vsolve/query", async () => {
  const actual = await vi.importActual<typeof import("@vsolve/query")>("@vsolve/query");
  return {
    ...actual,
    useCurrentSession: () => ({ data: { user: { id: "ops-user-1" } } }),
  };
});

let queryClient: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

  client.GET.mockImplementation((path: string) => {
    const isCurrent = path.includes("date_start=2026-11-23");

    if (path.includes("/api/v1/operations/kill-switches/")) {
      return Promise.resolve({
        data: [{ id: "ks-1", scope: "SMS", target: "", is_engaged: true }],
        response: new Response(null, { status: 200 }),
      });
    }
    if (path.includes("/api/v1/service-areas/")) {
      return Promise.resolve({ data: [], response: new Response(null, { status: 200 }) });
    }
    if (path.includes("/api/v1/ops/dashboards/overview/")) {
      return Promise.resolve({
        data: isCurrent
          ? { customer_paid_paise: 18450000, cash_refunded_paise: 620000, active_partners: 91 }
          : { customer_paid_paise: 16620000, cash_refunded_paise: 400000, active_partners: 89 },
        response: new Response(null, { status: 200 }),
      });
    }
    if (path.includes("/api/v1/ops/dashboards/categories/")) {
      return Promise.resolve({
        data: {
          categories: isCurrent
            ? { "Home Cleaning": { bookings: 70 }, Rentals: { bookings: 40 } }
            : { "Home Cleaning": { bookings: 60 }, Rentals: { bookings: 36 } },
        },
        response: new Response(null, { status: 200 }),
      });
    }
    if (path.includes("/api/v1/ops/dashboards/booking/")) {
      return Promise.resolve({
        data: { completed_bookings: 94, cancelled_bookings: 6, overdue_bookings: 10 },
        response: new Response(null, { status: 200 }),
      });
    }
    if (path.includes("/api/v1/ops/dashboards/customer/")) {
      return Promise.resolve({
        data: { new_signups: 18 },
        response: new Response(null, { status: 200 }),
      });
    }
    if (path.includes("/api/v1/operations/cases/summary/")) {
      return Promise.resolve({
        data: { breaching_sla: 8, holding_payout: 5, mine_open: 2, requests_open: 0 },
        response: new Response(null, { status: 200 }),
      });
    }
    if (path.includes("/api/v1/operations/partner-applications/")) {
      return Promise.resolve({
        data: {
          next: null,
          previous: null,
          results: [
            {
              id: "app-2",
              status: "UNDER_REVIEW",
              track: "RENTAL_OWNER",
              version: 1,
              display_name: "Deccan Tool Rentals",
              submitted_at: "2026-11-29T05:00:00Z",
              review_assigned_to_id: "ops-user-1",
              review_assigned_at: null,
              updated_at: "2026-11-29T06:00:00Z",
              area_pending: false,
              area_tag: "Madhapur",
            },
            {
              id: "app-1",
              status: "SUBMITTED",
              track: "SERVICES",
              version: 1,
              display_name: "Ramesh Electricals",
              submitted_at: "2026-11-29T10:00:00Z",
              review_assigned_to_id: null,
              review_assigned_at: null,
              updated_at: "2026-11-29T10:00:00Z",
              area_pending: false,
              area_tag: "Banjara Hills",
            },
            {
              id: "app-0",
              status: "SUBMITTED",
              track: "SERVICES",
              version: 1,
              display_name: "Sri Sai Plumbing Crew",
              submitted_at: "2026-11-29T02:00:00Z",
              review_assigned_to_id: null,
              review_assigned_at: null,
              updated_at: "2026-11-29T02:00:00Z",
              area_pending: true,
              area_tag: "PIN 500090",
            },
          ],
        },
        response: new Response(null, { status: 200 }),
      });
    }
    if (path.includes("/api/v1/operations/coverage-lite/")) {
      return Promise.resolve({
        data: {
          summary: {
            total_areas: 4,
            total_zones: 4,
            total_pins: 30,
            total_partners: 91,
            total_open_asked_pins: 5,
            total_bookings_28d: 100,
            total_offer_expiries_28d: 4,
            total_turned_away_28d: 6,
            red_areas: 2,
            amber_areas: 1,
            green_areas: 1,
            trend_weeks: [],
            trend: [],
          },
          areas: [
            {
              id: "area-green",
              name: "Banjara Hills & Jubilee",
              slug: "banjara",
              zone: "Central Zone",
              is_active: true,
              is_accepting_partners: true,
              postal_codes: [],
              partner_counts: {},
              partner_trades: {},
              open_asked_pins_count: 0,
              bookings_28d_count: 40,
              offer_expiries_28d_count: 0,
              approved_partners: 23,
              target_partners: 25,
              alert_below: 15,
              flag: "GREEN",
              trade_targets: [],
              turned_away_28d_count: 0,
              trend: [],
            },
            {
              id: "area-paused",
              name: "Secunderabad",
              slug: "secunderabad",
              zone: "North Zone",
              is_active: true,
              is_accepting_partners: false,
              postal_codes: [],
              partner_counts: {},
              partner_trades: {},
              open_asked_pins_count: 0,
              bookings_28d_count: 20,
              offer_expiries_28d_count: 1,
              approved_partners: 13,
              target_partners: 20,
              alert_below: 10,
              flag: "AMBER",
              trade_targets: [],
              turned_away_28d_count: 1,
              trend: [],
            },
            {
              id: "area-red",
              name: "Kukatpally & Miyapur",
              slug: "kukatpally",
              zone: "West Zone",
              is_active: true,
              is_accepting_partners: true,
              postal_codes: [],
              partner_counts: {},
              partner_trades: {},
              open_asked_pins_count: 2,
              bookings_28d_count: 25,
              offer_expiries_28d_count: 2,
              approved_partners: 7,
              target_partners: 20,
              alert_below: 10,
              flag: "RED",
              trade_targets: [],
              turned_away_28d_count: 4,
              trend: [],
            },
          ],
        },
        response: new Response(null, { status: 200 }),
      });
    }
    if (path.includes("/api/v1/operations/m2/requests/stuck") || path.includes("stuck")) {
      return Promise.resolve({ data: { queues: [] }, response: new Response(null, { status: 200 }) });
    }
    return Promise.resolve({ data: { results: [] }, response: new Response(null, { status: 200 }) });
  });
});

afterEach(() => {
  queryClient.clear();
  vi.clearAllMocks();
});

describe("HomeDashboard", () => {
  const fixedToday = new Date(2026, 10, 29, 12, 0, 0);

  it("renders header, kill switch banner, 4 KPI cards, attention queues, partner applications, and service areas", async () => {
    render(<HomeDashboard today={fixedToday} />, { wrapper });

    expect(screen.getByRole("heading", { name: "Operations Home" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Book for customer" })).not.toBeInTheDocument();

    expect(await screen.findByRole("alert")).toHaveTextContent(/1 kill switch active/i);

    const overviewSection = screen.getByRole("region", { name: "Business overview" });
    expect(await within(overviewSection).findByText("110")).toBeInTheDocument();
    expect(within(overviewSection).getByText("96 the week before")).toBeInTheDocument();
    expect(within(overviewSection).getByText("₹1,84,500")).toBeInTheDocument();
    expect(within(overviewSection).getByText("₹6,200")).toBeInTheDocument();
    expect(within(overviewSection).getByText("Cash refunded")).toBeInTheDocument();
    expect(within(overviewSection).getByText("Active partners")).toBeInTheDocument();
    expect(within(overviewSection).getByText("91")).toBeInTheDocument();
    expect(within(overviewSection).getByText((_, node) => node?.tagName === "SPAN" && node.textContent === "5 payouts held by cases")).toBeInTheDocument();
    expect(within(overviewSection).getByText((_, node) => node?.tagName === "SPAN" && node.textContent === "3 applications open")).toBeInTheDocument();

    const attentionSection = screen.getByRole("region", { name: "Needs your attention" });
    expect(await within(attentionSection).findByText("Visits running late")).toBeInTheDocument();
    expect(within(attentionSection).getByText("Cases holding a partner payout")).toBeInTheDocument();

    const appsSection = screen.getByRole("region", { name: "Partner applications" });
    expect(within(appsSection).getByText("Awaiting")).toBeInTheDocument();
    expect(within(appsSection).getByText("In review")).toBeInTheDocument();
    expect(within(appsSection).getByText("Need changes")).toBeInTheDocument();
    const appItems = await within(appsSection).findAllByRole("listitem");
    expect(appItems[0]).toHaveTextContent("Sri Sai Plumbing Crew");
    expect(appItems[0]).toHaveTextContent("Area pending");
    expect(appItems[1]).toHaveTextContent("Deccan Tool Rentals");
    expect(appItems[1]).toHaveTextContent("Assigned to you");
    expect(appItems[2]).toHaveTextContent("Ramesh Electricals");
    expect(appItems[2]).toHaveTextContent("Unassigned");

    const areasSection = screen.getByRole("region", { name: "Service areas & coverage" });
    expect(within(areasSection).getByText("Live supply")).toBeInTheDocument();
    expect(within(areasSection).getByText("91")).toBeInTheDocument();
    expect(within(areasSection).getByText("Turned away")).toBeInTheDocument();
    expect(within(areasSection).getByText("6")).toBeInTheDocument();
    expect(within(areasSection).getByText("Asked PINs")).toBeInTheDocument();
    expect(within(areasSection).getByText("5")).toBeInTheDocument();
    // Only areas that need a decision are listed when healthy ones have targets; the healthy one collapses into the footer.
    const areaItems = await within(areasSection).findAllByRole("listitem");
    expect(areaItems).toHaveLength(2);
    expect(areaItems[0]).toHaveTextContent("Kukatpally & Miyapur");
    expect(areaItems[0]).toHaveTextContent("7/20");
    expect(areaItems[0]).toHaveTextContent("Short");
    expect(areaItems[0]).toHaveTextContent("Needs 13 more");
    expect(areaItems[0]).toHaveTextContent("4 turned away");
    expect(areaItems[1]).toHaveTextContent("Secunderabad");
    expect(areaItems[1]).toHaveTextContent("Paused");
    expect(within(areasSection).queryByText("Banjara Hills & Jubilee")).not.toBeInTheDocument();
    expect(within(areasSection).getByText("1 other area is fine")).toBeInTheDocument();
    expect(within(areasSection).getByRole("link", { name: "Manage areas →" })).toHaveAttribute(
      "href",
      "/operations/areas",
    );
  });

  it("ranks untargeted areas by unmet demand instead of showing an empty comfort state", async () => {
    const baseGet = client.GET.getMockImplementation();
    client.GET.mockImplementation((path: string) => {
      if (path.includes("/api/v1/operations/coverage-lite/")) {
        return Promise.resolve({
          data: {
            summary: {
              total_areas: 4,
              total_zones: 0,
              total_pins: 4,
              total_partners: 266,
              total_open_asked_pins: 2,
              total_bookings_28d: 2,
              total_offer_expiries_28d: 0,
              total_turned_away_28d: 3,
              red_areas: 0,
              amber_areas: 0,
              green_areas: 0,
              trend_weeks: [],
              trend: [],
            },
            areas: [
              {
                id: "area-nan",
                name: "Nanakramguda",
                slug: "nanakramguda",
                zone: "",
                is_active: true,
                is_accepting_partners: true,
                postal_codes: ["500032"],
                partner_counts: {},
                partner_trades: {},
                open_asked_pins_count: 0,
                bookings_28d_count: 0,
                offer_expiries_28d_count: 0,
                approved_partners: 34,
                target_partners: null,
                alert_below: null,
                flag: "NONE",
                trade_targets: [],
                turned_away_28d_count: 0,
                trend: [],
              },
              {
                id: "area-lbn",
                name: "LB Nagar 500074",
                slug: "lb-nagar-500074",
                zone: "",
                is_active: true,
                is_accepting_partners: true,
                postal_codes: ["500074"],
                partner_counts: {},
                partner_trades: {},
                open_asked_pins_count: 1,
                bookings_28d_count: 0,
                offer_expiries_28d_count: 0,
                approved_partners: 46,
                target_partners: null,
                alert_below: null,
                flag: "NONE",
                trade_targets: [],
                turned_away_28d_count: 0,
                trend: [],
              },
              {
                id: "area-hyd",
                name: "Hyderabad 500032",
                slug: "hyderabad-500032",
                zone: "",
                is_active: true,
                is_accepting_partners: true,
                postal_codes: ["500032"],
                partner_counts: { SUBMITTED: 3, UNDER_REVIEW: 1, CHANGES_REQUIRED: 1 },
                partner_trades: {},
                open_asked_pins_count: 0,
                bookings_28d_count: 2,
                offer_expiries_28d_count: 0,
                approved_partners: 128,
                target_partners: null,
                alert_below: null,
                flag: "NONE",
                trade_targets: [],
                turned_away_28d_count: 3,
                trend: [],
              },
              {
                id: "area-kkp",
                name: "Kukatpally 500072",
                slug: "kukatpally-500072",
                zone: "",
                is_active: true,
                is_accepting_partners: true,
                postal_codes: ["500072"],
                partner_counts: { SUBMITTED: 1 },
                partner_trades: {},
                open_asked_pins_count: 0,
                bookings_28d_count: 0,
                offer_expiries_28d_count: 0,
                approved_partners: 58,
                target_partners: null,
                alert_below: null,
                flag: "NONE",
                trade_targets: [],
                turned_away_28d_count: 0,
                trend: [],
              },
            ],
          },
          response: new Response(null, { status: 200 }),
        });
      }
      return baseGet!(path);
    });

    render(<HomeDashboard today={fixedToday} />, { wrapper });

    const areasSection = screen.getByRole("region", { name: "Service areas & coverage" });
    const areaItems = await within(areasSection).findAllByRole("listitem");
    expect(areaItems).toHaveLength(3);
    expect(within(areasSection).getByText("4 areas · 0 of 4 targeted")).toBeInTheDocument();
    expect(within(areasSection).getByText("266")).toBeInTheDocument();
    expect(within(areasSection).queryByText(/Every area has the partners it needs/i)).not.toBeInTheDocument();

    expect(areaItems[0]).toHaveTextContent("Hyderabad 500032");
    expect(areaItems[0]).toHaveTextContent("128 live");
    expect(areaItems[0]).toHaveTextContent("3 turned away");
    expect(areaItems[0]).toHaveTextContent("5 pipeline");
    expect(areaItems[0]).toHaveTextContent("No target");

    expect(areaItems[1]).toHaveTextContent("LB Nagar 500074");
    expect(areaItems[1]).toHaveTextContent("1 asked PIN");

    expect(areaItems[2]).toHaveTextContent("Kukatpally 500072");

    expect(within(areasSection).getByText("+1 more area")).toBeInTheDocument();
    expect(within(areasSection).getByRole("link", { name: "Set partner targets (4) →" })).toHaveAttribute(
      "href",
      "/operations/areas",
    );
  });

  it("shows top healthy areas instead of a blank box when all targets are met", async () => {
    const baseGet = client.GET.getMockImplementation();
    client.GET.mockImplementation((path: string) => {
      if (path.includes("/api/v1/operations/coverage-lite/")) {
        return Promise.resolve({
          data: {
            summary: {
              total_areas: 2,
              total_zones: 2,
              total_pins: 6,
              total_partners: 64,
              total_open_asked_pins: 0,
              total_bookings_28d: 30,
              total_offer_expiries_28d: 0,
              total_turned_away_28d: 0,
              red_areas: 0,
              amber_areas: 0,
              green_areas: 2,
              trend_weeks: [],
              trend: [],
            },
            areas: [
              {
                id: "a-1",
                name: "Madhapur",
                slug: "madhapur",
                zone: "West",
                is_active: true,
                is_accepting_partners: true,
                postal_codes: ["500081"],
                partner_counts: {},
                partner_trades: {},
                open_asked_pins_count: 0,
                bookings_28d_count: 15,
                offer_expiries_28d_count: 0,
                approved_partners: 34,
                target_partners: 25,
                alert_below: 15,
                flag: "GREEN",
                trade_targets: [],
                turned_away_28d_count: 0,
                trend: [],
              },
              {
                id: "a-2",
                name: "Banjara Hills",
                slug: "banjara-hills",
                zone: "Central",
                is_active: true,
                is_accepting_partners: true,
                postal_codes: ["500034"],
                partner_counts: {},
                partner_trades: {},
                open_asked_pins_count: 0,
                bookings_28d_count: 15,
                offer_expiries_28d_count: 0,
                approved_partners: 30,
                target_partners: 25,
                alert_below: 15,
                flag: "GREEN",
                trade_targets: [],
                turned_away_28d_count: 0,
                trend: [],
              },
            ],
          },
          response: new Response(null, { status: 200 }),
        });
      }
      return baseGet!(path);
    });

    render(<HomeDashboard today={fixedToday} />, { wrapper });

    const areasSection = screen.getByRole("region", { name: "Service areas & coverage" });
    const areaItems = await within(areasSection).findAllByRole("listitem");
    expect(areaItems).toHaveLength(2);
    expect(areaItems[0]).toHaveTextContent("Banjara Hills");
    expect(areaItems[0]).toHaveTextContent("Healthy");
    expect(within(areasSection).getByText("All 2 areas meet targets")).toBeInTheDocument();
  });

  it("switches the business overview period", async () => {
    render(<HomeDashboard today={fixedToday} />, { wrapper });

    const sevenDays = screen.getByRole("button", { name: "7 days" });
    expect(sevenDays).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByRole("button", { name: "Today" }));
    expect(screen.getByRole("button", { name: "Today" })).toHaveAttribute("aria-pressed", "true");
    expect(sevenDays).toHaveAttribute("aria-pressed", "false");
  });

});
