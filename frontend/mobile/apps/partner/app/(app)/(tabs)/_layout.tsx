// Ported from frontend/apps/partner/features/session/partner-shell.tsx BottomTabBar
import { COLOR_TOKENS, Logo, PALETTE, Text, cn, useT } from "@vsolve/mobile-ui";
import { useRouter, usePathname, Slot } from "expo-router";
import { ArrowLeft, Bell, CircleUserRound, HardHat, House, UserCircle2, Wallet, type LucideIcon } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Platform, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { NotificationPanel } from "@/features/notifications/view/notification-panel";
import { PushPermissionBanner } from "@/features/notifications/view/job-alerts-banner";
import { subscribeOpenAlerts } from "@/features/notifications/alerts-bus";
import { unreadBadgeDisplay, unreadBadgeLabel } from "@/features/notifications/model/feed";
import { useUnreadNotificationCount } from "@/features/notifications/queries";
import {
  focusedHeaderTitle,
  getPartnerChromeMode,
  showsTabBar,
} from "@/features/session/chrome";
import { HeaderSignOut } from "@/features/session/view/header-sign-out";
import { safeBack } from "@/features/session/safe-back";
import { handleFocusedBack } from "@/features/session/focused-back";
import {
  primaryShellNavFor,
  RIDES_TAP_FIRST_NAV,
  dockNavFor,
  resolveWorkspaces,
  specialtyShellHome,
  type WorkspaceNavItem,
} from "@/features/workspace/registry";
import { usePartnerWorkspaceGrants } from "@/features/workspace/queries";
import { isCaptainShell } from "@/features/rides/model/shell";
import { useCaptainStatus } from "@/features/rides/queries";
import { Dock } from "@/features/shared-rides/kit";
import { useOnlySharing } from "@/features/shared-rides/only-sharing";
import { OWNER } from "@/features/shared-rides/routes";
import { useVehicleHost } from "@/features/vehicles/use-vehicle-host";
import { StaysPortalShell } from "@/features/stays/view/stays-portal-shell";

export default function TabsLayout() {
  const t = useT();
  const pathname = usePathname();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const chrome = getPartnerChromeMode(pathname);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const count = useUnreadNotificationCount(chrome === "full");
  const grants = usePartnerWorkspaceGrants();
  const unread = count.isSuccess ? count.data?.unread ?? null : null;
  const badge = unreadBadgeDisplay(unread);

  const specialty = specialtyShellHome(resolveWorkspaces(grants.grants ?? []));
  const isWorkHome = pathname === "/home" && (specialty as string) === "work";
  const isDarkHero = isWorkHome || pathname.startsWith("/work");

  useEffect(() => subscribeOpenAlerts(() => setAlertsOpen(true)), []);

  // Rides (brief Revision 2): a captain gets the Rides tabs and the Rides home; everyone else, and
  // every iPhone, keeps the shell below unchanged.
  const isCaptain = isCaptainShell(useCaptainStatus().data, Platform.OS);
  useEffect(() => {
    if (isCaptain && pathname === "/home") router.replace("/rides");
  }, [isCaptain, pathname, router]);

  // An approved car owner with no other work has the shared rides home as theirs.
  const onlySharing = useOnlySharing();
  useEffect(() => {
    if (onlySharing && pathname === "/home") router.replace(OWNER.home as never);
  }, [onlySharing, pathname, router]);

  // The vehicle screens draw their own header, and so do the home and money of a partner who has
  // vehicles. That partner's tabs look like the vehicle screens everywhere.
  const { host } = useVehicleHost();
  const onVehicles = pathname.startsWith("/rentals/vehicles");
  const ownHeader = onVehicles || (host && (pathname === "/home" || pathname === "/money"));
  if (chrome === "focused" && onVehicles) return <Slot />;

  // The job pages (post a job, a job's applicants) carry their own back control and title, so they
  // get no bar of their own, only room for the status bar.
  if (chrome === "focused" && pathname.startsWith("/listings/")) {
    return (
      <View className="flex-1 bg-canvas" style={{ paddingTop: insets.top }}>
        <Slot />
      </View>
    );
  }

  if (chrome === "focused") {
    return (
      <View className="flex-1 bg-canvas">
        <View
          style={{
            paddingTop: Math.max(insets.top, 16) + 10,
            elevation: 4,
            shadowColor: "#000",
            shadowOffset: { width: 0, height: 2 },
            shadowOpacity: 0.06,
            shadowRadius: 10,
          }}
          className="rounded-b-[2.25rem] bg-surface px-4 pb-4 flex-row items-center justify-between"
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("common.goBack")}
            onPress={() => handleFocusedBack(() => safeBack(router))}
            className="h-11 w-11 items-center justify-center rounded-control active:bg-surface-hover"
          >
            <ArrowLeft size={20} color="#071328" />
          </Pressable>
          <Text className="flex-1 px-2 text-center text-base font-semibold text-text">
            {pathname === "/me/delete-account" ? t("apply.account.delete.headerTitle") : focusedHeaderTitle(pathname, null)}
          </Text>
          <View className="h-11 w-11" />
        </View>
        <Slot />
      </View>
    );
  }

  const rawNav = isCaptain ? RIDES_TAP_FIRST_NAV : primaryShellNavFor(grants.grants ?? []);
  const activeNav = dockNavFor(rawNav);
  // Home leads the bar as an ordinary tab, then the rest in their registry order.
  const homeItems = activeNav.filter((item) => item.href === "/home" || item.label === "Home");
  const otherItems = activeNav.filter((item) => item.href !== "/home" && item.label !== "Home");
  const tabItems = [...homeItems, ...otherItems];

  if (pathname === "/stays" || pathname.startsWith("/stays/") || ((pathname === "/home" || pathname === "/money" || pathname === "/me") && specialty === "stays")) {
    return <><StaysPortalShell pathname={pathname} items={rawNav} onAlerts={() => setAlertsOpen(true)} navigation={tabItems.map(item => renderTab(item, pathname, router, setAlertsOpen, unread, badge))}><Slot /></StaysPortalShell><NotificationPanel open={alertsOpen} onOpenChange={setAlertsOpen} unreadCount={unread} workspaceKeys={(grants.grants ?? []).map(grant => grant.workspaceKey)} /></>;
  }

  return (
    <View className={cn("flex-1", isDarkHero ? "bg-navy-900" : "bg-canvas")}>
      {/* Top header: logo on the left, alerts and account on the right */}
      {chrome === "full" && !ownHeader ? (
        <View
          style={{ paddingTop: insets.top + 8 }}
          className={cn(
            "z-30 flex-row items-center justify-between border-b px-4 pb-3",
            isDarkHero ? "border-white/10 bg-navy-900" : "border-line bg-surface",
          )}
        >
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={t("shell.nav.home")}
            onPress={() => router.push("/home")}
            className="flex-row items-center active:opacity-80"
          >
            <Logo dark={isDarkHero} />
          </Pressable>

          <View className="flex-row items-center gap-1">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("common.account")}
              onPress={() => router.push("/me" as never)}
              className={cn(
                "size-10 items-center justify-center rounded-full",
                isDarkHero ? "active:bg-white/10" : "active:bg-surface-hover",
              )}
            >
              <UserCircle2 size={24} color={isDarkHero ? "#ffffff" : "#071328"} strokeWidth={1.7} />
            </Pressable>
            <HeaderSignOut dark={isDarkHero} />
          </View>
        </View>
      ) : null}

      {/* The notification permission ask. Not on the work Home: its go-online check already says
          when notifications are off, with a button to fix it, and two banners said it twice. */}
      {isWorkHome || ownHeader ? null : <PushPermissionBanner sharing={onlySharing} />}

      {/* Main Content Area */}
      <View className="flex-1">
        <Slot />
      </View>
      {ownHeader ? <PushPermissionBanner sharing={onlySharing} /> : null}

      {/* Bottom tab bar: flat, equal tabs */}
      {!showsTabBar(pathname) ? null : onlySharing ? (
        // Profile and language, opened from a car owner's Me, keep the shared rides tabs.
        <Dock within current="me" />
      ) : host || onVehicles ? (
        <View style={{ paddingBottom: Math.max(insets.bottom, 6) }} className="border-t border-line bg-surface px-1.5">
          <View className="w-full max-w-md flex-row self-center">
            {tabItems.map((item) => (
              <VehicleDockTab
                key={item.href}
                item={host && item.href === "/rentals" ? { ...item, href: "/rentals/vehicles", activePrefix: "/rentals" } : item}
                pathname={pathname}
                unread={unread}
                badge={badge}
                onAlerts={() => setAlertsOpen(true)}
              />
            ))}
          </View>
        </View>
      ) : (
        <View
          style={{ paddingBottom: Math.max(insets.bottom, 8) }}
          className="border-t border-line bg-surface px-2 pt-1.5"
        >
          <View className="mx-auto w-full max-w-md flex-row items-end">
            {tabItems.map((item) => renderTab(item, pathname, router, setAlertsOpen, unread, badge))}
          </View>
        </View>
      )}

      <NotificationPanel
        open={alertsOpen}
        onOpenChange={setAlertsOpen}
        unreadCount={unread}
        workspaceKeys={(grants.grants ?? []).map((grant) => grant.workspaceKey)}
      />
    </View>
  );
}

const DOCK_ICONS: Readonly<Record<string, LucideIcon>> = {
  "/home": House,
  "/rentals/vehicles": HardHat,
  "/rentals": HardHat,
  "/money": Wallet,
  "/me": CircleUserRound,
};

/** One tab in the look of the vehicle screens: a bar on top and a filled icon where the partner is. */
function VehicleDockTab({
  item,
  pathname,
  unread,
  badge,
  onAlerts,
}: {
  item: WorkspaceNavItem;
  pathname: string;
  unread: number | null;
  badge: string | null;
  onAlerts: () => void;
}) {
  const router = useRouter();
  const alerts = item.kind === "notifications";
  const Icon = alerts ? Bell : (DOCK_ICONS[item.href] ?? (item.icon as LucideIcon));
  const owned = item.activePrefix ?? item.href;
  const on = !alerts && (pathname === owned || pathname.startsWith(`${owned}/`));
  return (
    <Pressable
      accessibilityRole={alerts ? "button" : "tab"}
      accessibilityLabel={alerts ? unreadBadgeLabel(unread) : item.label}
      accessibilityState={alerts ? undefined : { selected: on }}
      onPress={alerts ? onAlerts : () => router.push(item.href as never)}
      className="min-h-[57px] flex-1 items-center justify-center gap-[3px] active:opacity-70"
    >
      <View className={cn("absolute top-0 h-[3px] w-[64%] rounded-full", on && "bg-action")} />
      <Icon
        size={21}
        strokeWidth={1.85}
        color={on ? COLOR_TOKENS.textLink : PALETTE.warm[600]}
        fill={on ? PALETTE.signal[100] : "none"}
      />
      <Text className={cn("text-center text-xs font-bold", on ? "text-text-link" : "text-warm-600")}>{item.label}</Text>
      {alerts && badge ? (
        <View className="absolute right-3 top-1 min-h-[18px] min-w-[18px] items-center justify-center rounded-full bg-action px-1">
          <Text className="text-xs font-bold text-text">{badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

function renderTab(
  item: WorkspaceNavItem,
  pathname: string,
  router: ReturnType<typeof useRouter>,
  setAlertsOpen: (open: boolean) => void,
  unread: number | null,
  badge: string | null,
) {
  const Icon = item.icon as LucideIcon;
  const tabClass = "relative min-h-[3.25rem] flex-1 items-center justify-center gap-1 px-1 active:opacity-70";

  if (item.kind === "notifications") {
    return (
      <Pressable
        key={item.href}
        accessibilityRole="button"
        accessibilityLabel={unreadBadgeLabel(unread)}
        onPress={() => setAlertsOpen(true)}
        className={tabClass}
      >
        <Icon size={22} color="#756c5e" strokeWidth={1.8} />
        <Text className="text-[11px] leading-none font-medium text-text-muted">{item.label}</Text>
        {badge ? (
          <View className="absolute right-4 top-0.5 min-h-4 min-w-4 items-center justify-center rounded-full bg-signal-500 px-1">
            <Text className="text-[9px] leading-[14px] font-bold text-white">{badge}</Text>
          </View>
        ) : null}
      </Pressable>
    );
  }

  const owned = item.activePrefix ?? item.href;
  // Home matches exactly: a captain's Home is /rides, which also prefixes History and Wallet.
  const bookingTab = pathname === "/stays/bookings" || pathname.startsWith("/stays/bookings/");
  const isCurrent = item.label === "Home" ? pathname === item.href :
    !(owned === "/stays" && bookingTab) && (pathname === owned || pathname.startsWith(owned + "/"));

  return (
    <Pressable
      key={item.href}
      accessibilityRole="tab"
      accessibilityState={{ selected: isCurrent }}
      aria-selected={isCurrent}
      onPress={() => router.push(item.href === "/stays" ? "/stays?tab=properties" : item.href as never)}
      className={tabClass}
    >
      {isCurrent ? <View className="absolute -top-1.5 h-0.5 w-8 rounded-full bg-signal-500" /> : null}
      <Icon size={22} color={isCurrent ? "#071328" : "#756c5e"} strokeWidth={isCurrent ? 2.5 : 1.8} />
      <Text className={cn("text-[11px] leading-none", isCurrent ? "font-bold text-text" : "font-medium text-text-muted")}>
        {item.label}
      </Text>
    </Pressable>
  );
}
