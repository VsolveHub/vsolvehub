// Ported from frontend/apps/customer/features/project-request/view/parts/option-tiles.tsx
import { COLOR_TOKENS, Text } from "@vsolve/mobile-ui";
import type { LucideIcon } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { GridRows } from "@/features/booking/view/parts/grid-rows";

/**
 * Picture-first choices: an icon, a label and at most one line under it. Single-select is a
 * radio group, multi-select a group of checkboxes; the tile is the same either way.
 */
export interface OptionTileItem {
  value: string;
  label: string;
  description?: string;
  /** Null renders a monogram rather than a wrong pictogram. */
  icon: LucideIcon | null;
}

interface OptionTilesBaseProps {
  label: string;
  name: string;
  options: readonly OptionTileItem[];
  columns?: 2 | 3;
}

export interface SingleOptionTilesProps extends OptionTilesBaseProps {
  value: string | null;
  onChange: (value: string) => void;
  values?: undefined;
  onToggle?: undefined;
}

export interface MultiOptionTilesProps extends OptionTilesBaseProps {
  values: readonly string[];
  onToggle: (value: string) => void;
  value?: undefined;
  onChange?: undefined;
}

export type OptionTilesProps = SingleOptionTilesProps | MultiOptionTilesProps;

/** `text-action-secondary-text` and `text-text-secondary`, for the icon glyph. */
const ICON_ON = COLOR_TOKENS.white;
const ICON_OFF = COLOR_TOKENS.textSecondary;

export function OptionTiles(props: OptionTilesProps) {
  const { label, options, columns = 2 } = props;
  const multiple = props.values !== undefined;

  return (
    <View accessibilityRole={multiple ? undefined : "radiogroup"} accessibilityLabel={label}>
      <GridRows columns={columns}>
        {options.map((option) => {
          const checked = multiple
            ? props.values.includes(option.value)
            : props.value === option.value;
          const Icon = option.icon;

          return (
            <Pressable
              key={option.value}
              accessibilityRole={multiple ? "checkbox" : "radio"}
              accessibilityLabel={option.label}
              accessibilityHint={option.description}
              accessibilityState={{ checked }}
              onPress={() =>
                multiple ? props.onToggle(option.value) : props.onChange(option.value)
              }
              // The selected border thickens by a pixel and the padding loses one, so choosing
              // does not resize the tile and shift the grid.
              className={`flex-1 items-start gap-2 rounded-[14px] bg-surface ${
                checked
                  ? "border-2 border-action-secondary p-[11px]"
                  : "border border-line p-3 active:bg-surface-hover"
              }`}
            >
              <View
                className={`h-10 w-10 items-center justify-center rounded-[11px] ${
                  checked ? "bg-action-secondary" : "bg-surface-sunken"
                }`}
              >
                {Icon !== null ? (
                  <Icon size={20} strokeWidth={2} color={checked ? ICON_ON : ICON_OFF} />
                ) : (
                  <Text
                    className={`text-base font-bold ${
                      checked ? "text-action-secondary-text" : "text-text-secondary"
                    }`}
                  >
                    {monogram(option.label)}
                  </Text>
                )}
              </View>

              <View className="min-w-0">
                <Text
                  className={`text-sm leading-[18px] text-text ${
                    checked ? "font-bold" : "font-semibold"
                  }`}
                >
                  {option.label}
                </Text>
                {option.description !== undefined ? (
                  <Text className="mt-0.5 text-xs leading-4 text-text-muted">
                    {option.description}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </GridRows>
    </View>
  );
}

function monogram(label: string): string {
  const letter = label.trim().charAt(0);
  return letter === "" ? "•" : letter.toUpperCase();
}
