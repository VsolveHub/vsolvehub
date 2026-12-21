import type { EnquirySummary } from "@/features/enquiry/queries";

import { toMissedOffers } from "./missed-offers";

function enquiry(overrides: Partial<EnquirySummary> = {}): EnquirySummary {
  return {
    id: "e1",
    requirement_id: "r1",
    category_slug: "deep-cleaning",
    service_name: "Deep clean",
    approximate_area: "Kukatpally",
    archetype: "A5_CUSTOM_PROJECT",
    requirement_status: "MATCHING",
    fixed_visit_start: null,
    fixed_visit_duration_minutes: null,
    fixed_visit_earning_paise: null,
    fixed_visit_status: null,
    status: "EXPIRED",
    wave: 1,
    requested_start: "2026-08-22T04:00:00Z",
    service_by: "2026-08-25",
    responds_by: "2026-08-20T10:00:00Z",
    pricing_skill_code: "electrician",
    material_fulfilment_mode: "PARTNER_TURNKEY",
    latest_proposal_status: null,
    latest_proposal_rejection_reason: null,
    created_at: "2026-08-19T06:00:00Z",
    ...overrides,
  };
}

describe("toMissedOffers", () => {
  it("keeps expired and withdrawn enquiries only", () => {
    const rows = toMissedOffers([
      enquiry({ id: "x", status: "EXPIRED" }),
      enquiry({ id: "w", status: "WITHDRAWN" }),
      enquiry({ id: "i", status: "INVITED" }),
      enquiry({ id: "a", status: "ACCEPTED" }),
      enquiry({ id: "q", status: "QUOTED" }),
      enquiry({ id: "d", status: "DECLINED" }),
    ]);

    expect(rows.map((row) => [row.id, row.outcome])).toEqual([
      ["x", "expired"],
      ["w", "passed"],
    ]);
  });

  it("says the customer cancelled when the request was cancelled", () => {
    const rows = toMissedOffers([
      enquiry({ id: "c", status: "WITHDRAWN", requirement_status: "CLOSED_CANCELLED" }),
      enquiry({ id: "w", status: "WITHDRAWN", requirement_status: "MATCHING" }),
    ]);

    expect(rows.map((row) => [row.id, row.outcome])).toEqual([
      ["c", "cancelled"],
      ["w", "passed"],
    ]);
  });

  it("lists the newest first and points at the enquiry page", () => {
    const rows = toMissedOffers([
      enquiry({ id: "old", responds_by: "2026-08-01T10:00:00Z" }),
      enquiry({ id: "new", responds_by: "2026-08-10T10:00:00Z" }),
    ]);

    expect(rows.map((row) => row.id)).toEqual(["new", "old"]);
    expect(rows[0]?.href).toBe("/work/enquiries/new");
  });

  it("leaves out a blank area", () => {
    expect(toMissedOffers([enquiry({ approximate_area: "  " })])[0]?.area).toBeNull();
  });
});
