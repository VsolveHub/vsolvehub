import type { ReactNode } from "react";
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Line } from "react-native-svg";
import { BlurView } from "expo-blur";

import { cn } from "./cn";
import { Text } from "./text";
import { useKeyboardHeight } from "./use-keyboard-height";

interface BaseProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children?: ReactNode;
  footer?: ReactNode;
  dismissable?: boolean;
  className?: string;
  /** Sheet only: set false to show no dimmed backdrop (tapping outside still closes it). */
  backdrop?: boolean;
}

export interface BlurBackdropProps {
  onPress?: () => void;
  accessibilityLabel?: string;
}

export function BlurBackdrop({
  onPress,
  accessibilityLabel = "Close backdrop",
}: BlurBackdropProps) {
  return (
    <>
      {Platform.OS === "web" ? (
        <View
          style={[
            StyleSheet.absoluteFill,
            {
              backgroundColor: "rgba(0, 17, 46, 0.45)",
              backdropFilter: "blur(8px)",
              WebkitBackdropFilter: "blur(8px)",
            } as never,
          ]}
        />
      ) : (
        <>
          <BlurView
            intensity={40}
            tint="dark"
            style={StyleSheet.absoluteFill}
          />
          <View
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: "rgba(0, 17, 46, 0.35)" },
            ]}
          />
        </>
      )}
      {onPress ? (
        <Pressable
          accessibilityLabel={accessibilityLabel}
          onPress={onPress}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
    </>
  );
}

function CloseButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Close"
      onPress={onPress}
      hitSlop={12}
      className="p-1 items-center justify-center rounded-full active:bg-surface-sunken"
    >
      <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#1E293B" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
        <Line x1={18} y1={6} x2={6} y2={18} />
        <Line x1={6} y1={6} x2={18} y2={18} />
      </Svg>
    </Pressable>
  );
}

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  dismissable = true,
  className,
}: BaseProps) {
  const { height: windowHeight } = useWindowDimensions();
  const keyboardHeight = useKeyboardHeight();
  const maxDialogHeight = Math.min(
    windowHeight - keyboardHeight - 64,
    Math.floor(windowHeight * 0.85),
  );

  return (
    <Modal
      visible={open}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (dismissable) onOpenChange(false);
      }}
    >
      <View className="flex-1">
        <BlurBackdrop
          onPress={dismissable ? () => onOpenChange(false) : undefined}
          accessibilityLabel="Close dialog backdrop"
        />
        <View
          className="flex-1 items-center justify-center px-4"
          style={{ paddingBottom: keyboardHeight }}
          pointerEvents="box-none"
        >
          <View
            className={cn(
              "w-full rounded-[1.75rem] bg-surface p-6 shadow-2xl flex-col",
              className && className.includes("max-w-") ? undefined : "max-w-md",
              className
            )}
            style={{ maxHeight: maxDialogHeight, overflow: "hidden" }}
          >
            {title || description || dismissable ? (
              <View className="flex-row items-start justify-between gap-3 shrink-0">
                <View className="min-w-0 flex-1">
                  {title ? <Text className="text-xl font-bold text-text">{title}</Text> : null}
                  {description ? (
                    <Text className="mt-1.5 text-sm text-text-secondary leading-snug">
                      {description}
                    </Text>
                  ) : null}
                </View>
                {dismissable ? <CloseButton onPress={() => onOpenChange(false)} /> : null}
              </View>
            ) : null}
            {children ? <View className="mt-4 min-h-0" style={{ flexShrink: 1 }}>{children}</View> : null}
            {footer ? <View className="mt-4 shrink-0 flex-row justify-end gap-2 border-t border-line/60 pt-3">{footer}</View> : null}
          </View>
        </View>
      </View>
    </Modal>
  );
}

/**
 * A bottom sheet. Its content scrolls when it is taller than the sheet may be, and the sheet sits
 * on top of the keyboard while one is open (`useKeyboardHeight`), so the field being typed in and
 * the button under it stay in view.
 */
export function Sheet(props: BaseProps) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const keyboardHeight = useKeyboardHeight();
  const { open, onOpenChange, title, description, children, footer, dismissable = true, className, backdrop = true } = props;
  const maxSheetHeight = Math.min(
    windowHeight - keyboardHeight - Math.max(insets.top, 24) - 24,
    Math.floor(windowHeight * 0.85),
  );

  return (
    <Modal
      visible={open}
      transparent
      animationType="slide"
      onRequestClose={() => {
        if (dismissable) onOpenChange(false);
      }}
    >
      <View className="flex-1 justify-end">
        {backdrop ? (
          <BlurBackdrop
            onPress={dismissable ? () => onOpenChange(false) : undefined}
            accessibilityLabel="Close sheet backdrop"
          />
        ) : dismissable ? (
          <Pressable
            accessibilityLabel="Close sheet"
            onPress={() => onOpenChange(false)}
            style={StyleSheet.absoluteFill}
          />
        ) : null}
        <View className="justify-end" style={{ paddingBottom: keyboardHeight }} pointerEvents="box-none">
          <View
            className={cn("rounded-t-card bg-surface px-5 pt-3 flex-col", !backdrop && "border-t border-line shadow-2xl", className)}
            style={{
              maxHeight: maxSheetHeight,
              // The keyboard covers the home indicator, so its inset is only needed without one.
              paddingBottom: keyboardHeight > 0 ? 12 : Math.max(16, insets.bottom),
            }}
          >
            <View className="mb-2 h-1.5 w-12 self-center rounded-full bg-line-strong/60" />
            <View className="flex-row items-center justify-between pb-2 border-b border-line/40">
              <View className="min-w-0 flex-1 mr-2">
                <Text className="text-lg font-bold text-navy-900">{title}</Text>
                {description ? <Text className="mt-0.5 text-xs text-text-secondary leading-snug">{description}</Text> : null}
              </View>
              {dismissable ? <CloseButton onPress={() => onOpenChange(false)} /> : null}
            </View>
            {children ? (
              <ScrollView
                className="mt-3"
                style={{ flexShrink: 1 }}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                {children}
              </ScrollView>
            ) : null}
            {footer ? <View className="mt-3 shrink-0 pt-2 border-t border-line/40">{footer}</View> : null}
          </View>
        </View>
      </View>
    </Modal>
  );
}
