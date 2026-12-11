// Ported from frontend/apps/partner/features/crew/adapters/roster.test.ts
import { createTranslator } from "@vsolve/mobile-ui";

import type { CrewMemberRecord } from "@/features/capability/adapters/wire";
import { catalogs } from "@/i18n/catalogs";
import {
  canReportAttendance,
  crewProblems,
  describeRoster,
  probableDuplicate,
  sortForDisplay,
} from "./roster";

const { t } = createTranslator("en-IN", catalogs["en-IN"]);

/**
 * The crew roster: identity, supervisors and archiving.
 *
 * Closes the blocked-assignment half of `M2-FE-114` and verifies `M2-FE-107`.
 */

function member(overrides: Partial<CrewMemberRecord> = {}): CrewMemberRecord {
  return {
    membership_id: "m-1",
    display_name: "Ramesh K.",
    phone_masked: "•••••• 4821",
    status: "ACTIVE",
    is_supervisor: false,
    skill_codes: [],
    documents_verified_at: null,
    gender: "",
    documents: [],
    added_at: "2026-08-01T06:00:00Z",
    ...overrides,
  };
}

function input(overrides: Partial<{ display_name: string; phone_e164: string }> = {}) {
  return { display_name: "Ramesh K.", phone_e164: "+919876543210", ...overrides };
}

describe("attendance readiness", () => {
  it("needs at least one active supervisor", () => {
    // A3 attendance is a supervisor action — "n of m present today". A roster
    // with nobody who can file it fails at seven in the morning on a site.
    expect(canReportAttendance([member()])).toBe(false);
    expect(canReportAttendance([member({ is_supervisor: true })])).toBe(true);
  });

  it("does not count an archived supervisor", () => {
    expect(
      canReportAttendance([member({ is_supervisor: true, status: "ARCHIVED" })]),
    ).toBe(false);
  });
});

describe("archiving", () => {
  it("keeps archived people readable", () => {
    // Seasonal labour is the normal case. A hidden archive is one that gets
    // re-entered by hand, which breaks the double-booking check.
    const view = describeRoster([
      member({ membership_id: "a" }),
      member({ membership_id: "b", status: "ARCHIVED" }),
    ]);

    expect(view.active.map((row) => row.membershipId)).toEqual(["a"]);
    expect(view.archived.map((row) => row.membershipId)).toEqual(["b"]);
  });

  it("keeps archived people out of the active roster", () => {
    const view = describeRoster([member({ status: "ARCHIVED" })]);
    expect(view.active).toEqual([]);
    expect(view.isEmpty).toBe(false);
  });
});

describe("validation", () => {
  it("accepts an Indian mobile in E.164", () => {
    expect(crewProblems(input(), t)).toEqual([]);
  });

  it("rejects a number that is not a mobile", () => {
    // The number is the identity that makes cross-agency double-booking
    // detectable. A landline resolving to an office is worse than a rejection.
    for (const phone of ["+911234567890", "+91987654321", "+1234567890", "12345"]) {
      expect(crewProblems(input({ phone_e164: phone }), t)).not.toEqual([]);
    }
  });

  it("rejects a name too short to identify anyone", () => {
    expect(crewProblems(input({ display_name: "R" }), t)[0]?.field).toBe("display_name");
  });

  it("takes the ten digits typed after the fixed +91", () => {
    // The form shows "+91" and asks for ten digits, so the digits alone are valid input.
    expect(crewProblems(input({ phone_e164: "9876543210" }), t)).toEqual([]);
  });

  it("asks for nothing else — no skills, no documents", () => {
    // Name and number are the only things that can be wrong. A longer form is one filled in with
    // placeholder names by someone standing on a site with one hand free.
    expect(crewProblems(input(), t)).toEqual([]);
  });
});

describe("the duplicate hint", () => {
  it("matches on the digits the server actually sent", () => {
    const existing = [member({ display_name: "Ramesh K.", phone_masked: "•••••• 4821" })];
    expect(probableDuplicate(existing, "+919876544821")?.display_name).toBe("Ramesh K.");
  });

  it("does not match a different number", () => {
    const existing = [member({ phone_masked: "•••••• 4821" })];
    expect(probableDuplicate(existing, "+919876543210")).toBeNull();
  });

  it("says nothing about a number too short to compare", () => {
    expect(probableDuplicate([member()], "+91")).toBeNull();
  });
});

describe("display order", () => {
  it("puts supervisors first, then names", () => {
    const ordered = sortForDisplay([
      member({ membership_id: "c", display_name: "Venkat" }),
      member({ membership_id: "a", display_name: "Anil" }),
      member({ membership_id: "s", display_name: "Zubair", is_supervisor: true }),
    ]);

    expect(ordered.map((entry) => entry.membership_id)).toEqual(["s", "a", "c"]);
  });
});

describe("what the roster publishes", () => {
  it("carries a masked phone and no global identity", () => {
    // Publishing `crew_member_id` to one agency would let two agencies correlate
    // rosters and discover a worker is on both.
    const [row] = describeRoster([member()]).active;

    expect(row?.phoneMasked).toBe("•••••• 4821");
    expect(Object.keys(row ?? {})).not.toContain("crewMemberId");
  });

  it("counts a person the moment they are added, with no document check", () => {
    // Nobody reviews crew documents: a roster row is active, and is in the headcount, whether or
    // not any document exists. There is deliberately no "verified" flag on the row.
    const [row] = describeRoster([member({ documents_verified_at: null })]).active;

    expect(row?.isArchived).toBe(false);
    expect(Object.keys(row ?? {})).not.toContain("documentsVerified");
  });
});

/**
 * The gap a Partner cannot see coming. A worker with no gender on file fills a headcount and no
 * gendered slot, so a roster of blanks passes dispatch — which is deliberately forgiving about
 * unknowns — and is then refused at accept, or at assignment on the day.
 */
describe("crew with no gender recorded", () => {
  it("counts only active members, because an archived one is nobody's shortfall", () => {
    const view = describeRoster([
      member({ membership_id: "m-1", gender: "" }),
      member({ membership_id: "m-2", gender: "WOMAN" }),
      member({ membership_id: "m-3", gender: "" }),
      member({ membership_id: "m-4", gender: "", status: "ARCHIVED" }),
    ]);

    expect(view.genderUnrecordedCount).toBe(2);
  });

  it("is zero once every active worker is recorded", () => {
    const view = describeRoster([
      member({ membership_id: "m-1", gender: "MAN" }),
      // Recorded, and still fills no gendered slot -- but it is not a question worth
      // re-asking the Partner, so it is not counted as a gap.
      member({ membership_id: "m-2", gender: "UNDISCLOSED" }),
    ]);

    expect(view.genderUnrecordedCount).toBe(0);
  });

  it("carries the gender onto the row the card renders", () => {
    const view = describeRoster([member({ membership_id: "m-1", gender: "WOMAN" })]);

    expect(view.active[0]?.gender).toBe("WOMAN");
  });
});
