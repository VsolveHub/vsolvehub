// Ported from frontend/apps/partner/features/notifications/view/notification-panel.tsx
import { Button, EmptyState, Sheet, Text, cn, useT } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, View, useWindowDimensions } from "react-native";

import { AsyncSection, asyncStateFrom } from "@/components/async-section";

import { isUnread, targetHref } from "../model/feed";
import {
  useMarkNotificationRead,
  useNotificationFeed,
  type Notification,
  type NotificationPage,
} from "../queries";

/** At most this share of the screen for the list, leaving the sheet's title and buttons in view. */
export const LIST_SHARE_OF_SCREEN = 0.5;

export function NotificationPanel({
  open,
  onOpenChange,
  workspaceKeys,
  unreadCount,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceKeys: readonly string[];
  unreadCount: number | null;
}) {
  const [visitId, setVisitId] = useState(0);
  return (
    <NotificationPanelBody
      key={visitId}
      open={open}
      onOpenChange={(next) => {
        if (!next) setVisitId((id) => id + 1);
        onOpenChange(next);
      }}
      workspaceKeys={workspaceKeys}
      unreadCount={unreadCount}
    />
  );
}

function NotificationPanelBody({
  open,
  onOpenChange,
  workspaceKeys,
  unreadCount,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceKeys: readonly string[];
  unreadCount: number | null;
}) {
  const t = useT();
  const feed = useNotificationFeed(open);
  const markRead = useMarkNotificationRead();
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(new Set());
  const [dismissedAll, setDismissedAll] = useState(false);
  const state = asyncStateFrom<NotificationPage, NotificationPage>(feed, (page) => page);
  const hasUnread = unreadCount !== null && unreadCount > 0;
  // The sheet only has a maximum height and grows to fit what is in it. A list told to fill the
  // remaining space (`flex-1`) inside it works out to 0 pixels on a phone, which hid every notice
  // behind a badge that said there were some. The list sizes to its rows and scrolls past this.
  const { height: windowHeight } = useWindowDimensions();
  const listMaxHeight = Math.floor(windowHeight * LIST_SHARE_OF_SCREEN);

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={t("notifications.bell.ariaLabel.unknown")}
      backdrop={false}
      description={t("screens.updatesAboutYourBookingsJobsAnd")}
      footer={
        <View className="flex-row items-center justify-between w-full">
          {hasUnread ? (
            <Button
              variant="ghost"
              size="sm"
              loading={markRead.isPending}
              loadingLabel={t("screens.markingRead")}
              onPress={() => {
                setDismissedAll(true);
                markRead.mutate({ all: true });
              }}
            >
              {t("notifications.panel.markAllRead")}
            </Button>
          ) : (
            <View />
          )}
          <Button
            variant="outline"
            size="sm"
            onPress={() => onOpenChange(false)}
            className="px-4"
          >
            {t("common.close")}
          </Button>
        </View>
      }
    >
      <View>
        {markRead.isError ? (
          <Text className="mb-2 text-sm text-danger-text">{t("screens.weCouldNotMarkThatAs")}</Text>
        ) : null}
        <AsyncSection
          state={state}
          label={t("notifications.panel.loading")}
          isEmpty={(page) =>
            dismissedAll || page.results.filter((item) => !dismissedIds.has(item.id)).length === 0
          }
          onRetry={() => {
            setDismissedIds(new Set());
            setDismissedAll(false);
            void feed.refetch();
          }}
          empty={
            <EmptyState
              compact
              title={t("notifications.panel.empty.title")}
              description={t("notifications.panel.empty.description")}
            />
          }
        >
          {(page) => {
            const visible = dismissedAll ? [] : page.results.filter((item) => !dismissedIds.has(item.id));
            return (
              <ScrollView
                testID="notification-list"
                style={{ maxHeight: listMaxHeight }}
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{ gap: 10, paddingBottom: 12 }}
                keyboardShouldPersistTaps="handled"
              >
                {visible.map((notification) => (
                  <NotificationRow
                    key={notification.id}
                    notification={notification}
                    workspaceKeys={workspaceKeys}
                    onOpened={() => onOpenChange(false)}
                    onMarkRead={() => {
                      setDismissedIds((prev) => new Set(prev).add(notification.id));
                      markRead.mutate({ notificationId: notification.id });
                    }}
                  />
                ))}
                {page.next === null ? null : (
                  <Text className="text-sm leading-6 text-text-secondary mt-1">
                    {t("notifications.panel.truncated")}
                  </Text>
                )}
              </ScrollView>
            );
          }}
        </AsyncSection>
      </View>
    </Sheet>
  );
}

function NotificationRow({
  notification,
  workspaceKeys,
  onOpened,
  onMarkRead,
}: {
  notification: Notification;
  workspaceKeys: readonly string[];
  onOpened: () => void;
  onMarkRead: () => void;
}) {
  const t = useT();
  const router = useRouter();
  const href = targetHref(notification.target, workspaceKeys);
  const unread = isUnread(notification);
  return (
    <View
      className={cn(
        "gap-1.5 rounded-card border p-3.5",
        unread
          ? "border-navy-200 bg-surface shadow-xs"
          : "border-line bg-surface-sunken opacity-90"
      )}
    >
      <View className="flex-row items-center justify-between">
        <Text className={cn("text-sm flex-1", unread ? "font-bold text-navy-900" : "font-semibold text-text")}>
          {notification.title}
        </Text>
        {unread ? (
          <View className="h-2 w-2 rounded-full bg-brand ml-2" />
        ) : null}
      </View>
      <Text className="text-xs text-text-secondary leading-relaxed">{notification.body}</Text>
      <View className="mt-1 flex-row items-center gap-3">
        {href ? (
          <Pressable
            accessibilityRole="link"
            hitSlop={8}
            className="py-1"
            onPress={() => {
              if (unread) onMarkRead();
              onOpened();
              router.push(href as never);
            }}
          >
            <Text className="text-xs font-bold text-brand">{t("notifications.row.open")}</Text>
          </Pressable>
        ) : null}
        {unread ? (
          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            className="py-1"
            onPress={onMarkRead}
          >
            <Text className="text-xs font-semibold text-text-secondary">{t("notifications.row.markRead")}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
