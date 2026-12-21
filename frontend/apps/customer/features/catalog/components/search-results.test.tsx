import { render, screen } from "@testing-library/react";
import { fixtures } from "@vsolve/testing";
import { describe, expect, it, vi } from "vitest";

import type { CatalogSearch } from "../queries";
import { SearchResults, TooLongSearch } from "./search-results";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/components/intent-link", () => ({
  IntentLink: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

/**
 * One heading per `match` the server reports. The server decides the results; this pins the
 * wording, and that a loose match is never presented as an exact one.
 */

const acCategory = fixtures.category({ slug: "ac-services", name: "AC Services" });
const geyserCategory = fixtures.category({
  id: "55555555-5555-4555-8555-555555555556",
  slug: "appliances",
  name: "Appliances",
});

const acService = fixtures.serviceCard({
  id: "s1",
  slug: "ac-service",
  name: "AC Service",
  category_slug: "ac-services",
});
const geyserService = fixtures.serviceCard({
  id: "s2",
  slug: "geyser-pipe-connection",
  name: "Geyser Pipe Connection",
  category_slug: "appliances",
});

function search(overrides: Partial<CatalogSearch>): CatalogSearch {
  return {
    query: "AC service",
    searched_for: "ac service",
    match: "all_words",
    services: [acService],
    categories: [],
    ...overrides,
  };
}

function renderResults(query: string, response: CatalogSearch) {
  return render(
    <SearchResults query={query} search={response} categories={[acCategory, geyserCategory]} />,
  );
}

describe("SearchResults", () => {
  it("counts the matches for an all_words search", () => {
    renderResults("AC service", search({}));

    expect(screen.getByText(/1 match for/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Services" })).toBeInTheDocument();
    expect(screen.getByText("AC Service")).toBeInTheDocument();
  });

  it("says what was searched instead after a spelling fix", () => {
    renderResults("AC sarvice", search({ query: "AC sarvice", match: "spelling" }));

    expect(screen.getByText(/Showing results for/)).toHaveTextContent("“ac service”");
    expect(screen.getByText(/You searched/)).toHaveTextContent("“AC sarvice”");
  });

  it("labels the closest services as closest, never as matches", () => {
    renderResults(
      "geyser repair",
      search({
        query: "geyser repair",
        searched_for: "geyser repair",
        match: "some_words",
        services: [geyserService],
      }),
    );

    expect(screen.getByRole("heading", { name: "Closest services" })).toBeInTheDocument();
    expect(screen.getByText(/No exact match for/)).toHaveTextContent("“geyser repair”");
    expect(screen.queryByText(/matches? for/)).toBeNull();
    expect(screen.getByText("Geyser Pipe Connection")).toBeInTheDocument();
  });

  it("keeps today's empty state for none", () => {
    renderResults("xyz", search({ query: "xyz", match: "none", services: [] }));

    expect(screen.getByText("Nothing matches “xyz”")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Browse all services" })).toHaveAttribute(
      "href",
      "/catalog",
    );
  });

  it("offers the matching trades", () => {
    renderResults(
      "AC",
      search({ categories: [{ slug: "ac-services", name: "AC Services" }] }),
    );

    expect(screen.getByRole("heading", { name: "Or open the whole trade" })).toBeInTheDocument();
    expect(
      screen.getAllByRole("link").some((link) => link.getAttribute("href") === "/catalog/ac-services"),
    ).toBe(true);
  });
});

describe("TooLongSearch", () => {
  it("asks for a shorter search, not a retry, and points back to browsing", () => {
    render(<TooLongSearch />);

    expect(screen.getByText("That search is too long")).toBeTruthy();
    expect(screen.getByText(/shorten it to 120 characters/)).toBeTruthy();
    expect(screen.queryByText(/problem on our side/)).toBeNull();
    expect(screen.getByRole("link", { name: "Browse all services" }).getAttribute("href")).toBe("/catalog");
  });
});
