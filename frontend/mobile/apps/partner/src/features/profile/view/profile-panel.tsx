// Ported from frontend/apps/partner/features/profile/view/profile-panel.tsx
import { ServicePreferences } from "./service-preferences";
import { experienceLabel } from "@vsolve/query/partner-preferences";
import { describeError } from "@vsolve/query/native";
import {
  Button,
  Card,
  cn,
  COLOR_TOKENS,
  ErrorState,
  FluidTextInput,
  FontScaleCap,
  PALETTE,
  Skeleton,
  Text,
  type Translator,
  useMaxFontScale,
  useT,
  useTranslator,
} from "@vsolve/mobile-ui";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  Briefcase,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  ExternalLink,
  FileText,
  Lock,
  MapPin,
  Phone,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react-native";
import { useMemo, useState, type ReactNode } from "react";
import { Pressable, ScrollView, View, useWindowDimensions } from "react-native";

import { BANK_ACCOUNT_ROUTE } from "@/features/earnings/view/payout-account-card";
import {
  PARTNER_SUPPORT_HOURS_KEY,
  PARTNER_SUPPORT_PHONE_DISPLAY,
  openSupportCall,
} from "@/features/support/contact";

import { OWNER } from "@/features/shared-rides/routes";

import { formatDate } from "../model/format-date";
import { isNoProfileYet, usePartnerProfile, type PartnerProfile } from "../queries";
import { EditLocationDialog } from "./edit-location-dialog";

type Tone = "good" | "wait" | "stop";

function approvalCopyFor(
  status: string,
  t: Translator["t"],
): { title: string; body: string; tone: Tone } | null {
  switch (status) {
    case "APPROVED":
      return {
        title: t("me.profile.approval.approved.title"),
        body: t("me.profile.approval.approved.body"),
        tone: "good",
      };
    case "SUBMITTED":
      return {
        title: t("me.profile.approval.submitted.title"),
        body: t("me.profile.approval.submitted.body"),
        tone: "wait",
      };
    case "UNDER_REVIEW":
      return {
        title: t("me.profile.approval.underReview.title"),
        body: t("me.profile.approval.underReview.body"),
        tone: "wait",
      };
    case "CHANGES_REQUIRED":
      return {
        title: t("me.profile.approval.changesRequired.title"),
        body: t("me.profile.approval.changesRequired.body"),
        tone: "stop",
      };
    case "DRAFT":
      return {
        title: t("me.profile.approval.draft.title"),
        body: t("me.profile.approval.draft.body"),
        tone: "stop",
      };
    case "REJECTED":
      return {
        title: t("me.profile.approval.rejected.title"),
        body: t("me.profile.approval.rejected.body"),
        tone: "stop",
      };
    default:
      return null;
  }
}

const TONE_CONFIG: Record<
  Tone,
  {
    container: string;
    iconBg: string;
    iconColor: string;
    badge: string;
    badgeInk: string;
    Icon: LucideIcon;
    badgeKey: string;
  }
> = {
  good: {
    container: "border-emerald-200 bg-emerald-50",
    iconBg: "border-emerald-200 bg-emerald-100",
    iconColor: COLOR_TOKENS.settingsDocuments,
    badge: "border-emerald-300 bg-emerald-100",
    badgeInk: "text-emerald-800",
    Icon: CheckCircle2,
    badgeKey: "me.profile.badge.good",
  },
  wait: {
    container: "border-amber-200 bg-amber-50",
    iconBg: "border-amber-200 bg-amber-100",
    iconColor: COLOR_TOKENS.warning,
    badge: "border-amber-300 bg-amber-100",
    badgeInk: "text-amber-800",
    Icon: Clock,
    badgeKey: "me.profile.badge.wait",
  },
  stop: {
    container: "border-rose-200 bg-rose-50",
    iconBg: "border-rose-200 bg-rose-100",
    iconColor: COLOR_TOKENS.danger,
    badge: "border-rose-300 bg-rose-100",
    badgeInk: "text-rose-800",
    Icon: AlertTriangle,
    badgeKey: "me.profile.badge.stop",
  },
};

function Page({ children }: { children: ReactNode }) {
  return (
    <FontScaleCap max={1}>
      <ScrollView
        className="flex-1 bg-canvas"
        contentContainerClassName="mx-auto w-full max-w-3xl gap-4 px-4 py-4 pb-10 sm:gap-6 sm:px-6 sm:py-8 lg:max-w-5xl lg:px-8 xl:max-w-6xl"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {children}
      </ScrollView>
    </FontScaleCap>
  );
}

/** `sharing` leaves out what only home-services partners have, for somebody who only shares rides. */
export function ProfilePanel({ sharing = false }: { sharing?: boolean }) {
  const { locale } = useTranslator();
  const t = useT();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const profileQuery = usePartnerProfile();
  const [isEditingLocation, setIsEditingLocation] = useState(false);

  if (profileQuery.isPending) {
    return (
      <Page>
        <View className="flex-row items-center gap-2">
          <Skeleton className="h-6 w-24 rounded-lg" />
        </View>
        <Skeleton className="h-40 w-full rounded-2xl" />
        <View className="gap-3 sm:flex-row">
          <Skeleton className="h-20 w-full rounded-2xl sm:flex-1" />
          <Skeleton className="h-20 w-full rounded-2xl sm:flex-1" />
          <Skeleton className="h-20 w-full rounded-2xl sm:flex-1" />
        </View>
        <Skeleton className="h-48 w-full rounded-2xl" />
        <Skeleton className="h-36 w-full rounded-2xl" />
      </Page>
    );
  }

  if (profileQuery.isError) {
    return (
      <Page>
        {isNoProfileYet(profileQuery.error) ? (
          <ErrorState
            severity="warning"
            title={t("me.profile.noProfileTitle")}
            message={t("me.profile.noProfileMessage")}
            actionLabel={t("me.profile.openApplication")}
            onAction={() => router.push("/apply" as never)}
          />
        ) : (
          <ErrorState
            title={t("me.profile.loadErrorTitle")}
            message={describeError(profileQuery.error, "read").message}
            actionLabel={t("common.tryAgain")}
            onAction={() => void profileQuery.refetch()}
          />
        )}
      </Page>
    );
  }

  const profile = profileQuery.data;
  const approval = profile.approval_status;
  const status = approval === null ? null : approvalCopyFor(approval, t);
  const primaryCraft = profile.skills[0] ?? null;
  const hasLocation = Boolean(profile.default_location_text?.trim());
  const wide = width >= 640;
  const documents = sharing ? OWNER.documents : "/me/documents";
  const money = sharing ? OWNER.earnings : "/money";

  return (
    <Page>
      {/* Top Breadcrumb / Back Bar */}
      <View className="flex-row items-center justify-between gap-3">
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={t("me.language.backToAccount")}
          onPress={() => router.push("/me" as never)}
          className="min-h-10 flex-row items-center gap-2 rounded-xl active:opacity-70"
        >
          <View className="size-8 shrink-0 items-center justify-center rounded-lg border border-line bg-surface">
            <ArrowLeft size={16} color={COLOR_TOKENS.textSecondary} />
          </View>
          <Text className="text-sm font-semibold text-text-secondary">{t("me.language.backToAccount")}</Text>
        </Pressable>

        {approval === "APPROVED" ? (
          <View className="shrink-0 flex-row items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1">
            <ShieldCheck size={14} color={COLOR_TOKENS.settingsDocuments} />
            <Text className="text-xs font-semibold text-emerald-800">{t("me.profile.verifiedPartner")}</Text>
          </View>
        ) : null}
      </View>

      {!sharing && <Pressable accessibilityRole="link" onPress={() => router.push("/me/hours" as never)} className="min-h-touch rounded-xl border border-line bg-surface p-4"><Text className="font-semibold">{t("apply.schedule.pageTitle")}</Text></Pressable>}
      {!sharing && approval === "APPROVED" && <ServicePreferences profile={profile} />}
      {/* Hero Partner Identity Card */}
      <Card padding="none" className="relative overflow-hidden rounded-2xl p-4 sm:p-6">
        <View pointerEvents="none" className="absolute -right-12 -top-12 size-44 rounded-full bg-navy-100/40" />

        <View className="relative">
          <View className="flex-row items-start justify-between gap-3">
            <View className="min-w-0 flex-1 flex-row items-center gap-3.5 sm:gap-4">
              {/* Avatar with Status Indicator */}
              <View className="relative shrink-0">
                <LinearGradient
                  colors={[PALETTE.navy[800], PALETTE.navy[950]]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={{
                    width: wide ? 64 : 56,
                    height: wide ? 64 : 56,
                    borderRadius: 16,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text className="text-xl font-extrabold text-white sm:text-2xl">{initialOf(profile)}</Text>
                </LinearGradient>
                <View
                  className={cn(
                    "absolute -bottom-0.5 -right-0.5 size-3.5 rounded-full border-2 border-surface sm:size-4",
                    approval === "APPROVED" ? "bg-emerald-500" : "bg-amber-500",
                  )}
                />
              </View>

              {/* Partner Details */}
              <View className="min-w-0 flex-1">
                <View className="min-w-0 flex-row items-center gap-1.5">
                  <Text
                    numberOfLines={1}
                    accessibilityRole="header"
                    className="shrink text-lg font-bold tracking-tight text-navy-900 sm:text-xl"
                  >
                    {profile.display_name}
                  </Text>
                  {approval === "APPROVED" ? (
                    <View accessibilityLabel={t("me.profile.verifiedPartner")} className="shrink-0">
                      <ShieldCheck size={16} color={COLOR_TOKENS.settingsDocuments} />
                    </View>
                  ) : null}
                </View>

                <View className="mt-1 flex-row flex-wrap items-center gap-1.5">
                  <View className="flex-row items-center gap-1">
                    <Phone size={14} color={COLOR_TOKENS.textMuted} />
                    <Text className="text-xs font-medium text-text-secondary sm:text-sm">{profile.phone_number}</Text>
                  </View>
                  <View className="rounded-md border border-line bg-surface-sunken px-1.5 py-0.5">
                    <Text className="text-[9px] font-semibold uppercase tracking-wider text-text-muted">
                      {t("me.profile.primaryId")}
                    </Text>
                  </View>
                </View>
              </View>
            </View>
          </View>

          {/* Trade & Experience Row */}
          {primaryCraft || experienceLabel(profile, locale) ? (
            <View className="mt-3.5 flex-row flex-wrap items-center gap-2 border-t border-line/60 pt-3">
              {primaryCraft ? (
                <View className="max-w-full flex-row items-center gap-1.5 rounded-full border border-blue-100 bg-blue-50 px-3 py-1">
                  <Briefcase size={12} color={COLOR_TOKENS.settingsProfile} />
                  <Text numberOfLines={1} className="shrink text-xs font-semibold text-blue-800">
                    {primaryCraft}
                  </Text>
                </View>
              ) : null}
              {experienceLabel(profile, locale) ? (
                <View className="flex-row items-center gap-1.5 rounded-full border border-line bg-surface-sunken px-2.5 py-1">
                  <Award size={12} color={COLOR_TOKENS.textMuted} />
                  <Text className="text-xs font-medium text-text-secondary">
                    {experienceLabel(profile, locale)}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}

          {/* Credential Security Notice */}
          <View className="mt-3 justify-between gap-2 border-t border-line/60 pt-3 sm:flex-row sm:items-center">
            <View className="min-w-0 flex-1 flex-row items-start gap-1.5">
              <View className="mt-0.5 shrink-0">
                <Lock size={14} color={COLOR_TOKENS.textMuted} />
              </View>
              <Text className="min-w-0 flex-1 text-xs leading-relaxed text-text-secondary">
                {t("me.profile.phoneChangeNote")}
              </Text>
            </View>
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={t("me.profile.callSupport")}
              onPress={openSupportCall}
              className="shrink-0 flex-row items-center gap-1 self-start pt-0.5 active:opacity-70 sm:pt-0"
            >
              <Text className="text-xs font-semibold text-navy-700">{t("me.profile.callSupport")}</Text>
              <ExternalLink size={12} color={PALETTE.navy[700]} />
            </Pressable>
          </View>
        </View>
      </Card>

      {/* Approval & Verification Banner */}
      {status !== null && !sharing ? <ApprovalBanner status={status} onViewApplication={() => router.push(documents as never)} /> : null}

      {/* Key Micro-Stats Ribbon */}
      <View className="gap-3 sm:flex-row">
        <StatTile
          surface="border-amber-100 bg-amber-50"
          icon={<Award size={20} color={COLOR_TOKENS.warning} />}
          label={t("me.profile.experienceLabel")}
          value={
            experienceLabel(profile, locale)
              ? experienceLabel(profile, locale)
              : t("me.profile.entryDirect")
          }
        />
        <StatTile
          surface="border-blue-100 bg-blue-50"
          icon={<Calendar size={20} color={COLOR_TOKENS.settingsProfile} />}
          label={t("me.profile.withUsSinceLabel")}
          value={formatDate(profile.member_since)}
        />
        <StatTile
          surface={profile.has_payout_account ? "border-emerald-100 bg-emerald-50" : "border-rose-100 bg-rose-50"}
          icon={
            <Wallet
              size={20}
              color={profile.has_payout_account ? COLOR_TOKENS.settingsDocuments : COLOR_TOKENS.danger}
            />
          }
          label={t("me.profile.bankAccountLabel")}
          value={profile.has_payout_account ? t("me.profile.linkedReady") : t("me.profile.pendingSetup")}
          valueClass={profile.has_payout_account ? "text-emerald-700" : "text-rose-600"}
        />
      </View>

      {/* Main Details Section */}
      <View className="gap-4">
        {/* Base Dispatch Location Card */}
        {sharing ? null : <Card padding="none" className="rounded-2xl p-5">
          <View className="flex-row items-start justify-between gap-3">
            <View className="min-w-0 flex-1 flex-row items-center gap-3">
              <SectionIcon surface="border-blue-100 bg-blue-50">
                <MapPin size={16} color={COLOR_TOKENS.settingsProfile} />
              </SectionIcon>
              <View className="min-w-0 flex-1">
                <Text className="text-sm font-bold leading-tight text-navy-900">
                  {t("me.profile.pickupLocationLabel")}
                </Text>
                <Text className="mt-0.5 text-xs text-text-secondary">{t("me.profile.locationHint")}</Text>
              </View>
            </View>

            <Button
              variant="outline"
              size="sm"
              onPress={() => setIsEditingLocation(true)}
              className="shrink-0 gap-1.5 rounded-xl"
            >
              {hasLocation ? (
                <>
                  <Edit3 size={14} color={COLOR_TOKENS.text} />
                  {t("common.edit")}
                </>
              ) : (
                <>
                  <Plus size={14} color={COLOR_TOKENS.text} />
                  {t("me.profile.addAction")}
                </>
              )}
            </Button>
          </View>

          <View className="mt-3.5 rounded-xl border border-line/80 bg-surface-sunken p-3.5">
            {hasLocation ? (
              <View className="flex-row items-start gap-2.5">
                <View className="mt-0.5 shrink-0">
                  <MapPin size={16} color={PALETTE.navy[700]} />
                </View>
                <Text className="min-w-0 flex-1 text-sm font-medium leading-snug text-navy-900">
                  {profile.default_location_text}
                </Text>
              </View>
            ) : (
              <Text className="text-xs italic text-text-secondary">{t("me.profile.locationNotSet")}</Text>
            )}
          </View>
        </Card>}

        {/* Skills & Trades Card with Categories, Instant Search & Pagination */}
        {sharing ? null : <SkillsCard
          skills={profile.skills}
          label={t("me.profile.whatYouDoLabel")}
          hint={t("me.profile.skillsHint")}
          emptyText={t("me.profile.notSetYet")}
        />}

        {/* Coverage & Service Areas Card with Search & Pagination */}
        {sharing ? null : <ServiceAreasCard
          areas={profile.service_areas}
          label={t("me.profile.whereYouWorkLabel")}
          hint={t("me.profile.areasHint")}
          emptyText={t("me.profile.notSetYet")}
        />}

        {/* Banking & Settlement Card */}
        <Card padding="none" className="rounded-2xl p-5">
          <View className="mb-3 flex-row items-center justify-between gap-3">
            <View className="min-w-0 flex-1 flex-row items-center gap-3">
              <SectionIcon surface="border-emerald-100 bg-emerald-50">
                <Wallet size={16} color={COLOR_TOKENS.settingsDocuments} />
              </SectionIcon>
              <View className="min-w-0 flex-1">
                <Text className="text-sm font-bold leading-tight text-navy-900">
                  {t("me.profile.gettingPaidLabel")}
                </Text>
                <Text className="mt-0.5 text-xs text-text-secondary">{t("me.profile.bankingHint")}</Text>
              </View>
            </View>

            <Pressable
              accessibilityRole="link"
              onPress={() => router.push(money as never)}
              className="shrink-0 flex-row items-center gap-1 active:opacity-70"
            >
              <Text className="text-xs font-bold text-navy-700">{t("me.profile.openMoney")}</Text>
              <ChevronRight size={14} color={PALETTE.navy[700]} />
            </Pressable>
          </View>

          <View
            className={cn(
              "flex-row items-start gap-3 rounded-xl border p-3.5",
              profile.has_payout_account ? "border-emerald-200 bg-emerald-50" : "border-rose-200 bg-rose-50",
            )}
          >
            {profile.has_payout_account ? (
              <>
                <View className="mt-0.5 shrink-0">
                  <CheckCircle2 size={16} color={COLOR_TOKENS.settingsDocuments} />
                </View>
                <View className="min-w-0 flex-1">
                  <Text className="text-xs font-bold text-emerald-950">{t("me.profile.bankReady")}</Text>
                  <Text className="mt-0.5 text-xs text-emerald-800">{t("me.profile.bankDepositNote")}</Text>
                </View>
              </>
            ) : (
              <>
                <View className="mt-0.5 shrink-0">
                  <AlertTriangle size={16} color={COLOR_TOKENS.danger} />
                </View>
                <View className="min-w-0 flex-1">
                  <Text className="text-xs font-bold text-rose-950">{t("me.profile.bankMissingTitle")}</Text>
                  <Text className="mt-0.5 text-xs text-rose-800">{t("me.profile.bankNotReady")}</Text>
                  <Pressable
                    accessibilityRole="link"
                    onPress={() => router.push((sharing ? OWNER.payout : BANK_ACCOUNT_ROUTE) as never)}
                    className="mt-2 flex-row items-center gap-1 self-start rounded-lg bg-rose-600 px-3 py-1.5 active:bg-rose-700"
                  >
                    <Text className="text-xs font-bold text-white">{t("money.payout.addAccount")}</Text>
                    <ChevronRight size={14} color={COLOR_TOKENS.white} />
                  </Pressable>
                </View>
              </>
            )}
          </View>
        </Card>

        {/* Quick Management Shortcuts */}
        <Card padding="none" className="rounded-2xl p-5">
          <View className="mb-3 flex-row items-center gap-2">
            <Sparkles size={16} color={PALETTE.navy[700]} />
            <Text className="text-sm font-bold leading-tight text-navy-900">{t("me.profile.manageHeading")}</Text>
          </View>

          <View className="overflow-hidden rounded-xl border border-line bg-surface">
            <Shortcut
              icon={Briefcase}
              surface="border-blue-100 bg-blue-50"
              color={COLOR_TOKENS.settingsProfile}
              title={t("me.profile.myBookings")}
              hint={t("me.profile.bookingsHint")}
              onPress={() => router.push((sharing ? OWNER.rides : "/work/all") as never)}
            />
            <Shortcut
              icon={FileText}
              surface="border-purple-100 bg-purple-50"
              color={COLOR_TOKENS.settingsLanguage}
              title={t("me.profile.myApplication")}
              hint={t("me.profile.applicationHint")}
              onPress={() => router.push(documents as never)}
            />
            <Shortcut
              icon={Wallet}
              surface="border-emerald-100 bg-emerald-50"
              color={COLOR_TOKENS.settingsDocuments}
              title={t("me.profile.myMoney")}
              hint={t("me.profile.moneyHint")}
              onPress={() => router.push(money as never)}
              last
            />
          </View>
        </Card>

        {/* Partner Support / Helpline Card */}
        <View className="justify-between gap-3 rounded-2xl border border-line bg-surface-sunken/60 p-4 sm:flex-row sm:items-center sm:p-5">
          <View className="min-w-0 flex-row items-center gap-3">
            <View className="size-10 shrink-0 items-center justify-center rounded-xl border border-teal-100 bg-teal-50">
              <Phone size={20} color={COLOR_TOKENS.settingsSupport} />
            </View>
            <View className="min-w-0 flex-1">
              <Text className="text-xs font-bold text-navy-900">{t("me.profile.helplineTitle")}</Text>
              <Text className="mt-0.5 text-xs text-text-secondary">
                {PARTNER_SUPPORT_PHONE_DISPLAY} • {t(PARTNER_SUPPORT_HOURS_KEY)}
              </Text>
            </View>
          </View>

          <Pressable
            accessibilityRole="link"
            accessibilityLabel={t("me.profile.callSupport")}
            onPress={openSupportCall}
            className="min-h-10 shrink-0 items-center justify-center rounded-xl border border-line bg-surface px-4 active:bg-surface-sunken"
          >
            <Text className="text-xs font-bold text-navy-900">{t("me.profile.callSupport")}</Text>
          </Pressable>
        </View>
      </View>

      {/* Modals */}
      <EditLocationDialog
        open={isEditingLocation}
        currentLocation={profile.default_location_text ?? ""}
        onClose={() => setIsEditingLocation(false)}
      />
    </Page>
  );
}

function initialOf(profile: PartnerProfile): string {
  return profile.display_name?.trim().charAt(0).toUpperCase() || "P";
}

function ApprovalBanner({
  status,
  onViewApplication,
}: {
  status: { title: string; body: string; tone: Tone };
  onViewApplication: () => void;
}) {
  const t = useT();
  const tone = TONE_CONFIG[status.tone];
  const IconComponent = tone.Icon;
  return (
    <View className={cn("justify-between gap-3.5 rounded-2xl border p-4 sm:flex-row sm:items-center sm:p-5", tone.container)}>
      <View className="min-w-0 flex-1 flex-row items-start gap-3.5">
        <View className={cn("size-10 shrink-0 items-center justify-center rounded-xl border", tone.iconBg)}>
          <IconComponent size={20} color={tone.iconColor} />
        </View>
        <View className="min-w-0 flex-1">
          <View className="flex-row flex-wrap items-center gap-2">
            <Text className="shrink text-base font-bold leading-tight text-text">{status.title}</Text>
            <View className={cn("rounded-full border px-2 py-0.5", tone.badge)}>
              <Text className={cn("text-[10px] font-bold uppercase tracking-wider", tone.badgeInk)}>
                {t(tone.badgeKey)}
              </Text>
            </View>
          </View>
          <Text className="mt-1 text-sm leading-relaxed text-text">{status.body}</Text>
        </View>
      </View>

      {status.tone !== "good" ? (
        <Pressable
          accessibilityRole="link"
          onPress={onViewApplication}
          className="min-h-10 shrink-0 items-center justify-center rounded-xl bg-navy-900 px-4 active:bg-navy-800"
        >
          <Text className="text-xs font-bold text-white">{t("me.profile.viewApplication")}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function StatTile({
  surface,
  icon,
  label,
  value,
  valueClass,
}: {
  surface: string;
  icon: ReactNode;
  label: string;
  value: string;
  valueClass?: string;
}) {
  return (
    <View className="flex-row items-center gap-3.5 rounded-2xl border border-line bg-surface p-4 sm:flex-1">
      <View className={cn("size-10 shrink-0 items-center justify-center rounded-xl border", surface)}>{icon}</View>
      <View className="min-w-0 flex-1">
        <Text className="text-xs font-semibold uppercase tracking-wider text-text-muted">{label}</Text>
        <Text className={cn("mt-0.5 text-sm font-bold text-navy-900", valueClass)}>{value}</Text>
      </View>
    </View>
  );
}

function SectionIcon({ surface, children }: { surface: string; children: ReactNode }) {
  return <View className={cn("size-9 shrink-0 items-center justify-center rounded-xl border", surface)}>{children}</View>;
}

function Shortcut({
  icon: Icon,
  surface,
  color,
  title,
  hint,
  onPress,
  last,
}: {
  icon: LucideIcon;
  surface: string;
  color: string;
  title: string;
  hint: string;
  onPress: () => void;
  last?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="link"
      onPress={onPress}
      className={cn(
        "flex-row items-center justify-between gap-2 p-3.5 active:bg-surface-sunken",
        !last && "border-b border-line/70",
      )}
    >
      <View className="min-w-0 flex-1 flex-row items-center gap-3">
        <View className={cn("size-8 shrink-0 items-center justify-center rounded-lg border", surface)}>
          <Icon size={16} color={color} />
        </View>
        <View className="min-w-0 flex-1">
          <Text className="text-xs font-bold text-navy-900">{title}</Text>
          <Text className="text-[11px] text-text-secondary">{hint}</Text>
        </View>
      </View>
      <ChevronRight size={16} color={COLOR_TOKENS.textMuted} />
    </Pressable>
  );
}

/** Which of the seven groups a skill belongs to. Same rules, in the same order, as the website. */
type SkillCategory = "ac" | "beauty" | "cleaning" | "smart" | "plumbing" | "repairs" | "specialized";

function getSkillCategory(skill: string): SkillCategory {
  const s = skill.toLowerCase();
  if (
    s.startsWith("ac ") ||
    s.includes(" ac ") ||
    s.includes("air condition") ||
    s.includes("refrigerator") ||
    s.includes("appliance") ||
    s.includes("microwave") ||
    s.includes("washing machine") ||
    s.includes("cooler") ||
    s.includes("geyser") ||
    s.includes("heater")
  ) {
    return "ac";
  }
  if (
    s.includes("facial") ||
    s.includes("makeup") ||
    s.includes("mehendi") ||
    s.includes("hair") ||
    s.includes("wax") ||
    s.includes("skin") ||
    s.includes("acne") ||
    s.includes("beauty") ||
    s.includes("salon") ||
    s.includes("massage") ||
    s.includes("spa") ||
    s.includes("manicure") ||
    s.includes("pedicure") ||
    s.includes("bleach") ||
    s.includes("threading")
  ) {
    return "beauty";
  }
  if (
    s.includes("clean") ||
    s.includes("wash") ||
    s.includes("pest") ||
    s.includes("ant ") ||
    s.includes("cockroach") ||
    s.includes("termite") ||
    s.includes("disinfect") ||
    s.includes("sanitize") ||
    s.includes("deep clean") ||
    s.includes("sofa") ||
    s.includes("carpet")
  ) {
    return "cleaning";
  }
  if (
    s.includes("alexa") ||
    s.includes("access point") ||
    s.includes("wifi") ||
    s.includes("cctv") ||
    s.includes("camera") ||
    s.includes("network") ||
    s.includes("smart home") ||
    s.includes("router") ||
    s.includes("computer") ||
    s.includes("laptop")
  ) {
    return "smart";
  }
  if (
    s.includes("plumb") ||
    s.includes("pipe") ||
    s.includes("tap") ||
    s.includes("motor") ||
    s.includes("leak") ||
    s.includes("drain") ||
    s.includes("electric") ||
    s.includes("wire") ||
    s.includes("switch") ||
    s.includes("inverter") ||
    s.includes("mcb")
  ) {
    return "plumbing";
  }
  if (
    s.includes("carpent") ||
    s.includes("wood") ||
    s.includes("door") ||
    s.includes("lock") ||
    s.includes("furniture") ||
    s.includes("repair") ||
    s.includes("paint") ||
    s.includes("mason") ||
    s.includes("ignition") ||
    s.includes("auto")
  ) {
    return "repairs";
  }
  return "specialized";
}

/** A search box with the clear (x) button, as on the website. */
function SearchBox({
  value,
  onChange,
  placeholder,
  focusClass,
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  focusClass: string;
}) {
  const t = useT();
  const cap = useMaxFontScale();
  const [focused, setFocused] = useState(false);
  return (
    <View className="relative justify-center">
      <View pointerEvents="none" className="absolute left-3 z-10">
        <Search size={15} color={COLOR_TOKENS.textMuted} />
      </View>
      <FluidTextInput
        value={value}
        onChangeText={onChange}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        placeholder={placeholder}
        placeholderTextColor={COLOR_TOKENS.textMuted}
        maxFontSizeMultiplier={cap}
        autoCorrect={false}
        style={{ fontFamily: "PlusJakartaSans_500Medium" }}
        className={cn(
          "h-10 w-full rounded-xl border bg-surface-sunken pl-9 pr-9 text-xs text-navy-900",
          focused ? focusClass : "border-line",
        )}
      />
      {value ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("me.profile.clearSearch")}
          onPress={() => onChange("")}
          className="absolute right-2.5 size-6 items-center justify-center rounded-full active:bg-surface"
        >
          <X size={14} color={COLOR_TOKENS.textMuted} />
        </Pressable>
      ) : null}
    </View>
  );
}

function PageButton({
  onPress,
  disabled,
  label,
  size,
  children,
}: {
  onPress: () => void;
  disabled: boolean;
  label: string;
  size: "sm" | "md";
  children: ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      className={cn(
        "items-center justify-center border border-line bg-surface active:bg-surface-sunken",
        size === "md" ? "size-8 rounded-lg" : "size-7 rounded-md",
        disabled && "opacity-40",
      )}
    >
      {children}
    </Pressable>
  );
}

function SkillsCard({
  skills,
  label,
  hint,
  emptyText,
}: {
  skills: readonly string[];
  label: string;
  hint: string;
  emptyText: string;
}) {
  const t = useT();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<"ALL" | SkillCategory>("ALL");
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 12;

  // Categorization
  const categories = useMemo(() => {
    const map = new Map<SkillCategory, number>();
    skills.forEach((s) => {
      const cat = getSkillCategory(s);
      map.set(cat, (map.get(cat) ?? 0) + 1);
    });
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [skills]);

  // Filtered skills
  const filtered = useMemo(() => {
    return skills.filter((s) => {
      const matchSearch = search.trim() === "" || s.toLowerCase().includes(search.toLowerCase().trim());
      const matchCategory = category === "ALL" || getSkillCategory(s) === category;
      return matchSearch && matchCategory;
    });
  }, [skills, search, category]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const startIndex = (currentPage - 1) * PAGE_SIZE;
  const paginated = filtered.slice(startIndex, startIndex + PAGE_SIZE);

  const hasFilter = search.trim() !== "" || category !== "ALL";

  const pill = (active: boolean) =>
    cn(
      "rounded-full px-3 py-1",
      active ? "bg-purple-700" : "border border-line/80 bg-surface-sunken active:bg-surface",
    );

  return (
    <Card padding="none" className="gap-3.5 rounded-2xl p-5">
      {/* Header */}
      <View className="flex-row flex-wrap items-center justify-between gap-3">
        <View className="min-w-0 flex-1 flex-row items-center gap-3">
          <SectionIcon surface="border-purple-100 bg-purple-50">
            <Briefcase size={16} color={COLOR_TOKENS.settingsLanguage} />
          </SectionIcon>
          <View className="min-w-0 flex-1">
            <Text className="text-sm font-bold leading-tight text-navy-900">{label}</Text>
            <Text className="mt-0.5 text-xs text-text-secondary">{hint}</Text>
          </View>
        </View>

        {skills.length > 0 ? (
          <View className="flex-row items-center gap-1.5 rounded-full border border-purple-200 bg-purple-50 px-2.5 py-1">
            <CheckCircle2 size={13} color={COLOR_TOKENS.settingsLanguage} />
            <Text className="text-xs font-bold text-purple-800">{t("me.profile.verifiedCount", { count: skills.length })}</Text>
          </View>
        ) : null}
      </View>

      {skills.length === 0 ? (
        <Text className="text-xs italic text-text-secondary">{emptyText}</Text>
      ) : (
        <>
          {/* Controls: Search and Filters (shown if skills > 6) */}
          {skills.length > 6 ? (
            <View className="gap-2.5 pt-1">
              <SearchBox
                value={search}
                onChange={(next) => {
                  setSearch(next);
                  setPage(1);
                }}
                placeholder={t("me.profile.filterSkillsPlaceholder")}
                focusClass="border-purple-500"
              />

              {/* Category Filter Pills (if multiple categories exist) */}
              {categories.length > 1 ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="items-center gap-1.5 pb-1">
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: category === "ALL" }}
                    onPress={() => {
                      setCategory("ALL");
                      setPage(1);
                    }}
                    className={pill(category === "ALL")}
                  >
                    <Text className={cn("text-xs font-bold", category === "ALL" ? "text-white" : "text-navy-800")}>
                      {t("me.profile.allCount", { count: skills.length })}
                    </Text>
                  </Pressable>

                  {categories.map(([catId, count]) => (
                    <Pressable
                      key={catId}
                      accessibilityRole="button"
                      accessibilityState={{ selected: category === catId }}
                      onPress={() => {
                        setCategory(catId);
                        setPage(1);
                      }}
                      className={pill(category === catId)}
                    >
                      <Text className={cn("text-xs font-bold", category === catId ? "text-white" : "text-navy-800")}>
                        {t(`me.profile.category.${catId}`)} ({count})
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>
              ) : null}
            </View>
          ) : null}

          {/* List of Skills */}
          {filtered.length === 0 ? (
            <View className="items-center justify-center gap-2 rounded-xl border border-line/80 bg-surface-sunken p-6">
              <Search size={22} color={COLOR_TOKENS.textMuted} />
              <Text className="text-center text-xs font-semibold text-navy-900">
                {t("me.profile.noSkillsMatching", { search })}
              </Text>
              <Text className="text-center text-[11px] text-text-secondary">{t("me.profile.noSkillsHint")}</Text>
              {hasFilter ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setSearch("");
                    setCategory("ALL");
                    setPage(1);
                  }}
                  className="mt-1"
                >
                  <Text className="text-xs font-bold text-purple-700">{t("me.profile.clearAllFilters")}</Text>
                </Pressable>
              ) : null}
            </View>
          ) : (
            <View className="flex-row flex-wrap gap-2 pt-1">
              {paginated.map((skill) => (
                <View
                  key={skill}
                  className="max-w-full flex-row items-center gap-1.5 rounded-full border border-purple-200 bg-purple-50 px-3 py-1.5"
                >
                  <Check size={12} color={COLOR_TOKENS.settingsLanguage} />
                  <Text className="shrink text-xs font-semibold text-purple-950">{skill}</Text>
                </View>
              ))}
            </View>
          )}

          {/* Pagination Footer */}
          {totalPages > 1 ? (
            <View className="mt-1 flex-row flex-wrap items-center justify-between gap-3 border-t border-line/70 pt-3">
              <Text className="text-[11px] font-medium text-text-secondary">
                {t("me.profile.showingSkills", {
                  from: startIndex + 1,
                  to: Math.min(startIndex + PAGE_SIZE, filtered.length),
                  total: filtered.length,
                })}
              </Text>

              <View className="flex-row items-center gap-1.5">
                <PageButton
                  size="md"
                  label={t("me.profile.previousPage")}
                  disabled={currentPage <= 1}
                  onPress={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft size={16} color={COLOR_TOKENS.text} />
                </PageButton>

                <View className="flex-row items-center gap-1 px-1">
                  {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => {
                    if (totalPages > 6 && p !== 1 && p !== totalPages && Math.abs(p - currentPage) > 1) {
                      if (p === 2 || p === totalPages - 1) {
                        return (
                          <Text key={p} className="px-0.5 text-xs text-text-muted">
                            …
                          </Text>
                        );
                      }
                      return null;
                    }

                    return (
                      <Pressable
                        key={p}
                        accessibilityRole="button"
                        accessibilityState={{ selected: p === currentPage }}
                        onPress={() => setPage(p)}
                        className={cn(
                          "h-7 min-w-7 items-center justify-center rounded-md px-1.5",
                          p === currentPage ? "bg-purple-700" : "active:bg-surface-sunken",
                        )}
                      >
                        <Text className={cn("text-xs font-bold", p === currentPage ? "text-white" : "text-navy-800")}>
                          {p}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <PageButton
                  size="md"
                  label={t("me.profile.nextPage")}
                  disabled={currentPage >= totalPages}
                  onPress={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  <ChevronRight size={16} color={COLOR_TOKENS.text} />
                </PageButton>
              </View>
            </View>
          ) : null}
        </>
      )}
    </Card>
  );
}

function ServiceAreasCard({
  areas,
  label,
  hint,
  emptyText,
}: {
  areas: readonly string[];
  label: string;
  hint: string;
  emptyText: string;
}) {
  const t = useT();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 10;

  const filtered = useMemo(() => {
    return areas.filter((a) => search.trim() === "" || a.toLowerCase().includes(search.toLowerCase().trim()));
  }, [areas, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const startIndex = (currentPage - 1) * PAGE_SIZE;
  const paginated = filtered.slice(startIndex, startIndex + PAGE_SIZE);

  return (
    <Card padding="none" className="gap-3.5 rounded-2xl p-5">
      <View className="flex-row flex-wrap items-center justify-between gap-3">
        <View className="min-w-0 flex-1 flex-row items-center gap-3">
          <SectionIcon surface="border-teal-100 bg-teal-50">
            <Building2 size={16} color={COLOR_TOKENS.settingsSupport} />
          </SectionIcon>
          <View className="min-w-0 flex-1">
            <Text className="text-sm font-bold leading-tight text-navy-900">{label}</Text>
            <Text className="mt-0.5 text-xs text-text-secondary">{hint}</Text>
          </View>
        </View>

        {areas.length > 0 ? (
          <View className="flex-row items-center gap-1.5 rounded-full border border-teal-200 bg-teal-50 px-2.5 py-1">
            <MapPin size={12} color={COLOR_TOKENS.settingsSupport} />
            <Text className="text-xs font-bold text-teal-800">{t("me.profile.hubsCount", { count: areas.length })}</Text>
          </View>
        ) : null}
      </View>

      {areas.length === 0 ? (
        <Text className="text-xs italic text-text-secondary">{emptyText}</Text>
      ) : (
        <>
          {areas.length > 6 ? (
            <SearchBox
              value={search}
              onChange={(next) => {
                setSearch(next);
                setPage(1);
              }}
              placeholder={t("me.profile.searchAreasPlaceholder")}
              focusClass="border-teal-500"
            />
          ) : null}

          {filtered.length === 0 ? (
            <Text className="py-2 text-xs italic text-text-secondary">
              {t("me.profile.noAreasMatching", { search })}
            </Text>
          ) : (
            <View className="flex-row flex-wrap gap-2 pt-1">
              {paginated.map((area) => (
                <View
                  key={area}
                  className="max-w-full flex-row items-center gap-1.5 rounded-full border border-teal-200 bg-teal-50 px-3 py-1.5"
                >
                  <MapPin size={12} color={COLOR_TOKENS.settingsSupport} />
                  <Text className="shrink text-xs font-medium text-teal-950">{area}</Text>
                </View>
              ))}
            </View>
          )}

          {totalPages > 1 ? (
            <View className="flex-row flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-2">
              <Text className="text-[11px] font-medium text-text-secondary">
                {t("me.profile.showingHubs", {
                  from: startIndex + 1,
                  to: Math.min(startIndex + PAGE_SIZE, filtered.length),
                  total: filtered.length,
                })}
              </Text>

              <View className="flex-row items-center gap-1.5">
                <PageButton
                  size="sm"
                  label={t("me.profile.previousPage")}
                  disabled={currentPage <= 1}
                  onPress={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft size={14} color={COLOR_TOKENS.text} />
                </PageButton>
                <Text className="px-1 text-xs font-bold text-navy-900">
                  {currentPage} / {totalPages}
                </Text>
                <PageButton
                  size="sm"
                  label={t("me.profile.nextPage")}
                  disabled={currentPage >= totalPages}
                  onPress={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  <ChevronRight size={14} color={COLOR_TOKENS.text} />
                </PageButton>
              </View>
            </View>
          ) : null}
        </>
      )}
    </Card>
  );
}
