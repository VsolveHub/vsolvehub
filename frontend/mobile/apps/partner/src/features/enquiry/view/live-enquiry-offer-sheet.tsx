import { serverClock, type Schemas } from "@vsolve/api-client";
import { describeError, useServerCountdown } from "@vsolve/query/native";
import { Button, Sheet, Text, formatMoney, useT } from "@vsolve/mobile-ui";
import { usePathname, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { AppState, Vibration, View } from "react-native";

import { cancelJobAlert, hasNativeJobAlerts } from "@/features/job-alerts/native";
import { useOfferRingtone } from "@/features/notifications/use-offer-ringtone";
import { OfferAlertSheet } from "@/features/notifications/view/offer-alert-sheet";

import type { DeclineReasonCode } from "../model/decline-reasons";
import {
  isEnquiryExpired,
  isSlotsExhausted,
  useAcceptEnquiry,
  useDeclineEnquiry,
  usePartnerEnquiries,
} from "../queries";
import { PassReasonsSheet, describeFixedVisitWhen } from "./fixed-time-offer";

type EnquiryRow = Schemas["EnquirySummary"];

/** How often the list is read while the app is open, so a new offer rings within seconds. */
const POLL_MS = 5_000;
/** How long "Another professional took this visit" stays before the pop-up closes. */
const TAKEN_CLOSE_MS = 3_500;

/** Still open and unanswered: invited, with a deadline the server's clock has not passed. */
export function isLiveEnquiryOffer(row: EnquiryRow): boolean {
  if (row.status !== "INVITED") return false;
  const deadline = row.responds_by as string | null | undefined;
  if (deadline === null || deadline === undefined || deadline === "") return false;
  return serverClock.remainingMs(deadline) > 0;
}

/** The offer that runs out first, so the one closest to being lost is answered first. */
export function pickLiveEnquiryOffer(rows: readonly EnquiryRow[], hidden: ReadonlySet<string>): EnquiryRow | null {
  let best: EnquiryRow | null = null;
  for (const row of rows) {
    if (hidden.has(row.id) || !isLiveEnquiryOffer(row)) continue;
    if (best === null || Date.parse(row.responds_by) < Date.parse(best.responds_by)) best = row;
  }
  return best;
}

/** Screens that must not be interrupted, or that already show the offer. */
function isQuietScreen(pathname: string): boolean {
  return pathname.startsWith("/apply") || pathname.startsWith("/job-alerts") || pathname.startsWith("/enquiry-offer");
}

/**
 * A new enquiry or site visit, ringing over whatever screen the Partner has open, answered in one tap.
 *
 * Same idea as the Technician offer (`VisitOfferSheet`): the list is read every few seconds, the
 * offer with the least time left is shown, it rings (unless the phone already rings natively) and it
 * goes away when it is taken, passed or runs out. Two kinds share it: a visit at the time the
 * customer picked, and a quote invitation. Not shown on the enquiry's own screen, which has the
 * same take-or-pass answer.
 */
export function LiveEnquiryOfferSheet() {
  const pathname = usePathname();
  const quiet = isQuietScreen(pathname);
  const enquiries = usePartnerEnquiries(!quiet);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const refetch = enquiries.refetch;

  useEffect(() => {
    if (quiet) return undefined;
    const timer = setInterval(() => {
      if (AppState.currentState === "active") void refetch();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [quiet, refetch]);

  if (quiet) return null;
  const rows = enquiries.data?.pages.flatMap((page) => page.results) ?? [];
  const offer = pickLiveEnquiryOffer(rows, hidden);
  if (offer === null || pathname.startsWith(`/work/enquiries/${offer.id}`)) return null;

  return (
    <OfferSheet
      key={offer.id}
      offer={offer}
      onClose={() => setHidden((current) => new Set(current).add(offer.id))}
    />
  );
}

function OfferSheet({ offer, onClose }: { readonly offer: EnquiryRow; readonly onClose: () => void }) {
  const t = useT();
  const router = useRouter();
  const accept = useAcceptEnquiry(offer.id);
  const decline = useDeclineEnquiry(offer.id);
  const [passing, setPassing] = useState(false);
  const countdown = useServerCountdown(offer.responds_by, 1000);
  const taken = isSlotsExhausted(accept.error);
  const live = (countdown === null || !countdown.isExpired) && !isEnquiryExpired(accept.error) && !taken;
  // The native job alert already rings; a second sound on top would be noise.
  const ring = useOfferRingtone(live && !hasNativeJobAlerts());
  const isVisit = offer.fixed_visit_start !== null;

  useEffect(() => {
    if (live && !taken) return undefined;
    // Ran out, or somebody else took it: ring stops with the sheet; the phone's own alert is cleared too.
    cancelJobAlert(offer.id);
    if (!taken) {
      onClose();
      return undefined;
    }
    const timer = setTimeout(onClose, TAKEN_CLOSE_MS);
    return () => clearTimeout(timer);
  }, [live, taken, offer.id, onClose]);

  if (taken) {
    return (
      <Sheet
        open
        onOpenChange={(next) => (next ? undefined : onClose())}
        title={t("enquiryOffer.taken")}
        description={t("visit.fixedOffer.taken.message")}
        footer={<Button onPress={onClose}>{t("common.done")}</Button>}
      >
        {null}
      </Sheet>
    );
  }
  if (!live) return null;

  const busy = accept.isPending || decline.isPending;
  const failure = accept.isError ? describeError(accept.error, "mutation") : decline.isError ? describeError(decline.error, "mutation") : null;
  const area = offer.approximate_area.trim();
  const earning = offer.fixed_visit_earning_paise;

  function take() {
    ring.silence();
    accept.mutate(undefined, {
      onSuccess: () => {
        cancelJobAlert(offer.id);
        Vibration.vibrate(60);
        onClose();
        router.push(`/work/enquiries/${offer.id}` as never);
      },
    });
  }

  function pass(reasonCode: DeclineReasonCode) {
    ring.silence();
    decline.mutate(
      { reasonCode },
      {
        onSuccess: () => {
          cancelJobAlert(offer.id);
          setPassing(false);
          onClose();
        },
      },
    );
  }

  return (
    <OfferAlertSheet
      title={isVisit ? t("enquiryOffer.sheet.visitTitle") : t("enquiryOffer.sheet.quoteTitle")}
      description={isVisit ? t("notifications.invitationPopup.description.fixedVisit") : t("notifications.invitationPopup.description.open")}
      deadlineIso={offer.responds_by}
      alert={{
        title: isVisit ? t("notifications.invitationPopup.alert.title.fixedVisit") : t("notifications.invitationPopup.alert.title.open"),
        message: isVisit ? t("notifications.invitationPopup.alert.message.fixedVisit") : t("notifications.invitationPopup.alert.message.open"),
      }}
      dismissable={!busy}
      onDismiss={() => {
        if (!busy) onClose();
      }}
      decline={{
        label: isVisit ? t("visit.fixedOffer.pass") : t("notifications.liveBooking.decline"),
        disabled: busy,
        onPress: () => setPassing(true),
      }}
      accept={{
        label: isVisit ? t("visit.fixedOffer.take") : t("notifications.liveBooking.accept"),
        loadingLabel: t("visit.fixedOffer.accepting"),
        loading: accept.isPending,
        disabled: busy,
        onPress: take,
      }}
      error={failure === null ? null : { title: failure.title, message: failure.message }}
      overlays={<PassReasonsSheet open={passing} onOpenChange={setPassing} pending={decline.isPending} onPick={pass} />}
    >
      <View className="gap-1">
        <Text className="text-xl font-extrabold leading-7 text-text">{offer.service_name}</Text>
        {area === "" ? null : <Text className="text-base leading-6 text-text-secondary">{area}</Text>}
        {isVisit && offer.fixed_visit_start !== null ? (
          <Text className="text-base font-semibold leading-6 text-text">
            {describeFixedVisitWhen(offer.fixed_visit_start, offer.fixed_visit_duration_minutes)}
          </Text>
        ) : (
          <Text className="text-sm leading-5 text-text-muted">{t("enquiryOffer.kind.quote")}</Text>
        )}
        {earning === null ? null : (
          <Text className="mt-1 text-2xl font-extrabold leading-8 text-text">
            {t("enquiryOffer.earn", { amount: formatMoney(earning) })}
          </Text>
        )}
      </View>
    </OfferAlertSheet>
  );
}
