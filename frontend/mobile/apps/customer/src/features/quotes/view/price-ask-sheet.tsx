// Ported from frontend/apps/customer/features/quotes/view/price-ask-sheet.tsx
import type { RevisionRequestReasonCode } from "@vsolve/query/native";
import { Button, ErrorAnchor, useScrollToError, Sheet, Field, Input, Text, Textarea, cn } from "@vsolve/mobile-ui";
import { useEffect, useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";

import { discountPreview, type QuoteCardView } from "../adapters";

import { AccessRefusal } from "./access-refusal";

const QUICK_BPS = [300, 500] as const;
const MAX_PERCENT = 15;
const STEER_TO_SCOPE_PERCENT = 10;

const SCOPE_REASONS: readonly { code: RevisionRequestReasonCode; label: string; hint: string }[] = [
  { code: "LEAVE_OUT", label: "Leave something out", hint: "Tick the lines you do not need." },
  { code: "CHANGE_MATERIALS", label: "Change materials or finish", hint: "Say what you would prefer." },
  { code: "PHASE_WORK", label: "Split the work into phases", hint: "Say what should come first." },
  { code: "OTHER", label: "Something else", hint: "A sentence is enough." },
];

type Choice =
  | { kind: "PRICE"; bps: number }
  | { kind: "CUSTOM" }
  | { kind: "SCOPE" };

export interface PriceAskSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  card: QuoteCardView | null;
  isPending: boolean;
  error?: unknown;
  supportAction?: ReactNode;
  onSend: (input: {
    reasonCode: RevisionRequestReasonCode;
    excludedItems: readonly string[];
    note: string;
    requestedDiscountBps: number | null;
  }) => void;
}

export function PriceAskSheet(props: PriceAskSheetProps) {
  if (!props.open || !props.card) return null;
  return <ChangeForm key={props.card.proposalId} {...props} card={props.card} />;
}

function ChangeForm({ onOpenChange, card, isPending, error, supportAction, onSend }: PriceAskSheetProps & { card: QuoteCardView }) {
  const errorScroll = useScrollToError();
  useEffect(() => {
    if (error) errorScroll.showFirstError();
  }, [error, errorScroll]);
  const allowPrice = card.rateLabel === null && !card.revisionRequest?.isPriceAsk;
  const [choice, setChoice] = useState<Choice>(allowPrice ? { kind: "PRICE", bps: 300 } : { kind: "SCOPE" });
  const [customPercent, setCustomPercent] = useState("7");
  const [scopeReason, setScopeReason] = useState<RevisionRequestReasonCode>("LEAVE_OUT");
  const [excluded, setExcluded] = useState<readonly string[]>([]);
  const [note, setNote] = useState("");

  const who = card.vendorName ?? "this professional";
  const lines = [...new Set([...card.itemLines.map((line) => line.title), ...card.labourLines.map((line) => line.role)])];
  const parsedCustom = /^\d+$/.test(customPercent) ? Number(customPercent) : NaN;
  const customValid = Number.isFinite(parsedCustom) && parsedCustom >= 1 && parsedCustom <= MAX_PERCENT;
  const customBps = customValid ? parsedCustom * 100 : null;
  const askedBps = choice.kind === "PRICE" ? choice.bps : choice.kind === "CUSTOM" ? customBps : null;
  const needsNote = choice.kind === "SCOPE" &&
    (scopeReason === "OTHER" || (scopeReason === "LEAVE_OUT" && excluded.length === 0));
  const canSend = choice.kind === "SCOPE" ? !needsNote || note.trim() !== "" : allowPrice && askedBps !== null;

  function send() {
    if (!canSend || isPending) return;
    if (choice.kind === "SCOPE") {
      onSend({
        reasonCode: scopeReason,
        excludedItems: scopeReason === "LEAVE_OUT" ? excluded : [],
        note: note.trim(),
        requestedDiscountBps: null,
      });
      return;
    }
    if (askedBps === null) return;
    onSend({
      reasonCode: "PRICE",
      excludedItems: [],
      note: note.trim(),
      requestedDiscountBps: askedBps,
    });
  }

  return (
    <Sheet
      open
      errorScroll={errorScroll}
      dismissable={!isPending}
      onOpenChange={onOpenChange}
      title="Ask for a change"
      description={`${who} · ${card.payableLabel}`}
      footer={<Button block disabled={!canSend} loading={isPending} loadingLabel="Sending" onPress={send}>Send request</Button>}
    >
      <View className="gap-3">
        {error ? (
          <ErrorAnchor>
            <AccessRefusal error={error} operation="mutation" attempting="send this request" supportAction={supportAction} />
          </ErrorAnchor>
        ) : null}
        {allowPrice ? (
          <View className="flex-row flex-wrap gap-2">
            <ChoiceButton label="Price" selected={choice.kind !== "SCOPE"} onPress={() => setChoice({ kind: "PRICE", bps: 300 })} />
            <ChoiceButton label="Scope" selected={choice.kind === "SCOPE"} onPress={() => setChoice({ kind: "SCOPE" })} />
          </View>
        ) : null}
        {choice.kind !== "SCOPE" ? (
          <>
            <Text className="text-sm font-medium text-text">Request a discount</Text>
            <View className="flex-row flex-wrap gap-2">
              {QUICK_BPS.map((bps) => (
                <ChoiceButton key={bps} label={`${bps / 100}%`} selected={choice.kind === "PRICE" && choice.bps === bps}
                  onPress={() => setChoice({ kind: "PRICE", bps })} />
              ))}
              <ChoiceButton label="Custom" selected={choice.kind === "CUSTOM"} onPress={() => setChoice({ kind: "CUSTOM" })} />
            </View>
            {askedBps !== null ? (
              <View className="flex-row flex-wrap justify-between gap-2 rounded-control bg-surface-sunken p-3">
                <Text className="text-sm text-text">Requested total</Text>
                <Text accessibilityLiveRegion="polite" className="text-base font-semibold text-text">
                  {discountPreview(card.payablePaise, askedBps).newTotalLabel}
                </Text>
              </View>
            ) : null}
          </>
        ) : null}
        {choice.kind === "CUSTOM" ? (
          <View className="flex-row flex-wrap items-center gap-2">
            <Input
              keyboardType="number-pad"
              value={customPercent}
              accessibilityLabel="Discount percent"
              onChangeText={setCustomPercent}
              className="w-20"
            />
            <Text className="text-sm font-semibold text-text-secondary">%</Text>
            {customBps === null ? (
              <Text className="text-sm text-warning-text">Between 1 and {MAX_PERCENT}.</Text>
            ) : null}
          </View>
        ) : null}
        {choice.kind === "CUSTOM" && customValid && parsedCustom > STEER_TO_SCOPE_PERCENT ? (
          <Text className="rounded-[10px] border border-warning-line bg-warning-surface px-3 py-2 text-sm leading-5 text-text">
            For a reduction above {STEER_TO_SCOPE_PERCENT}%, try Scope to leave out some work.
          </Text>
        ) : null}
        {choice.kind === "SCOPE" ? (
          <View className="ml-1 gap-2 border-l-2 border-line pl-3">
            {SCOPE_REASONS.map((option) => (
              <Pressable
                key={option.code}
                accessibilityRole="radio"
                accessibilityState={{ checked: scopeReason === option.code }}
                onPress={() => setScopeReason(option.code)}
                className="min-h-11 flex-row items-start gap-2.5"
              >
                <Text className="mt-0.5 text-sm text-text">{scopeReason === option.code ? "●" : "○"}</Text>
                <View className="min-w-0 flex-1">
                  <Text className="text-sm font-semibold text-text">{option.label}</Text>
                  <Text className="text-xs text-text-secondary">{option.hint}</Text>
                </View>
              </Pressable>
            ))}
            {scopeReason === "LEAVE_OUT" && lines.length > 0 ? (
              <View className="rounded-card border border-line p-3">
                <Text className="px-1 text-xs font-medium uppercase tracking-[0.06em] text-text-muted">Leave out</Text>
                <View className="mt-1 gap-1.5">
                  {lines.map((line) => {
                    const checked = excluded.includes(line);
                    return (
                      <Pressable
                        key={line}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked }}
                        onPress={() =>
                          setExcluded((current) =>
                            checked ? current.filter((entry) => entry !== line) : [...current, line],
                          )
                        }
                        className="min-h-11 flex-row items-center gap-2.5"
                      >
                        <Text className="text-sm text-text">{checked ? "☑" : "☐"}</Text>
                        <Text className="flex-1 text-sm text-text">{line}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}
          </View>
        ) : null}
        <Field label="Add a note" required={needsNote}>
          <Textarea value={note} onChangeText={setNote} rows={2} maxLength={2000} />
        </Field>
        <Text className="text-sm text-text-secondary">
          {choice.kind !== "SCOPE" ? "You can ask about price once. " : ""}Your current estimate stays available.
        </Text>
      </View>
    </Sheet>
  );
}

function ChoiceButton({ selected, onPress, label }: { selected: boolean; onPress: () => void; label: string }) {
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: selected }} onPress={onPress}
      className={cn("min-h-11 max-w-full grow basis-20 items-center justify-center rounded-control border px-2 py-2",
        selected ? "border-selected bg-selected-surface" : "border-line bg-surface")}>
      <Text className="text-center text-sm font-medium text-text">{label}</Text>
    </Pressable>
  );
}
