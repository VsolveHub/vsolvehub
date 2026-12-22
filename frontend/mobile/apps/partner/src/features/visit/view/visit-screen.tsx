// Ported from frontend/apps/partner/features/visit/view/visit-screen.tsx
import type { ReactNode } from "react";
import { describeError } from "@vsolve/query/native";
import { ErrorState, Spinner, Text, buttonStyles, useT } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { Pressable, ScrollView, View } from "react-native";

import { planVisitOf, readEnquiryRecord, type EnquiryRecord } from "@/features/enquiry/model/wire";
import { isEnquiryForbidden, usePartnerEnquiry } from "@/features/enquiry/queries";
import { SiteAddress } from "@/features/enquiry/view/site-address";
import { useVisitDay } from "@/features/enquiry/view/use-visit-day";
import { VisitActionBar } from "@/features/enquiry/view/visit-action-bar";
import { VisitNowCard } from "@/features/enquiry/view/visit-now-card";
import { Pictogram } from "@/features/work-stack/view/pictogram";

/**
 * The Partner's project-visit workspace.
 *
 * Slot confirmation lands here and this read keeps watching only while the
 * first slot is held for customer payment. When payment changes REQUESTED to
 * SCHEDULED, the same screen reveals the arrival controls; after arrival it
 * reveals completion, and after completion it reveals the estimate.
 */
export function VisitScreen({ invitationId }: { readonly invitationId: string }) {
  const t = useT();
  const router = useRouter();
  const query = usePartnerEnquiry(invitationId, true, { watchHeldVisit: true });

  if (query.isPending) {
    return (
      <Screen>
        <View className="flex-1 flex-row items-center justify-center gap-2 py-16">
          <Spinner size="sm" />
          <Text className="text-text-secondary">{t("visit.screen.loading")}</Text>
        </View>
      </Screen>
    );
  }

  if (query.isError || query.data === undefined) {
    const forbidden = isEnquiryForbidden(query.error);
    const presentation = query.error ? describeError(query.error, "read") : null;
    return (
      <Screen>
        <View className="px-4 py-6">
          <ErrorState
            title={forbidden ? t("visit.screen.forbidden.title") : (presentation?.title ?? t("visit.screen.unavailable.title"))}
            message={forbidden ? t("visit.screen.forbidden.message") : (presentation?.message ?? t("visit.arrival.loadError.message"))}
            severity={presentation?.severity}
            actionLabel={forbidden ? t("visit.screen.openWork") : t("common.tryAgain")}
            onAction={forbidden ? () => router.replace("/work" as never) : () => void query.refetch()}
            reference={presentation?.reference}
          />
        </View>
      </Screen>
    );
  }

  return <VisitWorkspace enquiry={readEnquiryRecord(query.data)} isRefreshing={query.isFetching} />;
}

function VisitWorkspace({ enquiry, isRefreshing }: { readonly enquiry: EnquiryRecord; readonly isRefreshing: boolean }) {
  const t = useT();
  const router = useRouter();
  // The website's VisitDayPanel is this hook plus the card and the bar; the bar
  // sits outside the scroll here so it stays at the bottom, as on the enquiry page.
  const controls = useVisitDay(enquiry);
  const visit = planVisitOf(enquiry.siteVisits);
  const enquiryHref = `/work/enquiries/${enquiry.id}`;

  return (
    <Screen>
      <View className="flex-row items-center gap-3 bg-navy-900 px-4 py-4">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("visit.screen.backToWork")}
          onPress={() => router.push("/work" as never)}
          className="h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-surface/13"
        >
          <Pictogram name="back" size="md" className="text-surface" />
        </Pressable>
        <View className="min-w-0 flex-1 gap-0.5">
          <Text className="text-xs font-bold uppercase tracking-[0.06em] text-navy-200">{t("visit.screen.eyebrow")}</Text>
          <Text accessibilityRole="header" className="text-[1.1875rem] font-bold leading-snug text-surface">
            {enquiry.serviceName || t("visit.screen.defaultTitle")}
          </Text>
        </View>
        <View className="h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-navy-500">
          <Pictogram name="site" size="md" className="text-surface" />
        </View>
      </View>

      <ScrollView className="flex-1" contentContainerClassName="flex-grow">
        <View className="flex-col gap-3 px-4 py-4">
          {visit === null || controls === null ? (
            <ErrorState
              title={t("visit.screen.noVisit.title")}
              message={t("visit.screen.noVisit.message")}
              severity="info"
              actionLabel={t("visit.screen.noVisit.action")}
              onAction={() => router.replace(enquiryHref as never)}
            />
          ) : (
            <>
              <SiteAddress address={enquiry.siteAddress} approximateArea={enquiry.approximateArea} />
              <VisitNowCard controls={controls} enquiry={enquiry} isRefreshing={isRefreshing} />
            </>
          )}

          <Pressable
            accessibilityRole="button"
            onPress={() => router.push(enquiryHref as never)}
            className={buttonStyles({ variant: "outline", className: "w-full" })}
          >
            <Text className="text-sm font-semibold text-text">{t("visit.screen.viewEnquiry")}</Text>
          </Pressable>
        </View>
      </ScrollView>

      {controls === null ? null : (
        <VisitActionBar
          controls={controls}
          enquiry={enquiry}
          estimateHref={`${enquiryHref}/estimate`}
          arrivalHref={`${enquiryHref}/arrival`}
        />
      )}
    </Screen>
  );
}

function Screen({ children }: { readonly children: ReactNode }) {
  return <View className="flex-1 bg-canvas">{children}</View>;
}
