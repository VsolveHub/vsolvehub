// Ported from frontend/packages/ui/src/select.tsx
import { useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { cn } from "./cn";
import { controlChrome, useFieldContext } from "./field";
import { Sheet } from "./dialog";
import { Text } from "./text";
import { COLOR_TOKENS } from "./tokens";

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps {
  id?: string;
  value?: string;
  defaultValue?: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  textClassName?: string;
  options?: readonly SelectOption[];
  children?: ReactNode;
  presentation?: "sheet" | "dropdown";
  onChange?: (event: { target: { value: string } }) => void;
}

export function Select({
  id,
  value,
  placeholder,
  disabled,
  className,
  textClassName,
  options = [],
  presentation = "sheet",
  onChange,
}: SelectProps) {
  const field = useFieldContext();
  const [open, setOpen] = useState(false);
  const trigger = useRef<ComponentRef<typeof Pressable>>(null);
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const [anchor, setAnchor] = useState({ x: 12, y: screenHeight / 3, width: Math.min(320, screenWidth - 24), height: 44 });
  const selected = options.find((option) => option.value === value);
  const menuHeight = Math.min(options.length * 44 + 2, 264);
  const menuWidth = Math.min(anchor.width, screenWidth - 16);
  const menuLeft = Math.max(8, Math.min(anchor.x, screenWidth - menuWidth - 8));
  const opensAbove = anchor.y + anchor.height + menuHeight + 8 > screenHeight;
  const menuTop = opensAbove ? Math.max(8, anchor.y - menuHeight - 4) : anchor.y + anchor.height + 4;
  return (
    <View>
      <Pressable
        ref={trigger}
        nativeID={id ?? field?.controlId}
        accessibilityRole="button"
        accessibilityState={{ disabled, expanded: open }}
        disabled={disabled}
        onPress={() => {
          if (open) {
            setOpen(false);
            return;
          }
          if (presentation === "dropdown") {
            trigger.current?.measureInWindow((x, y, width, height) => setAnchor({ x, y, width, height }));
          }
          setOpen(true);
        }}
        className={cn(controlChrome, "flex-row items-center justify-between gap-2 py-2.5", field?.invalid && "border-danger-text bg-danger-surface", className)}
      >
        <Text className={cn("min-w-0 flex-1 text-base", selected ? "text-text" : "text-text-muted", textClassName)}>
          {selected?.label ?? placeholder ?? ""}
        </Text>
        <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" pointerEvents="none">
          <Path d="m6 9 6 6 6-6" stroke={COLOR_TOKENS.text} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      </Pressable>
      {presentation === "dropdown" ? (
        <Modal
          visible={open}
          transparent
          animationType="none"
          // Edge to edge, as the app is, so the menu lines up with the field it was measured from.
          statusBarTranslucent
          navigationBarTranslucent
          onRequestClose={() => setOpen(false)}
        >
          <View className="flex-1">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close options"
              onPress={() => setOpen(false)}
              style={StyleSheet.absoluteFill}
            />
            {open ? (
              <View
                testID="select-dropdown"
                className="overflow-hidden rounded-control border border-line bg-surface shadow-lg"
                style={{ position: "absolute", left: menuLeft, top: menuTop, width: menuWidth, maxHeight: menuHeight, elevation: 8 }}
              >
                <ScrollView keyboardShouldPersistTaps="always" nestedScrollEnabled>
                  {options.map((option) => (
                    <Pressable
                      key={option.value}
                      accessibilityRole="button"
                      accessibilityState={{ disabled: option.disabled, selected: option.value === value }}
                      disabled={option.disabled}
                      onPress={() => {
                        onChange?.({ target: { value: option.value } });
                        setOpen(false);
                      }}
                      className="min-h-11 flex-row items-center justify-between border-b border-line px-3 py-2"
                    >
                      <Text className={cn("min-w-0 flex-1 text-sm", option.value === value ? "font-semibold text-text" : "text-text-secondary")}>{option.label}</Text>
                      {option.value === value ? <Text className="text-sm text-action">✓</Text> : null}
                    </Pressable>
                  ))}
                </ScrollView>
              </View>
            ) : null}
          </View>
        </Modal>
      ) : (
        <Sheet open={open} onOpenChange={setOpen} title={placeholder ?? "Choose"}>
          {options.map((option) => (
            <Pressable
              key={option.value}
              accessibilityRole="button"
              disabled={option.disabled}
              onPress={() => {
                onChange?.({ target: { value: option.value } });
                setOpen(false);
              }}
              className="min-h-11 justify-center border-b border-line"
            >
              <Text className={cn("text-base", option.value === value ? "font-semibold text-text" : "text-text-secondary")}>{option.label}</Text>
            </Pressable>
          ))}
        </Sheet>
      )}
    </View>
  );
}
