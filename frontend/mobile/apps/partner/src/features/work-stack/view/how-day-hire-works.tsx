// Ported from frontend/apps/partner/app/work/how-day-hire-works/page.tsx
import { Text, useT } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import type { ReactNode } from "react";
import { Pressable, ScrollView, View } from "react-native";

export function HowDayHireWorks() {
  const t = useT();
  const router = useRouter();
  return (
    <ScrollView className="flex-1 bg-canvas" contentContainerClassName="gap-5 px-4 py-5">
      <View className="gap-1">
        <Pressable accessibilityRole="link" onPress={() => router.push("/work")}>
          <Text className="text-sm font-semibold text-action-secondary">{t("offers.howDayHire.back")}</Text>
        </Pressable>
        <Text className="text-2xl font-extrabold leading-tight text-text">{t("offers.howDayHire.title")}</Text>
      </View>
      <Section title={t("offers.howDayHire.offer.title")}>
        <Text className="text-sm leading-6 text-text-secondary">{t("offers.howDayHire.offer.p1")}</Text>
        <Text className="text-sm leading-6 text-text-secondary">{t("offers.howDayHire.offer.p2")}</Text>
        <Text className="text-sm leading-6 text-text-secondary">{t("offers.howDayHire.offer.p3")}</Text>
      </Section>
      <Section title={t("notifications.invitationPopup.accepting.fixedVisit")}>
        <Text className="text-sm leading-6 text-text-secondary">{t("offers.howDayHire.taking.p1")}</Text>
        <Text className="text-sm leading-6 text-text-secondary">{t("offers.howDayHire.taking.p2")}</Text>
        <Text className="text-sm leading-6 text-text-secondary">{t("offers.howDayHire.taking.p3")}</Text>
      </Section>
      <Section title={t("offers.howDayHire.held.title")}>
        <Text className="text-sm leading-6 text-text-secondary">{t("offers.howDayHire.held.p1")}</Text>
        <Text className="text-sm leading-6 text-text-secondary">{"Don't travel and don't line up your crew on a hold. We ping you the moment it is confirmed."}</Text>
        <Text className="text-sm leading-6 text-text-secondary">{t("offers.howDayHire.held.p3")}</Text>
      </Section>
      <Section title={t("offers.howDayHire.money.title")}>
        <Text className="text-sm leading-6 text-text-secondary">{t("offers.howDayHire.money.p1")}</Text>
        <Text className="text-sm leading-6 text-text-secondary">{t("offers.howDayHire.money.p2")}</Text>
        <Text className="text-sm leading-6 text-text-secondary">{t("offers.howDayHire.money.p3")}</Text>
      </Section>
      <Section title={t("offers.howDayHire.eachDay.title")}>
        <Text className="text-sm leading-6 text-text-secondary">{"Name the crew before the day. Tap \"We've reached\" when you arrive."}</Text>
        <Text className="text-sm leading-6 text-text-secondary">{"In the evening, tick who came and add any extra hours. The app sends the day's amount to the customer."}</Text>
        <Text className="text-sm leading-6 text-text-secondary">{t("offers.howDayHire.eachDay.p3")}</Text>
      </Section>
      <Section title={t("offers.howDayHire.passing.title")}>
        <Text className="text-sm leading-6 text-text-secondary">{t("offers.howDayHire.passing.p1")}</Text>
        <Text className="text-sm leading-6 text-text-secondary">{'"Rate too low" is the one Vsolve acts on fastest: enough of them at one rate and Operations reviews it for your city.'}</Text>
        <Text className="text-sm leading-6 text-text-secondary">{t("offers.howDayHire.passing.p3")}</Text>
      </Section>
      <Section title={t("offers.howDayHire.problems.title")}>
        <Text className="text-sm leading-6 text-text-secondary">{t("offers.howDayHire.problems.p1")}</Text>
        <Text className="text-sm leading-6 text-text-secondary">{t("offers.howDayHire.problems.p2")}</Text>
      </Section>
    </ScrollView>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="gap-1.5 rounded-card border border-line bg-surface px-4 py-3.5">
      <Text className="text-base font-bold text-text">{title}</Text>
      <View className="gap-1.5">{children}</View>
    </View>
  );
}
