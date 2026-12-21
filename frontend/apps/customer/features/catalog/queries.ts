import "server-only";

import { headers } from "next/headers";
import { cache } from "react";
import {
  ApiNetworkError,
  ApiRequestError,
  request,
  type Schemas,
} from "@vsolve/api-client";

import { CACHE_TAGS, CATALOG_REVALIDATE_SECONDS } from "@/lib/api/config";
import { createPublicApi } from "@/lib/api/public";

/**
 * Catalog reads for server rendering.
 *
 * Every type here comes from the published contract. Nothing in this file
 * describes a response shape — if a field is missing, the fix is a contract
 * proposal, not a local interface.
 *
 * `cache()` deduplicates within a single render pass, so a layout and a page
 * asking for the same category produce one request. Next's Data Cache handles
 * reuse *across* requests via the revalidate/tag policy.
 */

export type Category = Schemas["Category"];
export type ServiceCard = Schemas["ServiceCard"];
export type ServiceDetail = Schemas["ServiceDetail"];
export type ServiceVariantConfiguration = Schemas["ServiceVariantConfiguration"];
/**
 * The backend-owned icon vocabulary, published at contract 1.43.0.
 *
 * Exported as a type so `icon-catalogue/service-icon.ts` can key an exhaustive
 * `Record` on it — the point being that a value added to `IconKeyEnum` breaks
 * that file's compilation until somebody maps it. A type-only import is erased,
 * so this stays reachable from client components despite the `server-only` at
 * the top of this file.
 */
export type IconKey = Schemas["IconKeyEnum"];
/** One row of the compact catalogue: identity, ordering and an icon key. No media. */
export type ServiceIndexItem = Schemas["ServiceIndexItem"];
export type PromoBanner = Schemas["PromoBanner"];
/** One catalogue search: how it matched, what was searched for, the cards and the trades. */
export type CatalogSearch = Schemas["SearchResponse"];
export type SearchInput = "typed" | "voice";

const catalogPolicy = (tags: string[]) => ({
  revalidate: CATALOG_REVALIDATE_SECONDS,
  tags: [CACHE_TAGS.catalog, ...tags],
});

/**
 * Distinguishes "this does not exist" from "the catalog is unreachable".
 *
 * A 404 means show `notFound()`. Anything else means the API is down, and the
 * page must say so honestly rather than rendering an empty catalog that implies
 * Vsolve Hub offers no services.
 */
function isNotFound(error: unknown): boolean {
  return error instanceof ApiRequestError && error.status === 404;
}

/**
 * Django's runserver (and Docker coming up) can refuse the first connect while
 * still becoming healthy a moment later. One refused TCP is not "the catalog
 * is down"; three in a row is.
 *
 * A persistent failure still throws — collapsing that into `[]` would tell
 * the customer Vsolve Hub offers no services.
 */
const CATALOG_NETWORK_ATTEMPTS = 3;
const CATALOG_RETRY_GAP_MS = process.env.VITEST ? 0 : 200;

async function readCatalog<T>(operation: () => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= CATALOG_NETWORK_ATTEMPTS; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (!(error instanceof ApiNetworkError) || attempt === CATALOG_NETWORK_ATTEMPTS) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, CATALOG_RETRY_GAP_MS * attempt));
    }
  }
  throw lastError;
}

export const getCategories = cache(async (): Promise<Category[]> => {
  const api = createPublicApi(catalogPolicy([]));
  return readCatalog(() => request(() => api.GET("/api/v1/categories/")));
});

export const getCategoryServices = cache(
  async (categorySlug: string): Promise<ServiceCard[] | null> => {
    const api = createPublicApi(catalogPolicy([CACHE_TAGS.category(categorySlug)]));
    try {
      return await readCatalog(() =>
        request(() =>
          api.GET("/api/v1/categories/{category_slug}/services/", {
            params: { path: { category_slug: categorySlug } },
          }),
        ),
      );
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  },
);

export const getService = cache(async (serviceSlug: string): Promise<ServiceDetail | null> => {
  const api = createPublicApi(catalogPolicy([CACHE_TAGS.service(serviceSlug)]));
  try {
    return await readCatalog(() =>
      request(() =>
        api.GET("/api/v1/services/{service_slug}/", {
          params: { path: { service_slug: serviceSlug } },
        }),
      ),
    );
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
});

/**
 * Booking configuration for the workspace.
 *
 * Currently returns the same `ServiceDetail` shape as the detail endpoint;
 * Codex keeps it separate so the booking workspace can cache it independently
 * of the marketing page. Kept as its own function for that reason — the two
 * have different revalidation needs even while the payload matches.
 */
export const getServiceConfiguration = cache(
  async (serviceSlug: string): Promise<ServiceDetail | null> => {
    const api = createPublicApi(catalogPolicy([CACHE_TAGS.service(serviceSlug)]));
    try {
      return await readCatalog(() =>
        request(() =>
          api.GET("/api/v1/services/{service_slug}/configuration/", {
            params: { path: { service_slug: serviceSlug } },
          }),
        ),
      );
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  },
);

/** Finds a category by slug from the already-cached list, avoiding a second call. */
/**
 * Live promotional banners for a category's service pages (site-wide ones included).
 *
 * The one catalogue read that may fail quietly: a banner is marketing, and a page that
 * renders without one tells the customer nothing false — unlike an empty service list.
 * Revalidated every minute so Operations switching a banner off takes effect quickly.
 */
export const getPromoBanners = cache(async (categorySlug: string): Promise<PromoBanner[]> => {
  const api = createPublicApi({ revalidate: 60, tags: [CACHE_TAGS.catalog] });
  try {
    return await readCatalog(() =>
      request(() =>
        api.GET("/api/v1/promo-banners/", { params: { query: { category: categorySlug } } }),
      ),
    );
  } catch {
    return [];
  }
});

export const getCategory = cache(async (slug: string): Promise<Category | null> => {
  const categories = await getCategories();
  return categories.find((category) => category.slug === slug) ?? null;
});

/**
 * A category's services with their full variant lists, for the category page.
 *
 * The category listing shows every *variant* — the priced A1 tasks and the
 * quote-based A3/A5 requirement variants — and only `ServiceDetail` carries
 * both halves. There is no bulk endpoint for it, so this fans out one detail
 * request per service, together rather than in sequence. Each request is the
 * same Data Cache entry the service's own page warms (same tag, same policy),
 * so a customer browsing category → service pays for the detail read once.
 *
 * `null` means the category itself does not exist (propagated from
 * `getCategoryServices`) and the page must 404. A service that 404s *inside*
 * the fan-out — deactivated between the two reads, mid-publish — is dropped
 * rather than crashing the whole category: the row simply is not listed, which
 * is also what the next revalidation would show.
 */
export const getCategoryServiceDetails = cache(
  async (categorySlug: string): Promise<ServiceDetail[] | null> => {
    const services = await getCategoryServices(categorySlug);
    if (services === null) return null;

    const details = await Promise.all(services.map((service) => getService(service.slug)));
    return details.filter((detail): detail is ServiceDetail => detail !== null);
  },
);

/**
 * Every published service, indexed by the category it belongs to.
 *
 * One request per category, issued together rather than in sequence — the
 * catalogue has a handful of categories and serialising them would put the
 * whole fan-out on the critical path of the search page.
 *
 * Each call goes through `getCategoryServices`, so it shares the `cache()`
 * dedupe and the Data Cache entry a category page already warms. Searching does
 * not pay for data the browse pages have.
 *
 * A category that fails to load is **omitted, not empty** — `getCategoryServices`
 * returns `null` only for a 404, and anything else still throws through to
 * `error.tsx`. A category that genuinely has no services and one that could not
 * be read must not look the same to the ranker.
 */
export const getServicesByCategory = cache(
  async (categories: readonly Category[]): Promise<Map<string, ServiceCard[]>> => {
    const loaded = await Promise.all(
      categories.map(async (category) => {
        const services = await getCategoryServices(category.slug);
        return [category.slug, services] as const;
      }),
    );

    const index = new Map<string, ServiceCard[]>();
    for (const [slug, services] of loaded) {
      if (services !== null) index.set(slug, services);
    }
    return index;
  },
);

/**
 * The server's own search (`GET /api/v1/search/`): cleaning, synonyms, word endings, spelling and
 * the closest services all happen there, so the website, the app and the assistant agree.
 *
 * Never cached: a search is a different question every time, and the answer follows the
 * synonym table Operations edit. A failure throws, so the page shows its error state; it must not
 * be turned into "Nothing matches".
 *
 * The throttle is per IP. This request is made by the Next server, so the visitor's own
 * `X-Forwarded-For` is passed on; otherwise every visitor would share one limit of 60 a minute.
 */
export async function searchCatalogue(query: string, input: SearchInput): Promise<CatalogSearch> {
  const forwardedFor = (await headers()).get("x-forwarded-for");
  const api = createPublicApi({ revalidate: false }, forwardedFor ? { "x-forwarded-for": forwardedFor } : undefined);
  return readCatalog(() =>
    request(() => api.GET("/api/v1/search/", { params: { query: { q: query, input } } })),
  );
}
