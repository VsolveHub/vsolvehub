// Ported from frontend/apps/partner/features/day-rates/view/day-rates-screen.tsx
import { groupDayRates } from "@vsolve/query/native";
import { Card, EmptyState, Text, formatMoney, useT } from "@vsolve/mobile-ui";
import { ScrollView, View } from "react-native";

import { AsyncSection, asyncStateFrom } from "@/components/async-section";

import { usePartnerDayRates, type PartnerDayRate } from "../queries";

/**
 * "My day rates" — what a crew lead earns per person per day, in each area they work.
 *
 * Read-only, and the figures are the lead's own side only: the amount they receive per head per
 * day (paid by the Customer at day end), the overtime rate per extra hour, the length of a day and
 * what the day includes. It sits under Me beside the crew roster because it is the answer to "what
 * will I be paid before I accept?", and it is authorized the same way (`crew.manage`) — the row on
 * Me is only drawn for a lead with that grant, and the server refuses anyone else.
 */
export function DayRatesScreen() {
  const t = useT();
  const rates = usePartnerDayRates();

  return (
    <ScrollView className="flex-1 bg-canvas" contentContainerClassName="gap-4 px-4 py-6">
      <Text accessibilityRole="header" className="text-xl font-semibold text-text">
        {t("dayRates.title")}
      </Text>
      <Text className="text-sm leading-6 text-text-secondary">{t("dayRates.description")}</Text>

      <AsyncSection
        state={asyncStateFrom(rates, (data) => groupDayRates(data.rates))}
        label={t("dayRates.loading")}
        onRetry={() => void rates.refetch()}
        isEmpty={(groups) => groups.length === 0}
        empty={<EmptyState title={t("dayRates.emptyTitle")} description={t("dayRates.emptyBody")} />}
      >
        {(groups) => (
          <View className="gap-5">
            {groups.map((group) => (
              <View key={group.trade} className="gap-2.5">
                <Text accessibilityRole="header" className="text-base font-semibold text-text">
                  {group.trade}
                </Text>
                <View className="gap-3">
                  {group.rows.map((row) => (
                    <RateCard key={`${row.capability_id}:${row.service_area_id}`} row={row} />
                  ))}
                </View>
              </View>
            ))}
          </View>
        )}
      </AsyncSection>
    </ScrollView>
  );
}

function RateCard({ row }: { readonly row: PartnerDayRate }) {
  const t = useT();
  return (
    <Card className="gap-2 p-4">
      <Text className="text-xs font-semibold uppercase tracking-wider text-text-muted">{row.service_area_name}</Text>
      <Text className="text-lg font-bold text-text">
        {t("dayRates.perPersonPerDay", { amount: formatMoney(row.lead_day_receipt_paise) })}
      </Text>
      <Text className="text-sm text-text-secondary">
        {t("dayRates.dayLength", { hours: row.standard_day_hours })}
        {" · "}
        {t("dayRates.overtime", { amount: formatMoney(row.overtime_hourly_paise) })}
      </Text>
      {row.inclusions.length > 0 ? (
        <View className="mt-1">
          <Text className="text-xs font-semibold text-text">{t("dayRates.includes")}</Text>
          <View className="mt-1 gap-1">
            {row.inclusions.map((line) => (
              <Text key={line} className="pl-2 text-sm leading-6 text-text-secondary">
                {`• ${line}`}
              </Text>
            ))}
          </View>
        </View>
      ) : null}
    </Card>
  );
}
