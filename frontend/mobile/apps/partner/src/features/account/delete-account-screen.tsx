import { ApiRequestError } from "@vsolve/api-client";
import { Text, useT, MAX_FONT_SCALE, COLOR_TOKENS } from "@vsolve/mobile-ui";
import { useMobileLogout } from "@vsolve/mobile-core";
import { useRouter, useFocusEffect, usePreventRemove } from "expo-router";
import { ArrowLeft, Check, Trash2 } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { safeBack } from "@/features/session/safe-back";
import { setFocusedBackHandler } from "@/features/session/focused-back";
import { useCreatePrivacyRequest } from "./privacy-queries";

export type DeleteStep = "STEP_1_WARN" | "STEP_2_CONFIRM" | "STEP_3_DONE";

/** "18 Dec 2026", in India's time zone: the day the account is erased. */
function deletionDate(value: string): string {
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(
    new Date(value),
  );
}

/**
 * Delete account, in three steps: what happens, type DELETE, and the date it goes.
 *
 * Every sentence is a rule in `backend/apps/identity/account_deletion.py` and on the public page
 * (`partner.vsolvehub.com/delete-account`): the account closes at once, it is erased 30 days
 * later unless the person signs in again, open jobs refuse the request, money owed is paid first,
 * and payout and tax records are kept. Filing it is a request with a date, so the last step says
 * "closed" and gives the date, never "deleted" — nothing has been erased yet.
 *
 * `showHeader` is false under `/me`, where the tabs shell already draws the back bar; the
 * `/delete-account` route outside `(app)` has no shell, so it keeps this screen's own header.
 * Every back (that bar, this header, Android's back button) steps back through the steps first.
 */

export function DeleteAccountScreen({ showHeader = true }: { showHeader?: boolean } = {}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const bottomInset = Math.max(insets.bottom, Platform.OS === "ios" ? 34 : 16);

  const signOut = useMobileLogout("/login");
  const createRequest = useCreatePrivacyRequest();

  const [step, setStep] = useState<DeleteStep>("STEP_1_WARN");
  const [confirmInput, setConfirmInput] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const submitting = useRef(false);
  const signingOut = useRef(false);
  const disableRemovalRef = useRef<() => void>(() => {});
  const [deletesOn, setDeletesOn] = useState<string | null>(null);

  const isConfirmed = confirmInput.trim() === "DELETE";
  const t = useT();

  const handleDone = useCallback(async () => {
    if (signingOut.current) return;
    signingOut.current = true;
    setIsSigningOut(true);
    try {
      disableRemovalRef.current();
      await signOut();
      router.replace("/login");
    } finally {
      signingOut.current = false;
      setIsSigningOut(false);
    }
  }, [signOut, router]);

  /**
   * True when back was handled inside the flow; false means "leave this screen". The account is
   * already closed on the last step, so back there finishes like Done rather than returning to
   * the app, and nothing moves while the request is in flight.
   */
  const stepBack = useCallback((): boolean => {
    if (isDeleting || submitting.current) return true;
    if (step === "STEP_2_CONFIRM") {
      setConfirmInput("");
      setStep("STEP_1_WARN");
      return true;
    }
    if (step === "STEP_3_DONE") {
      void handleDone();
      return true;
    }
    return false;
  }, [isDeleting, step, handleDone]);

  const handleBack = () => {
    if (!stepBack()) safeBack(router, showHeader ? "/apply" : "/me");
  };

  const disableRemoval = usePreventRemove(
    !isSigningOut && (step !== "STEP_1_WARN" || isDeleting),
    () => { stepBack(); },
  );
  useEffect(() => { disableRemovalRef.current = disableRemoval; }, [disableRemoval]);

  useFocusEffect(useCallback(() => {
    if (!showHeader) setFocusedBackHandler(stepBack);
    const subscription = Platform.OS === "android"
      ? BackHandler.addEventListener("hardwareBackPress", stepBack)
      : null;
    return () => {
      if (!showHeader) setFocusedBackHandler(null);
      subscription?.remove();
    };
  }, [showHeader, stepBack]));

  const handleDeleteSubmit = () => {
    if (!isConfirmed || isDeleting || submitting.current) return;
    submitting.current = true;
    setIsDeleting(true);

    createRequest.mutate("ERASURE", {
      onSuccess: (created) => {
        submitting.current = false;
        setIsDeleting(false);
        setDeletesOn(created.scheduled_for ?? null);
        setStep("STEP_3_DONE");
      },
      // Never say "requested" when it was not: stay here and let them try again.
      onError: () => { submitting.current = false; setIsDeleting(false); },
    });
  };

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      {showHeader ? (
        <View style={{ paddingTop: insets.top }} className="border-b border-line bg-surface">
          <View className="min-h-14 flex-row items-center justify-between px-4">
            <Pressable accessibilityRole="button" accessibilityLabel={t("shell.focusedHeader.goBack")}
              onPress={handleBack} disabled={isDeleting || isSigningOut}
              className="min-h-touch min-w-touch items-center justify-center rounded-xl">
              <ArrowLeft size={20} color={COLOR_TOKENS.text} />
            </Pressable>
            <Text className="flex-1 px-2 text-center text-base font-semibold">{t("apply.account.delete.headerTitle")}</Text>
            <View className="w-11" />
          </View>
        </View>
      ) : null}

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={[
          styles.scrollContent,
          {
            maxWidth: 540,
            paddingBottom: bottomInset + (step === "STEP_1_WARN" ? 200 : 120),
          },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Screen 15: Delete account - Step 1 */}
        {step === "STEP_1_WARN" ? (
          <View style={styles.stepContainer}>
            {/* Red Trash Icon */}
            <View style={styles.trashCircle}>
              <Trash2 size={36} color={COLOR_TOKENS.danger} strokeWidth={2.2} />
            </View>

            {/* Title & Description */}
            <Text style={styles.title}>{t("apply.account.delete.title")}</Text>
            <Text style={styles.subtitle}>
              {t("apply.account.delete.subtitle")}
            </Text>

            {/* 3 Red Bullet Points matching Screen 15 */}
            <View style={styles.bulletList}>
              <View style={styles.bulletItem}>
                <View style={styles.bulletDot} />
                <Text style={styles.bulletText}>
                  {t("apply.account.delete.bullet.signOut")}
                </Text>
              </View>

              <View style={styles.bulletItem}>
                <View style={styles.bulletDot} />
                <Text style={styles.bulletText}>
                  {t("apply.account.delete.bullet.data")}
                </Text>
              </View>

              <View style={styles.bulletItem}>
                <View style={styles.bulletDot} />
                <Text style={styles.bulletText}>
                  {t("apply.account.delete.bullet.openWork")}
                </Text>
              </View>
            </View>
          </View>
        ) : null}

        {/* Screen 16: Delete account - Step 2 (Type DELETE) */}
        {step === "STEP_2_CONFIRM" ? (
          <View style={styles.stepContainer}>
            {/* Smaller Red Trash Icon */}
            <View style={[styles.trashCircle, { width: 64, height: 64, borderRadius: 32 }]}>
              <Trash2 size={30} color={COLOR_TOKENS.danger} strokeWidth={2.2} />
            </View>

            {/* Title & Description */}
            <Text style={styles.title}>{t("apply.account.delete.typeTitle")}</Text>
            <Text style={styles.subtitle}>
              {t("apply.account.delete.typeBody")}
            </Text>

            {/* Type DELETE Input Box */}
            <View style={styles.inputWrapper}>
              <TextInput
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                value={confirmInput}
                onChangeText={setConfirmInput}
                accessibilityLabel={t("apply.account.delete.typeTitle")}
                editable={!isDeleting}
                autoCorrect={false}
                placeholder="DELETE"
                placeholderTextColor={COLOR_TOKENS.textMuted}
                autoCapitalize="characters"
                style={styles.deleteInput}
              />
            </View>
            {createRequest.isError ? (
              <Text accessibilityRole="alert" style={styles.errorText}>
                {createRequest.error instanceof ApiRequestError &&
                createRequest.error.code === "account_deletion_open_work"
                  ? t("apply.account.delete.error.openWork")
                  : t("apply.account.delete.error.generic")}
              </Text>
            ) : null}
          </View>
        ) : null}

        {/* Closure receipt: erasure is scheduled, not completed. */}
        {step === "STEP_3_DONE" ? (
          <View style={styles.stepContainer}>
            {/* Green Celebration Circle with Rays */}
            <View style={styles.celebrationWrapper}>
              {/* Decorative radial dots */}
              <View style={[styles.burstDot, { top: 0, left: "50%", marginLeft: -3 }]} />
              <View style={[styles.burstDot, { bottom: 0, left: "50%", marginLeft: -3 }]} />
              <View style={[styles.burstDot, { left: 0, top: "50%", marginTop: -3 }]} />
              <View style={[styles.burstDot, { right: 0, top: "50%", marginTop: -3 }]} />
              <View style={[styles.burstDot, { top: 12, left: 12 }]} />
              <View style={[styles.burstDot, { top: 12, right: 12 }]} />
              <View style={[styles.burstDot, { bottom: 12, left: 12 }]} />
              <View style={[styles.burstDot, { bottom: 12, right: 12 }]} />

              <View style={styles.greenCheckCircle}>
                <Check size={40} color={COLOR_TOKENS.successText} strokeWidth={3.2} />
              </View>
            </View>

            <Text style={styles.title}>{t("apply.account.delete.closed.title")}</Text>
            <Text style={styles.subtitle}>
              {deletesOn
                ? t("apply.account.delete.closed.body", { date: deletionDate(deletesOn) })
                : t("apply.account.delete.closed.bodyNoDate")}
            </Text>
          </View>
        ) : null}
      </ScrollView>

      {/* Bottom Sticky Action Buttons */}
      <View style={[styles.dockContainer, { paddingBottom: bottomInset + 16 }]}>
        <View style={[styles.dockInner, { maxWidth: 492 }]}>
          {step === "STEP_1_WARN" ? (
            <View style={styles.buttonStack}>
              <Pressable cssInterop={false}
                accessibilityRole="button"
                accessibilityLabel={t("apply.account.delete.continue")}
                onPress={() => { createRequest.reset(); setStep("STEP_2_CONFIRM"); }}
                style={({ pressed }) => [
                  styles.solidRedButton,
                  pressed ? { opacity: 0.9 } : null,
                ]}
              >
                <Text style={styles.solidRedButtonText}>{t("apply.account.delete.continue")}</Text>
              </Pressable>

              <Pressable cssInterop={false}
                accessibilityRole="button"
                accessibilityLabel={t("apply.account.delete.keep")}
                onPress={handleBack}
                style={({ pressed }) => [
                  styles.outlineButton,
                  pressed ? { backgroundColor: COLOR_TOKENS.surfaceHover } : null,
                ]}
              >
                <Text style={styles.outlineButtonText}>{t("apply.account.delete.keep")}</Text>
              </Pressable>
            </View>
          ) : null}

          {step === "STEP_2_CONFIRM" ? (
            <Pressable cssInterop={false}
              accessibilityRole="button"
              accessibilityLabel={t("apply.account.delete.confirm")}
              accessibilityState={{ disabled: !isConfirmed || isDeleting, busy: isDeleting }}
              disabled={!isConfirmed || isDeleting}
              onPress={handleDeleteSubmit}
              style={({ pressed }) => [
                styles.solidRedButton,
                !isConfirmed ? styles.solidRedButtonDisabled : null,
                pressed && isConfirmed ? { opacity: 0.9 } : null,
              ]}
            >
              {isDeleting ? (
                <ActivityIndicator color={COLOR_TOKENS.surface} size="small" />
              ) : (
                <Text style={styles.solidRedButtonText}>{t("apply.account.delete.confirm")}</Text>
              )}
            </Pressable>
          ) : null}

          {step === "STEP_3_DONE" ? (
            <Pressable cssInterop={false}
              accessibilityRole="button"
              accessibilityLabel={t("apply.account.delete.closed.ok")}
              accessibilityState={{ disabled: isSigningOut, busy: isSigningOut }}
              disabled={isSigningOut}
              onPress={() => { void handleDone(); }}
              style={({ pressed }) => [
                styles.solidOrangeButton,
                pressed ? { opacity: 0.9 } : null,
              ]}
            >
              {isSigningOut ? <ActivityIndicator color={COLOR_TOKENS.actionText} /> : <Text style={styles.solidOrangeButtonText}>{t("apply.account.delete.closed.ok")}</Text>}
            </Pressable>
          ) : null}
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLOR_TOKENS.surface,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 24,
    paddingTop: 36,
    width: "100%",
    alignSelf: "center",
  },
  stepContainer: {
    alignItems: "center",
    flexDirection: "column",
  },
  trashCircle: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: COLOR_TOKENS.dangerSurface,
    borderWidth: 1,
    borderColor: COLOR_TOKENS.dangerLine,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 24,
  },
  celebrationWrapper: {
    width: 130,
    height: 130,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 20,
    position: "relative",
  },
  burstDot: {
    position: "absolute",
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLOR_TOKENS.successLine,
  },
  greenCheckCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: COLOR_TOKENS.successSurface,
    borderWidth: 1,
    borderColor: COLOR_TOKENS.successLine,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontSize: 24,
    fontWeight: "800",
    color: COLOR_TOKENS.text,
    letterSpacing: -0.4,
    textAlign: "center",
  },
  subtitle: {
    fontSize: 14.5,
    color: COLOR_TOKENS.textSecondary,
    lineHeight: 22,
    textAlign: "center",
    marginTop: 8,
    paddingHorizontal: 8,
  },
  bulletList: {
    marginTop: 28,
    alignSelf: "stretch",
    flexDirection: "column",
    rowGap: 14,
    paddingHorizontal: 6,
  },
  bulletItem: {
    flexDirection: "row",
    alignItems: "center",
  },
  bulletDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLOR_TOKENS.danger,
    marginRight: 12,
  },
  bulletText: {
    fontSize: 14.5,
    color: COLOR_TOKENS.textSecondary,
    fontWeight: "500",
    flex: 1,
    lineHeight: 20,
  },
  errorText: {
    color: COLOR_TOKENS.dangerText,
    fontWeight: "600",
    marginTop: 12,
    alignSelf: "stretch",
  },
  inputWrapper: {
    marginTop: 28,
    alignSelf: "stretch",
  },
  deleteInput: {
    backgroundColor: COLOR_TOKENS.surface,
    borderWidth: 1.5,
    borderColor: COLOR_TOKENS.line,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    fontWeight: "700",
    color: COLOR_TOKENS.text,
    textAlign: "left",
  },
  dockContainer: {
    position: Platform.OS === "web" ? ("fixed" as any) : "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: COLOR_TOKENS.surface,
    paddingHorizontal: 24,
    paddingTop: 12,
  },
  dockInner: {
    width: "100%",
    alignSelf: "center",
  },
  buttonStack: {
    flexDirection: "column",
    rowGap: 12,
  },
  solidRedButton: {
    backgroundColor: COLOR_TOKENS.danger,
    borderRadius: 14,
    minHeight: 52,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  solidRedButtonDisabled: {
    backgroundColor: COLOR_TOKENS.dangerLine,
    opacity: 0.7,
  },
  solidRedButtonText: {
    color: COLOR_TOKENS.surface,
    fontSize: 16,
    fontWeight: "700",
  },
  outlineButton: {
    backgroundColor: COLOR_TOKENS.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLOR_TOKENS.line,
    minHeight: 52,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  outlineButtonText: {
    color: COLOR_TOKENS.text,
    fontSize: 16,
    fontWeight: "700",
  },
  solidOrangeButton: {
    backgroundColor: COLOR_TOKENS.action,
    borderRadius: 14,
    minHeight: 52,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  solidOrangeButtonText: {
    color: COLOR_TOKENS.actionText,
    fontSize: 16,
    fontWeight: "700",
  },
});
