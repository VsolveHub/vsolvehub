// Ported from frontend/apps/customer/features/session/view/sign-in-gate.tsx (SignInCard)
import { useAuthStore } from "@vsolve/mobile-core";
import { COLOR_TOKENS, Text } from "@vsolve/mobile-ui";
import { LogIn, User } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { CustomerLoginSheet } from "@/features/session/customer-login-sheet";

/** True once the customer is signed in. The enquiry and visit buttons wait for it. */
export function useIsSignedIn(): boolean {
  return useAuthStore((state) => state.status) === "signedIn";
}

/**
 * Shown in place of "Send enquiry" / "Request visit" until the customer is signed in. Their
 * choices stay on screen while the login sheet is open.
 */
export function StaySignInCard({
  title,
  message,
  expired = false,
  onSignIn,
}: {
  /** e.g. "Sign in to send an enquiry". */
  title: string;
  message?: string;
  /** The session ended part-way through: say so, rather than "sign in" out of nowhere. */
  expired?: boolean;
  /** Called as the login sheet opens, e.g. to clear the refused request's error. */
  onSignIn?: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <View
      testID="sign-in-card"
      className="items-center rounded-card border border-navy-200 bg-navy-50 p-5"
    >
      <View className="size-11 items-center justify-center rounded-full bg-navy-100">
        <User size={20} color={COLOR_TOKENS.text} />
      </View>
      <Text className="mt-3 text-center text-sm font-bold text-text">
        {expired ? "Your session ended. Sign in again" : title}
      </Text>
      <Text className="mt-1 text-center text-xs leading-relaxed text-text-secondary">
        {expired
          ? "Nothing was submitted. Sign in and your choices here are still kept."
          : (message ?? "Sign in with your phone number. It takes a few seconds.")}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Sign in"
        onPress={() => {
          onSignIn?.();
          setOpen(true);
        }}
        className="mt-4 min-h-11 w-full flex-row items-center justify-center gap-2 rounded-control bg-navy-900 px-4 py-2.5 active:bg-navy-800"
      >
        <LogIn size={16} color={COLOR_TOKENS.textInverse} />
        <Text className="text-sm font-semibold text-white">Sign in</Text>
      </Pressable>
      <CustomerLoginSheet open={open} onOpenChange={setOpen} />
    </View>
  );
}
