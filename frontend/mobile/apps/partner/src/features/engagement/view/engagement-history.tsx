// Ported from the EngagementHistory function in frontend/apps/partner/features/engagement/view/engagement-detail.tsx
import { eventsOldestFirst } from "@vsolve/query/native";
import { Card, Text, Timeline, TimelineEvent, formatMoney, useT } from "@vsolve/mobile-ui";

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

/** The server writes this note when a stage payment starts: "stage:<id> position:1 for 511800 paise". */
const FUNDING_STARTED_NOTE = /^stage:\S+ position:(\d+) for (\d+) paise$/;

/** What the event says. The raw "511800 paise" note becomes a sentence with the amount in rupees. */
function eventTitle(event: { reason: string; reason_code: string; to_status: string }, t: ReturnType<typeof useT>): string {
  const reason = event.reason.trim();
  if (event.reason_code === "stage_funding_started") {
    const note = FUNDING_STARTED_NOTE.exec(reason);
    if (note !== null) {
      return t("work.engagementDetail.history.fundingStarted", { position: note[1], amount: formatMoney(Number(note[2])) });
    }
  }
  return reason === "" ? event.to_status : reason;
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
            title={eventTitle(event, t)}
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
