// Ported from frontend/packages/ui/src/button.tsx
import { useState, type ReactNode } from "react";
import { Pressable, View, type PressableProps } from "react-native";

import { cn } from "./cn";
import { Spinner } from "./spinner";
import { Text, fitScale, fluidTextStyle, useFluidType, useMaxFontScale } from "./text";

type Variant = "primary" | "secondary" | "outline" | "ghost" | "danger" | "accent";
type Size = "sm" | "md" | "lg" | "xl";

export interface ButtonProps extends Omit<PressableProps, "children" | "disabled"> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  loadingLabel?: string;
  icon?: ReactNode;
  block?: boolean;
  disabled?: boolean;
  className?: string;
  /** The label's size, when it is not the button's: the Rides' main buttons are xl with an lg label. */
  labelSize?: Size;
  /** Web call sites use onClick. Mapped to press. */
  onClick?: () => void;
  children: ReactNode;
}

const PRIMARY = cn(
  "bg-action",
  "active:bg-action-active",
  "disabled:bg-warm-200",
);

const variants: Record<Variant, string> = {
  primary: PRIMARY,
  accent: PRIMARY,
  secondary: "bg-action-secondary active:bg-navy-900 disabled:bg-warm-200",
  outline: "border border-line-strong bg-surface active:bg-surface-sunken disabled:border-line",
  ghost: "active:bg-navy-100",
  danger: "bg-danger-text active:bg-[#7a1a14] disabled:bg-warm-200",
};

const labelTone: Record<Variant, string> = {
  primary: "text-action-text",
  accent: "text-action-text",
  secondary: "text-action-secondary-text",
  outline: "text-text",
  ghost: "text-text-link",
  danger: "text-text-inverse",
};

// A minimum height, not a fixed one: a one-line label gives the same 36/44/48 as before, and a
// label that needs two lines on a narrow phone with large text grows the button instead of
// spilling out of it.
const sizes: Record<Size, string> = {
  sm: "min-h-9 px-3.5 py-2",
  md: "min-h-11 px-5 py-2.5",
  lg: "min-h-12 px-7 py-3",
  // The one main action of a screen people use on the move (the Partner app's Accept).
  xl: "min-h-cta px-7 py-3.5",
};

const LABEL_CLASSES: Record<Size, string> = {
  sm: "text-xs font-semibold",
  md: "text-sm font-semibold",
  lg: "text-base font-bold",
  xl: "text-lg font-bold",
};

/** Each size's padding on one side (`sizes`), and an icon's room beside the label (`gap-2`). */
const SIDE_PADDING: Record<Size, number> = { sm: 14, md: 20, lg: 28, xl: 28 };
const ICON_ROOM = 28;

/** A label of plain words, or null for one with its own parts. */
function plainLabel(children: ReactNode): string | null {
  if (typeof children === "string" || typeof children === "number") return String(children);
  if (Array.isArray(children) && children.every((part) => typeof part === "string" || typeof part === "number")) {
    return children.join("");
  }
  return null;
}

export function buttonStyles({
  variant = "primary",
  size = "md",
  block = false,
  className,
}: {
  variant?: Variant;
  size?: Size;
  block?: boolean;
  className?: string;
} = {}): string {
  return cn(
    "relative flex-row items-center justify-center rounded-control",
    variants[variant],
    sizes[size],
    block && "w-full",
    className,
  );
}

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  loadingLabel,
  icon,
  block = false,
  className,
  labelSize,
  disabled,
  onClick,
  onPress,
  onLayout,
  children,
  ...props
}: ButtonProps) {
  const isBlocked = disabled === true || loading;
  const ink = isBlocked ? "text-warm-600" : labelTone[variant];
  const labelClasses = cn("shrink text-center", LABEL_CLASSES[labelSize ?? size], ink);
  // Under a FluidType, a label of plain words stays on one line: the phone's large text grows it
  // only while it still fits the button, which is measured (Rides: docs/rides-v3/DECISIONS.md V24).
  const fluid = useFluidType();
  const cap = useMaxFontScale();
  const [width, setWidth] = useState(0);
  const label = fluid ? plainLabel(children) : null;
  let labelScale: number | undefined;
  if (fluid && label !== null) {
    const shown = fluidTextStyle(labelClasses, undefined, fluid)?.fontSize ?? 14;
    const room = width - SIDE_PADDING[size] * 2 - (icon ? ICON_ROOM : 0);
    labelScale = width > 0 ? fitScale(room, shown, label, cap) : 1;
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: isBlocked, busy: loading }}
      accessibilityLabel={loading ? (loadingLabel ?? "Working") : undefined}
      disabled={isBlocked}
      hitSlop={props.hitSlop ?? (size === "sm" ? { top: 8, bottom: 8, left: 6, right: 6 } : undefined)}
      onPress={onPress ?? onClick}
      onLayout={
        labelScale === undefined
          ? onLayout
          : (event) => {
              setWidth(event.nativeEvent.layout.width);
              onLayout?.(event);
            }
      }
      className={cn(buttonStyles({ variant, size, block }), className)}
      {...props}
    >
      {loading ? (
        <View className="absolute inset-0 items-center justify-center">
          <Spinner size={size === "lg" || size === "xl" ? "md" : "sm"} color={variant === "secondary" || variant === "danger" ? "#ffffff" : "#00112e"} />
        </View>
      ) : null}
      {/* `shrink` on both: React Native text in a row does not shrink by default, so a long
          label would run past the button's edge instead of wrapping inside it. */}
      <View className={cn("shrink flex-row items-center gap-2", loading && "opacity-0")}>
        {icon}
        <Text maxFontSizeMultiplier={labelScale} className={labelClasses}>
          {children}
        </Text>
      </View>
    </Pressable>
  );
}
