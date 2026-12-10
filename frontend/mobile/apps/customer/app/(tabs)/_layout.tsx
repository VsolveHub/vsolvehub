// Ported from frontend/apps/customer/features/session/view/site-header.tsx (header and bottom bar).
import { useAuthStore, useMobileLogout } from "@vsolve/mobile-core";
import { COLOR_TOKENS, Text } from "@vsolve/mobile-ui";
import { Image } from "expo-image";
import { useGlobalSearchParams, usePathname, useRouter, useSegments, Slot } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { DeviceEventEmitter, Platform, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Line, Path, Polyline, Rect } from "react-native-svg";

import { useCustomerProfile } from "@/features/account/queries";
import { forgetAssistantChat, useMobileAssistantAlerts } from "@/features/assistant/alerts";
import { assistantTabLabel } from "@/features/assistant/naming";
import {
  AssistantNudgePill,
  AssistantTabOrb,
  FloatingAssistantOrb,
  ReplyPeekBanner,
} from "@/features/assistant/view/assistant-launcher";
import { AssistantPopup } from "@/features/assistant/view/assistant-screen";
import { useCart } from "@/features/checkout/queries";
import { subscribeOpenNotifications } from "@/features/notifications/alerts-bus";
import { unreadBadgeDisplay, unreadBadgeLabel } from "@/features/notifications/model/feed";
import { useUnreadNotificationCount } from "@/features/notifications/queries";
import { NotificationSheet } from "@/features/notifications/view/notification-sheet";
import { appChromeLayout } from "@/features/session/app-chrome-layout";
import { CustomerLoginSheet } from "@/features/session/customer-login-sheet";
import { currentHref, isCustomerTabActive, requiresCustomerSignIn } from "@/features/session/navigation";
import { profileInitials } from "@/features/session/profile-initials";
import { ProfileMark } from "@/features/session/view/profile-mark";
import { isBrowsingPath, WelcomeRewardStrip } from "@/features/referral/view/welcome-reward-strip";
import { useIsDesktop } from "@/lib/responsive";
import { SITE_COLORS } from "@/lib/site-colors";

type TabIconType = "home" | "services" | "aichat" | "bookings" | "login" | "profile";

interface TabItem {
  name: string;
  href: string | null;
  icon: TabIconType;
}

const ASSISTANT_HIDDEN_PREFIXES = ["/cart", "/checkout", "/login", "/signup", "/book/", "/bookings/"];

export default function TabsLayout() {
  const isDesktop = useIsDesktop();
  const insets = useSafeAreaInsets();
  const rawPathname = usePathname();
  const pathname = rawPathname.replace(/\/\([^)]+\)/g, "");
  const segments = useSegments();
  const searchParams = useGlobalSearchParams();
  const href = currentHref(pathname, segments, searchParams);
  const router = useRouter();
  const status = useAuthStore((state) => state.status);
  const signOut = useMobileLogout();
  const [isSigningOut, setIsSigningOut] = useState(false);
  const chrome = appChromeLayout(pathname);
  const cart = useCart(status !== "loading");
  const cartCount = cart.data?.items.reduce((sum, item) => sum + item.quantity, 0) ?? cart.data?.items.length ?? 0;
  const unreadCount = useUnreadNotificationCount(status === "signedIn");
  const unreadTotal = unreadCount.data?.unread ?? 0;
  const [assistantRequested, setAssistantOpen] = useState(false);
  // The chat is signed-in only: signed out (or once a session ends), it is never shown.
  const assistantOpen = assistantRequested && status === "signedIn";
  const assistantHidden =
    pathname.startsWith("/ai-chat") ||
    ASSISTANT_HIDDEN_PREFIXES.some((prefix) => pathname.startsWith(prefix));
  // On a phone, a stay page has a fixed Enquire / Visit bar; the floating pop-ups would sit on top of it.
  const coversStayActions = !isDesktop && /^\/stays\/[^/]+/.test(pathname);
  const assistantAlerts = useMobileAssistantAlerts({
    activeOnChat: pathname.startsWith("/ai-chat") || assistantOpen,
    enabled: !assistantHidden,
    signedIn: status === "signedIn",
  });
  // Tapped "Ask AI" while signed out: the chat opens once the login sheet succeeds.
  const [assistantAfterLogin, setAssistantAfterLogin] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [pendingRedirect, setPendingRedirect] = useState<string | null>(null);
  const profile = useCustomerProfile(status === "signedIn");
  const initials = profileInitials(profile.data);
  const unreadBadge = unreadBadgeDisplay(unreadCount.data?.unread ?? null);

  const handleSignout = async () => {
    try {
      setIsSigningOut(true);
      setAssistantOpen(false);
      await signOut();
      router.replace("/");
    } catch (err) {
      console.error("Signout failed:", err);
    } finally {
      setIsSigningOut(false);
    }
  };

  useEffect(() => subscribeOpenNotifications(() => setAlertsOpen(true)), []);

  // A signed-out customer who opens a signed-in screen — a crew or quote service from a tile, a
  // request, a booking — is put back on the screen they tapped from with the login sheet open,
  // and taken on to that screen once they sign in. The screen itself never renders signed out,
  // so it sends no calls that would fail. Signing out while on such a screen still goes home.
  const lastPublicHref = useRef("/");
  const lastStatus = useRef(status);
  useEffect(() => {
    const justSignedOut = lastStatus.current === "signedIn" && status === "signedOut";
    lastStatus.current = status;
    if (!requiresCustomerSignIn(pathname)) {
      lastPublicHref.current = href;
      return;
    }
    if (status !== "signedOut") return;
    if (justSignedOut) {
      router.replace("/");
      return;
    }
    setPendingRedirect(href);
    setLoginOpen(true);
    router.replace(lastPublicHref.current as never);
  }, [href, pathname, router, status]);

  // Signed out, by choice or because the session ended, on any screen: forget this phone's
  // conversation, so nothing reads it and the next person to sign in starts fresh.
  useEffect(() => {
    if (status !== "signedOut") return;
    void forgetAssistantChat();
  }, [status]);

  const tabs: TabItem[] = [
    { name: "Home", href: "/", icon: "home" },
    { name: "Services", href: "/catalog", icon: "services" },
    { name: assistantTabLabel(assistantAlerts.mode), href: "/ai-chat", icon: "aichat" },
    { name: "Bookings", href: "/activity", icon: "bookings" },
    status === "signedIn"
      ? { name: "Profile", href: "/account", icon: "profile" }
      : { name: "Log in", href: null, icon: "login" },
  ];

  // Every way into the chat comes through here, and the chat is signed-in only: a signed-out
  // tap opens the login sheet, and the chat opens by itself once they are in.
  const openAssistant = () => {
    assistantAlerts.dismissNudge();
    if (assistantHidden) return;
    if (status !== "signedIn") {
      setAssistantAfterLogin(true);
      setLoginOpen(true);
      return;
    }
    setAssistantOpen(true);
  };

  const handleTabPress = (tab: TabItem) => {
    if (tab.icon === "aichat") {
      if (pathname.startsWith("/ai-chat")) return;
      if (assistantOpen) {
        setAssistantOpen(false);
        return;
      }
      openAssistant();
      return;
    }

    if (tab.name === "Bookings") {
      if (status === "signedIn") {
        router.push("/activity");
      } else {
        setPendingRedirect("/activity");
        setLoginOpen(true);
      }
      return;
    }

    if (tab.name === "Log in") {
      setPendingRedirect("/account");
      setLoginOpen(true);
      return;
    }

    if (tab.href) {
      router.push(tab.href as never);
    }
  };

  // A signed-in screen is never rendered signed out: its calls would fail, and a failed call
  // clears the whole query cache.
  const showScreen = status === "signedIn" || !requiresCustomerSignIn(pathname);

  // Rendered by every branch below, so the sign-in detour can land on a full-screen flow too.
  const loginSheet = (
    <CustomerLoginSheet
      open={loginOpen}
      onOpenChange={(nextOpen) => {
        setLoginOpen(nextOpen);
        // Closed without logging in: a later, unrelated login must not pop the chat open. On
        // success the sheet closes first and then calls onSuccess, which still sees the request.
        if (!nextOpen) setAssistantAfterLogin(false);
      }}
      onSuccess={() => {
        if (assistantAfterLogin) {
          setAssistantAfterLogin(false);
          setAssistantOpen(true);
        }
        if (pendingRedirect) {
          const target = pendingRedirect;
          setPendingRedirect(null);
          router.push(target as never);
        }
      }}
    />
  );

  if (
    pathname.startsWith("/bookings/") ||
    pathname.startsWith("/requests") ||
    pathname.startsWith("/book/")
  ) {
    if (!isDesktop || chrome.hideMobileChrome) {
      return (
        <View className="flex-1 bg-canvas">
          {showScreen ? (
            <>
              <Slot />
              {loginSheet}
            </>
          ) : null}
        </View>
      );
    }
  }

  if (!isDesktop && chrome.hideMobileChrome) {
    return (
      <View className="flex-1 bg-canvas">
        <Slot />
        {loginSheet}
      </View>
    );
  }

  // As on the web, one trade's service list, Rentals and Stays draw their own "Home / title" header.
  const hideHeader =
    !isDesktop &&
    (/^\/catalog\/(?!all$)[^/]+$/.test(pathname) ||
      pathname === "/rentals" ||
      pathname === "/stays" ||
      pathname.startsWith("/account") ||
      pathname.startsWith("/ai-chat") ||
      pathname.startsWith("/activity") ||
      pathname.startsWith("/listings"));

  const desktopNavLinks = [
    { label: "Services", href: "/catalog" },
    { label: "Rentals", href: "/rentals" },
    { label: "Stays", href: "/stays" },
    { label: "Careers", href: "/listings" },
    // The website lists Bookings only for somebody signed in.
    ...(status === "signedIn" ? [{ label: "Bookings", href: "/activity" }] : []),
  ];

  return (
    <View className="flex-1 bg-site-page">
      {/* Desktop Header */}
      {isDesktop ? (
        <View className="sticky top-0 z-20 w-full border-b border-line bg-surface">
          <View className="mx-auto min-h-16 w-full max-w-[1216px] flex-row items-center gap-x-7 px-4 py-3 sm:px-6 lg:px-0">
            <BrandLink onPress={() => router.push("/")} />

            {/* Desktop Center Links */}
            <View className="flex-1 flex-row items-center gap-x-1">
              {desktopNavLinks.map((link) => {
                const active = isCustomerTabActive(link.href, pathname);
                return (
                  <Pressable
                    key={link.href}
                    accessibilityRole="link"
                    accessibilityLabel={link.label}
                    onPress={() => router.push(link.href as never)}
                    className={`h-9 justify-center rounded-control px-3.5 ${active ? "bg-action-surface" : "hover:bg-surface-hover"}`}
                  >
                    <Text
                      maxFontSizeMultiplier={1}
                      className={`text-sm ${active ? "font-extrabold text-text" : "font-semibold text-text-secondary"}`}
                    >
                      {link.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Right Side Actions */}
            <View className="flex-row items-center gap-3">
              {/* Search button navigating to services search bar */}
              <Pressable
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Search services"
                onPress={() => {
                  DeviceEventEmitter.emit("open-catalog-search");
                  router.push({ pathname: "/catalog", params: { search: "1", t: Date.now().toString() } } as never);
                }}
                className="size-10 items-center justify-center rounded-full hover:bg-surface-hover"
              >
                <Svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke={COLOR_TOKENS.textSecondary} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
                  <Circle cx={11} cy={11} r={7} />
                  <Path d="m20 20-3.5-3.5" />
                </Svg>
              </Pressable>
              <Pressable
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="View basket"
                onPress={() => router.push("/cart")}
                className="relative size-10 items-center justify-center rounded-full hover:bg-surface-hover"
              >
                <CartGlyph size={20} />
                {cartCount > 0 ? (
                  <View className="absolute -right-1 -top-1 h-5 min-w-5 items-center justify-center rounded-full border-2 border-white bg-site-accent px-1">
                    <Text maxFontSizeMultiplier={1} className="text-[10px] font-extrabold leading-none text-white">{cartCount}</Text>
                  </View>
                ) : null}
              </Pressable>

              {status === "loading" ? null : status === "signedIn" ? (
                <View className="flex-row items-center gap-3">
                  <BellButton badge={unreadBadge} label={unreadBadgeLabel(unreadTotal)} onPress={() => setAlertsOpen(true)} />
                  <Pressable
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Open profile"
                    onPress={() => router.push("/account")}
                    className="rounded-full hover:opacity-90"
                  >
                    <ProfileMark initials={initials} size={40} />
                  </Pressable>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Sign out"
                    onPress={handleSignout}
                    disabled={isSigningOut}
                    className="min-h-11 justify-center rounded-control px-4 hover:bg-surface-hover"
                  >
                    <Text maxFontSizeMultiplier={1} className="text-sm font-semibold text-text">
                      {isSigningOut ? "Signing out" : "Sign out"}
                    </Text>
                  </Pressable>
                </View>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Log in"
                  onPress={() => {
                    setPendingRedirect("/account");
                    setLoginOpen(true);
                  }}
                >
                  <Text maxFontSizeMultiplier={1} className="text-sm font-semibold text-text-link">Log in</Text>
                </Pressable>
              )}
            </View>
          </View>
        </View>
      ) : !hideHeader ? (
        <View
          // On a phone the status bar is inside the header; a browser has none.
          style={{ paddingTop: (Platform.OS === "web" ? insets.top : Math.max(insets.top, 24)) + 12 }}
          className={`flex-row items-center justify-between gap-2 px-4 pb-3 ${
            pathname === "/" ? "bg-site-page" : "border-b border-line bg-surface"
          }`}
        >
          <BrandLink onPress={() => router.push("/")} />
          <View className="shrink-0 flex-row items-center gap-2">
            <Pressable accessibilityRole="button" accessibilityLabel="View basket" onPress={() => router.push("/cart")} className="relative size-11 items-center justify-center rounded-full">
              <CartGlyph size={18} />
              {cartCount > 0 ? (
                <View className="absolute -right-1 -top-1 h-[18px] min-w-[18px] items-center justify-center rounded-full border-[1.5px] border-site-page bg-site-accent px-0.5">
                  <Text maxFontSizeMultiplier={1} className="text-[8px] font-extrabold leading-none text-white">{cartCount}</Text>
                </View>
              ) : null}
            </Pressable>
            {status === "loading" ? null : status === "signedIn" ? (
              <>
                <BellButton badge={unreadBadge} label={unreadBadgeLabel(unreadTotal)} onPress={() => setAlertsOpen(true)} />
                <Pressable accessibilityRole="button" accessibilityLabel="Open profile" onPress={() => router.push("/account")} className="size-11 items-center justify-center rounded-full">
                  <ProfileMark initials={initials} size={34} />
                </Pressable>
              </>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Log in"
                onPress={() => {
                  setPendingRedirect("/account");
                  setLoginOpen(true);
                }}
                className="min-h-11 justify-center rounded-full border border-site-accent/40 px-4"
              >
                <Text maxFontSizeMultiplier={1} className="text-sm font-bold text-site-accent">Log in</Text>
              </Pressable>
            )}
          </View>
        </View>
      ) : null}

      <View className="flex-1">
        {isBrowsingPath(pathname) ? <WelcomeRewardStrip /> : null}
        {showScreen ? <Slot /> : null}
      </View>

      {/* Assistant pop-up, reply peek banner, first-visit nudge & Desktop floating orb */}
      {assistantOpen && !assistantHidden ? (
        <AssistantPopup isDesktop={isDesktop} onClose={() => setAssistantOpen(false)} />
      ) : null}
      {!assistantOpen && !assistantHidden && !coversStayActions && assistantAlerts.latestUnread ? (
        <ReplyPeekBanner
          mode={assistantAlerts.mode}
          message={assistantAlerts.latestUnread}
          isDesktop={isDesktop}
          bottomOffset={Math.max(8, insets.bottom) + 84}
          onOpen={openAssistant}
          onDismiss={assistantAlerts.dismissPeek}
        />
      ) : !assistantOpen && !assistantHidden && !coversStayActions && assistantAlerts.nudgeVisible && !pathname.startsWith("/listings") ? (
        <AssistantNudgePill
          isDesktop={isDesktop}
          bottomOffset={Math.max(8, insets.bottom) + 84}
          onOpen={openAssistant}
          onDismiss={assistantAlerts.dismissNudge}
        />
      ) : null}
      {isDesktop && !assistantOpen && !assistantHidden ? (
        <FloatingAssistantOrb
          unreadCount={assistantAlerts.unreadCount}
          onPress={openAssistant}
        />
      ) : null}

      {/* Bottom Tab Bar (Mobile Only) */}
      {!isDesktop && !chrome.hideMobileFooter ? (
        <View
          className="select-none overflow-visible border-t border-line/80 bg-site-page shadow-lg"
          style={{ paddingBottom: insets.bottom, overflow: "visible" }}
        >
          <View className="min-h-16 flex-row items-center overflow-visible px-1 py-2">
            {tabs.map((tab) => {
              const active = tab.href ? isCustomerTabActive(tab.href, pathname) : false;
              if (tab.icon === "aichat") {
                return (
                  <AssistantTabOrb
                    mode={assistantAlerts.mode}
                    key={tab.name}
                    active={active || assistantOpen}
                    unreadCount={assistantAlerts.unreadCount}
                    onPress={() => handleTabPress(tab)}
                  />
                );
              }
              const login = tab.icon === "login";
              return (
                <Pressable
                  key={tab.name}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => handleTabPress(tab)}
                  className={`min-w-0 flex-1 items-center justify-center py-0.5 active:opacity-80 ${login ? "gap-0.5" : "gap-1"}`}
                >
                  <View
                    className={`items-center justify-center rounded-full ${login ? "size-8" : "size-9"} ${active ? "bg-action shadow-sm" : ""}`}
                    style={{
                      width: login ? 32 : 36,
                      height: login ? 32 : 36,
                      borderRadius: login ? 16 : 18,
                      overflow: "hidden",
                      backgroundColor: active ? COLOR_TOKENS.action : "transparent",
                    }}
                  >
                    <TabIcon type={tab.icon} color={active ? COLOR_TOKENS.surface : COLOR_TOKENS.textSecondary} />
                  </View>
                  {/* The website's 10px label at its own size: five tabs share a 360dp phone. */}
                  <Text
                    maxFontSizeMultiplier={1}
                    numberOfLines={1}
                    className={
                      active
                        ? "max-w-full text-center text-[10px] font-bold leading-none text-action"
                        : "max-w-full text-center text-[10px] font-semibold leading-none text-text-secondary"
                    }
                  >
                    {tab.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      <NotificationSheet
        open={alertsOpen}
        onOpenChange={setAlertsOpen}
        onRequireLogin={() => {
          setAlertsOpen(false);
          setPendingRedirect(null);
          setLoginOpen(true);
        }}
      />
      {loginSheet}
    </View>
  );
}

/** The website's logo lockup: the emblem and "V Solve Hub". */
function BrandLink({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="link" accessibilityLabel="V Solve Hub home" onPress={onPress} className="shrink flex-row items-center gap-2">
      <Image source={require("../../assets/logo-mark.png")} style={{ width: 28, height: 28 }} contentFit="contain" />
      <Text maxFontSizeMultiplier={1} className="text-[1.15rem] font-extrabold tracking-tight text-navy-900">
        V Solve <Text maxFontSizeMultiplier={1} className="font-extrabold" style={{ color: SITE_COLORS.accent }}>Hub</Text>
      </Text>
    </Pressable>
  );
}

function CartGlyph({ size }: { size: number }) {
  return (
    <Svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke={COLOR_TOKENS.textSecondary} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      <Circle cx={8} cy={21} r={1} />
      <Circle cx={19} cy={21} r={1} />
      <Path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12" />
    </Svg>
  );
}

/** The website's bell: a badge only once the server has said there is something unread. */
function BellButton({ badge, label, onPress }: { badge: string | null; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      className="relative size-11 items-center justify-center rounded-control"
    >
      <Svg viewBox="0 0 24 24" width={20} height={20} fill="none" stroke={COLOR_TOKENS.textSecondary} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
        <Path d="M18 8a6 6 0 1 0-12 0c0 3.6-.75 5.4-1.5 6.3a.75.75 0 0 0 .55 1.2h13.9a.75.75 0 0 0 .55-1.2C18.75 13.4 18 11.6 18 8Z" />
        <Path d="M10 19a2 2 0 0 0 4 0" />
      </Svg>
      {badge !== null ? (
        <View className="absolute right-1 top-1 min-w-5 items-center justify-center rounded-full bg-action px-1 py-0.5">
          <Text maxFontSizeMultiplier={1} className="text-xs font-bold leading-none text-action-text">{badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

function TabIcon({ type, color }: { type: TabIconType; color: string }) {
  if (type === "home") {
    return (
      <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
        <Path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
        <Polyline points="9 22 9 12 15 12 15 22" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    );
  }
  if (type === "services") {
    return (
      <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
        <Circle cx={11} cy={11} r={8} stroke={color} strokeWidth={1.9} />
        <Path d="m21 21-4.3-4.3" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    );
  }
  if (type === "aichat") {
    return (
      <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
        <Path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    );
  }
  if (type === "bookings") {
    return (
      <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
        <Rect x={3} y={4} width={18} height={18} rx={2} stroke={color} strokeWidth={1.9} />
        <Line x1={16} x2={16} y1={2} y2={6} stroke={color} strokeWidth={1.9} strokeLinecap="round" />
        <Line x1={8} x2={8} y1={2} y2={6} stroke={color} strokeWidth={1.9} strokeLinecap="round" />
        <Line x1={3} x2={21} y1={10} y2={10} stroke={color} strokeWidth={1.9} />
      </Svg>
    );
  }
  if (type === "login") {
    return (
      <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
        <Path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
        <Path d="M10 16l4-4-4-4M14 12H3.5" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    );
  }
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
      <Path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx={12} cy={7} r={4} stroke={color} strokeWidth={1.9} />
    </Svg>
  );
}
