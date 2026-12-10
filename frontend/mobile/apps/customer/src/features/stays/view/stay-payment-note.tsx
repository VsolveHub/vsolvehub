// Ported from frontend/apps/customer/features/stays/view/stay-payment-note.tsx
import { COLOR_TOKENS, Text } from "@vsolve/mobile-ui";
import { Wallet } from "lucide-react-native";
import { View } from "react-native";

import { DIRECT_PAYMENT_NOTE } from "../model";

/**
 * "Payment method: Direct payment to owner". V Solve Hub introduces guest and owner; it never
 * collects the rent, so this says so wherever a price is shown.
 */
export function StayPaymentNote({ compact = false }: { compact?: boolean }) {
  if (compact) {
    return (
      <View className="flex-row items-start gap-1.5">
        <Wallet size={14} color={COLOR_TOKENS.textSecondary} style={{ marginTop: 2 }} />
        <Text className="flex-1 text-[11px] text-text-secondary">
          <Text className="font-semibold text-text">Direct payment to owner.</Text> {DIRECT_PAYMENT_NOTE}
        </Text>
      </View>
    );
  }
  return (
    <View className="rounded-card border border-line bg-surface p-6 shadow-xs">
      <View className="flex-row items-center gap-2">
        <Wallet size={16} color={COLOR_TOKENS.action} />
        <Text accessibilityRole="header" className="text-sm font-bold text-text">
          Payment method
        </Text>
      </View>
      <Text className="mt-2 text-sm font-semibold text-text">Direct payment to owner</Text>
      <Text className="mt-1 text-xs leading-relaxed text-text-secondary">{DIRECT_PAYMENT_NOTE}</Text>
    </View>
  );
}
