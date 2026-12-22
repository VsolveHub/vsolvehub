// Ported from frontend/apps/partner/features/visit/view/visit-action-bar.tsx
import { Button, ConfirmAction, Sheet, Text, buttonStyles, useT } from "@vsolve/mobile-ui";
import { File, Paths } from "expo-file-system";
import { useRouter } from "expo-router";
import * as Sharing from "expo-sharing";
import { useState } from "react";
import { Linking, Pressable, View } from "react-native";

import type { EnquiryRecord } from "@/features/enquiry/model/wire";
import { PARTNER_SUPPORT_PHONE } from "@/features/support/contact";
import { visitCalendarFile, visitCalendarFilename } from "@/features/visit/model/calendar";
import { Pictogram } from "@/features/work-stack/view/pictogram";

import type { VisitDayControls } from "./use-visit-day";

export function VisitActionBar({
  controls,
  enquiry,
  estimateHref,
  arrivalHref,
  showEstimateAction = true,
  estimateSubmitted = false,
  onMessageCustomer,
}: {
  readonly controls: VisitDayControls;
  readonly enquiry: EnquiryRecord;
  readonly estimateHref: string;
  readonly arrivalHref: string;
  readonly showEstimateAction?: boolean;
  readonly estimateSubmitted?: boolean;
  readonly onMessageCustomer?: () => void;
}) {
  const t = useT();
  const router = useRouter();
  const [confirmingComplete, setConfirmingComplete] = useState(false);
  const [reportingNoShow, setReportingNoShow] = useState(false);
  const [showingTrouble, setShowingTrouble] = useState(false);
  const { visit, permissions, timing, pending, askingForCode } = controls;

  const troubleAvailable = permissions.canReportCustomerNoShow || visit.status === "SCHEDULED";
  const showArrive = controls.canStartArrival;
  const showFinish = permissions.canComplete;
  const showEstimate = permissions.canEstimate && showEstimateAction;
  const showCalendar = !showArrive && !showFinish && !showEstimate && visit.status === "SCHEDULED";
  if (!showArrive && !showFinish && !showEstimate && !showCalendar && !troubleAvailable) return null;

  return (
    <View>
      <View className="gap-2 border-t border-line bg-surface px-4 pb-5 pt-3">
        {showArrive ? (
          askingForCode ? (
            <Pressable accessibilityRole="button" className={buttonStyles({ className: "w-full" })} onPress={() => router.push(arrivalHref as never)}>
              <Text className="text-sm font-semibold text-action-text">{t("visit.actionBar.startOtp")}</Text>
            </Pressable>
          ) : (
            <Button disabled={pending} onPress={() => controls.setAskingForCode(true)}>{t("visit.actionBar.iveArrived")}</Button>
          )
        ) : null}
        {showFinish ? (
          <Button disabled={pending} onPress={() => setConfirmingComplete(true)}>{t("visit.actionBar.finishVisit")}</Button>
        ) : null}
        {showEstimate ? (
          <Pressable accessibilityRole="button" className={buttonStyles({ className: "w-full" })} onPress={() => router.push(estimateHref as never)}>
            <Text className="text-sm font-semibold text-action-text">{estimateSubmitted ? t("visit.actionBar.reviseEstimate") : t("visit.actionBar.writeEstimate")}</Text>
          </Pressable>
        ) : null}
        {showCalendar ? <AddToCalendar controls={controls} enquiry={enquiry} /> : null}
        {troubleAvailable ? (
          <Pressable accessibilityRole="button" onPress={() => setShowingTrouble(true)} className="min-h-11 items-center justify-center">
            <Text className="text-sm font-semibold text-text-secondary">{t("visit.actionBar.somethingWrongWithVisit")} ›</Text>
          </Pressable>
        ) : null}
      </View>
      <Sheet open={showingTrouble} onOpenChange={setShowingTrouble} title={t("visit.actionBar.trouble.title")} description={timing ? timing.fullLabel : undefined}>
        <View className="flex-col gap-3">
          {permissions.canReportCustomerNoShow ? (
            <Pressable accessibilityRole="button" onPress={() => { setShowingTrouble(false); setReportingNoShow(true); }} className="rounded-card border border-line bg-surface p-3.5">
              <Text className="text-sm font-bold text-text">{t("visit.actionBar.trouble.nobodyThere")}</Text>
              <Text className="text-xs leading-5 text-text-secondary">{t("visit.actionBar.trouble.nobodyThereDetail")}</Text>
            </Pressable>
          ) : null}
          {onMessageCustomer === undefined ? null : (
            <Pressable accessibilityRole="button" onPress={() => { setShowingTrouble(false); onMessageCustomer(); }} className="rounded-card border border-line bg-surface p-3.5">
              <Text className="text-sm font-bold text-text">{t("visit.actionBar.trouble.messageCustomer")}</Text>
              <Text className="text-xs leading-5 text-text-secondary">{t("visit.actionBar.trouble.messageCustomerDetail")}</Text>
            </Pressable>
          )}
          <Pressable accessibilityRole="button" onPress={() => void Linking.openURL(`tel:${PARTNER_SUPPORT_PHONE}`)} className="flex-row items-start gap-3 rounded-card border border-line bg-surface p-3.5">
            <Pictogram name="call" size="sm" className="text-text-secondary" />
            <View className="min-w-0 flex-1">
              <Text className="text-sm font-bold text-text">{t("visit.actionBar.trouble.callSupport")}</Text>
              <Text className="text-xs leading-5 text-text-secondary">{t("visit.actionBar.trouble.callSupportDetail")}</Text>
            </View>
          </Pressable>
        </View>
      </Sheet>
      <ConfirmAction
        open={confirmingComplete}
        onOpenChange={setConfirmingComplete}
        title={t("visit.actionBar.complete.title")}
        consequence={t("visit.actionBar.complete.consequence")}
        confirmLabel={t("visit.actionBar.finishVisit")}
        pending={controls.complete.isPending}
        onConfirm={() => controls.complete.mutate({ siteVisitId: visit.id }, { onSuccess: () => setConfirmingComplete(false) })}
      />
      <ConfirmAction
        open={reportingNoShow}
        onOpenChange={setReportingNoShow}
        title={t("visit.actionBar.noShow.title")}
        consequence={t("visit.actionBar.noShow.consequence")}
        confirmLabel={t("visit.actionBar.noShow.confirm")}
        destructive
        pending={controls.noShow.isPending}
        onConfirm={() => controls.noShow.mutate({ siteVisitId: visit.id }, { onSuccess: () => setReportingNoShow(false) })}
      />
    </View>
  );
}

/**
 * The pre-visit-day action: the website's "Add to my calendar".
 *
 * The website downloads the same `.ics` file; on a phone the file is written to the app's cache
 * and handed to the share sheet, where the vendor opens it in their calendar app (same pattern as
 * `features/stays/pdf-document.ts`).
 */
function AddToCalendar({
  controls,
  enquiry,
}: {
  readonly controls: VisitDayControls;
  readonly enquiry: EnquiryRecord;
}) {
  const t = useT();
  const [failed, setFailed] = useState(false);
  const address = enquiry.siteAddress;
  const destination =
    address === null
      ? enquiry.approximateArea
      : [address.line1, address.line2, address.landmark, address.locality, address.city, address.postal_code]
          .filter((part) => part.trim() !== "")
          .join(", ");

  const body = visitCalendarFile(controls.visit, { serviceName: enquiry.serviceName, destination }, t);
  if (body === null) return null;
  const label = t("visit.actionBar.addToCalendar");

  async function share(contents: string) {
    setFailed(false);
    try {
      if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing is not available on this phone.");
      const file = new File(Paths.cache, visitCalendarFilename(controls.visit));
      file.create({ overwrite: true });
      await file.write(contents);
      await Sharing.shareAsync(file.uri, { mimeType: "text/calendar", UTI: "com.apple.ical.ics", dialogTitle: label });
    } catch {
      setFailed(true);
    }
  }

  return (
    <View className="gap-1">
      <Button variant="outline" icon={<Pictogram name="date" size="sm" />} onPress={() => void share(body)}>
        {label}
      </Button>
      {failed ? (
        <Text className="text-center text-xs text-danger-text" accessibilityRole="alert">
          {t("common.somethingWentWrong")}
        </Text>
      ) : null}
    </View>
  );
}
