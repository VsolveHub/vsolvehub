// Ported from frontend/apps/customer/features/session/view/login-referral-input.tsx
import { Badge, Button, COLOR_TOKENS, FluidTextInput, MAX_FONT_SCALE, Text } from "@vsolve/mobile-ui";
import { CheckCircle2, Gift, Tag } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";

import { useValidateReferralCode } from "@/features/account/queries";
import { readPendingReferral, savePendingReferral } from "@/features/referral/pending-referral";

export function LoginReferralInput({ initialCode }: { initialCode?: string }) {
  const [isOpen, setIsOpen] = useState(() => Boolean(initialCode || readPendingReferral()));
  const [code, setCode] = useState(() => initialCode || readPendingReferral() || "");
  const [validationSuccess, setValidationSuccess] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const { mutateAsync, isPending: isValidating } = useValidateReferralCode();
  const validatedOnMountRef = useRef(false);

  const validateCode = useCallback(
    async (codeToTest: string) => {
      const clean = codeToTest.trim().toUpperCase();
      if (!clean) return;

      validatedOnMountRef.current = true;
      setValidationError(null);
      try {
        const data = await mutateAsync(clean);
        if (data?.valid) {
          setValidationSuccess(data.referee_reward_summary || "Referral reward confirmed!");
          savePendingReferral(clean);
        } else {
          setValidationError("Invalid referral code");
          setValidationSuccess(null);
        }
      } catch {
        setValidationError("Referral code is not recognized");
        setValidationSuccess(null);
      }
    },
    [mutateAsync],
  );

  useEffect(() => {
    if (validatedOnMountRef.current) return;
    const pendingCode = initialCode || readPendingReferral();
    if (!pendingCode) return;
    const timer = setTimeout(() => {
      validatedOnMountRef.current = true;
      void validateCode(pendingCode);
    }, 0);
    return () => clearTimeout(timer);
  }, [initialCode, validateCode]);

  const handleApplyClick = () => {
    void validateCode(code);
  };

  if (!isOpen && !validationSuccess) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Have an invite code? Apply it only at signup"
        onPress={() => setIsOpen(true)}
        className="min-h-11 flex-row items-center gap-1.5 py-1"
      >
        <Gift size={16} color={COLOR_TOKENS.actionStrong} />
        <Text className="text-sm font-semibold text-action-strong">
          Have an invite code? Apply it only at signup
        </Text>
      </Pressable>
    );
  }

  return (
    <View className="rounded-xl border border-warm-200 bg-warm-50 p-3">
      <View className="flex-row items-center justify-between">
        <View className="flex-row items-center gap-1.5">
          <Tag size={16} color={COLOR_TOKENS.actionStrong} />
          <Text className="text-xs font-semibold text-navy-900">Referral Invite</Text>
        </View>
        {validationSuccess ? (
          <Badge tone="success">
            Applied
          </Badge>
        ) : null}
      </View>

      {validationSuccess ? (
        <View className="mt-2 flex-row items-center gap-2">
          <CheckCircle2 size={16} color={COLOR_TOKENS.successText} />
          <Text className="text-xs font-medium text-success-text">{validationSuccess}</Text>
        </View>
      ) : (
        <View className="mt-2 flex-row gap-2">
          <FluidTextInput
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            accessibilityLabel="Referral invite code"
            value={code}
            onChangeText={(text) => setCode(text.toUpperCase())}
            placeholder="e.g. VS9876A1"
            placeholderTextColor={COLOR_TOKENS.textMuted}
            autoCapitalize="characters"
            className="h-9 flex-1 rounded-lg border border-warm-200 bg-white px-2.5 font-mono text-xs uppercase text-navy-900"
          />
          <Button
            size="sm"
            variant="outline"
            disabled={isValidating || !code.trim()}
            onPress={handleApplyClick}
          >
            {isValidating ? "..." : "Apply"}
          </Button>
        </View>
      )}

      {validationError ? (
        <Text className="mt-1 text-xs font-medium text-danger-text">{validationError}</Text>
      ) : null}
      <Text className="mt-2 text-xs leading-relaxed text-text-secondary">
        The code is applied when you create your account. An existing account cannot add one.
      </Text>
    </View>
  );
}
