import { ChoiceChips, ErrorState, Spinner, Text, useT } from "@vsolve/mobile-ui";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";
import { useRouter } from "expo-router";
import { Pressable, ScrollView, View } from "react-native";

import { Pictogram } from "./pictogram";
import type { WorkItem, WorkUrgency } from "../model/work-item";
import { useWorkStack } from "../queries";
import { WorkCard } from "./work-home";

const SECTIONS: readonly { readonly title: string; readonly urgencies: readonly WorkUrgency[] }[] = [
  { title: "Needs you", urgencies: ["live", "late", "needs_price"] },
  { title: "In hand", urgencies: ["doing"] },
  { title: "Waiting on the customer", urgencies: ["answered"] },
  { title: "Done", urgencies: ["settled", "not_chosen", "closed"] },
];

const FILTERS: readonly {
  readonly value: string;
  readonly label: string;
  readonly urgencies: readonly WorkUrgency[] | null;
}[] = [
  { value: "all", label: "All", urgencies: null },
  { value: "offers", label: "Offers", urgencies: ["live"] },
  { value: "enquiries", label: "Enquiries", urgencies: ["needs_price"] },
  { value: "in_progress", label: "In progress", urgencies: ["late", "doing"] },
  { value: "waiting", label: "Waiting", urgencies: ["answered"] },
  { value: "done", label: "Done", urgencies: ["settled", "closed", "not_chosen"] },
];

const FILTER_STORAGE_KEY = "vsolve.partner.work-all.filter";

export function AllWork() {
  const t = useT();
  const stack = useWorkStack();
  const [filter, setFilter] = useState("all");

  useEffect(() => {
    void AsyncStorage.getItem(FILTER_STORAGE_KEY).then((stored) => {
      if (stored && FILTERS.some((option) => option.value === stored)) setFilter(stored);
    });
  }, []);

  const activeFilter = FILTERS.find((option) => option.value === filter) ?? FILTERS[0]!;

  return (
    <View className="flex-1 bg-canvas">
      <View className="flex-row items-center gap-3 border-b border-line bg-surface px-4 py-3.5">
        <Text className="flex-1 text-[1.0625rem] font-bold text-text">{t("work.allWork.title")}</Text>
        {stack.isPending || stack.error ? null : (
          <Text className="text-[0.8125rem] font-bold text-text-muted">{stack.items.length}</Text>
        )}
      </View>
      <View className="border-b border-line bg-surface px-4 py-3">
        <FilterRow
          stack={stack}
          value={filter}
          onChange={(next) => {
            setFilter(next);
            void AsyncStorage.setItem(FILTER_STORAGE_KEY, next);
          }}
        />
      </View>
      <ScrollView contentContainerClassName="gap-5 px-4 pb-8 pt-4">
        <Body stack={stack} filter={activeFilter} />
        <MissedOffersLink />
      </ScrollView>
    </View>
  );
}

/** A small link at the bottom: the read-only list of offers the partner missed. */
function MissedOffersLink() {
  const t = useT();
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={t("missedOffers.link")}
      onPress={() => router.push("/work/missed" as never)}
      className="min-h-11 flex-col justify-center gap-0.5 px-1 py-2 active:opacity-70"
    >
      <Text className="text-sm font-semibold text-text underline">{t("missedOffers.link")}</Text>
      <Text className="text-xs text-text-muted">{t("missedOffers.linkHint")}</Text>
    </Pressable>
  );
}

function FilterRow({
  stack,
  value,
  onChange,
}: {
  stack: ReturnType<typeof useWorkStack>;
  value: string;
  onChange: (value: string) => void;
}) {
  const t = useT();
  const known = stack.isPending || stack.error ? null : stack.items;
  return (
    <ChoiceChips
      label={t("work.allWork.filterRow.ariaLabel")}
      name="work-filter"
      layout="wrap"
      value={value}
      onChange={onChange}
      options={FILTERS.map((option) => ({
        value: option.value,
        label: known === null ? option.label : `${option.label} · ${countFor(known, option.urgencies)}`,
      }))}
    />
  );
}

function countFor(items: readonly WorkItem[], urgencies: readonly WorkUrgency[] | null): number {
  if (urgencies === null) return items.length;
  return items.filter((item) => urgencies.includes(item.urgency)).length;
}

function Body({
  stack,
  filter,
}: {
  stack: ReturnType<typeof useWorkStack>;
  filter: (typeof FILTERS)[number];
}) {
  const t = useT();
  if (stack.isPending) {
    return (
      <View className="flex-row items-center justify-center gap-2 py-16">
        <Spinner size="sm" />
        <Text className="text-text-secondary">{t("home.workHome.stack.loading")}</Text>
      </View>
    );
  }
  if (stack.error) {
    return (
      <ErrorState
        title={t("home.workHome.stack.error.title")}
        message={t("common.nothingChanged")}
        actionLabel={t("common.tryAgain")}
        onAction={() => stack.refetch()}
      />
    );
  }
  const filterUrgencies = filter.urgencies;
  const items =
    filterUrgencies === null
      ? stack.items
      : stack.items.filter((item) => filterUrgencies.includes(item.urgency));
  if (items.length === 0) {
    return (
      <View className="flex-1 items-center justify-center gap-4 py-16">
        <View className="size-32 items-center justify-center rounded-full bg-surface-sunken">
          <Pictogram name="papers" size="lg" className="text-warm-400" />
        </View>
        <Text className="text-center text-base font-semibold text-text-secondary">
          {filter.value === "all" ? "Nothing here yet" : `Nothing here — ${filter.label}`}
        </Text>
      </View>
    );
  }
  return (
    <View className="gap-5">
      {SECTIONS.map((section) => {
        const sectionItems = items.filter((item) => section.urgencies.includes(item.urgency));
        if (sectionItems.length === 0) return null;
        return (
          <View key={section.title} className="gap-2.5">
            <View className="flex-row items-baseline justify-between">
              <Text className="text-xs font-bold uppercase tracking-wide text-text-muted">
                {section.title}
              </Text>
              <Text className="text-xs font-bold text-text-muted">{sectionItems.length}</Text>
            </View>
            {sectionItems.map((item) => (
              <WorkCard key={item.key} item={item} />
            ))}
          </View>
        );
      })}
    </View>
  );
}
