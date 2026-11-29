// Ported from frontend/apps/customer/features/crew/view/mobile/matching-screen.tsx
import { Button, Text } from "@vsolve/mobile-ui";
import type { ReactNode } from "react";
import { View } from "react-native";

import { MobileScreen } from "@/features/booking/view/mobile-screen";

import type { CascadeView, RateTermsView } from "../adapters";
import { RateTermsLink } from "./rate-terms-sheet";

/** Waiting for a supervisor to accept: the whole screen on a phone, with one control. */
export interface MatchingScreenProps {
  serviceName: string;
  cascade: CascadeView | null;
  terms: RateTermsView;
  crewLine: string;
  onBack: () => void;
  onCancel?: () => void;
  isCancelling?: boolean;
  notice?: ReactNode;
}

export function MatchingScreen({
  serviceName,
  cascade,
  terms,
  crewLine,
  onBack,
  onCancel,
  isCancelling = false,
  notice,
}: MatchingScreenProps) {
  return (
    <MobileScreen
      title={serviceName}
      onBack={onBack}
      action={
        onCancel === undefined ? undefined : (
          <Button
            block
            variant="ghost"
            onPress={onCancel}
            disabled={isCancelling}
            className="h-[46px] rounded-[11px]"
          >
            Cancel request
          </Button>
        )
      }
    >
      {notice}

      <View className="items-center gap-1 pt-4">
        <Text className="text-3xl">⏳</Text>
        <Text accessibilityRole="header" className="mt-1 text-center text-xl font-bold text-text">
          Finding your crew
        </Text>
        <Text className="text-center text-sm text-text-secondary">{crewLine}</Text>
      </View>

      {cascade !== null && cascade.hasOffersOut ? (
        <Text className="text-center text-[15px] leading-6 text-text">
          {`${cascade.offersOut} ${cascade.offersOut === 1 ? "supervisor" : "supervisors"} nearby ${
            cascade.offersOut === 1 ? "has" : "have"
          } this. First to accept gets it.`}
        </Text>
      ) : null}

      <Text className="text-center text-sm font-semibold text-text">₹0 charged so far</Text>

      <Text className="text-center text-sm leading-6 text-text-secondary">
        We’ll message you when someone accepts. You can close this.
      </Text>

      <View className="mt-1 items-center">
        <RateTermsLink terms={terms} />
      </View>
    </MobileScreen>
  );
}
