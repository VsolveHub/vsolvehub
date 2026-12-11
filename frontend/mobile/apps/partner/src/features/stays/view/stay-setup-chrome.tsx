// Ported from frontend/apps/partner/features/stays/view/stay-setup-chrome.tsx and
// frontend/apps/partner/features/session/view/step-shell.tsx
import { COLOR_TOKENS, Logo, Sheet, Text, useT } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { Check, ChevronLeft, ListChecks, UserCircle2 } from "lucide-react-native";
import { useState, type ComponentRef, type ReactNode, type Ref } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { FLOW_STEPS, FLOW_STEP_LABEL, type FlowStep } from "./setup-status";
import { Button } from "./stays-controls";

/** How one page of the flow appears in the step list. */
export type StayStepAccess = {
  done: boolean;
  /** Opens the page; omitted when it cannot be opened from here yet. */
  open?: () => void;
  /** Saved and fixed, like the type of a property that exists. */
  locked?: boolean;
};

/**
 * Listing a stay property step by step: a header with one step back, "Step n of 9" and the
 * step list, one scrolling column, and the actions pinned to the bottom.
 */
export function StaySetupChrome({
  step,
  onBack,
  access,
  dock,
  scrollRef,
  children,
}: {
  /** The page on screen; `null` once the listing is published. */
  step: FlowStep | null;
  onBack: () => void;
  access: (step: FlowStep) => StayStepAccess;
  dock?: ReactNode;
  scrollRef?: Ref<ComponentRef<typeof ScrollView>>;
  children: ReactNode;
}) {
  const t = useT();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [stepsOpen, setStepsOpen] = useState(false);
  const icon = COLOR_TOKENS.textSecondary;

  return (
    <KeyboardAvoidingView className="flex-1 bg-canvas" behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View className="border-b border-line bg-surface">
        <View className="mx-auto h-16 w-full max-w-3xl flex-row items-center justify-between gap-1.5 px-3">
          <View className="flex-row items-center gap-1">
            <Pressable accessibilityRole="button" accessibilityLabel={t("stays.setup.back")} onPress={onBack} className="size-10 items-center justify-center rounded-control">
              <ChevronLeft size={20} color={icon} />
            </Pressable>
            <Pressable accessibilityRole="link" accessibilityLabel={t("stays.setup.home")} onPress={() => router.push("/stays")} className="min-h-10 justify-center">
              <Logo markOnly />
            </Pressable>
          </View>
          <Text numberOfLines={1} className="min-w-0 flex-1 text-center text-xs font-semibold text-text-secondary sm:text-sm">
            {step ? t("stays.setup.stepCount", { n: FLOW_STEPS.indexOf(step) + 1, total: FLOW_STEPS.length }) : ""}
          </Text>
          <View className="flex-row items-center">
            <Pressable accessibilityRole="button" accessibilityLabel={t("stays.setup.sheet.open")} onPress={() => setStepsOpen(true)} className="size-10 items-center justify-center rounded-control">
              <ListChecks size={20} color={icon} />
            </Pressable>
            <Pressable accessibilityRole="link" accessibilityLabel={t("common.account")} onPress={() => router.push("/me")} className="size-10 items-center justify-center rounded-control">
              <UserCircle2 size={22} strokeWidth={1.7} color={icon} />
            </Pressable>
          </View>
        </View>
      </View>

      <ScrollView ref={scrollRef} className="flex-1" showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <View className="mx-auto w-full max-w-3xl px-3.5 py-4 sm:px-6 sm:py-8">{children}</View>
      </ScrollView>

      {dock ? (
        <View className="border-t border-line bg-surface" style={{ paddingBottom: insets.bottom }}>
          <View className="mx-auto w-full max-w-3xl gap-2 px-3.5 py-3 sm:px-6">{dock}</View>
        </View>
      ) : null}

      <Sheet open={stepsOpen} onOpenChange={setStepsOpen} title={t("stays.setup.sheet.title")}>
        <ScrollView style={{ flexShrink: 1 }}>
          <View className="gap-1">
            {FLOW_STEPS.map((flowStep) => {
              const state = access(flowStep);
              const current = flowStep === step;
              const optional = flowStep === "visits";
              const description = current
                ? t("stays.setup.sheet.here")
                : state.locked
                  ? t("stays.setup.sheet.locked")
                  : state.done
                    ? t("common.done")
                    : optional
                    ? t("stays.setup.sheet.optional")
                    : t("stays.setup.sheet.todo");
              return (
                <Pressable
                  key={flowStep}
                  accessibilityRole="button"
                  accessibilityState={{ selected: current, disabled: current || !state.open }}
                  disabled={current || !state.open}
                  onPress={() => { setStepsOpen(false); state.open?.(); }}
                  className={`min-h-14 flex-row items-center gap-3 rounded-card border px-3.5 py-2.5 ${current ? "border-selected bg-selected-surface" : "border-transparent"}`}
                >
                  <View className={`size-7 items-center justify-center rounded-full ${state.done ? "bg-success-text" : optional ? "border-2 border-line-strong" : "border-2 border-action"}`}>
                    {state.done ? <Check size={16} strokeWidth={3} color={COLOR_TOKENS.textInverse} /> : optional ? <View className="h-0.5 w-2.5 rounded-full bg-text-muted" /> : null}
                  </View>
                  <View className="min-w-0 flex-1">
                    <Text numberOfLines={1} className="text-[15px] font-semibold text-text">{t(FLOW_STEP_LABEL[flowStep])}</Text>
                    <Text numberOfLines={1} className="text-[13px] text-text-secondary">{description}</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </ScrollView>
      </Sheet>
    </KeyboardAvoidingView>
  );
}

/** One page's card: the question as its heading, then the answers. */
export function StayStepPage({ title, description, aside, children }: { title: string; description?: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <View className="gap-6 rounded-card border border-line bg-surface p-4 sm:p-8">
      <View className="gap-1.5">
        <View className="flex-row flex-wrap items-center justify-between gap-2">
          <Text accessibilityRole="header" className="text-xl font-bold tracking-tight text-text sm:text-2xl">{title}</Text>
          {aside}
        </View>
        {description ? <Text className="text-sm leading-relaxed text-text-secondary">{description}</Text> : null}
      </View>
      {children}
    </View>
  );
}

/** The bottom bar: Back beside the one main action. */
export function StayStepDock({
  onBack,
  label,
  onPress,
  disabled,
  loading = false,
  error,
}: {
  onBack: () => void;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  error?: string | null;
}) {
  const t = useT();
  return (
    <>
      {error ? <Text accessibilityRole="alert" className="text-[13px] font-semibold text-danger-text">{error}</Text> : null}
      <View className="flex-row items-center gap-2">
        <Button variant="outline" size="lg" style={{ paddingHorizontal: 16 }} disabled={loading} onPress={onBack}>{t("stays.setup.back")}</Button>
        <Button size="lg" className="flex-1" disabled={disabled} loading={loading} loadingLabel={t("stays.visitingHours.saving")} onPress={onPress}>{label}</Button>
      </View>
    </>
  );
}
