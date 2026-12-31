// Ported from frontend/apps/customer/features/quotes/view/confirm-choice-screen.tsx
import { blocksNewSelection, isSelectionConflict } from "@vsolve/query/native";
import { AppHeader, Screen, Button, ErrorState, Skeleton, Text, cn } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { useState, type ReactNode } from "react";
import { View } from "react-native";

import { TalkToUs, requestSupportMessage } from "@/features/support/view/talk-to-us";
import { requestEstimateHref, requestQuotesHref } from "@/lib/routes";
import { formatCoverageTerms } from "@/lib/guarantee-presentation";

import { firstStageOf } from "../adapters";
import { destinationAfterSelection } from "../model/selection-navigation";
import { useEntitledQuoteList, useSelectProposal, useSelection } from "../queries";
import { timelineLabel } from "./quote-card";
import { AccessRefusal } from "./access-refusal";
import { VendorMark, VendorTrustLine } from "./vendor-trust-line";

export function ConfirmChoice({ requirementId, proposalId }: { requirementId: string; proposalId: string }) {
  const router = useRouter();
  const access = useEntitledQuoteList(requirementId);
  const selectionQuery = useSelection(requirementId);
  const select = useSelectProposal();
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([access.refetch(), selectionQuery.refetch()]);
    setRefreshing(false);
  };

  const card = access.list?.cards.find((entry) => entry.proposalId === proposalId) ?? null;
  const canChoose = !blocksNewSelection(selectionQuery.data ?? null);
  const supportAction = (
    <TalkToUs
      variant="outline"
      label="Talk to us about this"
      message={requestSupportMessage(requirementId)}
    />
  );

  if (access.isPending || selectionQuery.isPending) {
    return (
      <Screen scroll contentClassName="mx-auto w-full max-w-2xl px-4 py-5">
        <Text className="sr-only">Loading</Text>
        <Skeleton className="h-64 w-full" />
      </Screen>
    );
  }

  if (access.error || selectionQuery.error) {
    return (
      <Screen scroll header={<AppHeader title="Confirm choice" onBack={() => router.replace(requestQuotesHref(requirementId) as never)} />}>
        <AccessRefusal error={access.error ?? selectionQuery.error} attempting="refresh the estimate" onRetry={() => void onRefresh()} />
      </Screen>
    );
  }

  if (card === null || !card.isSelectable || card.isExpired || !canChoose) {
    return (
      <Screen scroll contentClassName="mx-auto w-full max-w-2xl px-4 py-5">
        <ErrorState
          title={!canChoose ? "You have already chosen a professional" : "This estimate cannot be chosen"}
          message={
            !canChoose
              ? "If that choice falls through, the other estimates come back at no extra charge."
              : "It may have expired, been withdrawn, or been replaced by a newer revision."
          }
          severity="warning"
          actionLabel="Back to the estimates"
          onAction={() => router.replace(requestQuotesHref(requirementId) as never)}
        />
      </Screen>
    );
  }

  const firstStage = firstStageOf(card);
  const timeline = timelineLabel(card);
  const others = (access.list?.cards.length ?? 1) - 1;

  return (
    <Screen scroll refreshing={refreshing} onRefresh={onRefresh}
      contentClassName="mx-auto w-full max-w-2xl gap-4 px-4 py-3"
      header={<AppHeader title="Confirm choice" onBack={() => router.canGoBack() ? router.back() : router.replace(requestEstimateHref(requirementId, proposalId) as never)} />}>

      <View>
        <Text className="text-xs font-semibold uppercase tracking-[0.12em] text-signal-700">Confirm your choice</Text>
        <View className="mt-2 flex-row items-center gap-3">
          <VendorMark name={card.vendorName} />
          <View className="min-w-0 flex-1">
            <Text className="text-xl font-semibold leading-tight text-text">
              {card.vendorName ?? "This professional"} · {card.payableLabel}
            </Text>
            <VendorTrustLine trust={card.trust} />
          </View>
        </View>
      </View>

      {isSelectionConflict(select.error) ? (
        <ErrorState
          title="Somebody chose first"
          message="Another session picked a professional for this request a moment before you did."
          severity="warning"
          inline
        />
      ) : (
        <AccessRefusal error={select.error} attempting="choose this professional" supportAction={supportAction} />
      )}

      <View className="rounded-[18px] border border-line bg-surface p-4 shadow-sm">
        <Text className="text-xs font-semibold uppercase tracking-[0.12em] text-text-muted">You are agreeing to</Text>
        <View className="mt-3 gap-2.5">
          <Line ok>
            The scope on their estimate
            {card.inclusions.length > 0
              ? ` (${card.inclusions.length} ${card.inclusions.length === 1 ? "item" : "items"} included)`
              : ""}
            {card.scopeSummary !== null ? `\n“${card.scopeSummary}”` : ""}
          </Line>
          {card.stages.length > 0 ? (
            <Line ok>
              {`${card.stages.length} payment ${card.stages.length === 1 ? "stage" : "stages"}, funded one at a time`}
              {firstStage !== null ? ` — first ${firstStage.amountLabel} when work is scheduled` : ""}
            </Line>
          ) : null}
          {timeline !== null ? <Line ok>{timeline}</Line> : null}
          {card.warrantyTerms !== null && formatCoverageTerms(card.warrantyTerms) !== "" ? (
            <Line ok>{`Scope notes: ${formatCoverageTerms(card.warrantyTerms)}`}</Line>
          ) : null}
          {card.exclusions.map((line) => (
            <Line key={line} ok={false}>
              {`${line} — you arrange this`}
            </Line>
          ))}
        </View>
      </View>

      <Text className="rounded-[14px] border border-info-line bg-info-surface px-4 py-3 text-sm leading-6 text-info-text">
        Any change after this is a written change order you approve in the app.{" "}
        <Text className="text-sm font-semibold text-info-text">Nothing is charged now.</Text>
      </Text>

      <View className="gap-2">
        <Button
          size="lg"
          block
          loading={select.isPending}
          loadingLabel="Opening the agreement"
          onPress={() =>
            select.mutate(
              { requirementId, proposalId },
              {
                onSuccess: (chosen) => {
                  const destination = destinationAfterSelection(chosen);
                  if (destination !== null) router.replace(destination as never);
                },
              },
            )
          }
        >
          Confirm and open agreement
        </Button>
        <Text className="text-center text-xs leading-5 text-text-muted">
          {others > 0
            ? `The other ${others === 1 ? "estimate stays" : "estimates stay"} available if this falls through — at no extra charge.`
            : "If this falls through, we look for another professional at no extra charge."}
        </Text>
      </View>
    </Screen>
  );
}

function Line({ ok, warn = false, children }: { ok: boolean; warn?: boolean; children: ReactNode }) {
  return (
    <View className="flex-row items-start gap-2.5">
      <Text className={cn("mt-0.5 font-semibold", ok ? "text-success-text" : warn ? "text-warning-text" : "text-warm-400")}>
        {ok ? "✓" : warn ? "⚠" : "✗"}
      </Text>
      <Text className="min-w-0 flex-1 text-sm leading-6 text-text">{children}</Text>
    </View>
  );
}
