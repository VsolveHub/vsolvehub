import { Sheet, Text, formatMoney, useT } from "@vsolve/mobile-ui";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { overtimeLine } from "@/features/crew-offer/model/offer-state";
import type { Engagement } from "@/features/engagement/queries";

/**
 * What a crew job's terms look like on the job page: three short chips, and the full list one tap
 * away — the app twin of the website's `JobTermsChips`. The job page used to print every inclusion
 * as a paragraph; a lead reads those once, so the page keeps "8-hour day", "₹120/hr extra ·
 * customer OK" and "Terms ›", and the sheet holds the rest.
 */
type CrewTerms = NonNullable<Engagement["crew_terms"]>;

const CHIP = "min-h-9 flex-row items-center justify-center rounded-full border border-line bg-surface px-3";

export function JobTermsChips({ terms }: { readonly terms: CrewTerms }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  // Zero or missing is "not published", never "no hours" — a chip is only drawn for a real figure.
  const dayHours = (terms.standard_day_hours ?? 0) > 0 ? terms.standard_day_hours : null;
  const overtimeRate = (terms.overtime_hourly_paise ?? 0) > 0 ? terms.overtime_hourly_paise : null;

  return (
    <>
      <View accessibilityLabel={t("work.engagementJob.chip.label")} className="flex-row flex-wrap gap-2">
        {dayHours === null ? null : (
          <View className={CHIP}>
            <Text className="text-sm font-semibold text-text">{t("work.engagementJob.chip.dayHours", { hours: dayHours })}</Text>
          </View>
        )}
        {overtimeRate === null ? null : (
          <View className={CHIP}>
            <Text className="text-sm font-semibold text-text">
              {t("work.engagementJob.chip.overtime", { rate: formatMoney(overtimeRate) })}
            </Text>
          </View>
        )}
        <Pressable accessibilityRole="button" onPress={() => setOpen(true)} className={`${CHIP} gap-1`}>
          <Text className="text-sm font-semibold text-action-secondary">{t("work.engagementJob.chip.terms")}</Text>
          <Text accessibilityElementsHidden importantForAccessibility="no" className="text-sm font-semibold text-action-secondary">
            ›
          </Text>
        </Pressable>
      </View>
      <JobTermsSheet terms={terms} open={open} onOpenChange={setOpen} />
    </>
  );
}

function JobTermsSheet({
  terms,
  open,
  onOpenChange,
}: {
  readonly terms: CrewTerms;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const overtime = overtimeLine(t, terms.overtime_hourly_paise, terms.standard_day_hours);
  const inclusions = terms.inclusions.filter((line) => line.trim() !== "");

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={t("work.engagementJob.terms.title")}>
      <View className="gap-4 pb-2">
        <Text className="text-sm font-semibold leading-6 text-text">
          {t("work.engagementJob.terms.rate", { amount: formatMoney(terms.per_worker_day_paise) })}
        </Text>
        {terms.standard_day_hours !== null && terms.standard_day_hours > 0 ? (
          <Text className="text-sm leading-6 text-text">{t("work.engagementJob.chip.dayHours", { hours: terms.standard_day_hours })}</Text>
        ) : null}
        {overtime === null ? null : (
          <Text className="text-sm leading-6 text-text">
            {overtime}. {t("work.engagementJob.terms.overtimeNeedsOk")}
          </Text>
        )}
        {inclusions.length === 0 ? null : (
          <View>
            <Text className="text-sm font-semibold leading-6 text-text">{t("work.engagementJob.terms.included")}</Text>
            <View className="mt-1 gap-1">
              {inclusions.map((line) => (
                <Text key={line} className="pl-2 text-sm leading-6 text-text">
                  {`• ${line}`}
                </Text>
              ))}
            </View>
          </View>
        )}
        <Text className="text-sm leading-6 text-text-secondary">{t("work.engagementJob.customerPaysEvening")}</Text>
      </View>
    </Sheet>
  );
}
