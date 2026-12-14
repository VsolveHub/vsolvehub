import type { Schemas } from "@vsolve/api-client";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { AcceptanceNotice, SIGN_IN_NOTICE_DOCUMENTS } from "./acceptance-notice";
import { sectionsFromBlocks } from "./legal-blocks";
import { LegalHub } from "./legal-hub";
import type { LegalDocumentList } from "./queries";
import { hasCanonicalRoute, LEGAL_HUB_HREF, legalDocumentHref } from "./routes";

function block(partial: Partial<Schemas["LegalBlock"]>): Schemas["LegalBlock"] {
  return { type: "paragraph", text: "", level: 0, anchor: "", items: [], rows: [], ...partial };
}

describe("legal document routes", () => {
  it("keeps the three short addresses and puts every other document under /legal", () => {
    expect(legalDocumentHref("terms")).toBe("/terms");
    expect(legalDocumentHref("privacy-policy")).toBe("/privacy");
    expect(legalDocumentHref("cancellation-refund-policy")).toBe("/refund-policy");
    expect(legalDocumentHref("grievance-redressal-policy")).toBe("/legal/grievance-redressal-policy");
    expect(LEGAL_HUB_HREF).toBe("/legal");
    expect(hasCanonicalRoute("terms")).toBe(true);
    expect(hasCanonicalRoute("partner-policy")).toBe(false);
  });
});

describe("sectionsFromBlocks", () => {
  it("splits on level-2 headings, numbers each section by its clause and keeps the opening apart", () => {
    const { opening, sections } = sectionsFromBlocks([
      block({ text: "Welcome." }),
      block({ type: "heading", level: 2, text: "1. Definitions", anchor: "1-definitions" }),
      block({ text: "1.1 Words." }),
      block({ type: "heading", level: 3, text: "1.2 More", anchor: "1-2-more" }),
      block({ type: "heading", level: 2, text: "Schedule", anchor: "schedule" }),
      block({ type: "list", items: ["one", "two"] }),
    ]);

    expect(opening).not.toBeNull();
    expect(sections.map((section) => [section.id, section.number, section.title])).toEqual([
      ["1-definitions", "1", "Definitions"],
      ["schedule", undefined, "Schedule"],
    ]);

    render(<div>{sections[0]!.body}</div>);
    expect(screen.getByText("1.1 Words.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "1.2 More" })).toHaveAttribute("id", "1-2-more");
  });

  it("has no opening when the document starts with a heading", () => {
    const { opening } = sectionsFromBlocks([
      block({ type: "heading", level: 2, text: "1. Scope", anchor: "1-scope" }),
    ]);
    expect(opening).toBeNull();
  });

  it("links support emails and +91 phone numbers in the text", () => {
    const { opening } = sectionsFromBlocks([
      block({ text: "Write to support@vsolvehub.com or call +91 879 056 4634." }),
    ]);
    render(<div>{opening}</div>);
    expect(screen.getByRole("link", { name: "support@vsolvehub.com" })).toHaveAttribute(
      "href",
      "mailto:support@vsolvehub.com",
    );
    expect(screen.getByRole("link", { name: "+91 879 056 4634" })).toHaveAttribute("href", "tel:+918790564634");
  });
});

describe("AcceptanceNotice", () => {
  it("names each document as a link that opens in a new tab", () => {
    render(<AcceptanceNotice documents={SIGN_IN_NOTICE_DOCUMENTS} />);

    expect(screen.getByText(/By continuing, you agree to the V Solve Hub/)).toBeInTheDocument();
    const terms = screen.getByRole("link", { name: "Terms & Conditions" });
    expect(terms).toHaveAttribute("href", "/terms");
    expect(terms).toHaveAttribute("target", "_blank");
    expect(screen.getByRole("link", { name: "Privacy Policy" })).toHaveAttribute("href", "/privacy");
  });

  it("joins three or more with commas and a final and, and uses the button's verb", () => {
    const { container } = render(
      <AcceptanceNotice
        action="confirming"
        documents={[
          { slug: "terms", title: "Terms & Conditions" },
          { slug: "privacy-policy", title: "Privacy Policy" },
          { slug: "technician-terms", title: "Technician Services Terms" },
        ]}
      />,
    );
    expect(container.textContent).toBe(
      "By confirming, you agree to the V Solve Hub Terms & Conditions, Privacy Policy and Technician Services Terms.",
    );
    expect(screen.getByRole("link", { name: "Technician Services Terms" })).toHaveAttribute(
      "href",
      "/legal/technician-terms",
    );
  });

  it("draws nothing until there is a document to name", () => {
    const { container } = render(<AcceptanceNotice documents={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});

const LIST: LegalDocumentList = {
  effective_date: "2026-12-01",
  version: "2026-12-01",
  company: {
    company_name: "V SOLVE HUB PRIVATE LIMITED",
    registered_office: "Jawahar Nagar, Khairatabad, Hyderabad, Telangana 500045, India",
    support_email: "support@vsolvehub.com",
    support_phone: "+91 879 056 4634",
    support_phone_e164: "+918790564634",
    support_hours: "9am–9pm, every day",
    grievance_officer: "Hanumakonda Ramya",
  },
  documents: [
    { slug: "terms", title: "Terms & Conditions", group: "platform", audience: "all", version: "2026-12-01" },
    { slug: "technician-terms", title: "Technician Services Terms", group: "service", audience: "all", version: "2026-12-01" },
    { slug: "partner-policy", title: "Partner Policy", group: "policy", audience: "partner", version: "2026-12-01" },
    { slug: "privacy-policy", title: "Privacy Policy", group: "policy", audience: "all", version: "2026-12-01" },
  ],
};

describe("LegalHub", () => {
  it("lists every published document under its group, each linked to its page", () => {
    render(<LegalHub list={LIST} effectiveFrom="1 December 2026" />);

    expect(screen.getByRole("heading", { level: 1, name: "Legal & Policies" })).toBeInTheDocument();
    const service = within(screen.getByRole("region", { name: "Service terms" }));
    expect(service.getByRole("link", { name: "Technician Services Terms" })).toHaveAttribute(
      "href",
      "/legal/technician-terms",
    );
    const policies = within(screen.getByRole("region", { name: "Policies" }));
    expect(policies.getByRole("link", { name: "Privacy Policy" })).toHaveAttribute("href", "/privacy");
    expect(policies.getByRole("link", { name: /Partner Policy/ })).toHaveTextContent("Partners");
    expect(screen.getByRole("link", { name: "Terms & Conditions" })).toHaveAttribute("href", "/terms");
  });

  it("publishes the company, its contact details and the Grievance Officer, with no building number", () => {
    const { container } = render(<LegalHub list={LIST} effectiveFrom="1 December 2026" />);

    expect(screen.getByText("V SOLVE HUB PRIVATE LIMITED")).toBeInTheDocument();
    expect(screen.getByText(/Jawahar Nagar, Khairatabad, Hyderabad/)).toBeInTheDocument();
    expect(screen.getByText("Hanumakonda Ramya")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "+91 879 056 4634" })).toHaveAttribute("href", "tel:+918790564634");
    expect(container.textContent).toContain("within 48 hours");
    expect(container.textContent).not.toContain("8-3-228");
  });

  it("leaves out a group with nothing published in it", () => {
    render(
      <LegalHub
        list={{ ...LIST, documents: LIST.documents.filter((document) => document.group !== "service") }}
        effectiveFrom="1 December 2026"
      />,
    );
    expect(screen.queryByRole("region", { name: "Service terms" })).not.toBeInTheDocument();
  });
});
