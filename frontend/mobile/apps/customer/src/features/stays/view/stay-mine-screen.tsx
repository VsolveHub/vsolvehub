import { COLOR_TOKENS, Button, EmptyState, ErrorState, Skeleton, Text } from "@vsolve/mobile-ui";
import { describeError, usePagedList } from "@vsolve/query/native";
import { useAuthStore } from "@vsolve/mobile-core";
import { useLocalSearchParams, useRouter } from "expo-router";
import { CalendarClock, MessageSquare } from "lucide-react-native";
import { useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";

import { fetchMyStayEnquiriesPage, fetchMyStayVisitsPage } from "../queries";
import { StayEnquiryCard } from "./stay-enquiry-card";
import { StaySignInCard } from "./stay-sign-in-card";
import { StayVisitCard } from "./stay-visit-card";

type Tab = "enquiries" | "visits";

const TABS = [
  { key: "enquiries", label: "Enquiries", Icon: MessageSquare },
  { key: "visits", label: "Visits", Icon: CalendarClock },
] as const;

/**
 * "My stays": the guest's enquiries and visits, one tab each. The lists use the same keys as the
 * Activity hub and the cards, so withdrawing or cancelling refreshes the list underneath.
 */
export function StayMineScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Tab>(params?.tab === "visits" ? "visits" : "enquiries");
  const status = useAuthStore((state) => state.status);
  const signedIn = status === "signedIn";

  const enquiries = usePagedList(["my-stay-enquiries"], (cursor) => fetchMyStayEnquiriesPage(cursor), {
    enabled: signedIn && tab === "enquiries",
  });
  const visits = usePagedList(["my-stay-visits"], (cursor) => fetchMyStayVisitsPage(cursor), {
    enabled: signedIn && tab === "visits",
  });
  const active = tab === "enquiries" ? enquiries : visits;
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    if (!signedIn) return;
    setRefreshing(true);
    try {
      await active.refetch();
    } finally {
      setRefreshing(false);
    }
  };
  const count = active.items.length;

  let body;
  if (status === "loading") {
    body = <Skeleton className="h-40 w-full" />;
  } else if (!signedIn) {
    body = <StaySignInCard title="Sign in to see your stays" message="Your enquiries and visits appear here." />;
  } else if (active.error) {
    body = (
      <ErrorState
        title="Could not load your stays"
        message={describeError(active.error, "read").message}
        actionLabel="Retry"
        onAction={() => void active.refetch()}
      />
    );
  } else if (active.isLoading) {
    body = <Skeleton className="h-40 w-full" />;
  } else if (count === 0) {
    body = (
      <EmptyState
        title={tab === "enquiries" ? "No enquiries yet" : "No visits yet"}
        description="Find a room and contact its owner."
      />
    );
  } else {
    body = (
      <>
        {tab === "enquiries"
          ? enquiries.items.map((enquiry) => <StayEnquiryCard key={enquiry.id} enquiry={enquiry} />)
          : visits.items.map((visit) => <StayVisitCard key={visit.id} visit={visit} />)}
        {active.hasMore ? (
          <Button variant="secondary" loading={active.loadingMore} onPress={active.loadMore}>
            Show more
          </Button>
        ) : null}
      </>
    );
  }

  return (
    <ScrollView
      className="flex-1 bg-canvas"
      contentContainerClassName="gap-6 px-4 py-8 pb-28"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}
    >
      <View className="flex-row items-center justify-between gap-3">
        <Text accessibilityRole="header" className="text-2xl font-bold text-text">
          My stays
        </Text>
        <Pressable accessibilityRole="link" onPress={() => router.push("/stays" as never)} className="min-h-11 justify-center">
          <Text className="text-sm font-bold text-text-link">Browse stays</Text>
        </Pressable>
      </View>

      <View accessibilityRole="tablist" className="flex-row gap-2 rounded-control bg-surface-sunken p-1">
        {TABS.map(({ key, label, Icon }) => {
          const selected = tab === key;
          return (
            <Pressable
              key={key}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              onPress={() => setTab(key)}
              className={`min-h-11 flex-1 flex-row items-center justify-center gap-2 rounded-control px-3 ${
                selected ? "bg-surface shadow-xs" : ""
              }`}
            >
              <Icon size={16} color={selected ? COLOR_TOKENS.action : COLOR_TOKENS.textSecondary} />
              <Text className={`text-sm font-bold ${selected ? "text-action" : "text-text-secondary"}`}>{label}</Text>
            </Pressable>
          );
        })}
      </View>

      <View className="gap-4">{body}</View>
    </ScrollView>
  );
}
