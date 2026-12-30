import { COLOR_TOKENS, PALETTE, Text, cn, useCompactLayout } from "@vsolve/mobile-ui";
import { Check, Minus, Plus, type LucideIcon } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { Small } from "./rows";
import { pickup } from "./styles";

type Option<Value extends string> = {
  value: Value;
  label: string;
  icon?: LucideIcon;
  disabled?: boolean;
  /** How many are under this choice; read out after its name. */
  count?: number | null;
};

type Choices<Value extends string> = {
  label: string;
  options: readonly Option<Value>[];
  chosen: Value | null;
  onChoose: (value: Value) => void;
};

function ChoicesTrack<Value extends string>({
  label, options, chosen, onChoose, tabs = false,
}: Choices<Value> & { tabs?: boolean }) {
  const compact = useCompactLayout();
  return (
    <View
      accessibilityRole={tabs ? "tablist" : "radiogroup"}
      accessibilityLabel={label}
      className={cn("flex-row flex-wrap gap-1 bg-surface-sunken p-1", pickup.tile)}
    >
      {options.map(({ value, label: name, icon: Icon, disabled, count = null }) => {
        const on = value === chosen;
        return (
          <Pressable
            key={value}
            accessibilityRole={tabs ? "tab" : "radio"}
            accessibilityLabel={count === null ? name : `${name}, ${count}`}
            accessibilityState={tabs ? { selected: on, disabled } : { checked: on, disabled }}
            disabled={disabled}
            onPress={() => onChoose(value)}
            className={cn(
              pickup.touch, "grow flex-row items-center justify-center gap-1.5 rounded-xl px-2 py-2",
              compact ? "basis-24" : "basis-20",
              on ? "bg-navy-700 shadow-sm" : "active:bg-surface",
              disabled && "opacity-50",
            )}
          >
            {Icon ? <Icon size={18} strokeWidth={1.85} color={on ? COLOR_TOKENS.textInverse : COLOR_TOKENS.textLink} /> : null}
            <Text className={cn("shrink text-center text-sm font-bold", on ? pickup.selectedText : "text-text-secondary")}>{name}</Text>
            {count !== null ? (
              <View className={cn("min-h-5 min-w-5 items-center justify-center rounded-full px-1.5", on ? "bg-surface" : "bg-navy-900")}>
                <Text className={cn("text-xs font-bold", on ? "text-text" : "text-text-inverse")}>{count}</Text>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

export function Segments<Value extends string>(props: Choices<Value>) {
  return <ChoicesTrack {...props} />;
}

export function BookingTabs<Value extends string>(props: Choices<Value>) {
  return <ChoicesTrack {...props} tabs />;
}

/** Short answers in a row. `chosen` is null when none is. */
export function Chips<Value extends string>({
  label,
  options,
  chosen,
  onChoose,
  equal = false,
  round = false,
}: {
  label: string;
  options: readonly Option<Value>[];
  chosen: Value | null;
  onChoose: (value: Value) => void;
  equal?: boolean;
  round?: boolean;
}) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} className="flex-row flex-wrap gap-1.5">
      {options.map((option) => {
        const on = option.value === chosen;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: on, disabled: option.disabled }}
            disabled={option.disabled}
            onPress={() => onChoose(option.value)}
            className={cn(
              "min-h-touch min-w-touch items-center justify-center border py-2",
              equal ? "basis-20 grow px-1" : "px-3.5",
              round ? "rounded-full" : pickup.tile,
              option.disabled && "opacity-50",
              on ? pickup.selected : pickup.idleCard,
            )}
          >
            <Text className={cn("shrink text-center text-sm font-semibold", on ? pickup.selectedText : "text-text")}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Toggle({
  label,
  detail,
  on,
  onChange,
  small = false,
}: {
  label: string;
  detail?: string;
  /** Under a titled row, where the label should not compete with it. */
  small?: boolean;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: on }}
      onPress={() => onChange(!on)}
      className="min-h-touch-lg flex-row items-center gap-3 active:opacity-70"
    >
      <View className="min-w-0 flex-1">
        <Text className={cn("text-text", small ? "text-sm font-bold" : "text-base font-semibold")}>{label}</Text>
        {detail ? <Small>{detail}</Small> : null}
      </View>
      <View className={cn("h-7 w-12 justify-center rounded-full px-0.5", on ? "bg-navy-700" : "bg-warm-300")}>
        <View className={cn("size-6 rounded-full bg-surface shadow-sm", on && "self-end")} />
      </View>
    </Pressable>
  );
}

export function CheckRow({
  label,
  detail,
  on,
  onChange,
  problem,
}: {
  label: string;
  detail?: string;
  on: boolean;
  onChange: (on: boolean) => void;
  problem?: string;
}) {
  return (
    <View>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={label}
        accessibilityState={{ checked: on }}
        onPress={() => onChange(!on)}
        className="min-h-touch flex-row items-center gap-3 active:opacity-70"
      >
        <View
          className={cn(
            "size-6 items-center justify-center rounded-md border-2",
            on ? "border-navy-700 bg-navy-700" : problem ? "border-danger-text" : "border-line-strong",
          )}
        >
          {on ? <Check size={16} strokeWidth={3} color={PALETTE.warm[0]} /> : null}
        </View>
        <View className="min-w-0 flex-1">
          <Text className="text-base font-medium text-text">{label}</Text>
          {detail ? <Small>{detail}</Small> : null}
        </View>
      </Pressable>
      {problem ? (
        <Text accessibilityRole="alert" className="text-sm text-danger-text">
          {problem}
        </Text>
      ) : null}
    </View>
  );
}

/** One answer from a list. */
export function PickRow({ label, detail, on, onPress }: { label: string; detail?: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      onPress={onPress}
      className="min-h-touch flex-row items-center gap-3 active:opacity-70"
    >
      <View className="min-w-0 flex-1">
        <Text className={cn("text-base text-text", on ? "font-bold" : "font-medium")}>{label}</Text>
        {detail ? <Small>{detail}</Small> : null}
      </View>
      <View className={cn("size-6 items-center justify-center rounded-full border-2", on ? "border-navy-700" : "border-line-strong")}>
        {on ? <View className="size-3 rounded-full bg-navy-700" /> : null}
      </View>
    </Pressable>
  );
}

export function Counter({
  label,
  value,
  min = 1,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const step = (by: 1 | -1, Icon: LucideIcon, name: string) => {
    const off = by < 0 ? value <= min : value >= max;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={name}
        accessibilityState={{ disabled: off }}
        disabled={off}
        onPress={() => onChange(value + by)}
        className={cn("size-11 items-center justify-center rounded-full bg-info-surface active:opacity-70", off && "opacity-40")}
      >
        <Icon size={20} color={COLOR_TOKENS.textLink} />
      </Pressable>
    );
  };
  return (
    <View className="shrink-0 flex-row items-center gap-2">
      {step(-1, Minus, `Fewer ${label}`)}
      <Text accessibilityLiveRegion="polite" className="min-w-6 text-center text-lg font-bold tabular-nums text-text">
        {value}
      </Text>
      {step(1, Plus, `More ${label}`)}
    </View>
  );
}
