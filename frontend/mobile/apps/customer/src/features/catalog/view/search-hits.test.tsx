import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";

import * as fixtures from "../../../../../../../packages/testing/src/fixtures";
import type { CatalogSearch } from "../client-queries";
import { SearchHits } from "./search-hits";

/**
 * One heading per `match` the server reports, a skeleton while the first answer loads, and a
 * failed search that says so, with a retry, and never "Nothing matches". The voice path sends
 * `input=voice`.
 */

const mockClient = { GET: jest.fn() };

jest.mock("@vsolve/mobile-core", () => ({
  getApiClient: () => mockClient,
  apiBaseUrl: () => "http://localhost:8000",
  useAuthStore: { getState: () => ({ token: null }) },
}));

const acCategory = fixtures.category({ slug: "ac-services", name: "AC Services" });
const applianceCategory = fixtures.category({
  id: "55555555-5555-4555-8555-555555555556",
  slug: "appliances",
  name: "Appliances",
});
const categories = [acCategory, applianceCategory];

const acService = fixtures.serviceCard({
  id: "s1",
  slug: "ac-service",
  name: "AC Service",
  category_slug: "ac-services",
});
const geyser = fixtures.serviceCard({
  id: "s2",
  slug: "geyser-pipe-connection",
  name: "Geyser Pipe Connection",
  category_slug: "appliances",
});

function answer(overrides: Partial<CatalogSearch>) {
  const body: CatalogSearch = {
    query: "AC service",
    searched_for: "ac service",
    match: "all_words",
    services: [acService],
    categories: [],
    ...overrides,
  };
  mockClient.GET.mockResolvedValue({ data: body, response: { ok: true, status: 200 } });
}

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

async function renderHits(query: string, input: "typed" | "voice" = "typed") {
  const view = await render(<SearchHits categories={categories} query={query} input={input} />, {
    wrapper,
  });
  // The search is debounced by 250 ms.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 300));
  });
  return view;
}

beforeEach(() => mockClient.GET.mockReset());

describe("SearchHits", () => {
  it("counts the matches for an all_words search", async () => {
    answer({});
    await renderHits("AC service");

    expect(await screen.findByText("1 match for “AC service”")).toBeTruthy();
    expect(screen.getByText("AC Service")).toBeTruthy();
  });

  it("says what was searched instead after a spelling fix", async () => {
    answer({ query: "AC sarvice", match: "spelling" });
    await renderHits("AC sarvice");

    expect(await screen.findByText("Showing results for “ac service”")).toBeTruthy();
    expect(screen.getByText("You searched “AC sarvice”")).toBeTruthy();
  });

  it("labels the closest services as closest, never as matches", async () => {
    answer({
      query: "geyser repair",
      searched_for: "geyser repair",
      match: "some_words",
      services: [geyser],
    });
    await renderHits("geyser repair");

    expect(await screen.findByText("Closest services")).toBeTruthy();
    expect(screen.getByText(/No exact match for “geyser repair”/)).toBeTruthy();
    expect(screen.queryByText(/matches? for/)).toBeNull();
    expect(screen.getByText("Geyser Pipe Connection")).toBeTruthy();
  });

  it("keeps the empty state for none", async () => {
    answer({ query: "xyz", match: "none", services: [] });
    await renderHits("xyz");

    expect(await screen.findByText("Nothing matches “xyz”")).toBeTruthy();
    expect(screen.getByText("Browse all services")).toBeTruthy();
  });

  it("shows the skeleton while the first answer loads", async () => {
    mockClient.GET.mockReturnValue(new Promise(() => undefined));
    await render(<SearchHits categories={categories} query="ac" input="typed" />, { wrapper });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 300));
    });

    expect(screen.getByTestId("search-skeleton")).toBeTruthy();
    expect(screen.queryByText(/Nothing matches/)).toBeNull();
  });

  it("says the search failed, with a retry, and never 'Nothing matches'", async () => {
    mockClient.GET.mockRejectedValue(new Error("offline"));
    await renderHits("ac");

    expect(await screen.findByText("Search failed")).toBeTruthy();
    expect(screen.queryByText(/Nothing matches/)).toBeNull();

    answer({});
    await act(async () => {
      fireEvent.press(screen.getByText("Try again"));
    });
    expect(await screen.findByText("1 match for “ac”")).toBeTruthy();
  });

  it("sends the typed text with input=typed", async () => {
    answer({});
    await renderHits("AC service");

    await waitFor(() => expect(mockClient.GET).toHaveBeenCalled());
    expect(mockClient.GET).toHaveBeenCalledWith("/api/v1/search/", {
      params: { query: { q: "AC service", input: "typed" } },
    });
  });

  it("sends input=voice on the voice path", async () => {
    answer({});
    await renderHits("AC service", "voice");

    await waitFor(() => expect(mockClient.GET).toHaveBeenCalled());
    expect(mockClient.GET).toHaveBeenCalledWith("/api/v1/search/", {
      params: { query: { q: "AC service", input: "voice" } },
    });
  });

  it("asks for a shorter search instead of calling the server when it is over 120 characters", async () => {
    await renderHits("a".repeat(121));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 300));
    });

    expect(screen.getByText("That search is too long")).toBeTruthy();
    expect(screen.queryByText("Search failed")).toBeNull();
    expect(mockClient.GET).not.toHaveBeenCalled();
  });
});
