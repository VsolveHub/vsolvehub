// Ported from frontend/packages/ui/src/{button,input,select}.tsx for Stays visual parity.
import { buttonStyles, Card as BaseCard, Input as BaseInput, Sheet, Spinner, Text, COLOR_TOKENS, cn, useFieldContext, useT, type BadgeProps, type ButtonProps, type CardProps, type InputProps, type SelectProps } from "@vsolve/mobile-ui";
import { ArrowLeft, ChevronDown } from "lucide-react-native";
import { useRouter } from "expo-router";
import { Children, createElement, useState } from "react";
import { Platform, Pressable, View } from "react-native";

export function Button({ contentGap, size = "md", variant = "primary", className, style, children, icon, loading = false, loadingLabel, disabled, onClick, onPress, block, ...props }: ButtonProps & { contentGap?: number }) {
  const chrome = size === "sm" ? "min-h-9 px-3.5 py-1.5" : size === "md" ? "min-h-11 px-5 py-2" : "min-h-12 px-7 py-2.5";
  const blocked = disabled || loading;
  const tone = blocked ? "text-text-muted" : variant === "secondary" ? "text-action-secondary-text" : variant === "danger" ? "text-text-inverse" : variant === "ghost" ? "text-text-link" : "text-text";
  const fontSize = size === "sm" ? 12 : size === "md" ? 14 : 16;
  return <Pressable {...props} accessibilityRole="button" accessibilityState={{ disabled: blocked, busy: loading, ...props.accessibilityState }} disabled={blocked} onPress={onPress ?? onClick} style={[{ minHeight: size === "sm" ? 36 : size === "md" ? 44 : 48, paddingHorizontal: size === "sm" ? 14 : size === "md" ? 20 : 28, paddingVertical: size === "sm" ? 6 : size === "md" ? 8 : 10 }, typeof style === "function" ? undefined : style]} className={cn(buttonStyles({ size, variant, block }), chrome, variant === "primary" || variant === "secondary" ? "shadow-sm" : variant === "outline" ? "shadow-2xs" : undefined, className)}>{loading && <View className="absolute inset-0 items-center justify-center"><Spinner size="sm" /><Text className="sr-only">{loadingLabel}</Text></View>}<View style={contentGap === undefined ? undefined : { gap: contentGap }} className={cn("min-w-0 shrink flex-row items-center justify-center gap-2", loading && "opacity-0")}>{icon}{Children.toArray(children).map((child, i) => typeof child === "string" || typeof child === "number" ? <Text key={i} style={{ fontSize, lineHeight: fontSize * 1.375 }} className={cn("min-w-0 shrink text-center font-semibold", size === "sm" ? "tracking-wide" : "tracking-tight", tone)}>{child}</Text> : child)}</View></Pressable>;
}
export function Input({ className, style, ...props }: InputProps) {
  return <BaseInput {...props} style={[{ height: className?.includes("h-11") ? 44 : 48 }, style]} className={cn("rounded-control", className)} />;
}
export function Select({ id, className, value, placeholder, disabled, options = [], onChange }: SelectProps) {
  const field = useFieldContext();
  const [open, setOpen] = useState(false);
  const height = className?.includes("h-11") ? 44 : className?.includes("min-h-10") ? 40 : 48;
  const fontSize = className?.includes("text-xs") ? 12 : className?.includes("text-sm") ? 14 : 16;
  if (Platform.OS === "web") return <View className="relative justify-center">{createElement("select", { id: id ?? field?.controlId, "aria-label": placeholder, "aria-labelledby": field ? `${field.controlId}-label` : undefined, "aria-invalid": field?.invalid, disabled, value, onChange: (event: { target: { value: string } }) => onChange?.(event), style: { width: "100%", minWidth: 0, height, border: `1px solid ${COLOR_TOKENS.lineStrong}`, borderRadius: 8, backgroundColor: COLOR_TOKENS.surface, color: COLOR_TOKENS.text, fontFamily: "Plus Jakarta Sans, sans-serif", fontSize, appearance: "none", padding: "0 40px 0 12px", boxSizing: "border-box" } }, options.map(option => createElement("option", { key: option.value, value: option.value, disabled: option.disabled }, option.label)))}<View pointerEvents="none" className="absolute right-3"><ChevronDown size={16} color={COLOR_TOKENS.textSecondary} /></View></View>;
  return <View><Pressable nativeID={id ?? field?.controlId} accessibilityRole="button" accessibilityLabel={placeholder} accessibilityState={{ disabled, expanded: open }} disabled={disabled} onPress={() => setOpen(true)} style={{ minHeight: height }} className="flex-row items-center justify-between gap-2 rounded-control border border-line-strong bg-surface px-3 py-2"><Text style={{ fontSize }} className="min-w-0 flex-1 leading-6 text-text">{options.find(option => option.value === value)?.label ?? placeholder}</Text><ChevronDown size={16} color={COLOR_TOKENS.textSecondary} /></Pressable><Sheet open={open} onOpenChange={setOpen} title={placeholder ?? ""}>{options.map(option => <Pressable key={option.value} accessibilityRole="button" disabled={option.disabled} onPress={() => { onChange?.({ target: { value: option.value } }); setOpen(false); }} className="min-h-11 justify-center border-b border-line py-2"><Text className={cn("text-base", value === option.value ? "font-semibold text-text" : "text-text-secondary")}>{option.label}</Text></Pressable>)}</Sheet></View>;
}

export function Breadcrumb({ propertyId, title, editor = false }: { propertyId: string; title: string; editor?: boolean }) {
  const t = useT();
  const router = useRouter();
  return <View accessibilityLabel={t("stays.rooms.breadcrumb")} className="flex-row flex-wrap items-center gap-2"><Pressable accessibilityRole="link" onPress={() => router.push("/stays")} className="flex-row items-center gap-1.5"><ArrowLeft size={14} color={COLOR_TOKENS.textLink} /><Text className="text-xs text-text-link">{t("stays.rooms.stays86").replace(/^←\s*/, "")}</Text></Pressable><Text className="text-xs text-text-muted">/</Text><Pressable accessibilityRole="link" onPress={() => router.push(`/stays/properties/${propertyId}/rooms`)} className="max-w-32 sm:max-w-64"><Text numberOfLines={1} className="text-xs text-text-link">{title}</Text></Pressable><Text className="text-xs text-text-muted">/</Text><Text className="text-xs text-text-muted">{editor ? t("stays.rooms.setup") : t("stays.rooms.roomsAvailability88")}</Text></View>;
}

export function Badge({ tone = "neutral", dot, children, className }: BadgeProps) {
  const surfaces = { neutral: "bg-surface-sunken border-line", success: "bg-success-surface border-success-line", warning: "bg-warning-surface border-warning-line", danger: "bg-danger-surface border-danger-line", info: "bg-info-surface border-info-line", brand: "bg-info-surface border-info-line", action: "bg-action-surface border-action-line" };
  const ink = { neutral: "text-text-secondary", success: "text-success-text", warning: "text-warning-text", danger: "text-danger-text", info: "text-info-text", brand: "text-info-text", action: "text-action" };
  return <View className={cn("flex-row items-center gap-1.5 self-start rounded-full border px-2.5", surfaces[tone], className)} style={{ paddingVertical: 3 }}>{dot && <View className="size-1.5 rounded-full bg-text" />}<Text className={cn("text-xs font-semibold leading-4", ink[tone])}>{children}</Text></View>;
}

export function Card({ style, ...props }: CardProps) {
  return <BaseCard {...props} style={[{ boxShadow: `0 1px 3px 0 ${COLOR_TOKENS.text}0a, 0 1px 2px -1px ${COLOR_TOKENS.text}0a` }, style]} />;
}
