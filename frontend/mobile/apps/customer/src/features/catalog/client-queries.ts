// Ported from frontend/apps/customer/features/catalog/client-queries.ts
import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { request, type Schemas } from "@vsolve/api-client";
import { STATIC_CONTENT, queryKeys } from "@vsolve/query/native";

import { getApiClient } from "@vsolve/mobile-core";

import { MAX_SEARCH_LENGTH } from "@/lib/search-text";
import { findCatalogService, type CatalogServiceHint } from "./service-cover";

export type Category = Schemas["Category"];
export type ServiceCard = Schemas["ServiceCard"];
export type ServiceDetail = Schemas["ServiceDetail"];
export type PromoBanner = Schemas["PromoBanner"];

const CATALOG_FRESHNESS = { ...STATIC_CONTENT, staleTime: 300_000 };

export function useCategories(enabled = true) {
  return useQuery({
    queryKey: queryKeys.catalog.categories(),
    queryFn: () => request(() => getApiClient().GET("/api/v1/categories/")),
    enabled,
    ...CATALOG_FRESHNESS,
  });
}

export function usePromoBanners(categorySlug?: string | null, enabled = true) {
  return useQuery({
    queryKey: ["catalog", "promo-banners", categorySlug ?? null],
    queryFn: () =>
      request(() =>
        getApiClient().GET("/api/v1/promo-banners/", {
          params: categorySlug ? { query: { category: categorySlug } } : undefined,
        }),
      ),
    enabled,
    ...CATALOG_FRESHNESS,
  });
}

export function useCategoryServices(categorySlug: string | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.catalog.categoryServices(categorySlug ?? ""),
    queryFn: () =>
      request(() =>
        getApiClient().GET("/api/v1/categories/{category_slug}/services/", {
          params: { path: { category_slug: categorySlug ?? "" } },
        }),
      ),
    enabled: enabled && categorySlug !== null && categorySlug.length > 0,
    ...CATALOG_FRESHNESS,
  });
}

export type CatalogSearch = Schemas["SearchResponse"];
export type SearchInput = "typed" | "voice";

/** How long the customer must stop typing before a search is sent. */
export const SEARCH_DEBOUNCE_MS = 250;

/**
 * The server's own search (`GET /api/v1/search/`), the same one the website uses: cleaning,
 * synonyms, word endings, spelling and the closest services all happen there.
 *
 * Debounced, and the previous results stay on screen while the next ones load, so the list does
 * not flash empty on every keystroke. Not stored for long: the answer follows a synonym table
 * Operations edit.
 */
export function useCatalogSearch(query: string, input: SearchInput = "typed") {
  const text = query.trim();
  const debounced = useDebouncedValue(text, SEARCH_DEBOUNCE_MS);
  const result = useQuery({
    queryKey: queryKeys.catalog.search(debounced, input),
    queryFn: () =>
      request(() =>
        getApiClient().GET("/api/v1/search/", { params: { query: { q: debounced, input } } }),
      ),
    // Over the limit the server would refuse it; the screen asks for a shorter search instead.
    enabled: debounced.length > 0 && debounced.length <= MAX_SEARCH_LENGTH,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
  return {
    ...result,
    /** The text the shown results are for, which trails `query` while the customer types. */
    searchedText: debounced,
    /** True while the customer has typed something that has not been answered yet. */
    isWaiting: text.length > 0 && (text !== debounced || result.isFetching),
  };
}

function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

export function useServiceDetail(serviceSlug: string | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.catalog.service(serviceSlug ?? ""),
    queryFn: () =>
      request(() =>
        getApiClient().GET("/api/v1/services/{service_slug}/", {
          params: { path: { service_slug: serviceSlug ?? "" } },
        }),
      ),
    enabled: Boolean(enabled && serviceSlug && serviceSlug.length > 0),
    ...CATALOG_FRESHNESS,
  });
}

export function useCatalogServiceIndex() {
  const categoriesQuery = useCategories();
  const categories = categoriesQuery.data ?? [];
  const serviceQueries = useQueries({
    queries: categories.map((category) => ({
      queryKey: queryKeys.catalog.categoryServices(category.slug),
      queryFn: () =>
        request(() =>
          getApiClient().GET("/api/v1/categories/{category_slug}/services/", {
            params: { path: { category_slug: category.slug } },
          }),
        ),
      enabled: categoriesQuery.isSuccess,
      ...CATALOG_FRESHNESS,
    })),
  });

  const services: ServiceCard[] = [];
  for (const query of serviceQueries) {
    if (query.data) services.push(...query.data);
  }

  return {
    services,
    find: (hint: CatalogServiceHint) => findCatalogService(services, hint),
    isPending:
      categoriesQuery.isPending ||
      (categoriesQuery.isSuccess && serviceQueries.some((query) => query.isPending)),
  };
}
