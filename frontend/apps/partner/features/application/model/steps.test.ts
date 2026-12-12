import { describe, expect, it } from "vitest";

import {
  APPLICATION_STEPS,
  applicationSteps,
  nextStep,
  trackPreview,
  isUnchosenDraft,
  stepIndexOf,
} from "./steps";

/**
 * The step sequence, and the two bugs it exists to prevent.
 *
 * "Save and continue" saved and did not continue, because nothing outside the
 * navigation knew what came next. And the navigation marked no current step, so
 * an applicant could not tell whether a press had moved them. Both were a single
 * missing idea — an ordered list anything could ask.
 */

describe("finding the current step", () => {
  it("matches each step exactly", () => {
    expect(stepIndexOf("/apply")).toBe(0);
    expect(stepIndexOf("/apply/about")).toBe(1);
    expect(stepIndexOf("/apply/review")).toBe(APPLICATION_STEPS.length - 1);
  });

  it("does not let the overview claim every step", () => {
    // `/apply` is a prefix of all of them, so a `startsWith` check would report
    // the overview as current on every page — which is how a nav ends up
    // highlighting the wrong tab everywhere.
    expect(stepIndexOf("/apply/work")).not.toBe(stepIndexOf("/apply"));
    expect(stepIndexOf("/apply/documents")).toBe(5);
  });

  it("tolerates the trailing slash Next can produce", () => {
    expect(stepIndexOf("/apply/about/")).toBe(stepIndexOf("/apply/about"));
    expect(stepIndexOf("/apply/")).toBe(0);
  });

  it("reports -1 for a path outside the sequence", () => {
    expect(stepIndexOf("/offers")).toBe(-1);
    expect(stepIndexOf("/apply/not-a-step")).toBe(-1);
  });
});

describe("what comes next", () => {
  it("walks the whole sequence in order", () => {
    const visited: string[] = ["/apply"];
    let current = nextStep("/apply");
    while (current !== null) {
      visited.push(current.href);
      current = nextStep(current.href);
    }

    expect(visited).toEqual(APPLICATION_STEPS.map((step) => step.href));
  });

  it("stops at the end rather than wrapping round", () => {
    expect(nextStep("/apply/review")).toBeNull();
  });

  it("has no next step for a path off the sequence", () => {
    // A step page that gets moved without updating this list should navigate
    // nowhere rather than to an arbitrary step.
    expect(nextStep("/offers")).toBeNull();
  });

  it("sends each editable step to the one after it", () => {
    expect(nextStep("/apply/about")?.href).toBe("/apply/work");
    expect(nextStep("/apply/work")?.href).toBe("/apply/areas");
    expect(nextStep("/apply/areas")?.href).toBe("/apply/schedule");
    expect(nextStep("/apply/schedule")?.href).toBe("/apply/documents");
    expect(nextStep("/apply/documents")?.href).toBe("/apply/review");
  });
});

describe("the list itself", () => {
  it("has no duplicate hrefs, which would make the current step ambiguous", () => {
    const hrefs = APPLICATION_STEPS.map((step) => step.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it("labels every step, because the navigation renders them", () => {
    for (const step of APPLICATION_STEPS) {
      expect(step.labelKey.length).toBeGreaterThan(0);
      expect(step.href.startsWith("/apply")).toBe(true);
    }
  });
});

describe("the stay host path", () => {
  it("skips trades, areas and hours", () => {
    expect(applicationSteps("STAY_HOST").map((step) => step.href)).toEqual([
      "/apply",
      "/apply/about",
      "/apply/documents",
      "/apply/review",
    ]);
  });

  it("continues from About you straight to the documents", () => {
    expect(nextStep("/apply/about", "STAY_HOST")?.href).toBe("/apply/documents");
    expect(nextStep("/apply/review", "STAY_HOST")).toBeNull();
  });

  it("leaves the services path unchanged", () => {
    expect(applicationSteps("SERVICES")).toBe(APPLICATION_STEPS);
    expect(applicationSteps(undefined)).toBe(APPLICATION_STEPS);
  });
});

describe("the rental owner path", () => {
  it("uses the same short sequence as a stay host", () => {
    expect(applicationSteps("RENTAL_OWNER").map((step) => step.href)).toEqual(
      applicationSteps("STAY_HOST").map((step) => step.href),
    );
    expect(nextStep("/apply/about", "RENTAL_OWNER")?.href).toBe("/apply/documents");
  });
});

describe("the services path", () => {
  it("asks where you work on its own step, after the trades", () => {
    expect(applicationSteps("SERVICES").map((step) => step.href)).toEqual([
      "/apply",
      "/apply/about",
      "/apply/work",
      "/apply/areas",
      "/apply/schedule",
      "/apply/documents",
      "/apply/review",
    ]);
  });
});

describe("what the first screen shows before starting", () => {
  it("previews the same steps the application walks, without the overview", () => {
    expect(trackPreview("SERVICES").steps.map((step) => step.href)).toEqual(
      applicationSteps("SERVICES").slice(1).map((step) => step.href),
    );
    expect(trackPreview("STAY_HOST").steps.map((step) => step.href)).toEqual([
      "/apply/about",
      "/apply/documents",
      "/apply/review",
    ]);
  });

  it("says the short form is shorter, and what approval leads to for each", () => {
    expect(trackPreview("SERVICES").timeKey).toBe("apply.overview.preview.time.services");
    expect(trackPreview("RENTAL_OWNER").timeKey).toBe("apply.overview.preview.time.listing");
    expect(trackPreview("STAY_HOST").afterKey).toBe("apply.overview.preview.after.stays");
    expect(trackPreview("RENTAL_OWNER").afterKey).toBe("apply.overview.preview.after.rentals");
  });
});

describe("whether the partner has chosen how to join", () => {
  it("treats the draft the server creates on first sign-in as not chosen", () => {
    expect(isUnchosenDraft({ status: "DRAFT", version: 1 })).toBe(true);
  });

  it("treats any saved choice or edit, or a sent application, as chosen", () => {
    expect(isUnchosenDraft({ status: "DRAFT", version: 2 })).toBe(false);
    expect(isUnchosenDraft({ status: "SUBMITTED", version: 1 })).toBe(false);
    expect(isUnchosenDraft(null)).toBe(false);
  });
});

describe("the employer path", () => {
  const hrefs = (hiringAs?: string | null) =>
    applicationSteps("EMPLOYER", hiringAs).map((step) => step.href);

  it("shows only the overview and the choice until they say who is hiring", () => {
    expect(hrefs()).toEqual(["/apply", "/apply/hiring-as"]);
    expect(hrefs("")).toEqual(["/apply", "/apply/hiring-as"]);
  });

  it("walks an individual through their details, documents and review", () => {
    expect(hrefs("INDIVIDUAL")).toEqual([
      "/apply",
      "/apply/hiring-as",
      "/apply/employer/about",
      "/apply/documents",
      "/apply/review",
    ]);
  });

  it("walks a business through its details, then who they are, documents and review", () => {
    expect(hrefs("BUSINESS")).toEqual([
      "/apply",
      "/apply/hiring-as",
      "/apply/employer/business",
      "/apply/employer/contact",
      "/apply/documents",
      "/apply/review",
    ]);
  });

  it("never asks for trades, areas or hours", () => {
    for (const hiringAs of ["INDIVIDUAL", "BUSINESS"]) {
      expect(hrefs(hiringAs)).not.toContain("/apply/work");
      expect(hrefs(hiringAs)).not.toContain("/apply/areas");
      expect(hrefs(hiringAs)).not.toContain("/apply/schedule");
      expect(hrefs(hiringAs)).not.toContain("/apply/about");
    }
  });

  it("continues from each step to the next, for both types", () => {
    expect(nextStep("/apply/hiring-as", "EMPLOYER", "INDIVIDUAL")?.href).toBe("/apply/employer/about");
    expect(nextStep("/apply/employer/about", "EMPLOYER", "INDIVIDUAL")?.href).toBe("/apply/documents");
    expect(nextStep("/apply/hiring-as", "EMPLOYER", "BUSINESS")?.href).toBe("/apply/employer/business");
    expect(nextStep("/apply/employer/business", "EMPLOYER", "BUSINESS")?.href).toBe(
      "/apply/employer/contact",
    );
    expect(nextStep("/apply/employer/contact", "EMPLOYER", "BUSINESS")?.href).toBe("/apply/documents");
    expect(nextStep("/apply/review", "EMPLOYER", "BUSINESS")).toBeNull();
  });

  it("has no next step from the choice until one is made", () => {
    expect(nextStep("/apply/hiring-as", "EMPLOYER")).toBeNull();
  });

  it("does not know the other type's screens", () => {
    expect(stepIndexOf("/apply/employer/business", "EMPLOYER", "INDIVIDUAL")).toBe(-1);
    expect(stepIndexOf("/apply/employer/about", "EMPLOYER", "BUSINESS")).toBe(-1);
  });

  it("previews who is hiring, then their details, documents and review", () => {
    expect(trackPreview("EMPLOYER").steps.map((step) => step.href)).toEqual([
      "/apply/hiring-as",
      "/apply/employer",
      "/apply/documents",
      "/apply/review",
    ]);
  });

  it("is never asked of other tracks", () => {
    for (const track of ["SERVICES", "STAY_HOST", "RENTAL_OWNER"] as const) {
      const all = applicationSteps(track, "BUSINESS").map((step) => step.href);
      expect(all).not.toContain("/apply/hiring-as");
      expect(all.some((href) => href.startsWith("/apply/employer"))).toBe(false);
    }
  });

  it("gives every step a distinct address", () => {
    for (const hiringAs of ["", "INDIVIDUAL", "BUSINESS"]) {
      expect(new Set(hrefs(hiringAs)).size).toBe(hrefs(hiringAs).length);
    }
  });
});

describe("team and project work's details step", () => {
  it("counts as the Work step, so Next goes on to where you work", () => {
    expect(stepIndexOf("/apply/work/details", "SERVICES")).toBe(stepIndexOf("/apply/work", "SERVICES"));
    expect(nextStep("/apply/work/details", "SERVICES")?.href).toBe("/apply/areas");
  });
});
