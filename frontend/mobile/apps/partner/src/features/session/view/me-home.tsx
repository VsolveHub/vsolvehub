// Ported from frontend/apps/partner/features/session/view/me-home.tsx
import { hasWorkspaceAction } from "@vsolve/query/native";
import { COLOR_TOKENS, Text, cn, useT } from "@vsolve/mobile-ui";
import { useMobileLogout } from "@vsolve/mobile-core";
import * as WebBrowser from "expo-web-browser";
import { useRouter } from "expo-router";
import {
  FileCheck2,
  Bell,
  BellRing,
  Briefcase,
  ChevronRight,
  FolderKanban,
  Globe,
  HardHat,
  Phone,
  Power,
  ShieldCheck,
  User,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react-native";
import { PushDiagnosticsModal } from "@/features/notifications/view/push-diagnostics-modal";
import { useState, type ReactNode } from "react";
import { Linking, Platform, Pressable, ScrollView, View } from "react-native";

import { usePartnerProfile } from "@/features/profile/queries";
import { PartnerPresence } from "@/features/presence/view/partner-presence";
import { isCaptainShell } from "@/features/rides/model/shell";
import { useCaptainStatus } from "@/features/rides/queries";
import { WORKFORCE_WORKSPACE } from "@/features/workspace/registry";
import { usePartnerWorkspaceGrants } from "@/features/workspace/queries";
import { PARTNER_SUPPORT_HOURS, PARTNER_SUPPORT_PHONE, PARTNER_SUPPORT_PHONE_DISPLAY } from "@/features/support/contact";

const WEB_BASE = process.env.EXPO_PUBLIC_WEB_BASE_URL ?? "https://partner.vsolvehub.com";

export function MeHome() {
  const t = useT();
  const router = useRouter();
  const logout = useMobileLogout();
  const [signingOut, setSigningOut] = useState(false);
  const [showPushDiagnostics, setShowPushDiagnostics] = useState(false);
  const grants = usePartnerWorkspaceGrants();
  const canManageCrew = hasWorkspaceAction(grants.grants ?? [], WORKFORCE_WORKSPACE, "crew.manage");
  // A captain goes on and off duty from Rides Home. "Your availability" is the home-services
  // switch, which means nothing to a captain and only showed a second, unrelated Go online.
  const isCaptain = isCaptainShell(useCaptainStatus().data, Platform.OS);

  return (
    <ScrollView className="flex-1 bg-canvas" contentContainerClassName="gap-4 pb-8">
      {/* Clean Professional Profile Card */}
      <IdentityCard />

      {/* Live Availability Toggle Card (home-services partners) */}
      {isCaptain ? null : (
        <View className="px-4">
          <PartnerPresence />
        </View>
      )}

      {/* Account & Profile Section */}
      <Section title={t("me.home.sectionAccountProfile")}>
        <SettingsRow
          icon={User}
          title={t("me.home.personalProfileTitle")}
          subtitle={t("me.home.personalProfileSubtitle")}
          boxBg="bg-blue-50"
          boxBorder="border-blue-100"
          iconColor="#00246b"
          onPress={() => router.push("/me/profile")}
        />
        <SettingsRow
          icon={FileCheck2}
          title={t("screens.applicationDocuments2")}
          subtitle={t("screens.yourApplicationKycDocumentsAndAgreements")}
          boxBg="bg-emerald-50"
          boxBorder="border-emerald-100"
          iconColor="#047857"
          onPress={() => router.push("/me/documents" as never)}
        />
        <SettingsRow
          icon={Globe}
          title={t("me.language.title")}
          subtitle={t("me.home.appLanguageSubtitle")}
          boxBg="bg-purple-50"
          boxBorder="border-purple-100"
          iconColor="#6b21a8"
          onPress={() => router.push("/me/language")}
        />
        <SettingsRow
          icon={Bell}
          title={t("screens.notificationPreferences")}
          subtitle={t("screens.alertsPushPreferences")}
          boxBg="bg-amber-50"
          boxBorder="border-amber-100"
          iconColor="#d97706"
          onPress={() => router.push("/me/notifications" as never)}
        />
        <SettingsRow
          icon={BellRing}
          title={t("jobAlerts.title")}
          subtitle={t("jobAlerts.card.test")}
          boxBg="bg-warning-surface"
          boxBorder="border-warning-line"
          iconColor={COLOR_TOKENS.warning}
          onPress={() => router.push("/job-alerts" as never)}
        />
        <SettingsRow
          icon={Bell}
          title={t("screens.pushNotificationDiagnostics")}
          subtitle={t("screens.tokenStatusPermissionsAlertTests")}
          boxBg="bg-orange-50"
          boxBorder="border-orange-100"
          iconColor="#f87000"
          onPress={() => setShowPushDiagnostics(true)}
        />
        <SettingsRow
          icon={User}
          title={t("screens.deleteAccount")}
          subtitle={t("screens.askUsToEraseDataWe")}
          boxBg="bg-red-50"
          boxBorder="border-red-100"
          iconColor="#b3261e"
          onPress={() => router.push("/me/delete-account")}
        />
      </Section>

      {/* Work & Financials Section */}
      <Section title={t("me.home.sectionWorkFinancials")}>
        <SettingsRow
          icon={Wallet}
          title={t("me.home.moneyTitle")}
          subtitle={t("me.home.moneySubtitle")}
          boxBg="bg-emerald-50"
          boxBorder="border-emerald-100"
          iconColor="#0e7c3a"
          onPress={() => router.push("/money")}
        />
        <SettingsRow
          icon={Wallet}
          title={t("screens.rateCard")}
          subtitle={t("screens.thePricesYouPublish")}
          boxBg="bg-blue-50"
          boxBorder="border-blue-100"
          iconColor="#00246b"
          onPress={() => router.push("/me/rate-card")}
        />
        {canManageCrew ? (
          <SettingsRow
            icon={Users}
            title={t("me.home.crewTitle")}
            subtitle={t("me.home.crewSubtitle")}
            boxBg="bg-amber-50"
            boxBorder="border-amber-100"
            iconColor="#f87000"
            onPress={() => router.push("/me/crew")}
          />
        ) : null}
      </Section>

      {/* Specialty Workspaces Section */}
      <Section title={t("screens.specialtyWorkspaces")}>
        <SettingsRow
          icon={HardHat}
          title={t("screens.rentalEquipmentWorkspace")}
          subtitle={t("screens.manageRentalInventoryToolsOrders")}
          boxBg="bg-amber-50"
          boxBorder="border-amber-100"
          iconColor="#d97706"
          onPress={() => router.push("/rentals")}
        />
        <SettingsRow
          icon={FolderKanban}
          title={t("screens.stayPgHosting")}
          subtitle={t("screens.hostHostelPgRoomsManageLeads")}
          boxBg="bg-blue-50"
          boxBorder="border-blue-100"
          iconColor="#2563eb"
          onPress={() => router.push("/stays")}
        />
        <SettingsRow
          icon={Briefcase}
          title={t("screens.hiringJobPostings")}
          subtitle={t("screens.postJobOpeningsReviewCandidatePipeline")}
          boxBg="bg-indigo-50"
          boxBorder="border-indigo-100"
          iconColor="#4f46e5"
          onPress={() => router.push("/listings")}
        />
      </Section>

      {/* Support & Safety Section */}
      <Section title={t("me.home.sectionSupportSafety")}>
        <SettingsRow
          icon={Phone}
          title={t("me.home.helplineTitle")}
          subtitle={`${PARTNER_SUPPORT_PHONE_DISPLAY} • ${PARTNER_SUPPORT_HOURS}`}
          boxBg="bg-teal-50"
          boxBorder="border-teal-100"
          iconColor="#0D9488"
          onPress={() => void Linking.openURL(`tel:${PARTNER_SUPPORT_PHONE}`)}
        />
        <SettingsRow
          icon={Globe}
          title={t("proposal.screens.sheet.terms")}
          subtitle={t("screens.opensOnTheWebsite")}
          boxBg="bg-slate-50"
          boxBorder="border-slate-150"
          iconColor="#64748B"
          onPress={() => void WebBrowser.openBrowserAsync(`${WEB_BASE}/terms`)}
        />
        <SettingsRow
          icon={ShieldCheck}
          title={t("screens.privacy")}
          subtitle={t("screens.opensOnTheWebsite")}
          boxBg="bg-slate-50"
          boxBorder="border-slate-150"
          iconColor="#64748B"
          onPress={() => void WebBrowser.openBrowserAsync(`${WEB_BASE}/privacy`)}
        />
      </Section>

      {/* Sign Out Action Button */}
      <View className="px-4 pt-2">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("common.signOut")}
          disabled={signingOut}
          onPress={() => {
            setSigningOut(true);
            void logout().finally(() => setSigningOut(false));
          }}
          className="min-h-12 w-full flex-row items-center justify-center gap-2 rounded-2xl border border-danger-line bg-danger-surface active:opacity-80"
        >
          <Power size={18} color="#DC2626" strokeWidth={2.4} />
          <Text className="text-sm font-bold text-danger-text">
            {signingOut ? "Signing out…" : "Sign Out"}
          </Text>
        </Pressable>
      </View>

      <PushDiagnosticsModal
        open={showPushDiagnostics}
        onOpenChange={setShowPushDiagnostics}
      />
    </ScrollView>
  );
}

function IdentityCard() {
  const t = useT();
  const profile = usePartnerProfile();
  const trade = profile.data?.skills[0] ?? null;
  const displayName = profile.data?.display_name ?? "Partner";
  const initial = displayName.charAt(0).toUpperCase() || "P";

  return (
    <View className="mx-4 mt-3 rounded-2xl border border-line bg-surface p-4">
      <View className="flex-row items-center justify-between gap-3">
        <View className="min-w-0 flex-1 flex-row items-center gap-3.5">
          {/* Subtle clean avatar with online emerald dot */}
          <View className="relative shrink-0">
            <View className="size-12 items-center justify-center rounded-full bg-navy-900">
              <Text className="text-base font-bold text-white">{initial}</Text>
            </View>
            <View className="absolute bottom-0 right-0 size-3.5 rounded-full border-2 border-surface bg-success" />
          </View>

          {/* Name & Details */}
          <View className="min-w-0 flex-1">
            <Text className="text-base font-bold text-text">
              {displayName}
            </Text>
            <Text className="mt-0.5 text-xs text-text-secondary">
              {profile.data?.phone_number ?? "—"}
            </Text>
            {trade ? (
              <View className="mt-1.5 self-start rounded-md border border-line bg-surface-sunken px-2 py-0.5">
                <Text className="text-xs font-medium text-navy-800">{trade}</Text>
              </View>
            ) : null}
          </View>
        </View>

        {/* Verified Status Pill */}
        <View className="shrink-0 self-start">
          <View className="flex-row items-center gap-1 rounded-full border border-success-line bg-success-surface px-2.5 py-1">
            <ShieldCheck size={12} color="#059669" />
            <Text className="text-xs font-bold text-success-text">{t("me.home.verified")}</Text>
          </View>
        </View>
      </View>
    </View>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="gap-1.5 px-4">
      <Text className="px-1 text-xs font-bold uppercase tracking-wider text-text-muted">{title}</Text>
      <View className="overflow-hidden rounded-2xl border border-line bg-surface divide-y divide-line/60">
        {children}
      </View>
    </View>
  );
}

function SettingsRow({
  icon: Icon,
  title,
  subtitle,
  boxBg,
  boxBorder,
  iconColor,
  onPress,
}: {
  icon: LucideIcon;
  title: string;
  subtitle: string;
  boxBg: string;
  boxBorder: string;
  iconColor: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="flex-row items-center justify-between p-3.5 active:bg-surface-sunken"
    >
      <View className="min-w-0 flex-1 flex-row items-center gap-3.5">
        <View className={cn("size-10 shrink-0 items-center justify-center rounded-xl border", boxBg, boxBorder)}>
          <Icon size={20} color={iconColor} strokeWidth={2.2} />
        </View>
        <View className="min-w-0 flex-1">
          <Text className="text-sm font-bold text-text leading-tight">
            {title}
          </Text>
          <Text className="mt-0.5 text-xs text-text-secondary">
            {subtitle}
          </Text>
        </View>
      </View>
      <ChevronRight size={18} color="#a89f90" className="shrink-0" />
    </Pressable>
  );
}
