// Ported from frontend/apps/partner/features/stays/view/configuration-editor.tsx
import { Card, COLOR_TOKENS, Field, Text, useT, ErrorAnchor } from "@vsolve/mobile-ui";
import { Image } from "expo-image";
import { Building2, Check, Camera, Eye, LockKeyhole } from "lucide-react-native";
import type { ReactNode } from "react";
import { Pressable, View, useWindowDimensions } from "react-native";
import { formatPaise, type UnitPrice } from "../model";
import { describeError } from "@vsolve/query/native";

export function roomError(reason: unknown): string {
  return reason instanceof Error ? reason.message : describeError(reason, "mutation").message;
}

export const ink = COLOR_TOKENS.textLink;
export function Section({ number, title, description, children }: { number: number; title: string; description: string; children: ReactNode }) {
  const wide = useWindowDimensions().width >= 640;
  return <Card padding="md" className="gap-5 sm:p-6"><View className="flex-row items-start gap-3 border-b border-line pb-4"><View className="mt-0.5 size-7 items-center justify-center rounded-control border border-selected-line bg-selected-surface"><Text className="text-xs font-semibold text-navy-700">{number}</Text></View><View className="min-w-0 flex-1"><Text accessibilityRole="header" className="text-base font-semibold tracking-tight text-navy-900">{title}</Text>{wide ? <Text className="mt-1.5 text-sm leading-relaxed text-text-secondary">{description}</Text> : null}</View></View>{children}</Card>;
}
export function Choices({ label, value, choices, onChange }: { label: string; value: string; choices: string[]; onChange: (next: string) => void }) {
  const three = choices.length === 3;
  return <View className="gap-1.5"><Text className="text-sm font-semibold text-navy-900">{label}</Text><View accessibilityRole="radiogroup" className="flex-row gap-2">{choices.map(choice => <Pressable key={choice} accessibilityRole="radio" accessibilityLabel={`${label}: ${choice}`} accessibilityState={{ checked: value === choice }} onPress={() => onChange(choice)} style={{ minHeight: three ? 64 : 48, paddingTop: three ? 20 : 12, paddingBottom: three ? 8 : 12 }} className={`relative min-w-0 flex-1 flex-row items-center justify-center gap-1.5 rounded-control border px-2 ${value === choice ? "border-selected bg-selected-surface" : "border-line-strong bg-surface"}`}><View className={three ? "absolute right-1.5 top-1.5 size-3.5 items-center justify-center" : "size-3.5 shrink-0 items-center justify-center"}>{value === choice && <Check size={14} color={ink} />}</View><Text style={{ fontSize: three ? 12 : 13 }} className={`min-w-0 shrink text-center leading-5 ${value === choice ? "font-medium text-navy-700" : "text-text-secondary"}`}>{choice}</Text></Pressable>)}</View></View>;
}
export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: () => void }) {
  return <Pressable accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{ checked }} onPress={onChange} className={`min-h-12 flex-row items-center gap-2.5 rounded-control border px-3 py-3 ${checked ? "border-selected-line bg-selected-surface" : "border-line bg-surface"}`}><View className="size-3.5 items-center justify-center rounded border border-line-strong">{checked && <Check size={12} color={ink} />}</View><Text style={{ fontSize: 13 }} className="shrink leading-5 text-text-secondary">{label}</Text></Pressable>;
}
export function Help({ children }: { children: ReactNode }) { return <Text className="text-xs leading-relaxed text-text-muted">{children}</Text>; }
export function ErrorNote({ message }: { message?: string }) { return message ? <ErrorAnchor><Text accessibilityRole="alert" className="rounded-control border border-danger-text bg-danger-surface p-3 text-sm text-danger-text">{message}</Text></ErrorAnchor> : null; }
export function FormField({ description, ...props }: Parameters<typeof Field>[0]) { return <View className="gap-1.5"><Field {...props} showOptional={props.showOptional ?? false} />{description && <Help>{description}</Help>}</View>; }
export function PreviewCard({ property, name, configuration, capacity, prices, perBed = false, deposit = 0, photo, facilities }: { property: string; name: string; configuration?: string; capacity: number; prices: UnitPrice[] | null; perBed?: boolean; deposit?: number; photo?: string; facilities: string[] }) {
  const t = useT();
  return <View className="gap-4">
    <Card padding="none" className="overflow-hidden shadow-sm"><View className="flex-row items-center justify-between gap-2 border-b border-line px-5 py-4"><View className="flex-row items-center gap-2"><Eye size={14} color={ink} /><Text className="text-[11px] font-semibold uppercase tracking-wide text-navy-700">{t("stays.rooms.guestPreview64")}</Text></View><View className="rounded border border-line bg-canvas px-2 py-0.5"><Text className="text-[10px] text-text-muted">{t("stays.rooms.preview4")}</Text></View></View>
      {photo ? <Image source={{ uri: photo }} style={{ width: "100%", height: 176 }} contentFit="cover" accessibilityLabel={t("stays.rooms.roomConfigurationCover65")} /> : <View className="h-40 items-center justify-center gap-3 border-b border-line bg-canvas"><View className="size-11 items-center justify-center rounded-full border border-line bg-surface"><Camera size={20} color={ink} /></View><Text className="text-xs text-text-muted">{t("stays.rooms.yourRoomPhotoWillAppearHere66")}</Text></View>}
      <View className="p-5"><Text className="text-[10px] font-medium uppercase tracking-wide text-text-muted">{property}</Text><Text className="mt-3 text-xl font-semibold tracking-tight text-navy-900">{name || "Your room type"}</Text>{configuration && <Text className="mt-1.5 text-sm text-text-secondary">{configuration}</Text>}<Text className="mt-4 text-xs text-text-muted">{t("stays.rooms.upTo67")} {capacity} {capacity === 1 ? "guest" : "guests"}</Text><View className="mt-4 flex-row flex-wrap gap-1.5">{facilities.map(f => <View key={f} className="rounded border border-line bg-canvas px-2 py-1"><Text className="text-[11px] leading-4 text-text-secondary">{f === "Non AC" ? "Non-AC" : f}</Text></View>)}</View><View className="mt-5 gap-1 border-t border-line pt-4">{prices ? prices.map((price, index) => <Text key={price.period} className={index === 0 ? "text-xl font-semibold tracking-tight text-navy-900" : "text-sm font-semibold text-navy-900"}>{formatPaise(price.amount_paise)} <Text className="text-xs font-normal text-text-muted">{t(`stays.price.per.${price.period}`)}{perBed ? ` · ${t("stays.price.perBedShort")}` : ""}</Text></Text>) : <Text className="text-xl font-semibold tracking-tight text-text-muted">{t("stays.price.setPrice")}</Text>}{deposit ? <Text className="text-xs text-text-secondary">{t("stays.price.depositShown", { amount: formatPaise(deposit) })}</Text> : null}</View></View>
    </Card>
    <View className="flex-row items-start gap-2 px-1"><LockKeyhole size={14} color={ink} /><View className="shrink"><Help>{t("stays.rooms.roomNumbersStayPrivateGuestsSeeTheFacilitiesPhotosAndFullPrice68")}</Help></View></View>
    <Card padding="md" className="p-5"><View className="flex-row items-center gap-2"><Building2 size={16} color={ink} /><Text className="text-sm font-semibold text-navy-900">{t("stays.rooms.propertyAmenities69")}</Text></View><Text className="mt-2 text-xs leading-relaxed text-text-secondary">{t("stays.rooms.wifiParkingLiftsAndSharedSpacesAreManagedUnderPropertyDetails70")}</Text></Card>
  </View>;
}
