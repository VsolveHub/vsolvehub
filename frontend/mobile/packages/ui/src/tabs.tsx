import { Pressable, View } from "react-native";

import { cn } from "./cn";
import { Text } from "./text";

export interface TabItem<K extends string = string> {
  key: K;
  label: string;
  count?: number;
}

export interface TabsProps<K extends string> {
  items: readonly TabItem<K>[];
  selected: K;
  onSelect: (key: K) => void;
  /** What the tabs choose between, for screen readers: "Booking status". */
  label: string;
  className?: string;
}

/**
 * Underlined tabs that always fit across the screen. Each tab starts at its own width and shares
 * what is left; on a narrow phone with large text a label wraps onto a second line instead of
 * the last tab sliding off the edge.
 */
export function Tabs<K extends string>({ items, selected, onSelect, label, className }: TabsProps<K>) {
  return (
    <View accessibilityRole="tablist" accessibilityLabel={label} className={cn("flex-row border-b border-line", className)}>
      {items.map((item) => {
        const active = item.key === selected;
        return (
          <Pressable
            key={item.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={item.count === undefined ? item.label : `${item.label} ${item.count}`}
            onPress={() => onSelect(item.key)}
            className={cn(
              "min-h-touch-lg shrink grow basis-auto items-center justify-center border-b-2 px-1.5 pb-2.5 pt-1.5",
              active ? "border-action" : "border-transparent",
            )}
          >
            <Text
              className={cn("text-center text-sm", active ? "font-extrabold text-text" : "font-semibold text-text-secondary")}
            >
              {item.label}
              {item.count === undefined ? null : (
                <>
                  {" "}
                  <Text
                    className={cn(
                      "text-sm tabular-nums",
                      active ? "font-extrabold text-text" : "font-bold text-text-secondary",
                    )}
                  >
                    {item.count}
                  </Text>
                </>
              )}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
