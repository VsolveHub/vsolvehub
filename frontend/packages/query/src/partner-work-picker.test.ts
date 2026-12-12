import { describe, expect, it } from "vitest";

import type { OfferableService } from "./partner-work";
import {
  allDetailsComplete,
  applyDetailValues,
  applyPicks,
  detailValuesFor,
  isGroupPicked,
  myWorkGroups,
  pickSummary,
  searchWorkGroups,
  toggleGroup,
  workDetailGroups,
  workGroups,
  workRequestDrafts,
} from "./partner-work-picker";

function row(
  overrides: Partial<OfferableService> & Pick<OfferableService, "variantId" | "serviceName">,
): OfferableService {
  return {
    serviceId: overrides.serviceId ?? `s-${overrides.variantId}`,
    variantCode: "standard",
    variantName: "Standard",
    categoryName: "Construction",
    requiredSkillCode: "",
    groupId: "g-labour",
    groupName: "Construction labour",
    groupImageUrl: "",
    groupIconKey: "",
    groupDisplayOrder: 1,
    workKind: "TEAM_WORK",
    asks: ["max_crew_size"],
    questions: [],
    requiresInsurance: true,
    ...overrides,
  };
}

const MASON = row({ variantId: "mason", serviceName: "Mason" });
const HELPER = row({ variantId: "helper", serviceName: "Construction helpers" });
const SITE_VISIT = row({
  variantId: "site",
  serviceName: "Site Inspection",
  groupId: "g-civil",
  groupName: "Civil Engineer",
  groupDisplayOrder: 2,
  workKind: "FIXED_PRICE",
  asks: [],
  requiresInsurance: false,
  requiredSkillCode: "civil-engineer",
});
const PLANNING = row({
  variantId: "planning",
  serviceName: "Project Planning",
  groupId: "g-civil",
  groupName: "Civil Engineer",
  groupDisplayOrder: 2,
  workKind: "VISIT_AND_QUOTE",
  asks: ["max_project_value_paise"],
  requiresInsurance: false,
});
const CATALOG = [MASON, HELPER, SITE_VISIT, PLANNING];

describe("groups are the photo tiles", () => {
  it("groups services by their tile, in display order, with every kind of work named", () => {
    const groups = workGroups(CATALOG);

    expect(groups.map((group) => group.name)).toEqual(["Construction labour", "Civil Engineer"]);
    expect(groups[1]?.kinds).toEqual(["FIXED_PRICE", "VISIT_AND_QUOTE"]);
    expect(groups[0]?.services.map((service) => service.serviceName)).toEqual([
      "Mason",
      "Construction helpers",
    ]);
  });

  it("can offer only team and project work, for Add work", () => {
    const groups = workGroups(CATALOG, { kinds: ["TEAM_WORK", "VISIT_AND_QUOTE"] });

    expect(groups.find((group) => group.name === "Civil Engineer")?.variantIds).toEqual([
      "planning",
    ]);
  });

  it("finds a group by one of its jobs", () => {
    expect(searchWorkGroups(workGroups(CATALOG), "mason").map((group) => group.name)).toEqual([
      "Construction labour",
    ]);
    expect(searchWorkGroups(workGroups(CATALOG), "  ")).toEqual([]);
  });
});

describe("picking a tile", () => {
  it("turns every job in it on, and off again", () => {
    const [labour] = workGroups(CATALOG);
    if (labour === undefined) throw new Error("missing group");

    const on = toggleGroup(labour, []);
    expect(on).toEqual(["mason", "helper"]);
    expect(pickSummary(workGroups(CATALOG), on)).toEqual({ groups: 1, jobs: 2 });

    // One job unticked inside: the tile still counts as picked, and tapping it clears the rest.
    const oneLeft = on.filter((id) => id !== "helper");
    expect(isGroupPicked(labour, oneLeft)).toBe(true);
    expect(toggleGroup(labour, oneLeft)).toEqual([]);
  });

  it("puts fixed-price jobs on the application and team work in requests, keeping details", () => {
    const result = applyPicks({
      picked: ["mason", "site", "planning"],
      services: CATALOG,
      previous: [{ variantId: "mason", maxCrewSize: 9, maxProjectValuePaise: null, answers: {} }],
      categories: [{ slug: "construction", name: "Construction" }],
      skills: [
        { id: "k1", code: "civil-engineer", name: "Civil engineer", description: "" },
        { id: "k2", code: "construction-helper", name: "Helper", description: "" },
      ],
    });

    expect(result.serviceVariantIds).toEqual(["site"]);
    expect(result.workRequests).toEqual([
      { variantId: "mason", maxCrewSize: 9, maxProjectValuePaise: null, answers: {} },
      { variantId: "planning", maxCrewSize: null, maxProjectValuePaise: null, answers: {} },
    ]);
    // The field's own trade and the trade the picked fixed-price job needs.
    expect(result.skillCodes).toEqual(["civil-engineer", "construction-helper"]);
  });

  it("gives a crew lead with no fixed-price job no trades at all", () => {
    const result = applyPicks({
      picked: ["mason"],
      services: CATALOG,
      previous: [],
      categories: [{ slug: "construction", name: "Construction" }],
      skills: [{ id: "k2", code: "construction-helper", name: "Helper", description: "" }],
    });

    expect(result.serviceVariantIds).toEqual([]);
    expect(result.skillCodes).toEqual([]);
  });
});

describe("details, once per group", () => {
  const picks = [
    { variantId: "mason", maxCrewSize: null, maxProjectValuePaise: null, answers: {} },
    { variantId: "helper", maxCrewSize: null, maxProjectValuePaise: null, answers: {} },
    { variantId: "planning", maxCrewSize: null, maxProjectValuePaise: null, answers: {} },
  ];

  it("asks one team size for the whole group and copies it to every job", () => {
    const cards = workDetailGroups(picks, CATALOG);
    const team = cards.find((card) => card.kind === "TEAM_WORK");
    if (team === undefined) throw new Error("missing card");

    expect(cards).toHaveLength(2);
    expect(team.asks).toEqual(["max_crew_size"]);
    expect(team.requiresInsurance).toBe(true);
    expect(allDetailsComplete(picks, CATALOG)).toBe(false);

    const filled = applyDetailValues(
      picks,
      team,
      { maxCrewSize: 12, maxProjectValuePaise: 999, answers: {} },
      CATALOG,
    );
    expect(filled.filter((pick) => pick.maxCrewSize === 12).map((pick) => pick.variantId)).toEqual([
      "mason",
      "helper",
    ]);
    // A team job does not take a project value it never asks for.
    expect(filled[0]?.maxProjectValuePaise).toBeNull();
    expect(detailValuesFor(team, filled).maxCrewSize).toBe(12);
  });
});

describe("my work", () => {
  it("shows one status per group, the one needing action first", () => {
    const groups = myWorkGroups({
      services: CATALOG,
      fixedVariantIds: ["site"],
      applicationApproved: true,
      workRequests: [
        {
          id: "c1",
          variant_id: "mason",
          service_name: "Mason",
          group_name: "Construction labour",
          category_name: "Construction",
          work_kind: "TEAM_WORK",
          status: "APPROVED",
          max_crew_size: 9,
          max_project_value_paise: null,
          registration_answers: {},
          review_notes: "",
          requires_insurance: true,
          updated_at: "2026-12-12T10:00:00+05:30",
        },
        {
          id: "c2",
          variant_id: "planning",
          service_name: "Project Planning",
          group_name: "Civil Engineer",
          category_name: "Construction",
          work_kind: "VISIT_AND_QUOTE",
          status: "CHANGES_REQUIRED",
          max_crew_size: null,
          max_project_value_paise: 100,
          registration_answers: {},
          review_notes: "Add photos of past work",
          requires_insurance: false,
          updated_at: "2026-12-12T10:00:00+05:30",
        },
      ],
    });

    expect(groups.map((group) => [group.name, group.status])).toEqual([
      ["Civil Engineer", "NEEDS_FIX"],
      ["Construction labour", "LIVE"],
    ]);
    expect(groups[0]).toMatchObject({
      note: "Add photos of past work",
      liveJobs: 1,
      totalJobs: 2,
      kinds: ["FIXED_PRICE", "VISIT_AND_QUOTE"],
    });
  });

  it("keeps only live picks when a draft is read back", () => {
    const drafts = workRequestDrafts([
      {
        id: "c1",
        variant_id: "mason",
        service_name: "Mason",
        group_name: "Construction labour",
        category_name: "Construction",
        work_kind: "TEAM_WORK",
        status: "REJECTED",
        max_crew_size: 9,
        max_project_value_paise: null,
        registration_answers: {},
        review_notes: "No",
        requires_insurance: true,
        updated_at: "2026-12-12T10:00:00+05:30",
      },
    ]);

    expect(drafts).toEqual([]);
  });
});
