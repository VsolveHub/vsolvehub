// Ported from frontend/apps/customer/features/self-drive/self-drive-gate.tsx
import { getApiClient, useAuthStore } from "@vsolve/mobile-core";
import { COLOR_TOKENS, Spinner, Text } from "@vsolve/mobile-ui";
import { SELF_DRIVE_PATH } from "@vsolve/query/self-drive";
import { useSelfDriveAccess } from "@vsolve/query/vehicle-listing-api";
import { useRouter } from "expo-router";
import { CarFront, ChevronRight } from "lucide-react-native";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { IconDisk, Nothing, SelfDriveHeader } from "./kit";
import { cameIntoSelfDriveFrom } from "./navigation";

/** Whether this customer may see self-drive at all. Before launch, only testers may. */
export function useCustomerSelfDrive() {
  const status = useAuthStore((state) => state.status);
  return useSelfDriveAccess(getApiClient(), status, status !== "loading");
}

export function SelfDriveGate({ children }: { children: ReactNode }) {
  const access = useCustomerSelfDrive();
  const signingIn = useAuthStore((state) => state.status) === "loading";
  if (access === "open") return children;
  return (
    <View className="flex-1 bg-canvas">
      <SelfDriveHeader title="Self-drive rentals" backTo="/rentals" />
      {access === "loading" || signingIn ? (
        <View className="flex-row items-center justify-center gap-2 py-10">
          <Spinner size="sm" />
          <Text className="text-sm text-text-secondary">Loading…</Text>
        </View>
      ) : (
        <Nothing icon={CarFront} title="Self-drive rentals aren’t open yet." />
      )}
    </View>
  );
}

/** The way in from the Rentals page. Nothing until self-drive is open to this customer. */
export function SelfDriveEntry() {
  const router = useRouter();
  if (useCustomerSelfDrive() !== "open") return null;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel="Self-drive. Cars, bikes and scooters by the day"
      onPress={() => {
        cameIntoSelfDriveFrom("rentals");
        router.push(SELF_DRIVE_PATH as never);
      }}
      className="flex-row items-center gap-3 rounded-[20px] border border-info-line bg-info-surface p-3.5 active:opacity-80"
    >
      <IconDisk icon={CarFront} />
      <View className="min-w-0 flex-1">
        <Text className="text-base font-bold text-text">Self-drive</Text>
        <Text className="text-sm text-text-secondary">Cars, bikes and scooters by the day</Text>
      </View>
      <ChevronRight size={20} color={COLOR_TOKENS.textLink} />
    </Pressable>
  );
}
