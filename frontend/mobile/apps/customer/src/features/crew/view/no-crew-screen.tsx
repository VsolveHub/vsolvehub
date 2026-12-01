// Ported from frontend/apps/customer/features/crew/view/mobile/no-crew-screen.tsx
import { Button, Text } from "@vsolve/mobile-ui";
import type { ReactNode } from "react";
import { View } from "react-native";

import { MobileScreen } from "@/features/booking/view/mobile-screen";
import { TalkToUs } from "@/features/support/view/talk-to-us";

/**
 * Nobody accepted at the published rate: search wider, talk to us, or cancel. Nothing charged.
 *
 * "Get quotes instead" used to be the middle choice. Partners have no crew quote form, so it led
 * nowhere (owner, 1 Dec 2026).
 */
export interface NoCrewScreenProps {
  serviceName: string;
  onBack: () => void;
  onSearchWider: () => void;
  /** What "Talk to us" opens the support chat with: which request this is. */
  talkToUsMessage: string;
  onCancel?: () => void;
  isPending: boolean;
  notice?: ReactNode;
}

export function NoCrewScreen({
  serviceName,
  onBack,
  onSearchWider,
  talkToUsMessage,
  onCancel,
  isPending,
  notice,
}: NoCrewScreenProps) {
  return (
    <MobileScreen title={serviceName} onBack={onBack}>
      {notice}

      <View className="items-center gap-1 pt-4">
        <Text className="text-3xl">😕</Text>
        <Text accessibilityRole="header" className="mt-1 text-center text-xl font-bold text-text">
          No one free at this rate
        </Text>
        <Text className="text-center text-sm text-text-secondary">Nothing charged.</Text>
      </View>

      <View className="gap-2.5">
        <Button block onPress={onSearchWider} loading={isPending} loadingLabel="Widening the search">
          Search wider (same rate)
        </Button>
        <TalkToUs block message={talkToUsMessage} />
        {onCancel !== undefined ? (
          <Button block variant="ghost" onPress={onCancel} disabled={isPending}>
            Cancel
          </Button>
        ) : null}
      </View>

      <Text className="text-center text-sm leading-6 text-text-secondary">
        Our team can help you find a crew. Nothing is charged to ask.
      </Text>
    </MobileScreen>
  );
}
