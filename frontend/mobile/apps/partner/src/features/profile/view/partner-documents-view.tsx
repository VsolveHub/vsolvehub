// Ported from frontend/apps/partner/features/profile/view/partner-documents-view.tsx
import { experienceLabel } from "@vsolve/query/partner-preferences";
import type { Schemas } from "@vsolve/api-client";
import { useTranslator, Card, COLOR_TOKENS, ErrorState, FontScaleCap, PALETTE, Skeleton, Spinner, Text, cn, useT } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import {
  AlertTriangle,
  ArrowLeft,
  Building,
  CheckCircle2,
  Clock,
  CreditCard,
  Eye,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Info,
  Lock,
  MapPin,
  Phone,
  RefreshCw,
  Shield,
  ShieldCheck,
  UserCheck,
  type LucideIcon,
} from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";

import { trackLabelKey } from "@/features/application/model/status";
import { formatBytes } from "@/features/application/model/upload";
import { usePartnerApplication } from "@/features/application/queries";
import { usePartnerDocumentAccess } from "@/features/application/upload-queries";
import {
  PARTNER_SUPPORT_HOURS_KEY,
  PARTNER_SUPPORT_PHONE_DISPLAY,
  openSupportCall,
} from "@/features/support/contact";

import { formatDate } from "../model/format-date";
import { usePartnerProfile } from "../queries";

type PartnerDocument = Schemas["PartnerApplication"]["documents"][number];

interface KindMeta {
  key: string;
  Icon: LucideIcon;
  color: string;
  surface: string;
}

function documentKindMeta(kind: string): KindMeta {
  switch (kind) {
    case "GOVERNMENT_ID":
      return { key: "governmentId", Icon: CreditCard, color: COLOR_TOKENS.settingsProfile, surface: "bg-blue-50 border-blue-100" };
    case "ADDRESS_PROOF":
      return { key: "addressProof", Icon: MapPin, color: COLOR_TOKENS.warning, surface: "bg-amber-50 border-amber-100" };
    case "BANK":
      return { key: "bank", Icon: Building, color: COLOR_TOKENS.settingsDocuments, surface: "bg-emerald-50 border-emerald-100" };
    case "TAX":
      return { key: "tax", Icon: FileSpreadsheet, color: COLOR_TOKENS.settingsLanguage, surface: "bg-purple-50 border-purple-100" };
    case "BACKGROUND_CHECK":
      return { key: "police", Icon: ShieldCheck, color: COLOR_TOKENS.settingsSupport, surface: "bg-teal-50 border-teal-100" };
    default:
      return { key: "other", Icon: FileText, color: PALETTE.navy[700], surface: "bg-navy-50 border-navy-100" };
  }
}

type StatusTone = "good" | "waiting" | "bad" | "neutral";

/** What each application status means to the partner, in their words. */
const APPLICATION_STATUS: Record<string, { key: string; tone: StatusTone }> = {
  DRAFT: { key: "me.documents.status.draft", tone: "neutral" },
  SUBMITTED: { key: "me.documents.status.submitted", tone: "waiting" },
  UNDER_REVIEW: { key: "me.documents.status.underReview", tone: "waiting" },
  CHANGES_REQUIRED: { key: "me.documents.status.changesRequired", tone: "bad" },
  APPROVED: { key: "me.documents.status.approved", tone: "good" },
  DECLINED: { key: "me.documents.status.declined", tone: "bad" },
  SUSPENDED: { key: "me.documents.status.suspended", tone: "bad" },
  OFFBOARDED: { key: "me.documents.status.offboarded", tone: "neutral" },
};

const STATUS_PILL: Record<StatusTone, { box: string; ink: string }> = {
  good: { box: "border-emerald-200 bg-emerald-50", ink: "text-emerald-800" },
  waiting: { box: "border-amber-200 bg-amber-50", ink: "text-amber-800" },
  bad: { box: "border-red-200 bg-red-50", ink: "text-red-800" },
  neutral: { box: "border-line bg-surface-sunken", ink: "text-text-secondary" },
};

const STATUS_TEXT: Record<StatusTone, string> = {
  good: "text-emerald-700",
  waiting: "text-amber-700",
  bad: "text-red-700",
  neutral: "text-text-secondary",
};

function Page({ children, onRefresh }: { children: ReactNode; onRefresh: () => Promise<unknown> }) {
  const [refreshing, setRefreshing] = useState(false);
  return (
    <FontScaleCap max={1}>
      <ScrollView
        className="flex-1 bg-canvas"
        contentContainerClassName="mx-auto w-full max-w-3xl gap-5 px-4 py-5 pb-10 sm:gap-6 sm:px-6 sm:py-8 lg:max-w-5xl lg:px-8 xl:max-w-6xl"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void onRefresh().finally(() => setRefreshing(false));
            }}
            colors={[COLOR_TOKENS.navy]}
            tintColor={COLOR_TOKENS.navy}
          />
        }
      >
        {children}
      </ScrollView>
    </FontScaleCap>
  );
}

function BackLink() {
  const t = useT();
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => router.push("/me" as never)}
      className="-ml-2 min-h-11 shrink flex-row items-center gap-2 rounded-xl px-2 active:opacity-70"
    >
      <View className="size-8 items-center justify-center rounded-lg border border-line bg-surface">
        <ArrowLeft size={16} color={COLOR_TOKENS.textSecondary} />
      </View>
      <Text className="shrink text-sm font-semibold text-text-secondary">{t("me.documents.backToProfile")}</Text>
    </Pressable>
  );
}

export function PartnerDocumentsView() {
  const { locale } = useTranslator();
  const t = useT();
  const router = useRouter();
  const applicationQuery = usePartnerApplication();
  const profileQuery = usePartnerProfile();
  const documentAccess = usePartnerDocumentAccess();
  const [viewingDocId, setViewingDocId] = useState<string | null>(null);
  const [docError, setDocError] = useState<{ id: string; message: string } | null>(null);

  const refresh = () => Promise.all([applicationQuery.refetch(), profileQuery.refetch()]);

  async function handleViewDocument(docId: string) {
    setDocError(null);
    setViewingDocId(docId);
    try {
      const response = await documentAccess.mutateAsync(docId);
      if (response.access_url) {
        await WebBrowser.openBrowserAsync(response.access_url);
      } else {
        setDocError({ id: docId, message: t("me.documents.noPreview") });
      }
    } catch {
      setDocError({ id: docId, message: t("me.documents.openFailed") });
    } finally {
      setViewingDocId(null);
    }
  }

  if (applicationQuery.isPending || profileQuery.isPending) {
    return (
      <Page onRefresh={refresh}>
        <View className="flex-row items-center gap-2">
          <Skeleton className="h-6 w-28 rounded-lg" />
        </View>
        <Skeleton className="h-36 w-full rounded-2xl" />
        <Skeleton className="h-56 w-full rounded-2xl" />
        <Skeleton className="h-40 w-full rounded-2xl" />
      </Page>
    );
  }

  if (applicationQuery.isError) {
    return (
      <Page onRefresh={refresh}>
        <View className="flex-row items-center">
          <BackLink />
        </View>
        <ErrorState
          title={t("me.documents.loadError")}
          message={describeError(applicationQuery.error, "read").message}
          actionLabel={t("common.tryAgain")}
          onAction={() => void applicationQuery.refetch()}
        />
      </Page>
    );
  }

  const app = applicationQuery.data;
  const profile = profileQuery.data;
  const isApproved = app.status === "APPROVED";
  const activeDocuments = app.documents.filter((d) => d.status !== "SUPERSEDED");
  // "Verified" only when there is something verified: an approval with no documents on file
  // must not read as a completed KYC.
  const isVerified = isApproved && activeDocuments.some((d) => d.status === "APPROVED");
  const known = APPLICATION_STATUS[app.status];
  const tone: StatusTone = known?.tone ?? "neutral";
  const statusLabel = known ? t(known.key) : app.status;
  const trackName = t(trackLabelKey(app.track));
  const facts = [
    { label: t("me.documents.track"), value: trackName },
    {
      label: t("me.documents.experience"),
      value:
        experienceLabel(app, locale) || "—",
    },
    { label: t("me.documents.created"), value: formatDate(app.created_at) },
    { label: t("me.documents.statusLabel"), value: statusLabel, valueClass: STATUS_TEXT[tone] },
  ];
  // The number is bold inside the sentence, wherever the language puts it.
  const [helpBefore, helpAfter] = t("me.documents.helpBody", {
    phone: "|",
    hours: t(PARTNER_SUPPORT_HOURS_KEY),
  }).split("|");

  return (
    <Page onRefresh={refresh}>
      {/* Top Header & Breadcrumb */}
      <View className="flex-row items-center justify-between gap-2">
        <BackLink />
        {isVerified ? (
          <View className="shrink flex-row items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1">
            <ShieldCheck size={14} color={COLOR_TOKENS.settingsDocuments} />
            <Text className="shrink text-xs font-semibold text-emerald-800">{t("me.documents.verifiedCompliant")}</Text>
          </View>
        ) : null}
      </View>

      {/* Main Title Banner */}
      <View>
        <Text accessibilityRole="header" className="text-2xl font-bold tracking-tight text-navy-900 sm:text-3xl">
          {t("me.documents.title")}
        </Text>
        <Text className="mt-1 text-sm text-text-secondary">{t("me.documents.subtitle")}</Text>
      </View>

      {/* Application Master File Card */}
      <Card padding="none" className="rounded-2xl p-5 sm:p-6">
        <View className="gap-4 sm:flex-row sm:items-center sm:justify-between">
          <View className="min-w-0 flex-row items-start gap-4 sm:flex-1">
            <LinearGradient
              colors={[PALETTE.navy[800], PALETTE.navy[950]]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={{ width: 48, height: 48, borderRadius: 16, alignItems: "center", justifyContent: "center" }}
            >
              <UserCheck size={24} color={COLOR_TOKENS.white} />
            </LinearGradient>
            <View className="min-w-0 flex-1">
              <View className="flex-row flex-wrap items-center gap-2">
                <Text className="shrink text-lg font-bold leading-tight text-navy-900">
                  {app.display_name || profile?.display_name || t("me.documents.defaultName")}
                </Text>
                <View className={cn("flex-row items-center gap-1 rounded-full border px-2.5 py-0.5", STATUS_PILL[tone].box)}>
                  {tone === "good" ? <CheckCircle2 size={12} color={COLOR_TOKENS.settingsDocuments} /> : null}
                  <Text className={cn("text-[11px] font-bold", STATUS_PILL[tone].ink)}>{statusLabel}</Text>
                </View>
              </View>
              <Text className="mt-1 text-xs text-text-secondary">
                {t("me.documents.reference", { track: trackName, reference: app.id.slice(0, 8).toUpperCase() })}
              </Text>
            </View>
          </View>

          {isApproved ? (
            <View className="flex-row items-center gap-1.5 self-start rounded-xl border border-line bg-surface-sunken px-3 py-1.5 sm:self-center">
              <Lock size={14} color={COLOR_TOKENS.textMuted} />
              <Text className="text-xs font-medium text-navy-900">{t("me.documents.lockedAfterApproval")}</Text>
            </View>
          ) : null}
        </View>

        {/* Timeline Grid: two across on a phone, four from `sm` */}
        <View className="mt-5 flex-row flex-wrap gap-y-3 border-t border-line/70 pt-4">
          {facts.map((fact) => (
            <View key={fact.label} className="w-1/2 pr-3 sm:w-1/4">
              <Text className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">{fact.label}</Text>
              <Text className={cn("mt-0.5 text-xs font-bold", fact.valueClass ?? "text-navy-900")}>{fact.value}</Text>
            </View>
          ))}
        </View>
      </Card>

      {/* Uploaded Verification Documents Section */}
      <View className="gap-3">
        <View className="flex-row items-center gap-2">
          <View className="size-8 items-center justify-center rounded-lg border border-blue-100 bg-blue-50">
            <FileCheck2 size={16} color={COLOR_TOKENS.settingsProfile} />
          </View>
          <View className="min-w-0 flex-1">
            <Text className="text-base font-bold leading-tight text-navy-900">
              {t("me.documents.count", { count: activeDocuments.length })}
            </Text>
            <Text className="text-xs text-text-secondary">{t("me.documents.storedSecurely")}</Text>
          </View>
        </View>

        {activeDocuments.length === 0 ? (
          <Card padding="none" className="items-center rounded-2xl border-dashed p-8">
            <View className="size-12 items-center justify-center rounded-2xl bg-surface-sunken">
              <FileText size={24} color={COLOR_TOKENS.textMuted} />
            </View>
            <Text className="mt-3 text-center text-sm font-bold text-navy-900">{t("me.documents.noneTitle")}</Text>
            <Text className="mt-1 max-w-sm text-center text-xs text-text-secondary">{t("me.documents.noneBody")}</Text>
          </Card>
        ) : (
          <View className="gap-4 lg:flex-row lg:flex-wrap">
            {activeDocuments.map((doc) => (
              // Two columns on a computer.
              <View key={doc.id} className="lg:w-[49%]">
                <DocumentCard
                  doc={doc}
                  isOpening={viewingDocId === doc.id}
                  error={docError?.id === doc.id ? docError.message : null}
                  onView={() => void handleViewDocument(doc.id)}
                  onReupload={() => router.push("/apply/documents" as never)}
                />
              </View>
            ))}
          </View>
        )}
      </View>

      {/* Platform Legal Consents Card */}
      <Card padding="none" className="rounded-2xl p-5">
        <View className="mb-3.5 flex-row items-center gap-3">
          <View className="size-9 shrink-0 items-center justify-center rounded-xl border border-purple-100 bg-purple-50">
            <Shield size={16} color={COLOR_TOKENS.settingsLanguage} />
          </View>
          <View className="min-w-0 flex-1">
            <Text className="text-sm font-bold leading-tight text-navy-900">
              {t("me.documents.consentsTitle", { count: app.consents.length })}
            </Text>
            <Text className="mt-0.5 text-xs text-text-secondary">{t("me.documents.consentsSubtitle")}</Text>
          </View>
        </View>

        {app.consents.length === 0 ? (
          <Text className="text-xs italic text-text-secondary">{t("me.documents.noConsents")}</Text>
        ) : (
          <View className="overflow-hidden rounded-xl border border-line">
            {app.consents.map((consent, index) => (
              <View
                key={consent.id}
                className={cn(
                  "flex-row items-center justify-between gap-2 bg-surface p-3.5",
                  index > 0 && "border-t border-line/70",
                )}
              >
                <View className="min-w-0 flex-1 flex-row items-center gap-3">
                  <CheckCircle2 size={16} color={COLOR_TOKENS.settingsDocuments} />
                  <View className="min-w-0 flex-1">
                    <Text numberOfLines={1} className="text-xs font-bold text-navy-900">
                      {purposeLabel(consent.purpose, t)}
                    </Text>
                    <Text className="mt-0.5 text-[11px] text-text-muted">
                      {t("me.documents.versionAccepted", {
                        version: consent.document_version,
                        date: formatDate(consent.accepted_at),
                      })}
                    </Text>
                  </View>
                </View>
                <View className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5">
                  <Text className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                    {t("me.documents.active")}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        )}
      </Card>

      {/* Document Updates & Partner Helpline Card */}
      <View className="justify-between gap-4 rounded-2xl border border-line bg-surface-sunken/60 p-5 sm:flex-row sm:items-center">
        <View className="min-w-0 flex-row items-start gap-3.5 sm:flex-1">
          <View className="size-10 shrink-0 items-center justify-center rounded-xl border border-blue-100 bg-blue-50">
            <Phone size={20} color={COLOR_TOKENS.settingsProfile} />
          </View>
          <View className="min-w-0 flex-1">
            <Text className="text-sm font-bold text-navy-900">{t("me.documents.helpTitle")}</Text>
            <Text className="mt-0.5 text-xs leading-relaxed text-text-secondary">
              {helpBefore}
              <Text className="text-xs font-semibold text-text-secondary">{PARTNER_SUPPORT_PHONE_DISPLAY}</Text>
              {helpAfter}
            </Text>
          </View>
        </View>
        <Pressable
          accessibilityRole="link"
          onPress={openSupportCall}
          className="min-h-11 shrink-0 items-center justify-center rounded-xl bg-navy-900 px-5 active:bg-navy-800"
        >
          <Text className="text-xs font-bold text-white">{t("me.documents.callDesk")}</Text>
        </Pressable>
      </View>
    </Page>
  );
}

function purposeLabel(purpose: string, t: (key: string) => string): string {
  if (purpose === "partner_terms") return t("me.documents.purpose.terms");
  if (purpose === "privacy_notice") return t("me.documents.purpose.privacy");
  return purpose.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function DocumentPill({ box, ink, icon, label }: { box: string; ink: string; icon: ReactNode; label: string }) {
  return (
    <View className={cn("flex-row items-center gap-1 rounded-full border px-2 py-0.5", box)}>
      {icon}
      <Text className={cn("text-[10px] font-bold", ink)}>{label}</Text>
    </View>
  );
}

function Detail({ children }: { children: string }) {
  return <Text className="text-[11px] text-text-muted">{children}</Text>;
}

function DocumentCard({
  doc,
  isOpening,
  error,
  onView,
  onReupload,
}: {
  doc: PartnerDocument;
  isOpening: boolean;
  error: string | null;
  onView: () => void;
  onReupload: () => void;
}) {
  const t = useT();
  const meta = documentKindMeta(doc.kind);
  const Icon = meta.Icon;
  const title = t(`me.documents.kind.${meta.key}.title`);
  const isRejected = doc.status === "REJECTED";

  return (
    <Card padding="none" className="rounded-2xl p-5">
      <View className="gap-3 sm:flex-row sm:items-start sm:justify-between">
        <View className="min-w-0 flex-row items-start gap-3.5 sm:flex-1">
          <View className={cn("size-11 shrink-0 items-center justify-center rounded-xl border", meta.surface)}>
            <Icon size={20} color={meta.color} />
          </View>

          <View className="min-w-0 flex-1">
            <View className="flex-row flex-wrap items-center gap-2">
              <Text className="shrink text-sm font-bold leading-tight text-navy-900">{title}</Text>
              {doc.status === "APPROVED" ? (
                <DocumentPill
                  box="border-emerald-200 bg-emerald-50"
                  ink="text-emerald-800"
                  icon={<CheckCircle2 size={12} color={COLOR_TOKENS.settingsDocuments} />}
                  label={t("me.documents.docApproved")}
                />
              ) : null}
              {doc.status === "PENDING" ? (
                <DocumentPill
                  box="border-amber-200 bg-amber-50"
                  ink="text-amber-800"
                  icon={<Clock size={12} color={COLOR_TOKENS.warning} />}
                  label={t("me.documents.docPending")}
                />
              ) : null}
              {isRejected ? (
                <DocumentPill
                  box="border-rose-200 bg-rose-50"
                  ink="text-rose-800"
                  icon={<AlertTriangle size={12} color={COLOR_TOKENS.danger} />}
                  label={t("me.documents.docRejected")}
                />
              ) : null}
            </View>

            <Text className="mt-1 text-xs text-text-secondary">{t(`me.documents.kind.${meta.key}.subtitle`)}</Text>

            {/* File Details Tag Row */}
            <View className="mt-2.5 flex-row flex-wrap items-center gap-3">
              <Detail>{t("me.documents.uploaded", { date: formatDate(doc.uploaded_at) })}</Detail>
              <Detail>•</Detail>
              <Detail>
                {t("me.documents.format", { format: doc.content_type.split("/")[1]?.toUpperCase() || "DOC" })}
              </Detail>
              <Detail>•</Detail>
              <Detail>{t("me.documents.size", { size: formatBytes(doc.size_bytes) })}</Detail>
              {doc.scan_status === "CLEAN" ? (
                <>
                  <Detail>•</Detail>
                  <View className="flex-row items-center gap-1">
                    <ShieldCheck size={12} color={COLOR_TOKENS.settingsDocuments} />
                    <Text className="text-[11px] font-semibold text-emerald-700">{t("me.documents.scanned")}</Text>
                  </View>
                </>
              ) : null}
            </View>
          </View>
        </View>

        <View className="shrink-0 flex-row flex-wrap items-center gap-2 self-start sm:self-center">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("me.documents.viewNamed", { title })}
            accessibilityState={{ disabled: isOpening, busy: isOpening }}
            disabled={isOpening}
            onPress={onView}
            className={cn(
              "flex-row items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 active:bg-surface-sunken",
              isOpening && "opacity-60",
            )}
          >
            {isOpening ? <Spinner size="sm" /> : <Eye size={14} color={PALETTE.navy[700]} />}
            <Text className="text-xs font-bold text-navy-900">
              {isOpening ? t("me.documents.opening") : t("me.documents.view")}
            </Text>
          </Pressable>

          {isRejected ? (
            <Pressable
              accessibilityRole="link"
              onPress={onReupload}
              className="flex-row items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 active:bg-rose-700"
            >
              <RefreshCw size={14} color={COLOR_TOKENS.white} />
              <Text className="text-xs font-bold text-white">{t("me.documents.reupload")}</Text>
            </Pressable>
          ) : (
            <View className="flex-row items-center gap-1 rounded-lg border border-line bg-surface-sunken px-2.5 py-1">
              <Lock size={12} color={COLOR_TOKENS.textMuted} />
              <Text className="text-[11px] font-semibold text-text-secondary">
                {t("me.documents.verifiedOnRecord")}
              </Text>
            </View>
          )}
        </View>
      </View>

      {/* Document Access Error Note */}
      {error ? (
        <View className="mt-3 flex-row items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-2.5">
          <AlertTriangle size={16} color={COLOR_TOKENS.danger} />
          <Text className="min-w-0 flex-1 text-xs text-rose-800">{error}</Text>
        </View>
      ) : null}

      {/* Rejection / Review note if needed */}
      {isRejected ? (
        <View className="mt-3.5 items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3.5 sm:flex-row sm:items-center">
          <View className="min-w-0 flex-row items-start gap-2.5 sm:flex-1">
            <View className="mt-0.5">
              <AlertTriangle size={16} color={COLOR_TOKENS.danger} />
            </View>
            <View className="min-w-0 flex-1">
              <Text className="text-xs font-bold text-rose-950">{t("me.documents.actionRequired")}</Text>
              <Text className="mt-0.5 text-xs font-medium text-rose-800">
                {doc.review_reason || t("me.documents.rejectedFallback")}
              </Text>
            </View>
          </View>
          <Pressable
            accessibilityRole="link"
            onPress={onReupload}
            className="shrink-0 flex-row items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 active:bg-rose-700"
          >
            <RefreshCw size={14} color={COLOR_TOKENS.white} />
            <Text className="text-xs font-bold text-white">{t("me.documents.reuploadDocument")}</Text>
          </Pressable>
        </View>
      ) : doc.review_reason ? (
        <View className="mt-3.5 flex-row items-start gap-2 rounded-xl border border-line/70 bg-surface-sunken p-3">
          <View className="mt-0.5">
            <Info size={16} color={PALETTE.navy[600]} />
          </View>
          <Text className="min-w-0 flex-1 text-xs text-text-secondary">
            <Text className="text-xs font-semibold text-navy-900">{t("me.documents.reviewNote")} </Text>
            {doc.review_reason}
          </Text>
        </View>
      ) : null}
    </Card>
  );
}
