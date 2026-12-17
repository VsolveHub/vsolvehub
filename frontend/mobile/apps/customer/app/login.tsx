import { useEffect } from "react";
import { safeNextPath } from "@vsolve/query/native";
import { useAuthStore, useMobileOtpFlow } from "@vsolve/mobile-core";
import { COLOR_TOKENS, Text } from "@vsolve/mobile-ui";
import { useLocalSearchParams, useRouter } from "expo-router";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";

import { recordLegalAcceptance, SIGN_IN_DOCUMENTS } from "@/features/legal/acceptance";
import { CustomerLoginExperience } from "@/features/session/view/customer-login-experience";
import { clearPendingReferral, readPendingReferral } from "@/features/referral/pending-referral";

function BackArrowIcon() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={COLOR_TOKENS.text} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="m15 18-6-6 6-6" />
    </Svg>
  );
}

export default function LoginScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ next?: string; ref?: string }>();
  const status = useAuthStore((state) => state.status);
  const flow = useMobileOtpFlow({
    getReferralCode: readPendingReferral,
    offerWhatsAppUpdates: true,
    onAuthenticated: () => {
      clearPendingReferral();
      return recordLegalAcceptance(SIGN_IN_DOCUMENTS, "sign_in");
    },
  });
  const next = safeNextPath(typeof params.next === "string" ? params.next : null);
  useEffect(() => {
    if (status !== "signedIn") return;
    router.replace((next ?? "/") as never);
  }, [next, router, status]);

  if (status === "loading" || status === "signedIn") {
    return (
      <View className="flex-1 items-center justify-center bg-warm-50 px-4">
        <Text className="text-text-secondary">
          {status === "signedIn" ? "Taking you to V Solve Hub…" : "Checking your session…"}
        </Text>
      </View>
    );
  }

  return (
    <View className="flex-1 bg-warm-50">
      {/* Top Navigation Bar with Back to Home */}
      <View
        style={{ paddingTop: Math.max(insets.top, 24) + 8 }}
        className="flex-row items-center justify-between border-b border-line/60 bg-warm-50 px-4 pb-3"
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => {
            if (router.canGoBack()) {
              router.back();
            } else {
              router.replace("/");
            }
          }}
          className="flex-row items-center gap-2 py-1 pr-3"
        >
          <View className="size-8 items-center justify-center rounded-full bg-surface shadow-2xs">
            <BackArrowIcon />
          </View>
          <Text className="text-sm font-bold text-navy-900">Back</Text>
        </Pressable>
      </View>

      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={Platform.OS === "ios" ? 12 : 0}
        className="flex-1"
      >
        <ScrollView
          className="flex-1"
          contentContainerClassName="px-4 pt-6 pb-48 items-center"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <CustomerLoginExperience
            flow={flow}
            initialReferralCode={params.ref}
            variant="page"
            mobileFocused
            onClose={() => router.replace("/")}
            onBrowseServices={() => router.push("/catalog" as never)}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}
