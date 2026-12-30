// Ported from frontend/apps/partner/features/application/model/steps.test.ts
import {
  APPLICATION_STEPS,
  SERVICE_APPLICATION_STEPS,
  applicationSteps,
  firstStepHref,
  isLastStep,
  isTrackOffered,
  isUnchosenDraft,
  nextStep,
  stepIndexOf,
  trackPreview,
} from "./steps";

/** The same steps, in the same order, as the website. */

describe("finding the current step", () => {
  it("matches each step exactly", () => {
    expect(stepIndexOf("/apply/about")).toBe(0);
    expect(stepIndexOf("/apply/areas")).toBe(2);
    expect(stepIndexOf("/apply/review")).toBe(SERVICE_APPLICATION_STEPS.length - 1);
    expect(stepIndexOf("/apply/documents", "STAY_HOST")).toBe(1);
  });

  it("tolerates the trailing slash", () => {
    expect(stepIndexOf("/apply/about/")).toBe(0);
  });

  it("reports -1 for a path outside the sequence", () => {
    expect(stepIndexOf("/offers")).toBe(-1);
    expect(stepIndexOf("/apply/consent")).toBe(-1);
  });
});

describe("the services path", () => {
  it("asks where you work on its own step, and the agreements on Agree & send", () => {
    expect(applicationSteps("SERVICES").map((step) => step.href)).toEqual([
      "/apply/about",
      "/apply/work",
      "/apply/areas",
      "/apply/schedule",
      "/apply/documents",
      "/apply/review",
    ]);
    expect(nextStep("/apply/work", "SERVICES")?.href).toBe("/apply/areas");
    expect(nextStep("/apply/areas", "SERVICES")?.href).toBe("/apply/schedule");
    expect(nextStep("/apply/schedule", "SERVICES")?.href).toBe("/apply/documents");
    expect(isLastStep("/apply/review", "SERVICES")).toBe(true);
  });

  it("is the path for the server's default track too", () => {
    expect(applicationSteps(undefined)).toBe(SERVICE_APPLICATION_STEPS);
  });
});

describe("the stays and rentals path", () => {
  it("is the short form: About you, Documents, Agree & send", () => {
    // Hiring staff (EMPLOYER) adds Business details to this short form; see "the employer path".
    for (const track of ["STAY_HOST", "RENTAL_OWNER"]) {
      expect(applicationSteps(track).map((step) => step.href)).toEqual([
        "/apply/about",
        "/apply/documents",
        "/apply/review",
      ]);
    }
    expect(nextStep("/apply/about", "RENTAL_OWNER")?.href).toBe("/apply/documents");
  });
});

describe("the ride captain path", () => {
  it("adds the vehicle after the documents, before the agreements", () => {
    expect(applicationSteps("RIDE_CAPTAIN").map((step) => step.href)).toEqual([
      "/apply/about",
      "/apply/documents",
      "/rides/vehicle",
      "/apply/review",
    ]);
    expect(nextStep("/apply/documents", "RIDE_CAPTAIN")?.href).toBe("/rides/vehicle");
    expect(nextStep("/rides/vehicle", "RIDE_CAPTAIN")?.href).toBe("/apply/review");
  });
});

describe("the lists themselves", () => {
  it("have no duplicate hrefs and label every step", () => {
    for (const list of [APPLICATION_STEPS, SERVICE_APPLICATION_STEPS]) {
      const hrefs = list.map((step) => step.href);
      expect(new Set(hrefs).size).toBe(hrefs.length);
      for (const step of list) expect(step.label.length).toBeGreaterThan(0);
    }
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

describe("what the first screen shows before starting", () => {
  it("previews the same steps the application walks", () => {
    expect(trackPreview("SERVICES").steps).toBe(SERVICE_APPLICATION_STEPS);
    expect(trackPreview("STAY_HOST").steps).toBe(APPLICATION_STEPS);
  });

  it("says how long, and what approval leads to for each", () => {
    expect(trackPreview("SERVICES").time).toBe("About 5 minutes");
    expect(trackPreview("RENTAL_OWNER").time).toBe("About 3 minutes");
    expect(trackPreview("STAY_HOST").after).toMatch(/property and rooms/);
    expect(trackPreview("RENTAL_OWNER").after).toMatch(/add your items/);
    expect(trackPreview("RIDE_CAPTAIN").time).toBe("About 3 minutes");
    expect(trackPreview("RIDE_CAPTAIN").after).toMatch(/ride requests/);
  });
});

describe("which ways of joining a device offers", () => {
  it("hides the rides track on iOS: captains are Android only in V1", () => {
    expect(isTrackOffered("RIDE_CAPTAIN", "ios", true)).toBe(false);
    expect(isTrackOffered("RIDE_CAPTAIN", "android", true)).toBe(true);
    for (const track of ["SERVICES", "STAY_HOST", "RENTAL_OWNER", "EMPLOYER"] as const) {
      expect(isTrackOffered(track, "ios", true)).toBe(true);
    }
  });

  it("offers the rides track on iOS in the development preview, still only when Rides is open", () => {
    expect(isTrackOffered("RIDE_CAPTAIN", "ios", true, true)).toBe(true);
    expect(isTrackOffered("RIDE_CAPTAIN", "ios", false, true)).toBe(false);
  });

  it("hides the rides track while Rides is not open to this person (RIDES_ACCESS)", () => {
    expect(isTrackOffered("RIDE_CAPTAIN", "android", false)).toBe(false);
    for (const track of ["SERVICES", "STAY_HOST", "RENTAL_OWNER", "EMPLOYER"] as const) {
      expect(isTrackOffered(track, "android", false)).toBe(true);
    }
  });
});

describe("the employer path", () => {
  const hrefs = (hiringAs?: string) =>
    applicationSteps("EMPLOYER", hiringAs).map((step) => step.href);

  it("starts with who is hiring, and shows nothing more until they choose", () => {
    expect(hrefs()).toEqual(["/apply/hiring-as"]);
    expect(hrefs("")).toEqual(["/apply/hiring-as"]);
  });

  it("walks an individual through About you, Documents, then Agree & send", () => {
    expect(hrefs("INDIVIDUAL")).toEqual([
      "/apply/hiring-as",
      "/apply/employer/about",
      "/apply/documents",
      "/apply/review",
    ]);
  });

  it("walks a business through its details and the person's role first", () => {
    expect(hrefs("BUSINESS")).toEqual([
      "/apply/hiring-as",
      "/apply/employer/business",
      "/apply/employer/contact",
      "/apply/documents",
      "/apply/review",
    ]);
    expect(nextStep("/apply/employer/business", "EMPLOYER", "BUSINESS")?.href).toBe(
      "/apply/employer/contact",
    );
    expect(isLastStep("/apply/review", "EMPLOYER", "BUSINESS")).toBe(true);
  });

  it("starts an employer on the choice and everyone else on About you", () => {
    expect(firstStepHref("EMPLOYER")).toBe("/apply/hiring-as");
    expect(firstStepHref("SERVICES")).toBe("/apply/about");
  });

  it("previews one 'Your details' stage rather than either path", () => {
    expect(trackPreview("EMPLOYER").steps.map((step) => step.href)).toEqual([
      "/apply/hiring-as",
      "/apply/employer",
      "/apply/documents",
      "/apply/review",
    ]);
  });

  it("is never asked of other tracks", () => {
    for (const track of ["SERVICES", "STAY_HOST", "RENTAL_OWNER"]) {
      for (const href of applicationSteps(track).map((step) => step.href)) {
        expect(href).not.toMatch(/employer|hiring-as/);
      }
    }
  });
});
