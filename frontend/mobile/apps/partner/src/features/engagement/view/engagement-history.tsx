// Ported from the EngagementHistory function in frontend/apps/partner/features/engagement/view/engagement-detail.tsx
import { eventsOldestFirst } from "@vsolve/query/native";
import { Card, Text, Timeline, TimelineEvent, useT } from "@vsolve/mobile-ui";

import { usePartnerEngagementEvents, type Engagement } from "@/features/engagement/queries";

import type { StageWording } from "../model/engagement-copy";

export interface EngagementHistoryProps {
  readonly engagement: Engagement;
  readonly wording: StageWording;
}

function timeAgo(value: string, t: ReturnType<typeof useT>): string {
  const date = new Date(value);
  const time = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit" }).format(date);
  if (date.toDateString() === new Date().toDateString()) return t("common.format.todayAt", { time });
  const day = new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(date);
  return `${day}, ${time}`;
}

/**
 * The agreement's own history. `actor_is_system` separates a decision somebody made from one a
 * clock made; actor identity is never published and never guessed.
 */
export function EngagementHistory({ engagement, wording }: EngagementHistoryProps) {
  const t = useT();
  const query = usePartnerEngagementEvents(engagement.id);

  if (query.isPending || query.isError) return null;

  const events = eventsOldestFirst(query.data);
  if (events.length === 0) return null;

  return (
    <Card className="gap-3 p-4">
      <Text accessibilityRole="header" className="text-base font-semibold text-text">
        {t("work.engagementDetail.history.heading")}
      </Text>
      <Timeline label={t("work.engagementDetail.history.timelineLabel", { parent: wording.parent })}>
        {events.map((event) => (
          <TimelineEvent
            key={event.id}
            title={event.reason.trim() === "" ? event.to_status : event.reason}
            timestamp={timeAgo(event.occurred_at, t)}
            tone={event.to_status === "DISPUTED" ? "warning" : "neutral"}
          >
            <Text className="text-xs text-text-secondary">
              {event.actor_is_system
                ? t("work.engagementDetail.history.byVsolve")
                : t("work.engagementDetail.history.bySomebody", { parent: wording.parent })}
            </Text>
          </TimelineEvent>
        ))}
      </Timeline>
    </Card>
  );
}
