// Ported from Dialog in frontend/packages/ui/src/dialog.tsx
import { BlurBackdrop, COLOR_TOKENS, Text } from "@vsolve/mobile-ui";
import type { ReactNode } from "react";
import { Modal, Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import Svg, { Path } from "react-native-svg";

/**
 * The website's dialog at its own sizes: centred, 16px from the screen's sides on a phone, with a
 * body that scrolls between a fixed title and footer.
 */
export function CentredDialog({
  open,
  onOpenChange,
  title,
  description,
  footer,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const { width, height } = useWindowDimensions();
  const close = () => onOpenChange(false);

  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
      <View className="flex-1">
        <BlurBackdrop onPress={close} accessibilityLabel="Close dialog backdrop" />
        <View className="flex-1 items-center justify-center px-4" pointerEvents="box-none">
          <View
            className="w-full max-w-lg overflow-hidden rounded-card border border-line/60 bg-surface shadow-2xl"
            style={{ maxHeight: width >= 640 ? height * 0.85 : height - 32 }}
          >
            <View className="shrink-0 flex-row items-start justify-between gap-4 px-5 pb-3 pt-5">
              <View className="min-w-0 flex-1">
                <Text className="text-base font-bold text-text">{title}</Text>
                {description ? <Text className="mt-1 text-sm text-text-secondary">{description}</Text> : null}
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close"
                onPress={close}
                hitSlop={12}
                className="-mr-1 size-8 items-center justify-center rounded-full active:bg-surface-sunken"
              >
                <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={COLOR_TOKENS.textSecondary} strokeWidth={2} strokeLinecap="round">
                  <Path d="M18 6 6 18M6 6l12 12" />
                </Svg>
              </Pressable>
            </View>

            <ScrollView
              style={{ flexShrink: 1 }}
              contentContainerClassName="px-5 py-2"
              keyboardShouldPersistTaps="handled"
            >
              {children}
            </ScrollView>

            {footer ? <View className="shrink-0 border-t border-line px-5 py-4">{footer}</View> : null}
          </View>
        </View>
      </View>
    </Modal>
  );
}
