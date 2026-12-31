// Ported from frontend/apps/partner/features/session/view/me-home.tsx.
import { hasWorkspaceAction } from "@vsolve/query/native";
import { COLOR_TOKENS, FontScaleCap, Text, cn, useT, useTranslator } from "@vsolve/mobile-ui";
import { useMobileLogout } from "@vsolve/mobile-core";
import { useRouter } from "expo-router";
import { BatteryCharging, Briefcase, ChevronRight, FileText, Globe, IndianRupee, Phone, Power, ShieldCheck, SlidersHorizontal, Smartphone, User, Users, Volume2, Wallet, type LucideIcon } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { Image, Linking, Platform, Pressable, ScrollView, View } from "react-native";
import { openPartnerLegalPage } from "@/features/legal/open-legal-page";
import { usePartnerProfile } from "@/features/profile/queries";
import { PartnerPresence } from "@/features/presence/view/partner-presence";
import { isCaptainShell } from "@/features/rides/model/shell";
import { useCaptainStatus } from "@/features/rides/queries";
import { ART_RATIO, VEHICLE_ART } from "@/features/rides/art";
import type { VehicleType } from "@/features/rides/model/vehicle";
import { BatteryHelpSheet } from "@/features/rides/view/battery-help";
import { vehicleLabel } from "@/features/rides/view/captain-kit";
import { VehicleSheet } from "@/features/rides/view/vehicle-sheet";
import { WORKFORCE_WORKSPACE, resolveWorkspaces, specialtyShellHome } from "@/features/workspace/registry";
import { usePartnerWorkspaceGrants } from "@/features/workspace/queries";
import { PARTNER_SUPPORT_HOURS_KEY, PARTNER_SUPPORT_PHONE, PARTNER_SUPPORT_PHONE_DISPLAY } from "@/features/support/contact";
import { Button, Card } from "@/features/stays/view/stays-controls";

const LANGUAGE_NAMES = { "en-IN": "English", "te-IN": "\u0c24\u0c46\u0c32\u0c41\u0c17\u0c41", "hi-IN": "\u0939\u093f\u0928\u094d\u0926\u0940" };
/** `owner` is a car owner's Me: their car card in place of the name card, their own rows, and
 *  nothing of the home-services work. */
export function MeHome({ owner }: { owner?: { card: ReactNode; rows: ReactNode } }) {
  const t = useT(); const { locale } = useTranslator(); const router = useRouter(); const logout = useMobileLogout();
  const [signingOut, setSigningOut] = useState(false);
  const grants = usePartnerWorkspaceGrants();
  const specialty = specialtyShellHome(resolveWorkspaces(grants.grants ?? []));
  const showPresence = !owner && !grants.isPending && specialty === null;
  const showMoney = !owner && !grants.isPending && specialty !== "listings";
  const canManageCrew = !owner && hasWorkspaceAction(grants.grants ?? [], WORKFORCE_WORKSPACE, "crew.manage");
  // A captain goes on and off duty from Rides Home. "Your availability" is the home-services
  // switch, which means nothing to a captain and only showed a second, unrelated Go online.
  const captain = useCaptainStatus().data;
  const isCaptain = !owner && isCaptainShell(captain, Platform.OS);
  // An owner who also does other work keeps the job wording: the one switch covers both.
  const sharing = Boolean(owner) && grants.grants?.length === 0 && !isCaptainShell(captain, Platform.OS);
  // A captain's Rides section (Partner-Captain-Premium-V3.html "Me"): the vehicle, to read, and
  // the battery steps that keep ride requests coming with the screen off.
  const vehicle = isCaptain ? captain?.vehicle ?? null : null;
  const [vehicleOpen, setVehicleOpen] = useState(false);
  const [batteryOpen, setBatteryOpen] = useState(false);
  return <FontScaleCap max={1}><ScrollView className="flex-1 bg-canvas" contentContainerClassName="mx-auto w-full max-w-4xl pb-8 lg:pb-12">
    {owner ? <View className="px-4 pt-4">{owner.card}</View> : <IdentityCard />}
    {showPresence && !isCaptain && <View className="px-4 pt-3"><PartnerPresence /></View>}
    <View className="gap-4 px-4 pt-4">
      {owner?.rows}
      <Section title={t("me.home.sectionAccountProfile")}>
        <SettingsRow icon={User} title={t("me.home.personalProfileTitle")} subtitle={t("me.home.personalProfileSubtitle")} tone="profile" onPress={() => router.push("/me/profile")} />
        {/* A car owner's documents are among their own rows. */}
        {!owner && <SettingsRow icon={FileText} title={t("me.home.documentsTitle")} subtitle={t("me.home.documentsSubtitle")} tone="documents" onPress={() => router.push("/me/documents" as never)} />}
        <SettingsRow icon={Globe} title={t("me.home.appLanguageTitle")} subtitle={LANGUAGE_NAMES[locale]} tone="language" onPress={() => router.push("/me/language")} last />
      </Section>
      <Section title={t("me.home.sectionNotifications")}>
        <SettingsRow
          icon={SlidersHorizontal}
          title={t("screens.notificationPreferences")}
          subtitle={t(sharing ? "owner.notify.intro" : "screens.configureRealTimeAlertsForIncoming")}
          tone="notifications"
          onPress={() => router.push("/me/notifications" as never)}
        />
        {showPresence ? (
          <SettingsRow
            icon={Volume2}
            title={t("jobAlerts.title")}
            subtitle={t("jobAlerts.card.setupHint")}
            tone="crew"
            onPress={() => router.push("/job-alerts" as never)}
          />
        ) : null}
        <SettingsRow
          icon={Smartphone}
          title={t("screens.pushNotificationDiagnostics")}
          subtitle={t("screens.inspectThisPhoneSOnesignalSubscription")}
          tone="profile"
          onPress={() => router.push("/me/push-diagnostics" as never)}
          last
        />
      </Section>
      {isCaptain && <Section title={t("rides.me.section")}>
        {vehicle && <SettingsRow lead={VEHICLE_ART[vehicle.vehicle_type as VehicleType] ? <Image source={VEHICLE_ART[vehicle.vehicle_type as VehicleType]} resizeMode="contain" style={{ width: 44, height: 44 / ART_RATIO }} accessibilityIgnoresInvertColors /> : undefined} icon={Briefcase} title={t("rides.vehicle.title")} subtitle={`${vehicleLabel(t, vehicle.vehicle_type)} \u00b7 ${vehicle.registration_number}`} tone="crew" onPress={() => setVehicleOpen(true)} />}
        <SettingsRow icon={BatteryCharging} title={t("rides.home.battery")} subtitle={t("rides.me.batteryHint")} tone="documents" onPress={() => setBatteryOpen(true)} last />
      </Section>}
      {(showMoney || canManageCrew || (showPresence && !isCaptain)) && <Section title={t("me.home.sectionWorkFinancials")}>
        {/* Services partners: every kind of work they do (contract 1.138.0). */}
        {showPresence && !isCaptain && <SettingsRow icon={Briefcase} title={t("work.mine.title")} subtitle={t("work.mine.rowSubtitle")} tone="profile" onPress={() => router.push("/me/work" as never)} last={!showMoney && !canManageCrew} />}
        {showMoney && <SettingsRow icon={Wallet} title={t("me.home.moneyTitle")} subtitle={t("me.home.moneySubtitle")} tone="documents" onPress={() => router.push("/money")} last={!canManageCrew} />}
        {canManageCrew && <SettingsRow icon={Users} title={t("me.home.crewTitle")} subtitle={t("me.home.crewSubtitle")} tone="crew" onPress={() => router.push("/me/crew")} />}
        {canManageCrew && <SettingsRow icon={IndianRupee} title={t("me.home.dayRatesTitle")} subtitle={t("me.home.dayRatesSubtitle")} tone="documents" onPress={() => router.push("/me/day-rates" as never)} last />}
      </Section>}
      <Section title={t("me.home.sectionSupportSafety")}><SettingsRow icon={Phone} title={t("me.home.helplineTitle")} subtitle={`${PARTNER_SUPPORT_PHONE_DISPLAY} \u2022 ${t(PARTNER_SUPPORT_HOURS_KEY)}`} tone="support" onPress={() => { void Linking.openURL(`tel:${PARTNER_SUPPORT_PHONE}`); }} last /></Section>
      <Section title={t("me.home.sectionLegal")}>
        <SettingsRow icon={FileText} title={t("me.home.terms")} tone="documents" onPress={() => openPartnerLegalPage("/terms")} />
        <SettingsRow icon={ShieldCheck} title={t("me.home.privacy")} tone="profile" onPress={() => openPartnerLegalPage("/privacy")} last />
      </Section>
      <Pressable accessibilityRole="link" onPress={() => router.push("/me/delete-account")} className="min-h-touch rounded-xl border border-line bg-surface p-4"><Text className="font-semibold text-danger-text">{t("apply.account.delete.headerTitle")}</Text></Pressable>
      <View className="pt-2"><Button variant="outline" size="lg" block className="h-12 border-red-200 bg-red-50/40 active:bg-red-50" loading={signingOut} loadingLabel={t("common.signingOut")} onPress={() => { setSigningOut(true); void logout().finally(() => setSigningOut(false)); }}><Power size={16} color={COLOR_TOKENS.danger} /><Text className="text-base font-bold text-red-700">{t("common.signOut")}</Text></Button></View>
    </View>
  </ScrollView>
    {isCaptain && <BatteryHelpSheet open={batteryOpen} onClose={() => setBatteryOpen(false)} />}
    {vehicle && <VehicleSheet vehicle={vehicle} open={vehicleOpen} onClose={() => setVehicleOpen(false)} />}
  </FontScaleCap>;
}
function IdentityCard() {
  const t = useT(); const profile = usePartnerProfile(); const trade = profile.data?.skills[0] ?? null;
  const name = profile.data?.display_name ?? t("me.home.defaultName");
  return <Card padding="none" className="mx-4 mt-3 rounded-2xl p-4"><View className="flex-row items-center justify-between gap-3">
    <View className="min-w-0 flex-1 flex-row items-center gap-3.5"><View className="relative shrink-0"><View className="size-12 items-center justify-center rounded-full bg-navy-900"><Text className="text-base font-bold text-white">{name.charAt(0).toUpperCase() || "P"}</Text></View><View className="absolute bottom-0 right-0 size-3.5 rounded-full border-2 border-surface bg-emerald-500" /></View><View className="min-w-0 flex-1"><Text numberOfLines={1} className="text-base font-bold leading-tight text-navy-900">{name}</Text><Text numberOfLines={1} className="mt-0.5 text-xs text-text-secondary">{profile.data?.phone_number ?? "\u2014"}</Text>{trade && <View className="mt-1.5 self-start rounded-md border border-line bg-surface-sunken px-2 py-0.5"><Text className="text-[11px] font-medium text-navy-800">{trade}</Text></View>}</View></View>
    <View className="self-start rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1"><View className="flex-row items-center gap-1"><ShieldCheck size={12} color={COLOR_TOKENS.settingsDocuments} /><Text className="text-[11px] font-bold text-emerald-700">{t("me.home.verified")}</Text></View></View>
  </View></Card>;
}
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return <View className="gap-1.5"><Text className="px-1 text-[11px] font-bold uppercase tracking-wider text-text-muted">{title}</Text><Card padding="none" className="overflow-hidden rounded-2xl">{children}</Card></View>;
}
export function SettingsRow({ icon: Icon, lead, title, subtitle, tone, onPress, last }: { icon: LucideIcon; lead?: ReactNode; title: string; subtitle?: string; tone: "profile" | "documents" | "language" | "notifications" | "support" | "crew"; onPress: () => void; last?: boolean }) {
  const colours = { profile: COLOR_TOKENS.settingsProfile, documents: COLOR_TOKENS.settingsDocuments, language: COLOR_TOKENS.settingsLanguage, notifications: COLOR_TOKENS.action, support: COLOR_TOKENS.settingsSupport, crew: COLOR_TOKENS.warning };
  const surfaces = { profile: "bg-blue-50 border-blue-100", documents: "bg-emerald-50 border-emerald-100", language: "bg-purple-50 border-purple-100", notifications: "bg-orange-50 border-orange-100", support: "bg-teal-50 border-teal-100", crew: "bg-amber-50 border-amber-100" };
  return <Pressable accessibilityRole="link" onPress={onPress} className={cn("flex-row items-center justify-between gap-2 p-3.5 active:bg-surface-sunken", !last && "border-b border-line/60")}><View className="min-w-0 flex-1 flex-row items-center gap-3.5">{lead ? <View className="size-10 shrink-0 items-center justify-center">{lead}</View> : <View className={cn("size-10 shrink-0 items-center justify-center rounded-xl border", surfaces[tone])}><Icon size={20} color={colours[tone]} /></View>}<View className="min-w-0 flex-1"><Text className="text-sm font-bold leading-tight text-navy-900">{title}</Text>{subtitle && <Text numberOfLines={2} className="mt-0.5 text-xs text-text-secondary">{subtitle}</Text>}</View></View><ChevronRight size={20} color={COLOR_TOKENS.textMuted} /></Pressable>;
}
