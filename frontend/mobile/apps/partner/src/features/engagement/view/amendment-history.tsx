// Ported from the AmendmentHistory part of frontend/apps/partner/features/engagement/view/amendment-panel.tsx
import { isAmendmentLive, type EngagementAmendment } from "@vsolve/query/native";
import { Badge, Text, formatMoney, useT } from "@vsolve/mobile-ui";
import { View } from "react-native";

import type { StageWording } from "../model/engagement-copy";

function shortDate(value: string): string {
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(value));
}

/** Every change request on this engagement, newest first, labelled by what it waits for. */
export function AmendmentHistory({
  amendments,
  wording,
}: {
  readonly amendments: readonly EngagementAmendment[];
  readonly wording: StageWording;
}) {
  const t = useT();
  if (amendments.length === 0) return null;

  return (
    <View>
      {amendments.map((amendment) => (
        <View key={amendment.id} className="gap-1 border-b border-line py-2">
          <View className="flex-row flex-wrap items-center gap-2">
            <Text className="text-sm font-medium text-text">
              {amendment.delta_paise > 0 ? "+" : "\u2212"}
              {formatMoney(Math.abs(amendment.delta_paise))}
            </Text>
            <AmendmentStatusBadge status={amendment.status} />
            <Text className="text-xs text-text-muted">{shortDate(amendment.created_at)}</Text>
          </View>
          <Text className="text-sm leading-6 text-text-secondary">{amendment.reason}</Text>
          {isAmendmentLive(amendment) ? (
            <Text className="text-xs leading-5 text-text-muted">
              {amendment.delta_paise > 0
                ? t("work.amendmentPanel.liveNote.withPayment", {
                    parent: wording.parent,
                    date: shortDate(amendment.expires_at),
                  })
                : t("work.amendmentPanel.liveNote.withoutPayment", {
                    parent: wording.parent,
                    date: shortDate(amendment.expires_at),
                  })}
            </Text>
          ) : null}
        </View>
      ))}
    </View>
  );
}

function AmendmentStatusBadge({ status }: { readonly status: EngagementAmendment["status"] }) {
  const t = useT();
  switch (status) {
    case "PROPOSED":
      return <Badge tone="info">{t("work.amendmentPanel.status.proposed")}</Badge>;
    case "CUSTOMER_APPROVED":
      return <Badge tone="info">{t("work.amendmentPanel.status.customerApproved")}</Badge>;
    case "PAYMENT_PENDING":
      return <Badge tone="info">{t("work.amendmentPanel.status.paymentPending")}</Badge>;
    case "AUTHORIZED":
      return <Badge tone="success">{t("work.amendmentPanel.status.authorized")}</Badge>;
    case "CUSTOMER_DECLINED":
      return <Badge tone="neutral">{t("work.amendmentPanel.status.declined")}</Badge>;
    case "EXPIRED":
      return <Badge tone="neutral">{t("work.amendmentPanel.status.expired")}</Badge>;
    default:
      return <Badge tone="neutral">{t("work.amendmentPanel.status.unknown")}</Badge>;
  }
}
