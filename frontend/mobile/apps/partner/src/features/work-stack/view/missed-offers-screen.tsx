import { describeError } from "@vsolve/query/native";
import { Badge, ErrorState, Spinner, Text, useT } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { useEffect, useMemo } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { usePartnerEnquiries } from "@/features/enquiry/queries";

import { toMissedOffers, type MissedOffer } from "../model/missed-offers";

function dayLabel(iso: string | null): string | null {
  if (iso === null) return null;
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short" }).format(at);
}

/** Read-only: offers the partner never took (ran out of time, or went to someone else). */
export function MissedOffersScreen() {
  const t = useT();
  const enquiries = usePartnerEnquiries();
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = enquiries;

  // The list is read a page at a time; keep reading so an old missed offer is not left out.
  useEffect(() => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const rows = useMemo(
    () => toMissedOffers(enquiries.data?.pages.flatMap((page) => page.results) ?? []),
    [enquiries.data],
  );

  return (
    <View className="flex-1 bg-canvas">
      <View className="border-b border-line bg-surface px-4 py-3.5">
        <Text className="text-[1.0625rem] font-bold text-text">{t("missedOffers.title")}</Text>
        <Text className="mt-1 text-sm text-text-muted">{t("missedOffers.intro")}</Text>
      </View>
      <ScrollView contentContainerClassName="gap-2.5 px-4 pb-8 pt-4">
        <Body
          query={enquiries}
          rows={rows}
        />
      </ScrollView>
    </View>
  );
}

function Body({
  query,
  rows,
}: {
  query: ReturnType<typeof usePartnerEnquiries>;
  rows: readonly MissedOffer[];
}) {
  const t = useT();
  if (query.isPending) {
    return (
      <View className="flex-row items-center justify-center gap-2 py-16">
        <Spinner size="sm" />
        <Text className="text-text-secondary">{t("missedOffers.loading")}</Text>
      </View>
    );
  }
  if (query.isError) {
    const presentation = describeError(query.error, "read");
    return (
      <ErrorState
        title={t("missedOffers.error.title")}
        message={presentation.message}
        severity={presentation.severity}
        actionLabel={t("common.tryAgain")}
        onAction={() => void query.refetch()}
        reference={presentation.reference}
      />
    );
  }
  if (rows.length === 0) {
    return (
      <Text className="py-16 text-center text-base font-semibold text-text-secondary">
        {t("missedOffers.empty")}
      </Text>
    );
  }
  return (
    <>
      {rows.map((row) => (
        <MissedRow key={row.id} row={row} />
      ))}
    </>
  );
}

function MissedRow({ row }: { row: MissedOffer }) {
  const t = useT();
  const router = useRouter();
  const outcome = row.outcome === "expired" ? t("missedOffers.expired") : t("missedOffers.passed");
  const date = dayLabel(row.whenIso);
  const details = [row.area, date].filter((part): part is string => part !== null).join(" · ");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[row.service, outcome, details].filter(Boolean).join(", ")}
      onPress={() => router.push(row.href as never)}
      className="min-h-14 flex-row items-center gap-3 rounded-card border border-line bg-surface px-3.5 py-2.75 active:opacity-80"
    >
      <View className="min-w-0 flex-1 flex-col gap-1">
        <Text className="text-[0.9375rem] font-semibold leading-snug text-text">{row.service}</Text>
        {details === "" ? null : <Text className="text-xs font-semibold text-text-muted">{details}</Text>}
      </View>
      <Badge tone="neutral">{outcome}</Badge>
    </Pressable>
  );
}
