// Ported from frontend/apps/partner/features/offers/view/offer-inbox.tsx
import { describeError, queryKeys } from "@vsolve/query/native";
import { Button, EmptyState, ErrorState, Skeleton, Text, useT, useToast } from "@vsolve/mobile-ui";
import { useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "expo-router";
import { useEffect, useRef } from "react";
import { ScrollView, Vibration, View } from "react-native";

import { cancelJobAlert } from "@/features/job-alerts/native";

import {
  isAwaitingPayment,
  isCursorContractFailure,
  isCursorInvalid,
  isIdempotencyInProgress,
  isIdempotencyKeyReused,
  isOfferForbidden,
  isOfferReservationConflict,
  isOfferUnavailable,
  isTraversingHistory,
  useOfferCommand,
  usePartnerOffers,
  type Offer,
  type OfferAction,
} from "../queries";
import { AcceptedOffer } from "./accepted-offer";
import { OfferCard } from "./offer-card";

export function describeOfferFailure(error: unknown): string | null {
  if (isOfferForbidden(error)) return null;
  if (isOfferReservationConflict(error)) {
    return "Another professional already holds this job. It was not assigned to you.";
  }
  if (isIdempotencyKeyReused(error)) {
    return "That request could not be replayed safely. Check the offer status above before trying a different action.";
  }
  if (isIdempotencyInProgress(error)) {
    return "That request is still being processed. We are re-checking this offer's status — do not assume it failed.";
  }
  if (isOfferUnavailable(error)) {
    return "We could not confirm that. It may already have gone through — check the status above before trying again, and do not assume you lost it.";
  }
  return `${describeError(error, "mutation").message} We are re-checking this offer's status.`;
}

/**
 * Answers already sent from a notification's own buttons in this app session, so a re-render or a
 * second visit to the same link never sends the answer twice. The command's stable idempotency
 * key would make a second send harmless; this keeps it from happening at all.
 */
const answeredFromAlert = new Set<string>();

/**
 * Whether a route's `?action=` is an answer from the job alert's own buttons (Accept / Not for
 * me). The list opens straight onto that offer and sends the answer once, with the same command
 * the card's own buttons send, so the Partner's one tap on the alert is the whole decision.
 */
export function isAlertAction(value: unknown): value is Extract<OfferAction, "accept" | "decline"> {
  return value === "accept" || value === "decline";
}

function OfferRow({
  offer,
  focused,
  alertAction,
}: {
  offer: Offer;
  focused: boolean;
  alertAction: "accept" | "decline" | null;
}) {
  const t = useT();
  const router = useRouter();
  const { notify } = useToast();
  const command = useOfferCommand();

  function answer(action: OfferAction) {
    command.mutate(
      { offerId: offer.id, action },
      {
        onSuccess: (answered) => {
          cancelJobAlert(offer.id);
          if (action !== "accept") return;
          Vibration.vibrate(60);
          if (answered.booking_id) router.push(`/work/jobs/${answered.booking_id}` as never);
          else notify(t("home.workHome.liveOffer.yours"), "success");
        },
      },
    );
  }

  // The latest `answer`, for the effect below, without re-running it on every render.
  const answerRef = useRef(answer);
  useEffect(() => {
    answerRef.current = answer;
  });
  useEffect(() => {
    if (!focused || alertAction === null || offer.status !== "OFFERED") return;
    const key = `${offer.id}:${alertAction}`;
    if (answeredFromAlert.has(key)) return;
    answeredFromAlert.add(key);
    answerRef.current(alertAction);
  }, [focused, alertAction, offer.id, offer.status]);

  // The customer paid while this screen showed the wait: open the job. Only while the Partner is
  // looking at this screen, so a tab left open behind another never pulls them away.
  const awaiting = isAwaitingPayment(offer);
  const onThisScreen = usePathname().startsWith("/work/offers");
  const wasAwaiting = useRef(false);
  useEffect(() => {
    if (awaiting) {
      wasAwaiting.current = true;
      return;
    }
    if (!wasAwaiting.current || !onThisScreen || offer.booking_id === null) return;
    wasAwaiting.current = false;
    Vibration.vibrate(60);
    router.replace(`/work/jobs/${offer.booking_id}` as never);
  }, [awaiting, onThisScreen, offer.booking_id, router]);

  if (awaiting) return <AcceptedOffer offer={offer} />;

  return (
    <View className={focused ? "rounded-card border-2 border-action" : undefined}>
      <OfferCard
        offer={offer}
        isBusy={command.isPending}
        unconfirmedMessage={command.isError ? describeOfferFailure(command.error) : null}
        onCommand={answer}
      />
    </View>
  );
}

export function OfferInbox({
  focusOfferId = null,
  alertAction = null,
}: {
  /** `?offer=`: the offer a Home card or an alert opened this list on. */
  focusOfferId?: string | null;
  /** `?action=`: an answer already given on the alert's own buttons. */
  alertAction?: "accept" | "decline" | null;
} = {}) {
  const t = useT();
  const queryClient = useQueryClient();
  const offersQuery = usePartnerOffers();
  const livePollPaused = offersQuery.data ? isTraversingHistory(offersQuery.data) : false;

  function restartFromPageOne() {
    void queryClient.resetQueries({ queryKey: queryKeys.partner.offers() });
  }

  if (offersQuery.isPending) {
    return (
      <View className="gap-3">
        <Skeleton className="h-52 w-full rounded-card" />
        <Skeleton className="h-52 w-full rounded-card" />
      </View>
    );
  }

  const loaded = offersQuery.data?.pages.flatMap((page) => page.results) ?? [];
  // The offer this list was opened on comes first, so it is the one under the Partner's thumb.
  const offers = focusOfferId
    ? [...loaded.filter((offer) => offer.id === focusOfferId), ...loaded.filter((offer) => offer.id !== focusOfferId)]
    : loaded;
  const listError = offersQuery.error;
  // Nothing to answer here, only a job to wait on: the list's own chrome would be noise.
  const onlyAwaiting = offers.length > 0 && offers.every(isAwaitingPayment);
  const focusMissing = focusOfferId !== null && !loaded.some((offer) => offer.id === focusOfferId);

  if (offersQuery.isError && offers.length === 0) {
    const restartable = isCursorInvalid(listError) || isCursorContractFailure(listError);
    return (
      <ErrorState
        title={restartable ? "We could not continue this list" : "We could not load your offers"}
        message={
          restartable
            ? "Start again from the beginning — newer offers keep arriving while you do."
            : describeError(listError, "read").message
        }
        actionLabel={restartable ? "Start from the beginning" : "Try again"}
        onAction={() => {
          if (restartable) {
            restartFromPageOne();
            return;
          }
          void offersQuery.refetch();
        }}
      />
    );
  }

  return (
    <ScrollView contentContainerClassName="gap-4 pb-8">
      {onlyAwaiting ? null : (
        <Text className="text-xs text-text-muted">
          {offersQuery.isFetching && !offersQuery.isFetchingNextPage
            ? "Checking for new offers…"
            : livePollPaused
              ? "Live updates are paused while you look through older offers."
              : "New offers appear here automatically."}
        </Text>
      )}
      {focusMissing && !offersQuery.isFetching ? (
        // The alert was for an offer that has already gone (timed out, or the customer cancelled).
        <Text accessibilityLiveRegion="polite" className="rounded-card bg-surface-sunken p-3 text-sm font-semibold text-text">
          This job is no longer waiting for an answer.
        </Text>
      ) : null}
      {livePollPaused ? (
        <Button variant="outline" onPress={restartFromPageOne}>
          {t("offers.inbox.backToLatest")}
        </Button>
      ) : null}
      {offers.length === 0 ? (
        <EmptyState
          title={t("offers.inbox.empty.title")}
          description={t("offers.inbox.empty.description")}
        />
      ) : (
        <View className="gap-3">
          {offers.map((offer) => (
            <OfferRow
              key={offer.id}
              offer={offer}
              focused={offer.id === focusOfferId}
              alertAction={offer.id === focusOfferId ? alertAction : null}
            />
          ))}
        </View>
      )}
      {offersQuery.hasNextPage ? (
        <Button
          variant="outline"
          loading={offersQuery.isFetchingNextPage}
          loadingLabel={t("offers.inbox.loadingMore")}
          onPress={() => void offersQuery.fetchNextPage()}
        >
          {t("money.earnings.loadMore")}
        </Button>
      ) : null}
      {onlyAwaiting ? null : (
        <Button variant="outline" disabled={offersQuery.isFetching} onPress={() => void offersQuery.refetch()}>
          {t("screens.refresh")}
        </Button>
      )}
    </ScrollView>
  );
}
