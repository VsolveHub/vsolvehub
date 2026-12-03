import { describe, expect, it } from "vitest";

import type { PartnerVisit } from "@/features/work/queries";

import { moreTimeView, wayInClosed } from "./more-time";

// A 9:00 visit (03:30Z): "On my way" opens 8:00 and closes 10:30 (05:00Z).
const START = "2026-12-01T03:30:00Z";
const CLOSES = "2026-12-01T05:00:00Z";
const at = (iso: string) => Date.parse(iso);

const option = (minutes: number, arrive_by: string, needs_customer_ok = true) => ({ minutes, arrive_by, needs_customer_ok });
const request = (status: string, arrive_by = "2026-12-01T05:45:00Z") => ({
  id: `req-${status}`,
  asked_by: "PARTNER",
  minutes: 30,
  arrive_by,
  status,
  expires_at: "2026-12-01T05:25:00Z",
  answered_at: null,
  answered_via: "APP",
  created_at: "2026-12-01T05:10:00Z",
});

function visit(overrides: Record<string, unknown> = {}, moreTime: Record<string, unknown> = {}): PartnerVisit {
  return {
    status: "CONFIRMED",
    scheduled_start: START,
    allowed_actions: ["PARTNER_RELEASE", "REQUEST_MORE_TIME"],
    gates: {
      address_unlocks_at: "2026-12-01T01:30:00Z",
      en_route_opens_at: "2026-12-01T02:30:00Z",
      en_route_closes_at: CLOSES,
      arrival_opens_at: "2026-12-01T03:00:00Z",
      arrival_closes_at: CLOSES,
    },
    more_time: {
      can_ask: true,
      blocked_reason: null,
      options: [option(15, "2026-12-01T05:25:00Z"), option(30, "2026-12-01T05:40:00Z")],
      asks_left: 2,
      pending: null,
      latest: null,
      extended_until: null,
      ...moreTime,
    },
    ...overrides,
  } as unknown as PartnerVisit;
}

describe("wayInClosed", () => {
  it("is closed only once the server stopped offering the step and its time has passed", () => {
    expect(wayInClosed(visit(), at("2026-12-01T05:10:00Z"))).toBe(true);
    expect(wayInClosed(visit({ allowed_actions: ["MARK_EN_ROUTE"] }), at("2026-12-01T05:10:00Z"))).toBe(false);
    expect(wayInClosed(visit(), at("2026-12-01T04:00:00Z"))).toBe(false);
  });

  it("follows Arrived once the partner is on the way", () => {
    expect(wayInClosed(visit({ status: "EN_ROUTE" }), at("2026-12-01T05:10:00Z"))).toBe(true);
  });
});

describe("moreTimeView", () => {
  it("makes asking the main thing once the way in has closed (the 1 Dec smoke test)", () => {
    const view = moreTimeView(visit(), at("2026-12-01T05:10:00Z"));
    expect(view).toMatchObject({ kind: "offer", closed: true });
  });

  it("offers it quietly before then, and says telling early is never counted", () => {
    expect(moreTimeView(visit(), at("2026-12-01T03:00:00Z"))).toMatchObject({ kind: "offer", closed: false, beforeStart: true });
    expect(moreTimeView(visit(), at("2026-12-01T04:00:00Z"))).toMatchObject({ kind: "offer", closed: false, beforeStart: false });
  });

  it("shows the open question while the customer has not answered", () => {
    const view = moreTimeView(visit({}, { can_ask: false, blocked_reason: "WAITING_FOR_CUSTOMER", pending: request("PENDING") }), at("2026-12-01T05:12:00Z"));
    expect(view).toEqual({ kind: "waiting", arriveBy: "2026-12-01T05:45:00Z", answerBy: "2026-12-01T05:25:00Z" });
  });

  it("tells the partner to go once the customer agreed", () => {
    const view = moreTimeView(
      visit({ allowed_actions: ["MARK_EN_ROUTE", "PARTNER_RELEASE"] }, { latest: request("ALLOWED"), extended_until: "2026-12-01T05:45:00Z" }),
      at("2026-12-01T05:12:00Z"),
    );
    expect(view).toEqual({ kind: "allowed", arriveBy: "2026-12-01T05:45:00Z" });
  });

  it("says call them when the customer did not answer", () => {
    expect(moreTimeView(visit({ allowed_actions: ["MARK_EN_ROUTE"] }, { latest: request("EXPIRED") }), at("2026-12-01T04:30:00Z")).kind).toBe("expired");
  });

  it("leaves only calling or handing back when no asking is left", () => {
    const noAsks = visit({}, { can_ask: false, blocked_reason: "NO_ASKS_LEFT", options: [] });
    expect(moreTimeView(noAsks, at("2026-12-01T05:10:00Z"))).toEqual({ kind: "stuck", reason: "NO_ASKS_LEFT" });
    const tooLate = visit({}, { can_ask: false, blocked_reason: "TOO_LATE_TODAY", options: [] });
    expect(moreTimeView(tooLate, at("2026-12-01T05:10:00Z"))).toEqual({ kind: "stuck", reason: "TOO_LATE_TODAY" });
  });

  it("is hidden once the partner has arrived, or before it can be asked", () => {
    expect(moreTimeView(visit({ status: "ARRIVED" }), at("2026-12-01T05:10:00Z")).kind).toBe("hidden");
    const notYet = visit({}, { can_ask: false, blocked_reason: "NOT_YET", options: [] });
    expect(moreTimeView(notYet, at("2026-12-01T01:00:00Z")).kind).toBe("hidden");
  });
});
