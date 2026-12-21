import Link from "next/link";
import { IntentLink } from "@/components/intent-link";
import { EmptyState, buttonStyles } from "@vsolve/ui";

import type { CatalogSearch, Category } from "../queries";
import { ServiceRow } from "./service-row";
import { catalogCategoryHref } from "@/lib/routes";
import { MAX_SEARCH_LENGTH } from "@/lib/search-text";

/** Shown instead of a search the server would refuse for being over the length limit. */
export function TooLongSearch() {
  return (
    <EmptyState
      title="That search is too long"
      description={`Please shorten it to ${MAX_SEARCH_LENGTH} characters or fewer, such as the name of the service you want.`}
      action={
        <Link href="/catalog" className={buttonStyles({ variant: "outline" })}>
          Browse all services
        </Link>
      }
    />
  );
}

/**
 * What `/catalog?q=…` renders. The server decides the results and says how it found them
 * (`search.match`); this only words that honestly.
 *
 *   all_words  -> "12 matches for “AC service”"
 *   spelling   -> "Showing results for “ac service”", with what was typed under it
 *   some_words -> "No exact match for “geyser repair”. Closest services:" — never shown as matches
 *   none       -> "nothing matches *that*", with the way back to browsing
 *
 * The old search collapsed "nothing matches" into "No services are published yet", which told a
 * customer searching for something we do not offer that we offer nothing at all. Those two
 * sentences have to stay different sentences.
 */
export function SearchResults({
  query,
  search,
  categories: allCategories,
}: {
  query: string;
  search: CatalogSearch;
  /** The published categories, to say which one each card belongs to. */
  categories: readonly Category[];
}) {
  const bySlug = new Map(allCategories.map((category) => [category.slug, category]));
  const services = search.services.flatMap((service) => {
    const category = bySlug.get(service.category_slug);
    return category ? [{ service, category }] : [];
  });
  const categories = search.categories.flatMap((ref) => {
    const category = bySlug.get(ref.slug);
    return category ? [category] : [];
  });

  if (services.length === 0 && categories.length === 0) {
    return (
      <EmptyState
        title={`Nothing matches “${query}”`}
        description="Try a shorter word, or the name of the appliance or room. Everything we do is on the catalogue below."
        action={
          <Link href="/catalog" className={buttonStyles({ variant: "outline" })}>
            Browse all services
          </Link>
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-10">
      {services.length > 0 ? (
        <section aria-labelledby="search-services-heading">
          <div className="flex flex-col gap-1 border-b border-line pb-3">
            <h2
              id="search-services-heading"
              className="text-[1.35rem] font-extrabold tracking-tight text-navy-900"
            >
              {search.match === "some_words" ? "Closest services" : "Services"}
            </h2>
            <MatchLine query={query} search={search} count={services.length} />
          </div>

          <ul className="mt-4 flex flex-col gap-2.5">
            {services.map(({ service, category }) => (
              <ServiceRow key={service.id} service={service} category={category} />
            ))}
          </ul>
        </section>
      ) : null}

      {categories.length > 0 ? (
        <section aria-labelledby="search-categories-heading">
          <h2
            id="search-categories-heading"
            className="border-b border-line pb-3 text-[1.35rem] font-extrabold tracking-tight text-navy-900"
          >
            {services.length > 0 ? "Or open the whole trade" : "Trades that match"}
          </h2>

          {/* Chips rather than the browse tiles. At this point in the journey a
              category is a destination, not something to be sold again — the
              tiles would out-shout the results they sit under. */}
          <ul className="mt-4 flex flex-wrap gap-2">
            {categories.map((category) => (
              <li key={category.id}>
                <IntentLink
                  href={catalogCategoryHref(category.slug)}
                  className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-4 py-2 text-sm font-bold text-navy-900 transition-colors duration-fast hover:border-navy-300 hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                >
                  {category.name}
                  <svg viewBox="0 0 20 20" fill="none" className="size-3.5 text-text-muted" aria-hidden="true">
                    <path
                      d="M4 10h11m-4-4 4 4-4 4"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </IntentLink>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

/** The sentence under the heading. The count is a real one and is said plainly. */
function MatchLine({
  query,
  search,
  count,
}: {
  query: string;
  search: CatalogSearch;
  count: number;
}) {
  const quoted = (text: string) => <span className="font-bold text-navy-900">“{text}”</span>;

  if (search.match === "spelling") {
    return (
      <p className="text-sm font-medium text-text-secondary">
        Showing results for {quoted(search.searched_for)}
        <br />
        You searched {quoted(query)}
      </p>
    );
  }
  if (search.match === "some_words") {
    return (
      <p className="text-sm font-medium text-text-secondary">
        No exact match for {quoted(query)}. These are the closest services we have.
      </p>
    );
  }
  return (
    <p className="text-sm font-medium text-text-secondary">
      {count} {count === 1 ? "match" : "matches"} for {quoted(query)}
    </p>
  );
}
