// Ported from frontend/apps/partner/features/enquiry/view/requirement-summary.tsx
import { Card, Disclosure, FactList, Text, useT } from "@vsolve/mobile-ui";
import { View } from "react-native";

import { budgetLine } from "../model/requirement-facts";
import type { EnquiryRecord } from "../model/wire";

export interface RequirementSummaryProps {
  readonly enquiry: EnquiryRecord;
  readonly collapsible?: boolean;
}

function shortDate(value: string): string {
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(value));
}

export function RequirementSummary({ enquiry, collapsible = false }: RequirementSummaryProps) {
  const t = useT();
  const budget = budgetLine(enquiry.budgetMinPaise, enquiry.budgetMaxPaise);
  const brief = enquiry.brief.filter((line) => line.value.trim() !== "");
  const dates = [
    ...(enquiry.requestedStart ? [{ label: t("enquiry.summary.wantsStart"), value: shortDate(enquiry.requestedStart) }] : []),
    ...(enquiry.serviceBy ? [{ label: t("enquiry.summary.closes"), value: shortDate(enquiry.serviceBy) }] : []),
  ];
  const body = (
    <View className="flex-col gap-4">
      {dates.length > 0 ? <FactList items={dates} /> : null}
      {brief.length > 0 ? (
        <FactList items={brief.map((line) => ({ label: line.question, value: line.value }))} />
      ) : (
        <Text className="text-sm leading-6 text-text-secondary">
          {t("enquiry.summary.noBrief")}
        </Text>
      )}
      {budget ? <FactList items={[{ label: t("enquiry.summary.budget"), value: budget }]} /> : null}
      <Text className="text-xs leading-5 text-text-muted">
        {t("enquiry.summary.privacy")}
      </Text>
    </View>
  );

  if (collapsible) {
    return (
      <Card className="p-0">
        <Disclosure className="px-4 py-3" summary={t("enquiry.summary.title")} hint={t("enquiry.summary.detailsCount", { count: dates.length + brief.length })}>
          {body}
        </Disclosure>
      </Card>
    );
  }

  return (
    <Card className="flex-col gap-4 p-4">
      <Text className="text-sm font-semibold text-text">{t("enquiry.summary.title")}</Text>
      {body}
    </Card>
  );
}
