// Ported from frontend/apps/partner/features/notifications/view/notification-panel.tsx
import {
  ActionBar,
  AppHeader,
  Button,
  COLOR_TOKENS,
  EmptyState,
  ErrorState,
  Screen,
  Text,
  cn,
  useT,
} from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { BellOff } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { AsyncSection, asyncStateFrom } from "@/components/async-section";
import { usePartnerWorkspaceGrants } from "@/features/workspace/queries";

import { isUnread, targetHref } from "../model/feed";
import {
  isNotificationNotFound,
  useMarkNotificationRead,
  useNotificationFeed,
  useUnreadNotificationCount,
  type Notification,
  type NotificationPage,
} from "../queries";

const DEMO_NOTIFICATIONS: readonly Notification[] = [
  {
    id: "demo-1",
    purpose: "demo_job_assigned",
    title: "Demo: New booking confirmed",
    body: "A customer booking is scheduled for today at 4:00 PM. Tap to view job details.",
    target: { kind: "ENGAGEMENT", id: "demo-job-1" },
    created_at: new Date(Date.now() - 5 * 60_000).toISOString(),
    read_at: null,
  },
  {
    id: "demo-2",
    purpose: "demo_payout_update",
    title: "Demo: Weekly payout processed",
    body: "Your recent earnings settlement has been queued to your bank account.",
    target: null,
    created_at: new Date(Date.now() - 45 * 60_000).toISOString(),
    read_at: null,
  },
  {
    id: "demo-3",
    purpose: "demo_application_approved",
    title: "Demo: Account verified",
    body: "Your partner profile and KYC documents are approved.",
    target: null,
    created_at: new Date(Date.now() - 3 * 3_600_000).toISOString(),
    read_at: new Date(Date.now() - 2 * 3_600_000).toISOString(),
  },
];

export function NotificationsScreen() {
  const t = useT();
  const router = useRouter();
  const feed = useNotificationFeed(true);
  const count = useUnreadNotificationCount(true);
  const grants = usePartnerWorkspaceGrants();
  const markRead = useMarkNotificationRead();
  const [readIds, setReadIds] = useState<Set<string>>(new Set());
  const [markedAllRead, setMarkedAllRead] = useState(false);

  const workspaceKeys = (grants.grants ?? []).map((grant) => grant.workspaceKey);
  const usingDemoFeed = __DEV__ && feed.isSuccess && feed.data.results.length === 0;
  const sourceResults = usingDemoFeed ? DEMO_NOTIFICATIONS : (feed.data?.results ?? []);
  const unreadCount = count.isSuccess ? (count.data?.unread ?? null) : null;
  const isItemUnread = (item: Notification) => !markedAllRead && !readIds.has(item.id) && isUnread(item);
  const visibleUnread = sourceResults.some(isItemUnread);
  const hasUnread =
    !markedAllRead &&
    ((usingDemoFeed ? visibleUnread : (unreadCount !== null && unreadCount > 0) || visibleUnread));
  const state = asyncStateFrom<NotificationPage, NotificationPage>(feed, (page) => page);

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/home" as never);
    }
  };

  const handleMarkOneRead = (id: string) => {
    setReadIds((prev) => new Set(prev).add(id));
    if (usingDemoFeed) return;
    markRead.mutate(
      { notificationId: id },
      {
        onError: () => {
          setReadIds((prev) => {
            const next = new Set(prev);
            next.delete(id);
            return next;
          });
        },
      },
    );
  };

  const handleMarkAllRead = () => {
    setMarkedAllRead(true);
    if (usingDemoFeed) return;
    markRead.mutate(
      { all: true },
      {
        onError: () => {
          setMarkedAllRead(false);
        },
      },
    );
  };

  const handleRefresh = () => {
    setReadIds(new Set());
    setMarkedAllRead(false);
    void feed.refetch();
  };

  return (
    <Screen
      scroll
      refreshing={feed.isRefetching && !feed.isPending}
      onRefresh={handleRefresh}
      header={
        <AppHeader
          title={t("notifications.panel.title")}
          backLabel={t("common.back")}
          onBack={handleBack}
        />
      }
      footer={
        hasUnread ? (
          <ActionBar>
            <Button
              variant="outline"
              size="lg"
              block
              loading={markRead.isPending}
              loadingLabel={t("notifications.panel.markingAllRead")}
              onPress={handleMarkAllRead}
            >
              {t("notifications.panel.markAllRead")}
            </Button>
          </ActionBar>
        ) : undefined
      }
    >
      <View className="gap-3">
        {markRead.isError ? <MarkReadRefusal error={markRead.error} /> : null}

        <AsyncSection
          state={state}
          label={t("notifications.panel.loading")}
          isEmpty={() => sourceResults.length === 0}
          onRetry={handleRefresh}
          empty={
            <EmptyState
              icon={<BellOff size={24} color={COLOR_TOKENS.textMuted} />}
              title={t("notifications.panel.empty.title")}
              description={t("notifications.panel.empty.description")}
            />
          }
        >
          {(page) => (
            <View testID="notification-list" className="gap-2">
              {sourceResults.map((notification) => (
                <NotificationRow
                  key={notification.id}
                  notification={notification}
                  unread={isItemUnread(notification)}
                  workspaceKeys={workspaceKeys}
                  onMarkRead={() => handleMarkOneRead(notification.id)}
                />
              ))}
              {page.next === null ? null : (
                <Text className="mt-1 text-sm leading-6 text-text-secondary">
                  {t("notifications.panel.truncated")}
                </Text>
              )}
            </View>
          )}
        </AsyncSection>
      </View>
    </Screen>
  );
}

function NotificationRow({
  notification,
  unread,
  workspaceKeys,
  onMarkRead,
}: {
  notification: Notification;
  unread: boolean;
  workspaceKeys: readonly string[];
  onMarkRead: () => void;
}) {
  const router = useRouter();
  const href = targetHref(notification.target, workspaceKeys);
  const timestamp = new Date(notification.created_at).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });

  const handlePress = () => {
    if (unread) onMarkRead();
    if (href) router.push(href as never);
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={notification.title}
      onPress={handlePress}
      className={cn(
        "rounded-card border border-line p-3.5 active:opacity-80",
        unread ? "bg-surface shadow-xs" : "bg-surface-sunken opacity-80",
      )}
    >
      <View className="flex-row items-start gap-2.5">
        <View className={cn("mt-1.5 size-2 shrink-0 rounded-full", unread && "bg-signal-600")} />
        <View className="min-w-0 flex-1">
          <Text className="text-sm font-semibold text-text">{notification.title}</Text>
          <Text className="mt-0.5 text-sm leading-6 text-text-secondary">{notification.body}</Text>
          <Text className="mt-1 text-xs text-text-muted">{timestamp}</Text>
        </View>
      </View>
    </Pressable>
  );
}

function MarkReadRefusal({ error }: { readonly error: unknown }) {
  const t = useT();

  if (isNotificationNotFound(error)) {
    return (
      <ErrorState
        inline
        severity="info"
        title={t("notifications.markReadRefusal.notFound.title")}
        message={t("notifications.markReadRefusal.notFound.message")}
      />
    );
  }

  return (
    <ErrorState
      inline
      severity="warning"
      title={t("notifications.markReadRefusal.generic.title")}
      message={t("notifications.markReadRefusal.generic.message")}
    />
  );
}
