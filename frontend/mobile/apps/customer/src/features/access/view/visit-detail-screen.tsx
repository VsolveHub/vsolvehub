// Ported from frontend/apps/customer/features/access/view/visit-detail-screen.tsx
import { COLOR_TOKENS, EmptyState, Skeleton, Text, buttonStyles } from "@vsolve/mobile-ui";
import { Link, useRouter } from "expo-router";
import { ChevronLeft } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";

import { requestHref } from "@/lib/routes";

import { toVisitTrackerView } from "../adapters";
import { useVisitPlan } from "../queries";
import { AccessRefusal } from "./access-refusal";
import { VisitDetailAside, VisitDetailPrimary } from "./visit-detail-body";

/**
 * One site visit, on a page of its own: who is coming, the arrival code, what the money did,
 * what happens next, and the no-show command. It reads the plan rather than the visit — there
 * is no single-visit read — so the page and the request's list can never disagree about a
 * slot's state. No phone number and no address: contact is released by the engagement.
 */
export interface VisitDetailScreenProps {
  requirementId: string;
  siteVisitId: string;
  supportAction?: ReactNode;
}

export function VisitDetailScreen({ requirementId, siteVisitId, supportAction }: VisitDetailScreenProps) {
  const planQuery = useVisitPlan(requirementId);
  const [refreshing, setRefreshing] = useState(false);

  const tracker = planQuery.data === undefined ? null : toVisitTrackerView(planQuery.data);
  const row = tracker?.rows.find((candidate) => candidate.visitId === siteVisitId) ?? null;

  const onRefresh = async () => {
    setRefreshing(true);
    await planQuery.refetch();
    setRefreshing(false);
  };

  if (planQuery.isPending) {
    return (
      <PageFrame>
        <View accessibilityLabel="Loading this visit">
          <Skeleton className="h-64 w-full" />
        </View>
      </PageFrame>
    );
  }

  if (planQuery.error !== null && planQuery.error !== undefined) {
    return (
      <PageFrame>
        <AccessRefusal
          error={planQuery.error}
          attempting="see this visit"
          supportAction={supportAction}
          onRetry={() => void planQuery.refetch()}
          inline={false}
        />
      </PageFrame>
    );
  }

  if (row === null) {
    return (
      <PageFrame>
        <EmptyState
          title="We could not find that visit"
          description="It may have been cancelled, or the slot may have gone back. Your other visits are on the request."
          action={
            <Link href={requestHref(requirementId) as never} asChild>
              <Pressable accessibilityRole="link" className={buttonStyles({ variant: "outline" })}>
                <Text className="text-sm font-semibold text-text">Back to your request</Text>
              </Pressable>
            </Link>
          }
        />
      </PageFrame>
    );
  }

  return (
    <PageFrame refreshing={refreshing} onRefresh={onRefresh}>
      <VisitBreadcrumb requirementId={requirementId} position={row.position} planSize={tracker?.planSize ?? 1} />
      <View className="mt-4 gap-4">
        <VisitDetailPrimary
          row={row}
          planSize={tracker?.planSize ?? 1}
          requirementId={requirementId}
          supportAction={supportAction}
        />
        <View className="gap-4">
          <VisitDetailAside row={row} requirementId={requirementId} supportAction={supportAction} />
        </View>
      </View>
    </PageFrame>
  );
}

function PageFrame({
  children,
  refreshing = false,
  onRefresh,
}: {
  children: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  return (
    <ScrollView
      className="flex-1 bg-canvas"
      contentContainerClassName="px-4 pb-28 pt-6"
      refreshControl={
        onRefresh === undefined ? undefined : (
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLOR_TOKENS.action]} tintColor={COLOR_TOKENS.action} />
        )
      }
    >
      {children}
    </ScrollView>
  );
}

/** Where this visit sits, as a trail rather than a back link. */
function VisitBreadcrumb({
  requirementId,
  position,
  planSize,
}: {
  requirementId: string;
  position: number;
  planSize: number;
}) {
  const router = useRouter();
  return (
    <View className="mb-4 flex-row items-center gap-3">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Go back"
        onPress={() => {
          if (router.canGoBack()) router.back();
          else router.push(requestHref(requirementId) as never);
        }}
        className="size-9 shrink-0 items-center justify-center rounded-full border border-line bg-surface shadow-2xs active:scale-95 active:bg-surface-hover"
      >
        <ChevronLeft size={20} strokeWidth={2.2} color={COLOR_TOKENS.text} />
      </Pressable>
      <View accessibilityLabel="Breadcrumb" className="min-w-0 flex-1 flex-row flex-wrap items-center gap-2">
        <Link href="/activity" asChild>
          <Pressable accessibilityRole="link">
            <Text className="text-sm font-medium text-text-secondary">Bookings</Text>
          </Pressable>
        </Link>
        <Text className="text-sm text-warm-400">/</Text>
        <Link href={requestHref(requirementId) as never} asChild>
          <Pressable accessibilityRole="link">
            <Text className="text-sm font-medium text-text-secondary">Your request</Text>
          </Pressable>
        </Link>
        <Text className="text-sm text-warm-400">/</Text>
        <Text className="text-sm font-bold text-text">{`Visit ${position} of ${planSize}`}</Text>
      </View>
    </View>
  );
}
