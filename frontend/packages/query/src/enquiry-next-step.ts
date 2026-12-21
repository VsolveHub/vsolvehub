/**
 * The one next step on an enquiry card, for Home, Work and the website.
 *
 * Owner decision, 21 Dec 2026: one mapping from the enquiry's state to the button, so a card says
 * the same thing wherever the partner sees it. Each screen turns the code into its own words.
 * The server still decides what the partner may actually do; this only names the next step.
 */
export type EnquiryNextStep =
  | "review_request"
  | "open_visit"
  | "write_estimate"
  | "prepare_quote"
  | "view_estimate";

export interface EnquiryStepInput {
  readonly status: string;
  readonly archetype: string;
  readonly fixed_visit_status: string | null;
}

const PROJECT = "A5_CUSTOM_PROJECT";

export function enquiryNextStep(enquiry: EnquiryStepInput): EnquiryNextStep {
  if (enquiry.status === "QUOTED") return "view_estimate";
  const visit = enquiry.fixed_visit_status;
  if (enquiry.archetype === PROJECT) {
    // A visit that is booked is opened; one that has happened needs the estimate.
    if (visit === "BOOKED" || visit === "HELD") return "open_visit";
    if (enquiry.status === "INVITED") return "review_request";
    return "write_estimate";
  }
  return enquiry.status === "INVITED" ? "review_request" : "prepare_quote";
}
