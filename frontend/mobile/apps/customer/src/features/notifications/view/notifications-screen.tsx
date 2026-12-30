// Ported from frontend/apps/customer/features/notifications/view/notification-panel.tsx
import { useAuthStore } from "@vsolve/mobile-core";
import {
  ActionBar,
  AppHeader,
  Button,
  COLOR_TOKENS,
  EmptyState,
  ErrorState,
  Screen,
  Skeleton,
  Text,
  cn,
} from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { BellOff } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { isUnread, targetHref } from "@/features/notifications/model/feed";
import {
  useMarkNotificationRead,
  useNotificationFeed,
  useUnreadNotificationCount,
  type Notification,
} from "@/features/notifications/queries";

const DEMO_NOTIFICATIONS: readonly Notification[] = [
  {
    id: "demo-customer-1",
    purpose: "demo_booking_confirmed",
    title: "Demo: Booking confirmed",
    body: "Your service visit is scheduled. Tap to view booking updates.",
    target: { kind: "BOOKING", id: "demo-booking-1" },
    created_at: new Date(Date.now() - 5 * 60_000).toISOString(),
    read_at: null,
  },
  {
    id: "demo-customer-2",
    purpose: "demo_quote_ready",
    title: "Demo: Estimate ready for review",
    body: "Your professional shared an updated quote for your request.",
    target: null,
    created_at: new Date(Date.now() - 45 * 60_000).toISOString(),
    read_at: null,
  },
  {
    id: "demo-customer-3",
    purpose: "demo_payment_receipt",
    title: "Demo: Payment received",
    body: "Your booking payment has been confirmed.",
    target: null,
    created_at: new Date(Date.now() - 3 * 3_600_000).toISOString(),
    read_at: new Date(Date.now() - 2 * 3_600_000).toISOString(),
  },
];

export function NotificationsScreen() {
  const router = useRouter();
  const status = useAuthStore((state) => state.status);
  const isAuthenticated = status === "signedIn";

  const feed = useNotificationFeed(isAuthenticated);
  const count = useUnreadNotificationCount(isAuthenticated);
  const markRead = useMarkNotificationRead();

  const [readIds, setReadIds] = useState<Set<string>>(new Set());

  const rawRows = (feed.data?.pages ?? []).flatMap((page) => page.results);
  const usingDemoFeed = __DEV__ && isAuthenticated && feed.isSuccess && rawRows.length === 0;
  const sourceRows = usingDemoFeed ? DEMO_NOTIFICATIONS : rawRows;
  const unreadTotal = count.data?.unread ?? 0;

  const isItemUnread = (item: Notification) => !readIds.has(item.id) && isUnread(item);
  const visibleUnread = sourceRows.some(isItemUnread);
  const hasUnread = visibleUnread || (!usingDemoFeed && unreadTotal > 0);

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/" as never);
    }
  };

  const handlePressNotice = (notice: Notification) => {
    if (isItemUnread(notice)) {
      setReadIds((prev) => new Set(prev).add(notice.id));
      if (!usingDemoFeed) {
        markRead.mutate(
          { all: false, notificationId: notice.id },
          {
            onError: () => {
              setReadIds((prev) => {
                const next = new Set(prev);
                next.delete(notice.id);
                return next;
              });
            },
          },
        );
      }
    }
    const href = targetHref(notice.target);
    if (href) {
      router.push(href as never);
    }
  };

  const handleMarkAllRead = async () => {
    // Only cover notices present at the tap. A refetch can deliver new ones while saving.
    const ids = sourceRows.filter(isItemUnread).map((item) => item.id);
    if (!usingDemoFeed) {
      try {
        await markRead.mutateAsync({ all: true });
      } catch {
        return;
      }
    }
    setReadIds((prev) => new Set([...prev, ...ids]));
  };

  const handleRefresh = () => {
    setReadIds(new Set());
    void feed.refetch();
  };

  return (
    <Screen
      scroll
      refreshing={feed.isRefetching && !feed.isPending}
      onRefresh={handleRefresh}
      header={
        <AppHeader
          title="Notifications"
          backLabel="Back"
          onBack={handleBack}
        />
      }
      footer={
        isAuthenticated && hasUnread ? (
          <ActionBar>
            <Button
              variant="outline"
              size="lg"
              block
              loading={markRead.isPending}
              loadingLabel="Marking all read"
              onPress={handleMarkAllRead}
            >
              Mark all read
            </Button>
          </ActionBar>
        ) : undefined
      }
    >
      <View className="gap-3">
        {!isAuthenticated ? (
          <EmptyState
            icon={<BellOff size={24} color={COLOR_TOKENS.textMuted} />}
            title="Sign in for notifications"
            description="Sign in with your mobile number to view updates about your bookings and projects."
            action={
              <Button onPress={() => router.push("/login" as never)}>
                Log in
              </Button>
            }
          />
        ) : feed.isPending ? (
          <View className="gap-2.5">
            {[1, 2, 3].map((k) => (
              <View key={k} className="rounded-card border border-line bg-surface p-3.5 gap-2">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-3.5 w-full" />
                <Skeleton className="h-3 w-20" />
              </View>
            ))}
          </View>
        ) : feed.isError ? (
          <ErrorState
            title="Could not load notifications"
            message="Please check your connection and try again."
            actionLabel="Try again"
            onAction={() => void feed.refetch()}
          />
        ) : sourceRows.length === 0 ? (
          <EmptyState
            icon={<BellOff size={24} color={COLOR_TOKENS.textMuted} />}
            title="Nothing new"
            description="When a professional responds, work needs checking or a booking updates, it appears here."
          />
        ) : (
          <View testID="notification-list" className="gap-2">
            {sourceRows.map((notice) => (
              <NotificationRow
                key={notice.id}
                notice={notice}
                unread={isItemUnread(notice)}
                onPress={() => handlePressNotice(notice)}
              />
            ))}
            {feed.hasNextPage ? (
              <View className="mt-1">
                <Button
                  variant="outline"
                  onPress={() => void feed.fetchNextPage()}
                  loading={feed.isFetchingNextPage}
                  loadingLabel="Loading older"
                >
                  Show older
                </Button>
              </View>
            ) : null}
          </View>
        )}
      </View>
    </Screen>
  );
}

function NotificationRow({
  notice,
  unread,
  onPress,
}: {
  notice: Notification;
  unread: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={notice.title}
      onPress={onPress}
      className={cn(
        "rounded-card border border-line p-3.5 active:opacity-80",
        unread ? "bg-surface shadow-xs" : "bg-surface-sunken opacity-80",
      )}
    >
      <View className="flex-row items-start gap-2.5">
        <View className={cn("mt-1.5 size-2 shrink-0 rounded-full", unread && "bg-action")} />
        <View className="min-w-0 flex-1">
          <Text className="text-sm font-semibold text-text">{notice.title}</Text>
          <Text className="mt-0.5 text-sm leading-6 text-text-secondary">{notice.body}</Text>
          <Text className="mt-1 text-xs text-text-muted">{relativeWhen(notice.created_at)}</Text>
        </View>
      </View>
    </Pressable>
  );
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

function absoluteWhen(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-IN", {
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function relativeWhen(iso: string): string {
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return "";

  const elapsed = Date.now() - at;
  if (elapsed < 0) return "Just now";
  if (elapsed < MINUTE_MS) return "Just now";
  if (elapsed < HOUR_MS) return `${Math.floor(elapsed / MINUTE_MS)} min ago`;
  if (elapsed < DAY_MS) return `${Math.floor(elapsed / HOUR_MS)} hr ago`;
  return absoluteWhen(iso);
}
