// The pieces the vehicle screens are made of (approved V3 preview, partner side). What the shared
// rides kit already draws the same way comes from there, so the two parts of the app look alike.
import { friendlyErrorMessage } from "@vsolve/query/native";
import type { Tone, Vehicle } from "@vsolve/query/vehicle-listing";
import { usePartnerVehicle } from "@vsolve/query/vehicle-listing-api";
import { PARTNER_BOOKINGS_PATH } from "@vsolve/query/partner-vehicle-booking";
import { getApiClient } from "@vsolve/mobile-core";
import {
  COLOR_TOKENS,
  ErrorScrollScope,
  ErrorState,
  Input,
  PALETTE,
  Select,
  Sheet,
  Skeleton,
  Text,
  cn,
  useFieldContext,
  useT,
  type ErrorScroll,
  type InputProps,
  type SelectProps,
} from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import {
  ArrowLeft,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Headset,
  Info,
  MessageCircle,
  Phone,
  Wrench,
  type LucideIcon,
} from "lucide-react-native";
import { useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { BackHandler, KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { handleFocusedBack } from "@/features/session/focused-back";
import { safeBack } from "@/features/session/safe-back";
import {
  Arrow,
  CarPhoto,
  HeaderButton,
  Heading,
  INPUT,
  IconDisk,
  Links,
  Pair,
  Row,
  Small,
  Tag,
  type Tone as LookTone,
} from "@/features/shared-rides/kit";
import { openSupportCall, openSupportWhatsApp } from "@/features/support/contact";

export { Action, Arrow, Between, CarPhoto, CheckRow, DarkPanel, HeaderButton, IconDisk, Outline, Pair, Panel, Result, RoundButton, Rule, Small, Tag, Title } from "@/features/shared-rides/kit";

// Screens ------------------------------------------------------------------------------------------

/** A screen under its own header, with its main action held at the bottom. */
export function VehicleScreen({
  title,
  header,
  step,
  footer,
  tight = false,
  aboveDock = false,
  errorScroll,
  refreshing = false,
  onRefresh,
  onBack,
  children,
}: {
  title: string;
  /** In place of the title bar (the dashboard's brand header). */
  header?: ReactNode;
  /** 1 to 3 while something with three steps is being done. */
  step?: number;
  /** The screen's one main action, held at the bottom. A quieter choice goes above it. */
  footer?: ReactNode;
  /** The dashboard's closer spacing. */
  tight?: boolean;
  /** The screen keeps the bottom navigation, which already leaves room for the home bar. */
  aboveDock?: boolean;
  /** A form's own, so it can go to its first problem. */
  errorScroll?: ErrorScroll;
  refreshing?: boolean;
  onRefresh?: () => void;
  /** A view inside a page goes back to that page, not to the one before it. */
  onBack?: () => void;
  children: ReactNode;
}) {
  const t = useT();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  useEffect(() => {
    if (!onBack) return;
    const pressed = BackHandler.addEventListener("hardwareBackPress", () => {
      onBack();
      return true;
    });
    return () => pressed.remove();
  }, [onBack]);
  const bottom = aboveDock ? 0 : insets.bottom;
  const body = (
    <View className={cn("w-full max-w-3xl self-center px-4", tight ? "gap-3 pt-3.5" : "gap-3.5 pt-4")}>
      {step ? <StepBar step={step} /> : null}
      {children}
    </View>
  );
  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: COLOR_TOKENS.canvas }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <View style={{ paddingTop: insets.top }} className="border-b border-warm-100 bg-surface">
        {header ?? (
          <View className="min-h-14 flex-row items-center gap-1.5 px-2.5 py-1">
            <HeaderButton
              label={t("common.goBack")}
              icon={ArrowLeft}
              onPress={onBack ?? (() => handleFocusedBack(() => safeBack(router)))}
            />
            <Text
              accessibilityRole="header"
              className="min-w-0 flex-1 text-lg font-extrabold leading-6 tracking-[-0.5px] text-text"
            >
              {title}
            </Text>
            <HelpButton />
          </View>
        )}
      </View>
      <ScrollView
        ref={errorScroll?.scrollRef}
        className="flex-1"
        contentContainerStyle={{ paddingBottom: footer || aboveDock ? 22 : bottom + 22 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} /> : undefined
        }
      >
        {errorScroll ? <ErrorScrollScope scroll={errorScroll}>{body}</ErrorScrollScope> : body}
      </ScrollView>
      {footer ? (
        <View
          className="border-t border-line bg-surface px-4 pt-2.5"
          style={{ paddingBottom: Math.max(12, bottom) }}
        >
          <View className="w-full max-w-3xl gap-[5px] self-center">{footer}</View>
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

const STEPS = 3;

function StepBar({ step }: { step: number }) {
  const t = useT();
  return (
    <View className="flex-row items-center gap-3">
      <Text className="text-sm font-bold text-text-link">{t("vehicles.step", { step, total: STEPS })}</Text>
      <View className="h-[5px] flex-1 overflow-hidden rounded-full bg-warm-200">
        <View className="h-full rounded-full bg-navy-700" style={{ width: `${(100 * step) / STEPS}%` }} />
      </View>
    </View>
  );
}

/** The headset on every vehicle screen: call, write, or see the rentals that are out. */
export function HelpButton() {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <HeaderButton label={t("vehicles.v3.help")} icon={Headset} onPress={() => setOpen(true)} />
      {open ? (
        <VehicleSheet open onClose={() => setOpen(false)} title={t("vehicles.v3.help")}>
          <Links>
            {[
              <Row key="call" icon={Phone} title={t("vehicles.v3.callSupport")} end={<Arrow />} onPress={openSupportCall} />,
              <Row
                key="chat"
                icon={MessageCircle}
                title={t("vehicles.v3.chatSupport")}
                end={<Arrow />}
                onPress={() => openSupportWhatsApp("Hi, I need help with a vehicle rental.")}
              />,
              <Row
                key="road"
                icon={Wrench}
                title={t("vehicles.road.help.title")}
                end={<Arrow />}
                onPress={() => {
                  setOpen(false);
                  router.push(`${PARTNER_BOOKINGS_PATH}?tab=active` as never);
                }}
              />,
            ]}
          </Links>
        </VehicleSheet>
      ) : null}
    </>
  );
}

/** A bottom sheet with the screens' own spacing. A quieter choice goes above the main one. */
export function VehicleSheet({
  open,
  title,
  footer,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  footer?: ReactNode;
  onClose: () => void;
  children?: ReactNode;
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => (next ? undefined : onClose())}
      title={title}
      className="rounded-t-3xl px-4"
      footer={footer ? <View className="gap-[5px]">{footer}</View> : undefined}
    >
      <View className="gap-3.5 pb-3">{children}</View>
    </Sheet>
  );
}

/** Loads one vehicle and shows the screen only with it. */
export function WithVehicle({
  vehicleId,
  title,
  children,
}: {
  vehicleId: string;
  /** The header while it loads. */
  title: string;
  children: (vehicle: Vehicle) => ReactNode;
}) {
  const vehicle = usePartnerVehicle(getApiClient(), vehicleId);
  if (vehicle.data) return children(vehicle.data);
  if (vehicle.isPending) return <VehicleLoading title={title} />;
  return <VehicleFailed title={title} error={vehicle.error} onRetry={() => void vehicle.refetch()} />;
}

export function VehicleLoading({ title, label }: { title: string; label?: string }) {
  return (
    <VehicleScreen title={title}>
      <LoadingCards label={label} />
    </VehicleScreen>
  );
}

/** Where cards are about to be. */
export function LoadingCards({ label }: { label?: string }) {
  const t = useT();
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label ?? t("vehicles.loading")} className="gap-3.5">
      <Skeleton className="h-8 w-2/3" />
      <Skeleton className="h-40 w-full rounded-[18px]" />
      <Skeleton className="h-28 w-full rounded-[18px]" />
    </View>
  );
}

export function VehicleFailed({
  title,
  heading,
  error,
  onRetry,
}: {
  title: string;
  heading?: string;
  error: unknown;
  onRetry: () => void;
}) {
  const t = useT();
  return (
    <VehicleScreen title={title}>
      <ErrorState
        title={heading ?? t("vehicles.loadOneFailed")}
        message={friendlyErrorMessage(error, t("vehicles.nothingChanged"))}
        actionLabel={t("vehicles.retry")}
        onAction={onRetry}
      />
    </VehicleScreen>
  );
}

// Cards --------------------------------------------------------------------------------------------

/** A card's title, and what stands against it. */
export function PanelTitle({ children, end }: { children: ReactNode; end?: ReactNode }) {
  return (
    <View className="flex-row items-center justify-between gap-2.5">
      <View className="min-w-0 flex-1">
        <Heading>{children}</Heading>
      </View>
      {end}
    </View>
  );
}

const LOOK: Record<Tone, LookTone | "plain"> = {
  success: "good",
  warning: "warn",
  danger: "bad",
  info: "info",
  neutral: "plain",
};

/** A state in a word, in its colour. */
export function StateTag({ tone, label, icon }: { tone: Tone; label: string; icon?: LucideIcon }) {
  return (
    <View className="shrink-0">
      <Tag tone={LOOK[tone]} label={label} {...(icon ? { icon } : {})} />
    </View>
  );
}

const NOTE_SURFACE: Record<Tone, string> = {
  success: "bg-success-surface",
  warning: "bg-warning-surface",
  danger: "bg-danger-surface",
  info: "bg-info-surface",
  neutral: "bg-surface-sunken",
};
const NOTE_INK: Record<Tone, string> = {
  success: "text-success-text",
  warning: "text-warning-text",
  danger: "text-danger-text",
  info: "text-info-text",
  neutral: "text-text",
};
const NOTE_ICON: Record<Tone, string> = {
  success: COLOR_TOKENS.successText,
  warning: COLOR_TOKENS.warningText,
  danger: COLOR_TOKENS.dangerText,
  info: COLOR_TOKENS.infoText,
  neutral: COLOR_TOKENS.text,
};

export function Note({
  tone = "info",
  icon,
  alert = false,
  title,
  children,
}: {
  tone?: Tone;
  icon?: LucideIcon;
  /** Read out at once: something the partner just did went wrong. */
  alert?: boolean;
  title?: string;
  children: ReactNode;
}) {
  const Icon = icon ?? (tone === "success" ? CircleCheck : tone === "info" ? Info : CircleAlert);
  return (
    <View
      accessibilityRole={alert ? "alert" : undefined}
      accessibilityLiveRegion={alert ? "polite" : undefined}
      className={cn("flex-row items-start gap-2.5 rounded-[14px] p-[13px]", NOTE_SURFACE[tone])}
    >
      <Icon size={21} strokeWidth={1.85} color={NOTE_ICON[tone]} />
      <View className="min-w-0 flex-1">
        {title ? <Text className={cn("text-sm font-bold", NOTE_INK[tone])}>{title}</Text> : null}
        <Text className={cn("text-sm leading-[21px]", NOTE_INK[tone])}>{children}</Text>
      </View>
    </View>
  );
}

/** One fact: its name, and its value on the right. The last line of a price is `strong`. */
export function AmountLine({
  label,
  value,
  end,
  strong = false,
  ruled = false,
}: {
  label: string;
  value?: string;
  /** In place of a value in words. */
  end?: ReactNode;
  strong?: boolean;
  /** A line above it, as the total under its parts has. */
  ruled?: boolean;
}) {
  return (
    <View
      className={cn(
        "flex-row justify-between gap-3",
        end ? "items-center" : "items-baseline",
        ruled && "border-t border-line pt-3",
      )}
    >
      <Text className={cn("min-w-0 shrink text-sm", strong ? "font-bold text-text" : "text-text-secondary")}>
        {label}
      </Text>
      {end ?? (
        <Text
          className={cn(
            "min-w-0 shrink text-right tabular-nums text-text",
            strong ? "text-xl font-extrabold tracking-[-0.8px]" : "text-sm font-bold",
          )}
        >
          {value}
        </Text>
      )}
    </View>
  );
}

export function VehicleHead({ vehicle, detail, end }: { vehicle: Vehicle; detail?: string; end?: ReactNode }) {
  return (
    <View className="flex-row items-center gap-2.5">
      <CarPhoto url={vehicle.photos[0]?.url ?? null} />
      <Pair title={vehicle.title} detail={detail ?? vehicle.registration_number} />
      {end}
    </View>
  );
}

/** A row that opens another page. */
export function RowLink({
  href,
  icon,
  title,
  detail,
  first = false,
}: {
  href: string;
  icon: LucideIcon;
  title: string;
  detail?: string;
  /** The first row has no line above it. */
  first?: boolean;
}) {
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => router.push(href as never)}
      className={cn(
        "min-h-touch-lg flex-row items-center gap-3 active:opacity-70",
        !first && "border-t border-warm-100 pt-2.5",
      )}
    >
      <IconDisk icon={icon} />
      <Pair large title={title} detail={detail} />
      <ChevronRight size={20} strokeWidth={1.85} color={COLOR_TOKENS.textLink} />
    </Pressable>
  );
}

/** An icon, a title and a line under it. It opens something only with `onPress`. */
export function InfoRow({
  icon,
  title,
  detail,
  tone,
  end,
  onPress,
}: {
  icon: LucideIcon;
  title: string;
  detail?: string;
  tone?: "info" | "warn" | "bad";
  end?: ReactNode;
  onPress?: () => void;
}) {
  return (
    <Row
      icon={icon}
      title={title}
      {...(detail ? { detail } : {})}
      {...(tone ? { tone } : {})}
      end={end ?? (onPress ? <Arrow /> : undefined)}
      {...(onPress ? { onPress } : {})}
    />
  );
}

/** A quiet choice in words, centred where it stands on a line of its own. */
export function TextAction({
  label,
  name,
  icon: Icon,
  tone = "link",
  disabled = false,
  onPress,
}: {
  label: string;
  name?: string;
  icon?: LucideIcon;
  tone?: "link" | "danger";
  disabled?: boolean;
  onPress: () => void;
}) {
  const danger = tone === "danger";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name ?? label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      className={cn(
        "min-h-touch flex-row items-center justify-center gap-1.5 active:opacity-70",
        disabled && "opacity-50",
      )}
    >
      {Icon ? (
        <Icon size={20} strokeWidth={1.85} color={danger ? COLOR_TOKENS.dangerText : COLOR_TOKENS.textLink} />
      ) : null}
      <Text className={cn("shrink text-sm font-bold", danger ? "text-danger-text" : "text-text-link")}>{label}</Text>
    </Pressable>
  );
}

/** Where a list would be: an icon, one sentence, and what to do about it. */
export function EmptyList({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children?: ReactNode }) {
  return (
    <View className="items-center gap-[18px] py-[38px]">
      <View className="size-[68px] items-center justify-center rounded-full bg-info-surface">
        <Icon size={32} strokeWidth={1.85} color={COLOR_TOKENS.infoText} />
      </View>
      <Text accessibilityRole="header" className="text-center text-lg font-extrabold leading-6 tracking-[-0.6px] text-text">
        {title}
      </Text>
      {children ? <View className="min-w-[160px]">{children}</View> : null}
    </View>
  );
}

// Choices ------------------------------------------------------------------------------------------

type Options<Value extends string> = readonly { value: Value; label: string }[];

function Chip({ label, on, small = false, className, onPress }: { label: string; on: boolean; small?: boolean; className?: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      onPress={onPress}
      className={cn(
        "min-h-touch min-w-touch items-center justify-center rounded-xl border py-2",
        on ? "border-navy-700 bg-navy-700" : "border-line bg-surface active:bg-surface-hover",
        className,
      )}
    >
      <Text className={cn("text-center font-bold", small ? "text-xs" : "text-sm", on ? "text-text-inverse" : "text-text")}>
        {label}
      </Text>
    </Pressable>
  );
}

/** One of a few short answers, side by side. */
export function Choices<Value extends string>({
  label,
  options,
  value,
  onChange,
  equal = false,
}: {
  label: string;
  options: Options<Value>;
  value: Value;
  onChange: (value: Value) => void;
  /** Share the row equally instead of wrapping. */
  equal?: boolean;
}) {
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      className={cn("flex-row gap-[7px]", !equal && "flex-wrap")}
    >
      {options.map((option) => (
        <Chip
          key={option.value}
          label={option.label}
          on={option.value === value}
          onPress={() => onChange(option.value)}
          className={equal ? "flex-1 px-1" : "px-3"}
        />
      ))}
    </View>
  );
}

const TABS_A_ROW = 3;

/** A list's views: three in a row, and the rest sharing the next one. */
export function Tabs<Value extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Options<Value>;
  value: Value;
  onChange: (value: Value) => void;
}) {
  const rows = [options.slice(0, TABS_A_ROW), options.slice(TABS_A_ROW)];
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} className="gap-1.5">
      {rows.map((row, at) => (
        <View key={at} className="flex-row gap-1.5">
          {row.map((option) => (
            <Chip
              key={option.value}
              small
              label={option.label}
              on={option.value === value}
              onPress={() => onChange(option.value)}
              className="flex-1 px-1"
            />
          ))}
        </View>
      ))}
    </View>
  );
}

export function SwitchRow({
  label,
  name,
  hint,
  on,
  disabled = false,
  onChange,
}: {
  label: string;
  /** What a screen reader says, when the label alone does not say which vehicle. */
  name?: string;
  hint?: string;
  on: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={name ?? label}
      accessibilityHint={hint}
      accessibilityState={{ checked: on, disabled }}
      disabled={disabled}
      onPress={() => onChange(!on)}
      className={cn("min-h-touch flex-row items-center justify-between gap-3 active:opacity-70", disabled && "opacity-60")}
    >
      <View className="min-w-0 shrink">
        <Text className="text-sm font-bold text-text">{label}</Text>
        {hint ? <Small>{hint}</Small> : null}
      </View>
      <View className={cn("h-[26px] w-11 justify-center rounded-full px-[3px]", on ? "bg-navy-700" : "bg-warm-300")}>
        <View className={cn("size-5 rounded-full bg-surface", on && "self-end")} />
      </View>
    </Pressable>
  );
}

// Fields -------------------------------------------------------------------------------------------

/** The form's two-column grid, and half of it. */
export const Grid = ({ children }: { children: ReactNode }) => (
  <View className="-mx-1.5 flex-row flex-wrap gap-y-3">{children}</View>
);
export const Half = ({ children }: { children: ReactNode }) => <View className="w-1/2 px-1.5">{children}</View>;
export const Whole = ({ children }: { children: ReactNode }) => <View className="w-full px-1.5">{children}</View>;

const wrong = (invalid: boolean | undefined) => invalid && "border-danger-text bg-danger-surface";

export function TextBox({ className, ...props }: InputProps) {
  const field = useFieldContext();
  return <Input {...props} className={cn(INPUT, wrong(field?.invalid), className)} />;
}

export function PickBox(props: Omit<SelectProps, "className" | "textClassName">) {
  const field = useFieldContext();
  return (
    <Select
      {...props}
      className={cn("min-h-touch-lg rounded-xl border-warm-300", wrong(field?.invalid))}
      textClassName="text-sm font-medium"
    />
  );
}

/** Four boxes over one field, so a code can be typed, pasted or read out as one. */
export function CodeBoxes({
  length,
  invalid,
  ...input
}: { length: number; invalid: boolean } & Pick<
  ComponentProps<typeof Input>,
  "value" | "onChangeText" | "accessibilityLabel" | "editable" | "onSubmitEditing"
>) {
  const code = input.value ?? "";
  return (
    <View className="self-center">
      <View className="flex-row justify-center gap-2.5" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {Array.from({ length }, (_, at) => (
          <View
            key={at}
            className={cn(
              "h-16 w-[55px] items-center justify-center rounded-[14px] border bg-surface",
              invalid ? "border-danger-text" : at === code.length ? "border-2 border-navy-700" : "border-warm-300",
            )}
          >
            <Text className="text-2xl font-extrabold text-text">{code[at] ?? ""}</Text>
          </View>
        ))}
      </View>
      <Input
        {...input}
        autoFocus
        caretHidden
        keyboardType="number-pad"
        autoComplete="off"
        maxLength={length}
        className="absolute inset-0 border-0 bg-transparent text-transparent"
        style={{ opacity: 0.02, height: 64 }}
      />
    </View>
  );
}

/** A dashed box to add one file or photo. */
export function UploadBox({
  icon: Icon,
  title,
  detail,
  disabled = false,
  children,
  onPress,
}: {
  icon: LucideIcon;
  title: string;
  detail?: string;
  disabled?: boolean;
  /** What was added, in place of the icon. */
  children?: ReactNode;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{ borderStyle: "dashed", borderColor: PALETTE.navy[300] }}
      className="min-h-[90px] flex-row items-center justify-center gap-3 rounded-[14px] border bg-info-surface/50 p-3.5 active:opacity-70"
    >
      {children ?? <Icon size={32} strokeWidth={1.6} color={COLOR_TOKENS.textLink} />}
      <View className="shrink">
        <Text className="text-sm font-extrabold tracking-[-0.4px] text-text">{title}</Text>
        {detail ? <Small>{detail}</Small> : null}
      </View>
    </Pressable>
  );
}

/** `YYYY-MM-DD` in India (UTC+5:30, no daylight saving). */
export function todayInIndia(now = Date.now()): string {
  return new Date(now + 5.5 * 3_600_000).toISOString().slice(0, 10);
}
