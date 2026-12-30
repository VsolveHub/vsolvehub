// Ported from frontend/apps/partner/features/notifications/view/partner-push-preferences.tsx
import { useEffect, useState } from "react";
import { COLOR_TOKENS, Dialog, cn, ErrorState, Skeleton, Text, WhatsAppUpdatesSwitch, useT } from "@vsolve/mobile-ui";
import { Badge, Button } from "@/features/stays/view/stays-controls";
import {
  enablePush,
  pushPermission,
  useSetWhatsAppUpdates,
  useWhatsAppUpdates,
  type PushPermission,
} from "@vsolve/mobile-core";
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  CheckCircle,
  Check,
  MessageCircle,
  ShieldAlert,
} from "lucide-react-native";
import { describeError } from "@vsolve/query/native";
import { useRouter } from "expo-router";
import { PushDiagnosticsModal } from "./push-diagnostics-modal";
import { openPartnerLegalPage } from "@/features/legal/open-legal-page";
import { Pressable, ScrollView, Switch, View } from "react-native";

import {
  usePartnerPushPreferences,
  useUpdatePartnerPushPreference,
} from "../queries";

/** This screen's names for the phone's notification permission ("default": not asked yet). */
function screenState(permission: PushPermission): "granted" | "denied" | "default" | "unavailable" {
  return permission === "undetermined" ? "default" : permission;
}

const JOB_WORDS = {
  intro: "screens.configureRealTimeAlertsForIncoming",
  on: "screens.yourDeviceIsRegisteredToReceive",
  off: "screens.enableDevicePushNotificationsToReceive",
  enable: "screens.enableJobAlerts",
  blocked: "screens.toReceiveJobAlertsGoTo",
  offTitle: "screens.disableJobDispatchAlerts",
  offBody: "screens.disablingJobAlertsMeansYouWill",
} as const;

/** A car owner has no jobs or dispatch: the same switch carries their shared ride alerts. */
const RIDE_WORDS = {
  intro: "owner.notify.intro",
  on: "owner.notify.on",
  off: "owner.notify.off",
  enable: "owner.notify.enable",
  blocked: "owner.notify.blocked",
  offTitle: "owner.notify.offTitle",
  offBody: "owner.notify.offBody",
} as const;

/** `sharing`: a car owner with no other work, who reads about rides instead of jobs. */
export function PartnerPushPreferencesScreen({ embedded = false, sharing = false }: { embedded?: boolean; sharing?: boolean }) {
  const t = useT();
  const words = sharing ? RIDE_WORDS : JOB_WORDS;
  const router = useRouter();
  const [diagnostics, setDiagnostics] = useState(false);
  const query = usePartnerPushPreferences();
  const updateMutation = useUpdatePartnerPushPreference();
  const [pendingCategory, setPendingCategory] = useState<string | null>(null);
  const [warningModalOpen, setWarningModalOpen] = useState(false);
  const [showHowToModal, setShowHowToModal] = useState(false);
  const [isRequesting, setIsRequesting] = useState(false);
  const [permissionState, setPermissionState] = useState<"granted" | "denied" | "default" | "unavailable">("default");

  useEffect(() => {
    void pushPermission().then((permission) => setPermissionState(screenState(permission)));
  }, []);

  const handleManualEnable = async () => {
    setIsRequesting(true);
    try {
      setPermissionState(screenState(await enablePush()));
    } finally {
      setIsRequesting(false);
    }
  };

  const handleToggle = (category: string, currentVal: boolean) => {
    const nextVal = !currentVal;
    if (category === "JOB_AND_DISPATCH_ALERTS" && !nextVal) {
      setWarningModalOpen(true);
      return;
    }
    setPendingCategory(category);
    updateMutation.mutate({ category, isEnabled: nextVal });
  };

  const confirmDisableJobAlerts = () => {
    setWarningModalOpen(false);
    setPendingCategory("JOB_AND_DISPATCH_ALERTS");
    updateMutation.mutate({ category: "JOB_AND_DISPATCH_ALERTS", isEnabled: false });
  };

  if (query.isPending) {
    return (
      <View className="flex-1 bg-canvas p-4 gap-3">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
      </View>
    );
  }

  if (query.isError) {
    return (
      <View className="flex-1 bg-canvas p-4">
        <ErrorState
          title={t("screens.couldNotLoadNotificationPreferences")}
          message={query.error instanceof Error ? query.error.message : "Failed to load"}
          actionLabel={t("common.retry")}
          onAction={() => void query.refetch()}
        />
      </View>
    );
  }

  const all = query.data?.preferences ?? [];
  // Owners never go online for shifts, and no shared ride notice uses that category.
  const prefs = !sharing ? all : all
    .filter((p) => p.category !== "SHIFT_AND_AVAILABILITY_REMINDERS")
    .map((p) => p.category === "JOB_AND_DISPATCH_ALERTS"
      ? { ...p, label: t("owner.notify.label"), description: t("owner.notify.about") }
      : p);

  const Container = embedded ? View : ScrollView;
  return (
    <Container className={embedded ? "gap-1.5" : "flex-1 bg-canvas"} {...(!embedded ? { contentContainerClassName: "p-4 gap-4 pb-12" } : {})}>
      {!embedded && <WhatsAppSettings />}
      <View className="overflow-hidden rounded-2xl border border-line bg-surface shadow-2xs">
        <View className="border-b border-line p-4">
          <View className="flex-row flex-wrap items-center gap-2">
            <Bell size={20} color={COLOR_TOKENS.action} />
            <Text accessibilityRole="header" className="text-sm font-bold text-navy-900">{t("screens.pushNotificationSettings")}</Text>
          </View>
          <Text className="mt-1 text-xs text-text-secondary">
            {t(words.intro)}
          </Text>
        </View>

        {/* Device Notification Status Section */}
        <View className="border-b border-line p-4 bg-surface-sunken/40">
          {permissionState === "unavailable" && (
            <View className="flex-row items-start gap-3">
              <AlertCircle size={20} color={COLOR_TOKENS.textMuted} className="shrink-0 mt-0.5" />
              <View className="min-w-0 flex-1">
                <Text className="text-xs text-text-muted leading-relaxed">
                  {t("screens.notificationsAreNotAvailableInExpo")}
                </Text>
              </View>
            </View>
          )}

          {permissionState === "granted" && (
            <View className="flex-row items-start gap-3">
              <CheckCircle size={20} color={COLOR_TOKENS.success} className="shrink-0 mt-0.5" />
              <View className="min-w-0 flex-1">
                <View className="flex-row flex-wrap items-center gap-2">
                  <Text className="text-sm font-bold text-navy-900">{t("screens.liveAlertsActive")}</Text>
                  <Badge tone="success">{t("screens.liveAlertsActive")}</Badge>
                </View>
                <Text className="mt-1 text-xs text-text-secondary leading-relaxed">
                  {t(words.on)}
                </Text>
              </View>
            </View>
          )}

          {permissionState === "default" && (
            <View className="gap-3">
              <View className="min-w-0 flex-1">
                <View className="flex-row flex-wrap items-center gap-2">
                  <Text className="text-sm font-bold text-navy-900">{t("screens.deviceAlertsDisabled")}</Text>
                  <Badge tone="neutral">{t("screens.off")}</Badge>
                </View>
                <Text className="mt-1 text-xs text-text-secondary leading-relaxed">
                  {t(words.off)}
                </Text>
              </View>
              <Button
                size="sm"
                loading={isRequesting}
                loadingLabel={t("screens.enabling")}
                onPress={() => void handleManualEnable()}
              >
                {t(words.enable)}
              </Button>
            </View>
          )}

          {permissionState === "denied" && (
            <View className="gap-3">
              <View className="flex-row items-start gap-3">
                <ShieldAlert size={20} color={COLOR_TOKENS.warning} className="shrink-0 mt-0.5" />
                <View className="min-w-0 flex-1">
                  <View className="flex-row flex-wrap items-center gap-2">
                    <Text className="text-sm font-bold text-navy-900">
                      {t("screens.notificationsAreBlockedInYourDevice")}
                    </Text>
                    <Badge tone="warning">{t("screens.blockedInDeviceSettings")}</Badge>
                  </View>
                  <Text className="mt-1 text-xs text-amber-900/90 leading-relaxed">
                    {t(words.blocked)}
                  </Text>
                </View>
              </View>
              <Button
                variant="outline"
                size="sm"
                onPress={() => setShowHowToModal(true)}
              >
                {t("screens.showMeHow")}
              </Button>
            </View>
          )}
        </View>

        {/* Warning banner when device permission is not active */}
        {permissionState !== "granted" && permissionState !== "unavailable" && (
          <View className="px-4 py-2.5 bg-amber-50/70 border-b border-line flex-row items-center gap-2">
            <AlertTriangle size={14} color={COLOR_TOKENS.warning} className="shrink-0" />
            <Text className="text-xs text-amber-900 flex-1">
              {permissionState === "denied"
                ? "Notifications are blocked. Unblock notifications in device settings to receive alerts."
                : "Notifications are not enabled yet. These preferences will take effect once alerts are allowed."}
            </Text>
          </View>
        )}

        {/* Category Preference Switches */}
        <View className="divide-y divide-line/60">
          {prefs.map((p) => {
            const isLocked = !p.is_mutable;
            const isSaving = pendingCategory === p.category && updateMutation.isPending;

            return (
              <View key={p.category} className="flex-row items-start justify-between gap-4 p-4">
                <View className="min-w-0 flex-1">
                  <View className="flex-row flex-wrap items-center gap-2">
                    <Text className="text-sm font-bold text-navy-900">{p.label}</Text>
                    {isLocked ? (
                      <Badge tone="action">{t("common.required")}</Badge>
                    ) : (
                      <Badge tone="neutral">{t("screens.push")}</Badge>
                    )}
                  </View>
                  <Text className="mt-1 text-xs text-text-secondary leading-relaxed">
                    {p.description}
                  </Text>
                </View>

                <View className="flex-row flex-wrap items-center gap-2">
                  <Text className="text-xs font-semibold text-text-secondary">
                    {p.is_enabled ? "On" : "Off"}
                  </Text>
                  {embedded ? <Pressable accessibilityRole="checkbox" accessibilityLabel={`${p.label} push notifications`} accessibilityState={{ checked: p.is_enabled, disabled: isLocked || isSaving }} disabled={isLocked || isSaving} onPress={() => handleToggle(p.category, p.is_enabled)} className="min-h-8 min-w-6 items-center justify-center"><View className={`size-5 items-center justify-center rounded-sm ${isLocked ? "bg-line" : p.is_enabled ? "bg-action" : "border border-line-strong bg-surface"}`}>{p.is_enabled && <Check size={16} color={isLocked ? COLOR_TOKENS.textInverse : COLOR_TOKENS.text} strokeWidth={3} />}</View></Pressable> : <Switch
                    value={p.is_enabled}
                    disabled={isLocked || isSaving}
                    onValueChange={() => handleToggle(p.category, p.is_enabled)}
                    accessibilityLabel={`${p.label} push notifications`}
                    trackColor={{ true: COLOR_TOKENS.action, false: COLOR_TOKENS.line }}
                  />}
                </View>
              </View>
            );
          })}
        </View>
      </View>

      {/* Confirmation Dialog for disabling Job Alerts */}
      <Dialog
        open={warningModalOpen}
        onOpenChange={(open) => setWarningModalOpen(open)}
        title={t(words.offTitle)}
      >
        <View className="gap-4">
          <View className="flex-row items-start gap-3 rounded-xl bg-amber-50 p-3 border border-amber-200">
            <AlertTriangle size={18} color={COLOR_TOKENS.warning} className="shrink-0 mt-0.5" />
            <Text className="text-xs text-amber-900 leading-relaxed flex-1">
              {t(words.offBody)}
            </Text>
          </View>

          <View className="flex-row justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onPress={() => setWarningModalOpen(false)}>
              {t("screens.keepAlertsOn")}
            </Button>
            <Button
              variant="danger"
              size="sm"
              onPress={confirmDisableJobAlerts}
            >
              {t("screens.disableAlerts")}
            </Button>
          </View>
        </View>
      </Dialog>

      {/* Denied Recovery Guidance Modal */}
      <Dialog
        open={showHowToModal}
        onOpenChange={(open) => setShowHowToModal(open)}
        title={t("screens.unblockNotificationsInDeviceSettings")}
      >
        <View className="gap-4">
          <Text className="text-xs text-slate-600">
            {t("screens.followTheseStepsToAllowNotifications")}
          </Text>
          <View className="gap-2 rounded-xl bg-slate-50 p-3.5 border border-slate-100">
            <Text className="text-xs font-semibold text-slate-900">{t("screens.onYourMobileDevice")}</Text>
            <Text className="text-xs text-slate-600">{t("screens.1OpenYourPhoneSettingsApp")}</Text>
            <Text className="text-xs text-slate-600">{t("screens.2TapAppsNotificationsOrApplication")}</Text>
            <Text className="text-xs text-slate-600">{t("screens.3SelectVSolveHubFrom")}</Text>
            <Text className="text-xs text-slate-600">{t("screens.4TapNotificationsAndToggleAllow")}</Text>
          </View>
          <View className="flex-row justify-end pt-2">
            <Button variant="outline" size="sm" onPress={() => setShowHowToModal(false)}>
              {t("screens.gotIt")}
            </Button>
          </View>
        </View>
      </Dialog>
      {embedded && process.env.EXPO_PUBLIC_WHATSAPP_UPDATES_ENABLED === "true" && <WhatsAppUpdatesCard sharing={sharing} />}
      {!embedded && <View className="gap-2"><Button variant="outline" onPress={() => router.push("/job-alerts" as never)}>{t("jobAlerts.title")}</Button><Button variant="outline" onPress={() => setDiagnostics(true)}>{t("screens.pushNotificationDiagnostics")}</Button><Button variant="outline" onPress={() => router.push("/me/delete-account")}>{t("screens.deleteAccount")}</Button>
        <Button variant="ghost" onPress={() => openPartnerLegalPage("/terms")}>{t("me.home.terms")}</Button>
        <Button variant="ghost" onPress={() => openPartnerLegalPage("/privacy")}>{t("me.home.privacy")}</Button>
      </View>}
      {diagnostics && <PushDiagnosticsModal open={diagnostics} onOpenChange={setDiagnostics} />}
    </Container>
  );
}

/** WhatsApp updates, on or off. The same opt-in the sign-in screen asks for, changeable here. */
function WhatsAppSettings() {
  const t = useT();
  const choice = useWhatsAppUpdates();
  const save = useSetWhatsAppUpdates();
  const enabled = choice.data === true;

  return (
    <View className="gap-2">
      <Text className="text-sm font-bold text-navy-900">{t("notifications.whatsapp.heading")}</Text>
      <WhatsAppUpdatesSwitch
        value={enabled}
        disabled={choice.isPending || save.isPending}
        onValueChange={(value) => save.mutate({ enabled: value, source: "settings" })}
        label={t("auth.whatsappUpdates.label")}
        hint={t("notifications.whatsapp.hint")}
      />
      {save.isError ? (
        <Text className="text-xs text-danger-text">{t("notifications.whatsapp.saveError")}</Text>
      ) : null}
    </View>
  );
}

/**
 * The website's WhatsApp card on the account page: a green icon, one line of what it sends, and
 * a checkbox. Hidden until the choice has loaded, as on the website.
 */
function WhatsAppUpdatesCard({ sharing }: { sharing: boolean }) {
  const t = useT();
  const choice = useWhatsAppUpdates();
  const save = useSetWhatsAppUpdates();
  if (choice.isPending || choice.isError) return null;
  const isOn = choice.data === true;

  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={t("notifications.whatsapp.cardTitle")}
      accessibilityState={{ checked: isOn, disabled: save.isPending, busy: save.isPending }}
      disabled={save.isPending}
      onPress={() => save.mutate({ enabled: !isOn, source: "settings" })}
      className="mt-1.5 flex-row items-start gap-3 overflow-hidden rounded-2xl border border-line bg-surface p-4"
    >
      <View className="size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600">
        <MessageCircle size={20} color={COLOR_TOKENS.white} />
      </View>
      <View className="min-w-0 flex-1">
        <Text className="text-sm font-semibold text-text">{t("notifications.whatsapp.cardTitle")}</Text>
        <Text className="mt-0.5 text-xs text-text-secondary">{t(sharing ? "owner.notify.whatsapp" : "notifications.whatsapp.cardBody")}</Text>
        {save.isError ? (
          <Text accessibilityRole="alert" className="mt-1 text-xs font-medium text-danger-text">
            {describeError(save.error, "mutation").message}
          </Text>
        ) : null}
      </View>
      <View
        className={cn(
          "mt-2 size-6 shrink-0 items-center justify-center rounded-sm",
          isOn ? "bg-action" : "border border-line-strong bg-surface",
        )}
      >
        {isOn ? <Check size={18} color={COLOR_TOKENS.text} strokeWidth={3} /> : null}
      </View>
    </Pressable>
  );
}
