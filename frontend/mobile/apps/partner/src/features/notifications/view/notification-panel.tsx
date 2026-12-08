// Ported from frontend/apps/partner/features/notifications/view/notification-panel.tsx
import { COLOR_TOKENS, EmptyState, FontScaleCap, Sheet, Text, cn, useT } from "@vsolve/mobile-ui";
import { Button } from "@/features/stays/view/stays-controls";
import { BellOff, X } from "lucide-react-native";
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
export const LIST_SHARE_OF_SCREEN = 0.75;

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
    <FontScaleCap max={1}><Sheet portal
      open={open}
      onOpenChange={onOpenChange}
      title={t("notifications.panel.title")}
      backdrop={false}
      footer={hasUnread ? <Button variant="ghost" loading={markRead.isPending} loadingLabel={t("notifications.panel.markingAllRead")} onPress={() => { setDismissedAll(true); markRead.mutate({ all: true }); }}>{t("notifications.panel.markAllRead")}</Button> : undefined}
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
              icon={<BellOff size={24} color={COLOR_TOKENS.textMuted} />}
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
                contentContainerStyle={{ gap: 4, paddingBottom: 0 }}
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
    </Sheet></FontScaleCap>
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
  const timestamp = new Date(notification.created_at).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true });
  return <View className={cn("gap-1 rounded-card border border-line p-3", unread ? "bg-surface shadow-xs" : "bg-surface-sunken opacity-80")}>
    <View className="flex-row items-start justify-between gap-2">
      <View className="min-w-0 flex-1 flex-row items-start gap-2.5">
        <View className={cn("mt-1.5 size-2 shrink-0 rounded-full", unread && "bg-signal-600")} />
        <View className="min-w-0 flex-1"><Text className="text-sm font-semibold text-text">{notification.title}</Text><Text className="mt-0.5 text-sm leading-6 text-text-secondary">{notification.body}</Text><Text className="mt-1 text-xs text-text-muted">{timestamp}</Text></View>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={t("notifications.row.clearAriaLabel", { title: notification.title })} onPress={onMarkRead} className="-mr-1 -mt-1 size-7 shrink-0 items-center justify-center rounded-full"><X size={16} color={COLOR_TOKENS.textMuted} /></Pressable>
    </View>
    {href ? <View className="mt-1 flex-row"><Button size="sm" variant="secondary" accessibilityLabel={t("notifications.row.openSr", { title: notification.title })} onPress={() => { if (unread) onMarkRead(); onOpened(); router.push(href as never); }}>{t("notifications.row.open")}</Button></View> : unread ? <Pressable accessibilityRole="button" accessibilityLabel={t("notifications.row.markReadSr", { title: notification.title })} onPress={onMarkRead} className="min-h-9 self-start justify-center rounded-control px-2.5"><Text className="text-xs font-bold text-text-link">{t("notifications.row.markRead")}</Text></Pressable> : null}
  </View>;
}
