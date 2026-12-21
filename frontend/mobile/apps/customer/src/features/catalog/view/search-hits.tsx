// Ported from frontend/apps/customer/features/catalog/components/search-results.tsx
import { Button, EmptyState, Skeleton, Text, formatMoney } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { Pressable, View } from "react-native";

import { bookingModeLabel } from "@/features/catalog/booking-mode";
import {
  useCatalogSearch,
  type CatalogSearch,
  type Category,
  type SearchInput,
  type ServiceCard,
} from "@/features/catalog/client-queries";
import { serviceHref } from "@/features/catalog/service-href";
import { MAX_SEARCH_LENGTH } from "@/lib/search-text";

/**
 * What the catalogue shows for a search. The server decides the results and says how it found them
 * (`match`); this only words that honestly, exactly as the website does:
 *
 *   all_words  -> "12 matches for “AC service”"
 *   spelling   -> "Showing results for “ac service”", with what was typed under it
 *   some_words -> "No exact match for “geyser repair”", then "Closest services" — never as matches
 *   none       -> "Nothing matches …", with the way back to browsing
 *
 * While the first answer loads there is a skeleton, and a failed search says it failed and offers
 * a retry. It never says "Nothing matches", which would tell a customer we do not sell something
 * when the truth is that we could not look.
 */
export function SearchHits({
  categories,
  query,
  input,
}: {
  categories: readonly Category[];
  query: string;
  input: SearchInput;
}) {
  const search = useCatalogSearch(query, input);

  if (query.trim().length > MAX_SEARCH_LENGTH) {
    return (
      <View className="mt-6">
        <EmptyState
          title="That search is too long"
          description={`Please shorten it to ${MAX_SEARCH_LENGTH} characters or fewer, such as the name of the service you want.`}
        />
      </View>
    );
  }

  if (!search.data) {
    if (search.isError) {
      return (
        <View className="mt-6">
          <EmptyState
            title="Search failed"
            description="We could not search just now. Check your connection and try again."
            action={<Button onPress={() => void search.refetch()}>Try again</Button>}
          />
        </View>
      );
    }
    return <SearchSkeleton />;
  }
  return <SearchResultsView query={search.searchedText || query} search={search.data} categories={categories} />;
}

export function SearchResultsView({
  query,
  search,
  categories: allCategories,
}: {
  query: string;
  search: CatalogSearch;
  categories: readonly Category[];
}) {
  const router = useRouter();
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
      <View className="mt-6">
        <EmptyState
          title={`Nothing matches “${query}”`}
          description="Try a shorter word, or the name of the appliance or room. Everything we do is on the catalogue below."
          action={
            <Button variant="outline" onPress={() => router.push("/catalog")}>
              Browse all services
            </Button>
          }
        />
      </View>
    );
  }

  return (
    <View className="mt-6 gap-10">
      {services.length > 0 ? (
        <View>
          <View className="gap-1 border-b border-line pb-3">
            <Text className="text-2xl font-extrabold tracking-tight text-navy-900">
              {search.match === "some_words" ? "Closest services" : "Services"}
            </Text>
            <MatchLine query={query} search={search} count={services.length} />
          </View>
          <View className="mt-4 gap-2.5">
            {services.map(({ service, category }) => (
              <ServiceResult key={service.id} service={service} category={category} />
            ))}
          </View>
        </View>
      ) : null}
      {categories.length > 0 ? (
        <View>
          <Text className="border-b border-line pb-3 text-2xl font-extrabold tracking-tight text-navy-900">
            {services.length > 0 ? "Or open the whole trade" : "Trades that match"}
          </Text>
          <View className="mt-4 flex-row flex-wrap gap-2">
            {categories.map((category) => (
              <Pressable
                key={category.id}
                accessibilityRole="link"
                onPress={() => router.push(`/catalog/${category.slug}` as never)}
                className="flex-row items-center gap-2 rounded-full border border-line bg-surface px-4 py-2"
              >
                <Text className="text-sm font-bold text-navy-900">{category.name}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}

/** The sentence under the heading. The count is a real one and is said plainly. */
function MatchLine({ query, search, count }: { query: string; search: CatalogSearch; count: number }) {
  if (search.match === "spelling") {
    return (
      <View>
        <Text className="text-sm font-medium text-text-secondary">
          Showing results for “{search.searched_for}”
        </Text>
        <Text className="text-sm font-medium text-text-secondary">You searched “{query}”</Text>
      </View>
    );
  }
  if (search.match === "some_words") {
    return (
      <Text className="text-sm font-medium text-text-secondary">
        No exact match for “{query}”. These are the closest services we have.
      </Text>
    );
  }
  return (
    <Text className="text-sm font-medium text-text-secondary">
      {count} {count === 1 ? "match" : "matches"} for “{query}”
    </Text>
  );
}

function SearchSkeleton() {
  return (
    <View testID="search-skeleton" className="mt-6 gap-3" accessibilityLabel="Searching">
      {Array.from({ length: 4 }, (_, row) => (
        <Skeleton key={row} className="h-24 w-full rounded-card" />
      ))}
    </View>
  );
}

function ServiceResult({ service, category }: { service: ServiceCard; category: Category }) {
  const router = useRouter();
  const mode = bookingModeLabel(service);
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => router.push(serviceHref(service, category.slug) as never)}
      className="flex-row items-stretch gap-4 rounded-card border border-line bg-surface px-4 py-4"
    >
      <View className="min-w-0 flex-1">
        <Text className="text-xs font-bold uppercase tracking-[0.12em] text-text-muted">{category.name}</Text>
        <Text className="mt-1 text-lg font-bold leading-snug text-navy-900">{service.name}</Text>
        {service.short_description ? (
          <Text className="mt-1.5 text-sm leading-relaxed text-text-secondary">
            {service.short_description}
          </Text>
        ) : null}
      </View>
      <View className="items-end justify-center">
        {mode ? <Text className="text-xs font-bold uppercase tracking-[0.1em] text-text-muted">{mode}</Text> : null}
        {service.starting_price !== null ? (
          <Text className="mt-1 text-lg font-extrabold leading-none text-navy-900">
            {formatMoney(service.starting_price.amount_paise)}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}
