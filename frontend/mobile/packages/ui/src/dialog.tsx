import { useContext, useState, type ReactNode } from "react";
import {
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Line } from "react-native-svg";
import { BlurView } from "expo-blur";

import { cn } from "./cn";
import { ErrorScrollScope, type ErrorScroll } from "./scroll-to-error";
import { COLOR_TOKENS } from "./tokens";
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
  /** Use a right-side inspector on wide screens; retain the bottom sheet on phones. */
  side?: "bottom" | "end";
  /** Website-style notification sheet; other sheets retain native chrome. */
  portal?: boolean;
  /** Match the customer website's phone sheet geometry for web-parity flows. */
  webParity?: boolean;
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
      className="min-h-11 min-w-11 items-center justify-center rounded-full active:bg-surface-sunken"
    >
      <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={COLOR_TOKENS.text} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
        <Line x1={18} y1={6} x2={6} y2={18} />
        <Line x1={6} y1={6} x2={18} y2={18} />
      </Svg>
    </Pressable>
  );
}

/**
 * How much of an edge-to-edge modal the keyboard takes from the bottom. Android reports the
 * keyboard's height without the navigation bar under it, while the modal reaches the screen's foot,
 * so the bar is added back there; iOS reports the whole height.
 */
/** The safe area's foot, or 0 where no SafeAreaProvider is above (tests and previews). */
export function useBottomInset(): number {
  return useContext(SafeAreaInsetsContext)?.bottom ?? 0;
}

function keyboardRoom(keyboardHeight: number, bottomInset: number): number {
  return keyboardHeight > 0 && Platform.OS === "android" ? keyboardHeight + bottomInset : keyboardHeight;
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
  scrollable = false,
}: BaseProps & { scrollable?: boolean }) {
  const content = (
    <>
      {title || description || dismissable ? (
        <View className="flex-row items-start justify-between gap-3 shrink-0">
          <View className="min-w-0 flex-1">
            {title ? <Text className="text-xl font-semibold text-text">{title}</Text> : null}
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
      {footer ? <View className="mt-4 shrink-0 flex-row flex-wrap justify-end gap-2 border-t border-line/60 pt-3">{footer}</View> : null}
    </>
  );
  const { height: windowHeight } = useWindowDimensions();
  const keyboardHeight = keyboardRoom(useKeyboardHeight(), useBottomInset());
  const maxDialogHeight = Math.min(
    windowHeight - keyboardHeight - 64,
    Math.floor(windowHeight * 0.85),
  );

  return (
    <Modal
      visible={open}
      transparent
      animationType="fade"
      // Edge to edge on Android, as the app is: the dimmed backdrop covers the status bar and the
      // sheet reaches the screen's foot (it pads itself by the safe area), with no grey strip under it.
      statusBarTranslucent
      navigationBarTranslucent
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
            {scrollable ? (
              <ScrollView keyboardShouldPersistTaps="handled" style={{ flexShrink: 1 }}>
                {content}
              </ScrollView>
            ) : content}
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
/** `errorScroll` lets a form in the sheet scroll to its first error; see `useScrollToError`. */
export function Sheet(props: BaseProps & {
  errorScroll?: ErrorScroll;
  onDismiss?: () => void;
  /** `false` holds the sheet still while a finger drags something inside it, such as a map. */
  scrollEnabled?: boolean;
  /** Use the modal's measured viewport when Android may already have resized it. */
  measureKeyboardOverlap?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight, width: windowWidth } = useWindowDimensions();
  const keyboardHeight = keyboardRoom(useKeyboardHeight(), insets.bottom);
  const { open, onOpenChange, title, description, children, footer, dismissable = true, className, backdrop = true, side = "bottom", portal = false, webParity = false, errorScroll, scrollEnabled = true } = props;
  const atEnd = side === "end" && windowWidth >= 1024;
  const measure = props.measureKeyboardOverlap && Platform.OS === "android";
  const [modalHeight, setModalHeight] = useState(0);
  const viewport = measure && modalHeight > 0 ? modalHeight : windowHeight;
  // The edge-to-edge modal starts at the top of the screen. Some Android hosts
  // resize it for the IME and some draw behind it. Pad only the covered part.
  const keyboardTop = measure && keyboardHeight > 0 ? Keyboard.metrics()?.screenY : undefined;
  const overlap = keyboardTop === undefined ? keyboardHeight :
    Math.max(0, Math.min(keyboardHeight, viewport - keyboardTop));
  const availableHeight = Math.max(0, viewport - overlap - insets.top);
  const maxSheetHeight = Math.min(availableHeight, Math.floor(viewport * (measure && keyboardHeight > 0 ? 1 : portal || webParity ? 0.96 : 0.85)));
  const scrollFooter = !atEnd && !webParity && !portal && maxSheetHeight < 320;
  const actions = footer ? <View className={cn("mt-3 shrink-0 border-t border-line/40", portal ? "px-4 pt-3" : "pt-2")}>{footer}</View> : null;

  return (
    <Modal
      visible={open}
      transparent
      animationType="slide"
      // Edge to edge on Android, as the app is: the dimmed backdrop covers the status bar and the
      // sheet reaches the screen's foot (it pads itself by the safe area), with no grey strip under it.
      statusBarTranslucent
      navigationBarTranslucent
      onDismiss={props.onDismiss}
      onRequestClose={() => {
        if (dismissable) onOpenChange(false);
      }}
    >
      <View
        className="flex-1 justify-end"
        onLayout={measure ? (event) => setModalHeight(event.nativeEvent.layout.height) : undefined}
      >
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
        <View className={cn("justify-end", atEnd && "flex-1 items-end")} style={{ paddingBottom: overlap }} pointerEvents="box-none">
          <View
            className={cn("bg-surface flex-col", portal ? "w-full self-center max-w-2xl pt-0" : webParity ? "px-4 pt-0" : "px-5 pt-3", atEnd ? "h-full w-full max-w-xl border-l border-line" : "rounded-t-card", !backdrop && "border-t border-line shadow-2xl", className)}
            style={{
              maxHeight: atEnd ? windowHeight - keyboardHeight : maxSheetHeight,
              // The keyboard covers the home indicator, so its inset is only needed without one.
              paddingBottom: keyboardHeight > 0 ? 12 : Math.max(16, insets.bottom),
            }}
          >
            {!atEnd && !portal && !webParity && <View className="mb-2 h-1.5 w-12 self-center rounded-full bg-line-strong/60" />}
            <View className={cn("flex-row items-center justify-between border-b border-line/40", portal ? "p-4" : webParity ? "py-2" : "pb-2")}>
              <View className="min-w-0 flex-1 mr-2">
                <Text className={cn("font-semibold text-navy-900", webParity ? "text-base" : "text-lg")}>{title}</Text>
                {description ? <Text className="mt-0.5 text-xs text-text-secondary leading-snug">{description}</Text> : null}
              </View>
              {dismissable ? <CloseButton onPress={() => onOpenChange(false)} /> : null}
            </View>
            {children ? (
              <ScrollView
                ref={errorScroll?.scrollRef}
                scrollEnabled={scrollEnabled}
                className={portal || webParity ? undefined : "mt-3"}
                // Padding goes on the content: on the frame, a phone leaves it out of the scroll
                // range and the last button is cut off at the bottom.
                contentContainerClassName={portal ? "px-2 pt-2" : webParity ? "pb-4 pt-2" : undefined}
                style={atEnd ? { flex: 1 } : { flexShrink: 1 }}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                <ErrorScrollScope scroll={errorScroll ?? null}>{children}</ErrorScrollScope>
                {scrollFooter ? actions : null}
              </ScrollView>
            ) : null}
            {scrollFooter && children ? null : actions}
          </View>
        </View>
      </View>
    </Modal>
  );
}
