import { useRef, type ElementRef, type ReactNode } from "react";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import {
  ChevronLeft,
  Coins,
  FileText,
  Gift,
  MapPin,
  MessageCircle,
  Shield,
  Smartphone,
  User,
  Wallet,
  type LucideIcon,
} from "lucide-react-native";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { COLOR_TOKENS, Text } from "@vsolve/mobile-ui";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";

import { requestOpenNotifications } from "@/features/notifications/alerts-bus";
import { useUnreadNotificationCount } from "@/features/notifications/queries";
import { useIsDesktop } from "@/lib/responsive";
import { DesktopAccountNav } from "./desktop-account-nav";
import { DesktopSiteFooter } from "@/features/session/view/desktop-site-footer";
import { SITE_COLORS } from "@/lib/site-colors";

export type AccountTabKey =
  | "profile"
  | "wallet"
  | "coins"
  | "referrals"
  | "addresses"
  | "messages"
  | "documents"
  | "privacy"
  | "devices";

interface TabItem {
  key: AccountTabKey;
  label: string;
  href: string;
  icon: LucideIcon;
}

// The website's account rail, in the website's order and words (`account-nav.tsx`).
const TABS: TabItem[] = [
  { key: "profile", label: "Profile", href: "/account", icon: User },
  { key: "wallet", label: "Wallet", href: "/account/wallet", icon: Wallet },
  { key: "coins", label: "V Coins", href: "/account/coins", icon: Coins },
  { key: "referrals", label: "Refer & Earn", href: "/account/referrals", icon: Gift },
  { key: "addresses", label: "Addresses", href: "/account/addresses", icon: MapPin },
  { key: "messages", label: "Messages", href: "/account/messages", icon: MessageCircle },
  { key: "documents", label: "Your documents", href: "/account/documents", icon: FileText },
  { key: "privacy", label: "Privacy", href: "/account/privacy", icon: Shield },
  { key: "devices", label: "Devices", href: "/account/sessions", icon: Smartphone },
];

/** Back arrow, centred logo and the bell: the website's mobile bar over every /account page. */
export function AccountTopBar() {
  const router = useRouter();
  const unread = useUnreadNotificationCount(true).data?.unread ?? 0;

  return (
    <View className="-mx-4 min-h-16 flex-row items-center justify-between border-b border-site-edge bg-site-page px-4 py-3">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Go to home"
        onPress={() => router.push("/")}
        hitSlop={10}
        className="size-9 items-center justify-center rounded-full active:bg-surface-sunken"
      >
        <ChevronLeft size={24} strokeWidth={2.2} color={SITE_COLORS.night} />
      </Pressable>

      <Pressable
        accessibilityRole="link"
        accessibilityLabel="V Solve Hub home"
        onPress={() => router.push("/")}
        className="flex-row items-center gap-2"
      >
        <Image source={require("../../../../assets/logo-mark.png")} style={{ width: 26, height: 26 }} contentFit="contain" />
        <Text className="text-xl font-extrabold tracking-tight text-site-night">
          V Solve <Text className="text-xl font-extrabold text-site-accent">Hub</Text>
        </Text>
      </Pressable>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Notifications"
        onPress={() => requestOpenNotifications()}
        hitSlop={10}
        className="relative size-9 items-center justify-center rounded-full active:bg-surface-sunken"
      >
        <Svg viewBox="0 0 24 24" width={22} height={22} fill="none" stroke={COLOR_TOKENS.text} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
          <Path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <Path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </Svg>
        {unread > 0 ? (
          <View className="absolute -right-1 -top-1 min-w-4 items-center justify-center rounded-full bg-action px-1">
            <Text className="text-[10px] font-extrabold text-action-text">{unread > 9 ? "9+" : unread}</Text>
          </View>
        ) : null}
      </Pressable>
    </View>
  );
}

/**
 * The website's `AccountSection`: a card with a heading and a sentence. With
 * `collapseHeaderOnMobile` (wallet, V Coins, referrals, addresses, documents) the card and its
 * heading disappear below 1024px and only the content shows, exactly as on the website.
 */
export function AccountSection({
  title,
  description,
  collapseHeaderOnMobile = false,
  children,
}: {
  title: string;
  description: string;
  collapseHeaderOnMobile?: boolean;
  children: ReactNode;
}) {
  const isDesktop = useIsDesktop();
  if (collapseHeaderOnMobile && !isDesktop) {
    return <View>{children}</View>;
  }
  return (
    <View className="rounded-card border border-line bg-surface p-5 sm:p-6">
      <View className="max-w-prose">
        <Text className="text-lg font-bold text-text">{title}</Text>
        <Text className="mt-1 text-sm text-text-secondary">{description}</Text>
      </View>
      <View className="mt-5">{children}</View>
    </View>
  );
}

export function AccountPageShell({
  activeTab,
  children,
  onRefresh,
  refreshing,
}: {
  activeTab: AccountTabKey;
  children: ReactNode;
  onRefresh?: () => Promise<void>;
  refreshing?: boolean;
}) {
  const router = useRouter();
  const isDesktop = useIsDesktop();
  const insets = useSafeAreaInsets();
  const accountTabsRef = useRef<ElementRef<typeof ScrollView>>(null);

  const refreshControl = onRefresh ? (
    <RefreshControl
      refreshing={Boolean(refreshing)}
      onRefresh={onRefresh}
      colors={[COLOR_TOKENS.action]}
      tintColor={COLOR_TOKENS.action}
    />
  ) : undefined;

  if (isDesktop) {
    return (
      <ScrollView
        className="flex-1 bg-warm-50"
        contentContainerClassName="pb-0"
        showsVerticalScrollIndicator={true}
        refreshControl={refreshControl}
      >
        <View className="mx-auto w-full max-w-[1216px] px-6 lg:px-8 pt-8 pb-16 min-h-[calc(100vh-180px)]">
          <View>
            <Text className="text-4xl font-extrabold leading-[1.15] tracking-tight text-navy-900">Your profile</Text>
          </View>
          <View className="mt-8 flex-row items-start gap-10 lg:gap-12">
            <DesktopAccountNav activeKey={activeTab} />
            <View className="min-w-0 flex-1">{children}</View>
          </View>
        </View>
        <DesktopSiteFooter />
      </ScrollView>
    );
  }

  return (
    <View className="flex-1 bg-site-page" style={{ paddingTop: insets.top }}>
      <ScrollView
        className="flex-1 bg-site-page"
        contentContainerClassName="px-4 pb-24"
        stickyHeaderIndices={[0]}
        showsVerticalScrollIndicator={false}
        refreshControl={refreshControl}
      >
        <AccountTopBar />

        <View className="mt-4">
          <Text className="text-[1.875rem] font-extrabold leading-[1.15] tracking-tight text-text sm:text-[2.125rem]">
            Your profile
          </Text>
        </View>

        <View className="mt-5 gap-6">
          <ScrollView
            ref={accountTabsRef}
            horizontal
            showsHorizontalScrollIndicator={false}
            className="-mx-4"
            contentContainerClassName="gap-2 px-4 pb-1"
          >
            {TABS.map((tab) => {
              const isActive = tab.key === activeTab;
              const Icon = tab.icon;
              return (
                <Pressable
                  key={tab.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: isActive }}
                  onLayout={({ nativeEvent: { layout } }) => {
                    if (isActive) {
                      accountTabsRef.current?.scrollTo({ x: Math.max(0, layout.x - 12), animated: false });
                    }
                  }}
                  onPress={() => {
                    if (!isActive) router.replace(tab.href as never);
                  }}
                  className={`min-h-11 flex-row items-center gap-1.5 rounded-full border px-3.5 py-2 ${
                    isActive ? "border-site-accent bg-site-accent shadow-xs" : "border-line bg-white active:bg-surface-hover"
                  }`}
                >
                  <Icon size={16} strokeWidth={2.1} color={isActive ? COLOR_TOKENS.white : COLOR_TOKENS.text} />
                  <Text className={`text-sm ${isActive ? "font-bold text-white" : "font-semibold text-navy-900"}`}>
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <View className="min-w-0 gap-6">{children}</View>
        </View>
      </ScrollView>
    </View>
  );
}
