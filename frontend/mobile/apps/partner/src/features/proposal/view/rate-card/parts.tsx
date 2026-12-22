// Ported from frontend/apps/partner/features/proposal/view/rate-card-estimate-composer.tsx
// (StepHeader, StepDock, Chip, Tile, TermGroup, AddRow, DecimalStepper, RateSheet, unitShort,
// chargeLabel), money-pad.tsx and parts/inline-quantity-control.tsx. Props are the website's.
import { ArrowLeft, Plus } from "lucide-react-native";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Pressable, TextInput, View } from "react-native";
import {
  ActionBar,
  Button,
  COLOR_TOKENS,
  Sheet,
  Text,
  cn,
  formatMoney,
  useMaxFontScale,
  useT,
} from "@vsolve/mobile-ui";

import type { BriefLine } from "@/features/enquiry/model/wire";
import type { PictogramName } from "@/features/work-stack/view/pictogram";

import {
  CHARGE_OPTIONS,
  selectedLineSubtotal,
  type ChargeCode,
  type CommercialEstimateDraft,
} from "../../model/commercial-estimate-draft";

type Translate = ReturnType<typeof useT>;

export type Step = 1 | 2 | 3 | 4 | 5;

/** Catalogue keys, resolved with `t` where the header renders. */
export const STEP_TITLE_KEYS: Record<Step, string> = {
  1: "proposal.ratecard.step.mode",
  2: "proposal.ratecard.step.work",
  3: "proposal.ratecard.step.materials",
  4: "proposal.ratecard.step.terms",
  5: "proposal.ratecard.step.review",
};

export const TURNKEY_MATERIALS_TITLE_KEY = "proposal.ratecard.step.materialsTurnkey";

/** What a refusal from the server says, and which item rows it belongs beside. */
export interface LineRefusal {
  readonly message: string;
  /** Item line ids the message belongs beside. */
  readonly itemLineIds: readonly string[];
  readonly kind: "rate" | "title";
}

/** A label: wrapped in Text when it is plain text, left alone when it already is a node. */
function Label({ children, className }: { children: ReactNode; className: string }) {
  const plain = typeof children === "string" || typeof children === "number" || Array.isArray(children);
  return plain ? <Text className={className}>{children}</Text> : <>{children}</>;
}

/* --------------------------------------------------------------------------
   Header and dock
   -------------------------------------------------------------------------- */

export function StepHeader({
  step,
  serviceName,
  brief,
  visitCompleted,
  partnerTurnkey,
  onBack,
}: {
  step: Step;
  serviceName: string;
  brief: readonly BriefLine[];
  visitCompleted: boolean;
  partnerTurnkey: boolean;
  onBack: (() => void) | null;
}) {
  const t = useT();
  const titleFor = (index: Step) =>
    t(index === 3 && partnerTurnkey ? TURNKEY_MATERIALS_TITLE_KEY : STEP_TITLE_KEYS[index]);
  const title = titleFor(step);
  const context = [
    ...brief.filter((line) => line.value.trim() !== "").map((line) => line.value.trim()),
    ...(visitCompleted ? [t("proposal.ratecard.visitDone")] : []),
  ].join(" · ");
  return (
    <View className="gap-2">
      <View
        accessible
        accessibilityLabel={`${t("proposal.ratecard.estimateSteps")}: ${t("proposal.ratecard.stepLabel", { n: step, title })}`}
        className="flex-row items-center gap-1.5"
      >
        {([1, 2, 3, 4, 5] as const).map((index) => (
          <View
            key={index}
            className={cn(
              "h-1.5 flex-1 rounded-full",
              index < step ? "bg-success-text" : index === step ? "bg-action" : "bg-surface-sunken",
            )}
          />
        ))}
      </View>
      <View className="flex-row items-center gap-2">
        {onBack ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("proposal.ratecard.previousStep")}
            onPress={onBack}
            className="h-11 w-11 items-center justify-center rounded-control border border-line bg-surface active:bg-surface-sunken"
          >
            <ArrowLeft size={20} color={COLOR_TOKENS.text} />
          </Pressable>
        ) : null}
        <View className="min-w-0 flex-1">
          <Text accessibilityRole="header" className="text-lg font-extrabold text-text">
            {title}
          </Text>
          <Text className="text-xs text-text-secondary">
            {serviceName}
            {context ? ` · ${context}` : ""}
          </Text>
        </View>
      </View>
    </View>
  );
}

export function StepDock({
  step,
  canContinue,
  blockers,
  draft,
  previewIsCurrent,
  blocked,
  isSubmitting,
  onContinue,
  onPreview,
  onSend,
}: {
  step: Step;
  canContinue: boolean;
  /** Why `Continue` is refused, if it is. Rendered: a dead button explains nothing. */
  blockers: readonly string[];
  draft: CommercialEstimateDraft;
  previewIsCurrent: boolean;
  blocked: boolean;
  isSubmitting: boolean;
  onContinue: () => void;
  onPreview: () => void;
  onSend: () => void;
}) {
  const t = useT();
  const lineCount = draft.mode === "LABOUR_WISE" ? draft.labourLines.length : draft.itemLines.length;
  const labour = selectedLineSubtotal(draft);
  // A disabled button with no reason is worse than one that lets you through: the vendor knows
  // something is wrong and not what. Naming it is the whole point of refusing.
  const notice =
    step !== 5 && blockers.length > 0 ? (
      <Text accessibilityRole="alert" className="text-sm font-semibold leading-5 text-warning-text">
        {blockers.length === 1
          ? blockers[0]
          : t("proposal.ratecard.stillNeeded", { items: blockers.join(" · ") })}
      </Text>
    ) : undefined;
  return (
    <ActionBar notice={notice}>
      {step === 5 ? (
        <View className="flex-row flex-wrap gap-2">
          <Button size="lg" variant="outline" onClick={onPreview}>
            {t("proposal.ratecard.previewAsCustomer")}
          </Button>
          <View className="min-w-[45%] flex-1">
            <Button
              block
              size="lg"
              disabled={blocked || !previewIsCurrent}
              loading={isSubmitting}
              loadingLabel={t("proposal.ratecard.sendingEstimate")}
              onClick={onSend}
            >
              {t("proposal.ratecard.sendEstimate")}
            </Button>
          </View>
        </View>
      ) : (
        <View className="flex-row flex-wrap items-center gap-3">
          {step === 2 || step === 3 || step === 4 ? (
            <Text className="min-w-0 flex-1 text-sm font-semibold text-text-secondary">
              {t("proposal.ratecard.dockSummary", {
                count: lineCount,
                amount: labour === null ? "—" : formatMoney(labour),
              })}
            </Text>
          ) : (
            <View className="flex-1" />
          )}
          <Button size="lg" disabled={!canContinue} onClick={onContinue}>
            {t("common.continue")}
          </Button>
        </View>
      )}
    </ActionBar>
  );
}

/* --------------------------------------------------------------------------
   Small controls
   -------------------------------------------------------------------------- */

export function TermGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="gap-2">
      <Text accessibilityRole="header" className="text-xs font-extrabold uppercase text-text-muted">
        {title}
      </Text>
      {children}
    </View>
  );
}

export function Chip({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={onClick}
      className={cn(
        "min-h-11 justify-center rounded-full border px-4 py-2",
        on ? "border-line-strong bg-surface-sunken" : "border-line bg-surface",
      )}
    >
      <Label className={cn("text-sm font-semibold", on ? "text-text" : "text-text-secondary")}>
        {on ? "✓ " : ""}
        {children}
      </Label>
    </Pressable>
  );
}

export function Tile({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      onPress={onClick}
      className={cn(
        "min-h-12 items-center justify-center rounded-card border px-2 py-2",
        on ? "border-2 border-action bg-action-surface" : "border-line bg-surface",
      )}
    >
      <Label className={cn("text-center text-sm font-bold", on ? "text-action-active" : "text-text-secondary")}>
        {children}
      </Label>
    </Pressable>
  );
}

export function AddRow({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onClick}
      className="min-h-12 flex-row items-center justify-center gap-2 rounded-card border-2 border-dashed border-line-strong px-3 py-2"
    >
      <Plus size={20} color={COLOR_TOKENS.textSecondary} />
      <Text className="shrink text-center text-base font-bold text-text-secondary">{label}</Text>
    </Pressable>
  );
}

/** Short unit captions, as catalogue keys. A unit not listed renders as sent. */
const UNIT_SHORT_KEYS: Record<string, string> = {
  each: "proposal.ratecard.unitShort.each",
  job: "proposal.ratecard.unitShort.job",
  day: "proposal.ratecard.unitShort.day",
  hour: "proposal.ratecard.unitShort.hour",
  sq_ft: "proposal.ratecard.unitShort.sqFt",
  running_ft: "proposal.ratecard.unitShort.runningFt",
  metre: "proposal.ratecard.unitShort.metre",
  kg: "proposal.ratecard.unitShort.kg",
  litre: "proposal.ratecard.unitShort.litre",
  set: "proposal.ratecard.unitShort.set",
};

export function unitShort(unit: string, t: Translate): string {
  const key = UNIT_SHORT_KEYS[unit];
  return key === undefined ? unit : t(key);
}

/**
 * What a charge is called on screen. A catalogue charge shows the vendor's-language
 * caption; a custom charge shows the label the vendor typed. The stored label itself is the
 * English wire value and is not changed.
 */
export function chargeLabel(code: ChargeCode, label: string, t: Translate): string {
  if (code === "CUSTOM") return label;
  const option = CHARGE_OPTIONS.find((entry) => entry.value === code);
  return option === undefined ? label : t(option.labelKey);
}

/* --------------------------------------------------------------------------
   Quantity controls
   -------------------------------------------------------------------------- */

export interface InlineQuantityControlProps {
  readonly label: string;
  readonly value: number;
  readonly onChange: (value: number) => void;
  readonly decrementLabel: string;
  readonly incrementLabel: string;
}

const STEP_BUTTON =
  "h-11 w-11 items-center justify-center rounded-control border border-line-strong bg-surface active:bg-surface-sunken";

/**
 * A compact quantity control for catalogue rows where values can be large.
 *
 * The step buttons stay useful for small corrections, but the value is an input so a vendor
 * can enter forty running feet in one action. A local string keeps the empty state while the
 * vendor replaces a selected value; valid digits go to the draft at once, where the debounced
 * preview prevents a request per key press.
 */
export function InlineQuantityControl({
  label,
  value,
  onChange,
  decrementLabel,
  incrementLabel,
}: InlineQuantityControlProps) {
  const t = useT();
  const cap = useMaxFontScale();
  const [draft, setDraft] = useState(() => String(value));
  const editing = useRef(false);

  useEffect(() => {
    if (!editing.current) setDraft(String(value));
  }, [value]);

  const parsedDraft = /^\d+$/.test(draft) ? Number(draft) : null;
  const effectiveValue =
    parsedDraft !== null && Number.isSafeInteger(parsedDraft) ? parsedDraft : value;

  function adjust(delta: -1 | 1) {
    const next = Math.max(0, effectiveValue + delta);
    setDraft(String(next));
    onChange(next);
  }

  return (
    <View accessibilityLabel={label} className="flex-row items-center gap-2">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={decrementLabel}
        accessibilityState={{ disabled: effectiveValue <= 0 }}
        disabled={effectiveValue <= 0}
        onPress={() => adjust(-1)}
        className={cn(STEP_BUTTON, effectiveValue <= 0 && "border-line")}
      >
        <Text className={cn("text-lg", effectiveValue <= 0 ? "text-warm-400" : "text-text")}>−</Text>
      </Pressable>

      <TextInput
        accessibilityLabel={t("proposal.screens.quantity.typeNumber", { label })}
        accessibilityValue={{ min: 0, now: effectiveValue }}
        keyboardType="number-pad"
        returnKeyType="done"
        selectTextOnFocus
        maxFontSizeMultiplier={cap}
        value={draft}
        onFocus={() => {
          editing.current = true;
        }}
        onChangeText={(next) => {
          if (!/^\d*$/.test(next)) return;
          setDraft(next);
          if (next === "") return;
          const parsed = Number(next);
          if (Number.isSafeInteger(parsed)) onChange(parsed);
        }}
        onBlur={() => {
          editing.current = false;
          setDraft(String(value));
        }}
        onSubmitEditing={() => {
          editing.current = false;
          setDraft(String(value));
        }}
        className="h-11 w-14 rounded-control border border-line-strong bg-surface px-1 text-center text-base font-bold text-text"
      />

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={incrementLabel}
        onPress={() => adjust(1)}
        className={STEP_BUTTON}
      >
        <Text className="text-lg text-text">+</Text>
      </Pressable>
    </View>
  );
}

/**
 * A quantity that may be fractional (2.5 days, 0.5 hours) beside a minus and a plus.
 *
 * The typed text is kept as typed while the field is focused; blur settles it. A blank or
 * non-positive entry puts back the last good value rather than silently becoming one.
 */
export function DecimalStepper({
  name,
  value,
  unit,
  onChange,
}: {
  name: string;
  value: string;
  unit: string;
  onChange: (value: string) => void;
}) {
  const t = useT();
  const cap = useMaxFontScale();
  const [draft, setDraft] = useState(value);
  const editing = useRef(false);

  useEffect(() => {
    if (!editing.current) setDraft(value);
  }, [value]);

  const current = Number(value);
  const numeric = Number.isFinite(current) ? current : 1;
  const step = (delta: number) => {
    const next = String(Math.max(1, Math.round((numeric + delta) * 1000) / 1000));
    setDraft(next);
    onChange(next);
  };

  /** Digits with at most one decimal point, and the partial states of typing one. */
  const isTypeable = (text: string) => /^\d*\.?\d*$/.test(text);

  function commit() {
    editing.current = false;
    const parsed = Number(draft);
    if (draft.trim() === "" || !Number.isFinite(parsed) || parsed <= 0) {
      // Never turn a fumbled edit into a quantity. Zero means "remove", which is what the
      // bin button beside this is for.
      setDraft(value);
      return;
    }
    const settled = String(Math.round(parsed * 1000) / 1000);
    setDraft(settled);
    if (settled !== value) onChange(settled);
  }

  return (
    <View accessibilityLabel={t("proposal.ratecard.howMany", { name })} className="flex-row items-center gap-1">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("proposal.ratecard.oneFewer", { name })}
        accessibilityState={{ disabled: numeric <= 1 }}
        disabled={numeric <= 1}
        onPress={() => step(-1)}
        className={cn(STEP_BUTTON, numeric <= 1 && "border-line")}
      >
        <Text className={cn("text-lg", numeric <= 1 ? "text-warm-400" : "text-text")}>−</Text>
      </Pressable>

      <View className="items-center">
        <TextInput
          accessibilityLabel={
            unit
              ? t("proposal.ratecard.howManyInTypeNumber", { name, unit })
              : t("proposal.ratecard.howManyTypeNumber", { name })
          }
          keyboardType="decimal-pad"
          returnKeyType="done"
          selectTextOnFocus
          maxFontSizeMultiplier={cap}
          value={draft}
          onFocus={() => {
            editing.current = true;
          }}
          onChangeText={(next) => {
            if (!isTypeable(next)) return;
            setDraft(next);
            // Written through as it is typed so the running total stays honest; a blank or
            // partial "2." waits for blur.
            const parsed = Number(next);
            if (next !== "" && Number.isFinite(parsed) && parsed > 0) onChange(next);
          }}
          onBlur={commit}
          onSubmitEditing={commit}
          className="h-11 w-16 rounded-control border border-line-strong bg-surface px-1 text-center text-base font-bold text-text"
        />
        {unit ? <Text className="mt-0.5 text-xs font-semibold text-text-muted">{unit}</Text> : null}
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("proposal.ratecard.oneMore", { name })}
        onPress={() => step(1)}
        className={STEP_BUTTON}
      >
        <Text className="text-lg text-text">+</Text>
      </Pressable>
    </View>
  );
}

/* --------------------------------------------------------------------------
   Money pad and the rate sheet
   -------------------------------------------------------------------------- */

export interface MoneyPadProps {
  /** What is being priced, in the vendor's own words. */
  readonly title: string;
  /** The icon from the preset, so the screen matches the tile they tapped. */
  readonly icon: PictogramName;
  readonly amountPaise: number | null;
  readonly onChange: (amountPaise: number | null) => void;
  readonly onDone: () => void;
  /** Rendered under the amount. The days stepper, or the quantity one. */
  readonly children?: ReactNode;
}

/** What a vendor reaches for. Round, and in the order they are usually added. */
const QUICK_ADD_RUPEES = [1_000, 5_000, 10_000] as const;

/** A guard, not a policy: ten crore is past any real estimate and stops a stuck key. */
const MAXIMUM_RUPEES = 100_000_000;

const PAD_ROWS = [
  ["1", "2", "3"],
  ["4", "5", "6"],
  ["7", "8", "9"],
  ["000", "0", "⌫"],
] as const;

/**
 * A price, entered by tapping. The keys are on the screen the whole time and cannot produce
 * anything that is not a number. Whole rupees only: `amountPaise` is the wire unit and every
 * value here is a multiple of 100. The chips add; they do not replace.
 */
export function MoneyPad({ title, amountPaise, onChange, onDone, children }: MoneyPadProps) {
  const t = useT();
  // Held as rupees while being typed. Converting on every key would round the display out from
  // under somebody mid-number.
  const [rupees, setRupees] = useState<number>(amountPaise === null ? 0 : amountPaise / 100);

  function commit(next: number): void {
    const clamped = Math.min(Math.max(Math.round(next), 0), MAXIMUM_RUPEES);
    setRupees(clamped);
    onChange(clamped === 0 ? null : clamped * 100);
  }

  return (
    <View accessibilityLabel={title} className="gap-2">
      <View className="rounded-card border-2 border-action bg-surface px-3 py-2">
        <Text accessibilityLiveRegion="polite" className="text-center text-2xl font-extrabold text-text">
          {formatMoney(rupees * 100)}
        </Text>
      </View>

      {children}

      <View className="flex-row gap-2">
        {QUICK_ADD_RUPEES.map((amount) => (
          <Pressable
            key={amount}
            accessibilityRole="button"
            onPress={() => commit(rupees + amount)}
            className="min-h-11 flex-1 items-center justify-center rounded-full border border-info-line bg-info-surface active:bg-surface-sunken"
          >
            <Text className="text-sm font-bold text-info-text">+{amount.toLocaleString("en-IN")}</Text>
          </Pressable>
        ))}
      </View>

      <View className="gap-1.5">
        {PAD_ROWS.map((row) => (
          <View key={row.join("")} className="flex-row gap-1.5">
            {row.map((key) => (
              <PadKey
                key={key}
                label={key}
                announce={key === "⌫" ? t("proposal.screens.moneyPad.deleteDigit") : undefined}
                onPress={() =>
                  key === "⌫" ? commit(Math.floor(rupees / 10)) : commit(Number(`${rupees}${key}`))
                }
              />
            ))}
          </View>
        ))}
      </View>

      <View className="flex-row items-center gap-2">
        <Button variant="ghost" size="md" onClick={() => commit(0)}>
          {t("proposal.screens.moneyPad.clear")}
        </Button>
        <View className="flex-1">
          <Button block size="lg" onClick={onDone}>
            {t("common.done")}
          </Button>
        </View>
      </View>
    </View>
  );
}

function PadKey({
  label,
  announce,
  onPress,
}: {
  label: string;
  announce?: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={announce ?? label}
      onPress={onPress}
      className="min-h-11 flex-1 items-center justify-center rounded-control border border-line bg-surface active:bg-surface-sunken"
    >
      <Text className="text-lg font-bold text-text">{label}</Text>
    </Pressable>
  );
}

/** The keypad, with the band printed and an out-of-band amount refused at Done. */
export function RateSheet({
  title,
  unit,
  floorPaise,
  ceilingPaise,
  amountPaise,
  allowZero = false,
  onDone,
  onClose,
}: {
  title: string;
  unit: string;
  floorPaise: number | null;
  ceilingPaise: number | null;
  amountPaise: number | null;
  /** A zero commits as `null`: used to clear a charge rather than refuse it. */
  allowZero?: boolean;
  onDone: (amountPaise: number | null) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [amount, setAmount] = useState<number | null>(amountPaise);
  const [tried, setTried] = useState(false);
  const banded = floorPaise !== null && ceilingPaise !== null;
  const outside = banded && amount !== null && (amount < floorPaise || amount > ceilingPaise);

  return (
    <Sheet
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={unit ? t("proposal.ratecard.ratePerUnitTitle", { title, unit: unitShort(unit, t) }) : title}
    >
      <MoneyPad
        title={title}
        icon="price"
        amountPaise={amount}
        onChange={setAmount}
        onDone={() => {
          setTried(true);
          if (outside) return;
          if (amount === null && !allowZero) return;
          onDone(amount);
        }}
      >
        {banded ? (
          <Text className={cn("text-center text-xs font-semibold", outside ? "text-danger-text" : "text-text-secondary")}>
            {t("proposal.ratecard.allowedRange", {
              floor: formatMoney(floorPaise),
              ceiling: formatMoney(ceilingPaise),
            })}
          </Text>
        ) : null}
        {tried && outside ? (
          <Text accessibilityRole="alert" className="text-center text-xs font-semibold text-danger-text">
            {t("proposal.ratecard.keepInRange")}
          </Text>
        ) : null}
      </MoneyPad>
    </Sheet>
  );
}
