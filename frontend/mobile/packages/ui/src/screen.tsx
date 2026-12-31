import type { ReactNode } from "react";
import { KeyboardAvoidingView, Platform, RefreshControl, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { cn } from "./cn";
import { COLOR_TOKENS } from "./tokens";

export interface ScreenProps {
  children: ReactNode;
  /** Stays at the top while the body scrolls: usually an `AppHeader`. */
  header?: ReactNode;
  /** Stays at the bottom: usually an `ActionBar` with the screen's one main action. */
  footer?: ReactNode;
  /** Scroll the body. Leave it off for a screen that lays out its own list or ScrollView. */
  scroll?: boolean;
  refreshing?: boolean;
  /** Turns on pull to refresh. */
  onRefresh?: () => void;
  /** Lifts the body and the footer above the keyboard: set it on every form. */
  keyboard?: boolean;
  className?: string;
  /** Classes for the body. A scrolling body defaults to the standard page padding. */
  contentClassName?: string;
}

/**
 * The frame of every screen. The status-bar inset sits on this frame, not on the scroll view,
 * so the body never scrolls up under the clock and battery icons. The bottom inset belongs to the
 * footer when there is one, otherwise to the end of the body.
 */
export function Screen({
  children,
  header,
  footer,
  scroll = false,
  refreshing = false,
  onRefresh,
  keyboard = false,
  className,
  contentClassName,
}: ScreenProps) {
  const bodyClassName = contentClassName ?? (scroll ? "gap-4 px-4 pb-6 pt-2" : undefined);
  const insets = useSafeAreaInsets();
  const endSpacer = footer ? null : <View style={{ height: insets.bottom }} />;
  const body = scroll ? (
    <ScrollView
      className="flex-1"
      contentContainerClassName={bodyClassName}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[COLOR_TOKENS.action]}
            tintColor={COLOR_TOKENS.action}
          />
        ) : undefined
      }
    >
      {children}
      {endSpacer}
    </ScrollView>
  ) : (
    <View className={cn("flex-1", bodyClassName)}>
      {children}
      {endSpacer}
    </View>
  );
  const frame = (
    <>
      {header}
      {body}
      {footer}
    </>
  );

  return (
    <View className={cn("flex-1 bg-canvas", className)} style={{ paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }}>
      {keyboard ? (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          {frame}
        </KeyboardAvoidingView>
      ) : (
        frame
      )}
    </View>
  );
}
