// Ported from frontend/apps/customer/features/crew/view/mobile/no-crew-screen.tsx
import { Button, Disclosure, Text } from "@vsolve/mobile-ui";
import type { ReactNode } from "react";
import { View } from "react-native";

import { MobileScreen } from "@/features/booking/view/mobile-screen";

/** Nobody accepted at the published rate: search wider, get quotes, or cancel. Nothing charged. */
export interface NoCrewScreenProps {
  serviceName: string;
  dayRateLabel: string;
  onBack: () => void;
  onSearchWider: () => void;
  onGetQuotes: () => void;
  onCancel?: () => void;
  isPending: boolean;
  notice?: ReactNode;
}

export function NoCrewScreen({
  serviceName,
  dayRateLabel,
  onBack,
  onSearchWider,
  onGetQuotes,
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
        <Button block variant="secondary" onPress={onGetQuotes} disabled={isPending}>
          Get quotes instead
        </Button>
        {onCancel !== undefined ? (
          <Button block variant="ghost" onPress={onCancel} disabled={isPending}>
            Cancel
          </Button>
        ) : null}
      </View>

      <Disclosure summary="What “quotes instead” means">
        <Text className="text-sm leading-6 text-text-secondary">
          {`Professionals send their own price instead of the published ${dayRateLabel} per person per day. It is slower, and nothing is charged to ask for one.`}
        </Text>
      </Disclosure>
    </MobileScreen>
  );
}
