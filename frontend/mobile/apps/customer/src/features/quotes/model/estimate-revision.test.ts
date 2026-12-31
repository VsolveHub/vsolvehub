import { requestEstimateHref } from "@/lib/routes";
import { resolveEstimate } from "./estimate-revision";

const next = { proposalId: "new", siteVisitId: "visit", revision: 3 };
const other = { proposalId: "other", siteVisitId: "other-visit", revision: 4 };

it("keeps a stable visit reference on links and follows only that visit's newer estimate", () => {
  expect(requestEstimateHref("r", "old", "visit")).toBe("/requests/r/quotes/old?visitId=visit");
  expect(resolveEstimate([other, next], "old", "visit", 2)).toBe(next);
  expect(resolveEstimate([other, next], "other", "visit")).toBe(other);
});

it("does not guess by list position, accept stale data or switch to a different visit", () => {
  expect(resolveEstimate([other], "old", "visit")).toBeNull();
  expect(resolveEstimate([next], "old", null)).toBeNull();
  expect(resolveEstimate([next], "old", "visit", 3)).toBeNull();
  expect(resolveEstimate([next, { ...next, proposalId: "ambiguous" }], "old", "visit")).toBeNull();
});
