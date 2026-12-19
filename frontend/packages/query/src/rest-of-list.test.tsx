import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useRestOfList, type Page } from "./paged-list";

type Row = { id: string };
const ALL: Row[] = Array.from({ length: 25 }, (_, i) => ({ id: `r${i + 1}` }));

/** Ten a page, as the server sends them; the cursor is the next offset. */
function pageAt(cursor: string | undefined): Page<Row> {
  const from = Number(cursor ?? 0);
  const next = from + 10;
  return {
    results: ALL.slice(from, next),
    next: next < ALL.length ? `https://api.test/reviews?cursor=${next}` : null,
  };
}

function show(fetchPage: (cursor: string | undefined) => Promise<Page<Row>>, total = ALL.length) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(
    () => useRestOfList(["reviews"], { rows: ALL.slice(0, Math.min(10, total)), total }, fetchPage),
    {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
}

describe("the rest of a list whose first rows came with the page", () => {
  it("adds older rows on the first press, then the rest, without repeats", async () => {
    const fetchPage = vi.fn((cursor: string | undefined) => Promise.resolve(pageAt(cursor)));
    const { result } = show(fetchPage);
    expect(result.current.items).toHaveLength(10);
    expect(fetchPage).not.toHaveBeenCalled();

    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.items).toHaveLength(20));
    expect(result.current.hasMore).toBe(true);

    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.items.map((row) => row.id)).toEqual(ALL.map((row) => row.id)));
    expect(result.current.hasMore).toBe(false);
  });

  it("offers nothing more when every row is already shown", () => {
    const { result } = show(() => Promise.resolve(pageAt(undefined)), 10);
    expect(result.current.hasMore).toBe(false);
  });

  it("keeps the rows and the button when a page fails, so it can be tried again", async () => {
    let offline = true;
    const { result } = show((cursor) =>
      offline ? Promise.reject(new Error("offline")) : Promise.resolve(pageAt(cursor)),
    );
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.error).toBeTruthy());
    expect(result.current.items).toHaveLength(10);
    expect(result.current.hasMore).toBe(true);

    offline = false;
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.items).toHaveLength(20));
    expect(result.current.error).toBeNull();
  });
});
