// Ported from frontend/apps/customer/features/booking/view/mobile-screen.tsx
import { COLOR_TOKENS, Text, ErrorScrollScope, useScrollToError } from "@vsolve/mobile-ui";
import { useRef, type ComponentRef, type ReactElement, type ReactNode } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  View,
  type RefreshControlProps,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";

/**
 * The phone shell: a header that does not move, one scrolling region, and an action that does
 * not move — the website's phone layout, with the safe areas a native screen has instead of
 * `100dvh` and `env(safe-area-inset-bottom)`.
 */
export interface MobileScreenProps {
  /** The header title. Truncates rather than wrapping — the header is one line. */
  title: string;
  /** Back affordance. Omit on a screen with nowhere to go back to. */
  onBack?: () => void;
  /** Trailing header slot: step text. Mutually exclusive with `badge`. */
  step?: string;
  /** Trailing header slot: a status pill. Mutually exclusive with `step`. */
  badge?: ReactNode;
  /** A trailing text link, for "Done" or "Skip". */
  headerAction?: ReactNode;
  /** A progress meter under the title row, for a multi-step flow. */
  meter?: ReactNode;
  /** The docked action. Usually a `Button` with `block`. */
  action?: ReactNode;
  /** One line of reassurance next to the action. */
  reassurance?: string;
  reassurancePosition?: "above" | "below";
  /** Pull-to-refresh for the scrolling region. */
  refreshControl?: ReactElement<RefreshControlProps>;
  children: ReactNode;
}

export function MobileScreen({
  title,
  onBack,
  step,
  badge,
  headerAction,
  meter,
  action,
  reassurance,
  reassurancePosition = "above",
  refreshControl,
  children,
}: MobileScreenProps) {
  const insets = useSafeAreaInsets();
  // A form on this screen goes to its first error with `useShowFirstError`.
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const errorScroll = useScrollToError(scrollRef);
  const reassuranceLine =
    reassurance === undefined ? null : (
      <Text className="text-center text-xs leading-5 text-text-muted">{reassurance}</Text>
    );

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      className="flex-1 bg-canvas"
    >
      <View className="border-b border-line bg-surface" style={{ paddingTop: insets.top }}>
        <View className="h-14 flex-row items-center gap-1 px-2">
          {onBack ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              onPress={onBack}
              // 36px glyph area inside a 44px touch target, as on the web.
              hitSlop={4}
              className="h-9 w-9 shrink-0 items-center justify-center rounded-control active:bg-surface-hover"
            >
              <Svg width={20} height={20} viewBox="0 0 20 20" fill="none">
                <Path
                  d="M12.5 4.5 7 10l5.5 5.5"
                  stroke={COLOR_TOKENS.textSecondary}
                  strokeWidth={1.9}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </Svg>
            </Pressable>
          ) : (
            <View className="h-9 w-2 shrink-0" />
          )}

          <Text
            accessibilityRole="header"
            className="min-w-0 flex-1 px-1 text-[15px] font-bold text-text"
          >
            {title}
          </Text>

          <View className="shrink-0 flex-row items-center pr-1">
            {step !== undefined ? (
              <Text className="text-xs font-semibold text-text-muted">{step}</Text>
            ) : null}
            {badge}
            {headerAction}
          </View>
        </View>
        {meter}
      </View>

      <ScrollView
        ref={scrollRef}
        className="flex-1"
        contentContainerClassName="gap-4 px-3.5 py-4"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        refreshControl={refreshControl}
      >
        <ErrorScrollScope scroll={errorScroll}>{children}</ErrorScrollScope>
      </ScrollView>

      {action !== undefined || reassurance !== undefined ? (
        <View
          className="border-t border-line bg-surface px-3.5 pt-3"
          style={{ paddingBottom: Math.max(16, insets.bottom) }}
        >
          <View className="gap-2">
            {reassurancePosition === "above" ? reassuranceLine : null}
            {action}
            {reassurancePosition === "below" ? reassuranceLine : null}
          </View>
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

/** The screen's own heading block: an eyebrow and the question being asked. */
export function ScreenHeading({ eyebrow, title }: { eyebrow?: string; title: string }) {
  return (
    <View>
      {eyebrow !== undefined ? (
        // 0.09em of 11px.
        <Text className="text-[11px] font-bold uppercase tracking-[1px] text-text-muted">
          {eyebrow}
        </Text>
      ) : null}
      <Text
        accessibilityRole="header"
        // -0.015em of 21px.
        className="mt-1 text-[21px] font-bold leading-[26px] tracking-[-0.3px] text-text"
      >
        {title}
      </Text>
    </View>
  );
}

/** A field label at the density the phone screens use. */
export function FieldLabel({ children }: { children: ReactNode }) {
  return <Text className="mb-2 text-[13px] font-semibold text-text">{children}</Text>;
}
