import { render, screen } from "@testing-library/react";
import type { ComponentProps, ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const navigation = vi.hoisted(() => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  permanentRedirect: vi.fn((href: string) => {
    throw new Error(`NEXT_REDIRECT ${href}`);
  }),
}));
vi.mock("next/navigation", () => ({
  notFound: navigation.notFound,
  permanentRedirect: navigation.permanentRedirect,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/legal",
}));

const queries = vi.hoisted(() => ({
  getLegalDocuments: vi.fn(),
  getLegalDocument: vi.fn(),
}));
vi.mock("@/features/legal/queries", () => queries);

const { default: LegalHubPage } = await import("./page");
const { default: LegalDocumentPage, generateMetadata } = await import("./[slug]/page");
const { LegalDocumentFromApi } = await import("@/features/legal/legal-document-page");

const DOCUMENT = {
  slug: "grievance-redressal-policy",
  title: "Grievance Redressal Policy",
  group: "policy",
  audience: "all",
  version: "2026-12-01",
  effective_date: "2026-12-01",
  summary: ["We acknowledge every complaint within 48 hours."],
  company: {},
  blocks: [
    { type: "heading", text: "1. Purpose", level: 2, anchor: "1-purpose", items: [], rows: [] },
    { type: "paragraph", text: "1.1 This policy explains how to complain.", level: 0, anchor: "", items: [], rows: [] },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("/legal", () => {
  it("says so plainly when the list cannot be loaded", async () => {
    queries.getLegalDocuments.mockResolvedValue(null);
    render(await LegalHubPage());

    expect(screen.getByText(/could not load the list just now/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "support@vsolvehub.com" })).toBeInTheDocument();
  });

  it("lists the published documents", async () => {
    queries.getLegalDocuments.mockResolvedValue({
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
      documents: [{ slug: DOCUMENT.slug, title: DOCUMENT.title, group: "policy", audience: "all", version: "2026-12-01" }],
    });
    render(await LegalHubPage());

    expect(screen.getByText(/Effective from 1 December 2026/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Grievance Redressal Policy" })).toHaveAttribute(
      "href",
      "/legal/grievance-redressal-policy",
    );
  });
});

describe("/legal/[slug]", () => {
  const params = (slug: string) => ({ params: Promise.resolve({ slug }) });

  /** The page returns <LegalDocumentFromApi>, an async server component React DOM cannot render in a test: run it. */
  async function documentPage(slug: string) {
    const page = (await LegalDocumentPage(params(slug))) as ReactElement<
      ComponentProps<typeof LegalDocumentFromApi>
    >;
    return LegalDocumentFromApi(page.props);
  }

  it("sends the three documents with short addresses to them", async () => {
    await expect(LegalDocumentPage(params("terms"))).rejects.toThrow("NEXT_REDIRECT /terms");
    await expect(LegalDocumentPage(params("privacy-policy"))).rejects.toThrow("NEXT_REDIRECT /privacy");
    await expect(LegalDocumentPage(params("cancellation-refund-policy"))).rejects.toThrow(
      "NEXT_REDIRECT /refund-policy",
    );
  });

  it("renders a published document with its summary and clauses", async () => {
    queries.getLegalDocument.mockResolvedValue({ kind: "ok", document: DOCUMENT });
    render(await documentPage(DOCUMENT.slug));

    expect(screen.getByRole("heading", { level: 1, name: "Grievance Redressal Policy" })).toBeInTheDocument();
    expect(screen.getByText("We acknowledge every complaint within 48 hours.")).toBeInTheDocument();
    expect(screen.getByText("1.1 This policy explains how to complain.")).toBeInTheDocument();
  });

  it("is a 404 for a draft, a gated or an unknown document", async () => {
    queries.getLegalDocument.mockResolvedValue({ kind: "not-found" });
    await expect(documentPage("property-terms")).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("says so when the API cannot be reached, instead of a remembered copy", async () => {
    queries.getLegalDocument.mockResolvedValue({ kind: "unavailable" });
    render(await documentPage(DOCUMENT.slug));

    expect(screen.getByText(/could not load this document just now/)).toBeInTheDocument();
  });

  it("titles the tab with the document and points search engines at its address", async () => {
    queries.getLegalDocument.mockResolvedValue({ kind: "ok", document: DOCUMENT });
    const metadata = await generateMetadata(params(DOCUMENT.slug));

    expect(metadata.title).toBe("Grievance Redressal Policy");
    expect(metadata.alternates?.canonical).toBe("/legal/grievance-redressal-policy");
  });
});
