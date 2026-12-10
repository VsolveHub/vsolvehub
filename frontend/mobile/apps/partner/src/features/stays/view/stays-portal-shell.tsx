import { StaysFontFaces } from "./stays-font-faces";
// Ported from frontend/apps/partner/features/session/partner-shell.tsx, scoped to Stays.
import { useMobileLogout } from "@vsolve/mobile-core";
import { FontScaleCap, Logo, Text, COLOR_TOKENS, useT } from "@vsolve/mobile-ui";
import { ClipboardList, UserCircle2 } from "lucide-react-native";
import { useRouter } from "expo-router";
import { useState, type ReactNode } from "react";
import { Pressable, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { WorkspaceNavItem } from "@/features/workspace/registry";
import { Button } from "./stays-controls";

export function StaysPortalShell({ children, navigation, items, pathname, onAlerts }: { children: ReactNode; navigation: ReactNode; items: WorkspaceNavItem[]; pathname: string; onAlerts: () => void }) {
  const t = useT();
  const router = useRouter();
  const logout = useMobileLogout();
  const [signingOut, setSigningOut] = useState(false);
  const wide = useWindowDimensions().width >= 1024;
  const insets = useSafeAreaInsets();
  // Same pages as the website's partner-shell.tsx: full-screen forms without header or bottom bar.
  const focused = /^\/stays\/(?:new|properties\/[^/]+\/(?:setup|rooms\/new))\/?$/.test(pathname);
  const desktop = items.flatMap(item => item.href === "/stays" ? [item, { ...item, href: "/stays/enquiries", label: t("stays.sections.enquiries"), icon: ClipboardList }] : [item]);
  return <FontScaleCap max={1}><StaysFontFaces /><View className="flex-1 bg-canvas">{focused ? <View className="bg-surface" style={{ paddingTop: insets.top }} /> : <View className="border-b border-line bg-surface" style={{ paddingTop: insets.top }}><View className="mx-auto min-h-16 w-full max-w-7xl flex-row items-center justify-between gap-4 px-4 py-2 sm:px-6"><Pressable accessibilityRole="link" accessibilityLabel={t("shell.nav.home")} onPress={() => router.push("/home")} className="min-h-11 justify-center"><Logo wordmarkClassName="font-extrabold" /></Pressable>{wide && <View className="flex-row items-center gap-2">{desktop.map(item => { const Icon = item.icon; const active = item.href === "/stays" ? pathname === "/stays" || pathname.startsWith("/stays/properties/") : pathname === item.href; return <Pressable key={item.href} accessibilityRole="link" onPress={() => item.kind === "notifications" ? onAlerts() : router.push(item.href as never)} className={`min-h-11 flex-row items-center gap-2 rounded-full px-4 ${active ? "bg-surface-sunken" : ""}`}><Icon size={16} color={COLOR_TOKENS.textSecondary} /><Text className={`text-sm ${active ? "font-bold text-text" : "font-medium text-text-secondary"}`}>{item.label}</Text></Pressable>; })}</View>}<View className="flex-row items-center gap-1">{!wide && <Pressable accessibilityRole="link" accessibilityLabel={t("common.account")} onPress={() => router.push("/me")} className="size-11 items-center justify-center"><UserCircle2 size={24} color={COLOR_TOKENS.text} /></Pressable>}<Button variant="ghost" loading={signingOut} onPress={() => { setSigningOut(true); void logout().finally(() => setSigningOut(false)); }}>{t("common.signOut")}</Button></View></View></View>}<View className="flex-1">{children}</View>{!wide && !focused && <View style={{ paddingBottom: Math.max(insets.bottom, 8) }} className="border-t border-line bg-surface px-2 pt-1.5"><View className="mx-auto w-full max-w-md flex-row items-end">{navigation}</View></View>}</View></FontScaleCap>;
}
