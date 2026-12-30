// D28, what happened on the owner's rides: the notices the server sent, and what needs doing now.
import { useT } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import {
  Bell, BellRing, CircleAlert, Clock3, FileWarning, Inbox, MessageCircle, Ticket, UserX, Wallet, type LucideIcon,
} from "lucide-react-native";
import { View } from "react-native";

import { isUnread, targetHref } from "@/features/notifications/model/feed";
import { useMarkNotificationRead, useNotificationFeed } from "@/features/notifications/queries";

import { useDriverHome } from "./api";
import { Arrow, Between, Empty, Heading, LinkButton, Note, Page, PageState, Row, Rows, Tag } from "./kit";
import { expiring, routeTitle } from "./model";
import { OWNER } from "./routes";

const ICON: Record<string, LucideIcon> = {
  "shared_trips.shared_request_received": Inbox,
  "shared_trips.shared_request_missed": Clock3,
  "shared_trips.shared_hold_expired": Wallet,
  "shared_trips.shared_new_booking": Ticket,
  "shared_trips.shared_passenger_cancelled": UserX,
  "shared_trips.shared_new_message": MessageCircle,
  "shared_trips.shared_dispute_driver_unpaid": Wallet,
  "shared_trips.shared_dispute_driver_paid": Wallet,
  "shared_trips.shared_warning": CircleAlert,
};

export function OwnerAlertsScreen() {
  const t = useT();
  const router = useRouter();
  const feed = useNotificationFeed();
  const read = useMarkNotificationRead();
  const home = useDriverHome().data;
  const title = t("owner.text.54");
  if (feed.isPending) return <PageState title={title} backTo={OWNER.home} />;
  if (feed.isError) return <PageState title={title} backTo={OWNER.home} error={feed.error} onRetry={() => void feed.refetch()} />;

  const notices = feed.data.results;
  const paper = home ? expiring(home.papers) : null;
  const waiting = home?.waiting_people ?? 0;
  const route = home?.next_ride ? routeTitle(home.next_ride.from_town, home.next_ride.to_town) : undefined;
  return (
    <Page title={title} backTo={OWNER.home} refreshing={feed.isRefetching} onRefresh={() => void feed.refetch()}>
      <Between className="min-h-touch">
        <Heading>{t("owner.alerts.updates")}</Heading>
        {notices.some(isUnread) ? <LinkButton label={t("owner.alerts.markAll")} onPress={() => read.mutate({ all: true })} /> : <Tag label={t("owner.alerts.allRead")} />}
      </Between>
      {read.isError ? <Note tone="danger">{t("owner.text.44")}</Note> : null}
      {!notices.length && !paper && !waiting ? <Empty icon={Bell} title={t("owner.alerts.none")} /> : null}
      <Rows>
        {[
          ...notices.map((notice) => {
            const href = targetHref(notice.target);
            const unread = isUnread(notice);
            return (
              <Row
                key={notice.id}
                icon={ICON[notice.purpose] ?? Bell}
                title={notice.title}
                detail={notice.body}
                end={
                  <View className="flex-row items-center gap-1.5">
                    {unread ? <View accessibilityLabel={t("owner.alerts.unread")} className="size-2 rounded-full bg-action" /> : null}
                    {href ? <Arrow /> : null}
                  </View>
                }
                onPress={
                  href || unread
                    ? () => {
                        if (unread) read.mutate({ notificationId: notice.id });
                        if (href) router.push(href as never);
                      }
                    : undefined
                }
              />
            );
          }),
          paper ? (
            <Row
              key="paper"
              icon={FileWarning}
              title={t(paper.days < 0 ? "owner.papers.expired" : "owner.v3.expiresSoon", { paper: t(paper.label) })}
              detail={
                paper.days > 0
                  ? t(paper.days === 1 ? "owner.alerts.renewOne" : "owner.alerts.renew", { days: paper.days })
                  : t("owner.papers.renewNow")
              }
              end={<Arrow />}
              onPress={() => router.push(OWNER.documents as never)}
            />
          ) : null,
          waiting ? (
            <Row
              key="riders"
              icon={BellRing}
              title={t(waiting === 1 ? "owner.v3.ridersAlertsOne" : "owner.v3.ridersAlerts", { count: waiting })}
              detail={route}
              end={<Arrow />}
              onPress={() => router.push(OWNER.post as never)}
            />
          ) : null,
        ]}
      </Rows>
    </Page>
  );
}
