import { describe, expect, it } from "vitest";

import { itemsToShow, pendingReviewCount, summariseAttention } from "./attention";

describe("home attention strip", () => {
  it("counts only listings waiting on a decision", () => {
    expect(
      pendingReviewCount([
        { moderation_status: "PENDING" },
        { public_state: "PENDING_REVIEW" },
        { moderation_status: "APPROVED", public_state: "LIVE" },
      ]),
    ).toBe(2);
  });

  it("hides empty and unknown counts and puts the busiest first", () => {
    const shown = itemsToShow([
      { label: "a", href: "/a", count: 0 },
      { label: "b", href: "/b", count: null },
      { label: "c", href: "/c", count: 2 },
      { label: "d", href: "/d", count: 5 },
    ]);
    expect(shown.map((item) => item.href)).toEqual(["/d", "/c"]);
  });

  it("puts urgent items above review queues, whatever their size", () => {
    const shown = itemsToShow([
      { label: "applications", href: "/reviews", count: 9 },
      { label: "late cases", href: "/operations/cases", count: 1, tone: "urgent" },
      { label: "late visits", href: "/operations/dispatch", count: 3, tone: "urgent" },
    ]);
    expect(shown.map((item) => item.label)).toEqual(["late visits", "late cases", "applications"]);
  });

  it("summarises urgent and review work in one line for the page header", () => {
    expect(
      summariseAttention([
        { label: "late visits", href: "/a", count: 10, tone: "urgent" },
        { label: "late cases", href: "/b", count: 8, tone: "urgent" },
        { label: "crew documents", href: "/c", count: 3 },
      ]),
    ).toBe("18 urgent items need you now · 3 waiting for review");
    expect(summariseAttention([{ label: "one", href: "/a", count: 1, tone: "urgent" }])).toBe(
      "1 urgent item needs you now",
    );
    expect(summariseAttention([{ label: "docs", href: "/c", count: 2 }])).toBe("2 items waiting for review");
    expect(summariseAttention([])).toBeNull();
  });

  it("hides the needs-help row when no visit needs help", () => {
    const shown = itemsToShow([
      { label: "needs help", href: "/operations/home-services?stage=needs_help", count: 0, tone: "urgent" },
      { label: "late", href: "/operations/home-services?late=true", count: 2, tone: "urgent" },
    ]);
    expect(shown.map((item) => item.label)).toEqual(["late"]);
  });
});
