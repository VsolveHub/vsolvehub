import { describe, expect, it } from "vitest";

import { enquiryNextStep } from "./enquiry-next-step";

const project = (status: string, fixed_visit_status: string | null) => ({
  status,
  archetype: "A5_CUSTOM_PROJECT",
  fixed_visit_status,
});

describe("enquiryNextStep", () => {
  it("opens a booked visit", () => {
    expect(enquiryNextStep(project("ACCEPTED", "BOOKED"))).toBe("open_visit");
    expect(enquiryNextStep(project("INVITED", "BOOKED"))).toBe("open_visit");
  });

  it("asks for the estimate once the visit is done, or when a price is needed", () => {
    expect(enquiryNextStep(project("ACCEPTED", "VISITED"))).toBe("write_estimate");
    expect(enquiryNextStep(project("ACCEPTED", null))).toBe("write_estimate");
  });

  it("shows the estimate once it is sent", () => {
    expect(enquiryNextStep(project("QUOTED", "ESTIMATE_RECEIVED"))).toBe("view_estimate");
  });

  it("reviews a request that has not been answered", () => {
    expect(enquiryNextStep(project("INVITED", null))).toBe("review_request");
    expect(enquiryNextStep({ status: "INVITED", archetype: "A3_TIME_BLOCK", fixed_visit_status: null })).toBe(
      "review_request",
    );
  });

  it("prepares a quote for a crew enquiry that was accepted", () => {
    expect(enquiryNextStep({ status: "ACCEPTED", archetype: "A3_TIME_BLOCK", fixed_visit_status: null })).toBe(
      "prepare_quote",
    );
  });
});
