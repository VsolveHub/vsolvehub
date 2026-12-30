import { Stack, useGlobalSearchParams } from "expo-router";
import { useState } from "react";

import { BelowHeader } from "@/features/rides/below-header";
import { ParcelDraftProvider } from "@/features/rides/parcel/draft";
import type { ParcelMode } from "@/features/rides/parcel/model";
import { StackHeader } from "@/features/rides/stack-header";

/**
 * Pick up & Drop: Where should it go → Choose vehicle → Review → details. The provider keeps what
 * the customer has typed while they move between Review and the details screens, and forgets it
 * when they leave. It starts on "I'm receiving" when the Pick up & Drop home says so (`?mode=`).
 */
export default function ParcelLayout() {
  const { mode } = useGlobalSearchParams<{ mode?: string }>();
  // Read once: the parcel's own toggle on Review decides after that.
  const [initialMode] = useState<ParcelMode>(() => (mode === "RECEIVE" ? "RECEIVE" : "SEND"));
  return (
    <ParcelDraftProvider initialMode={initialMode}>
      <Stack
        // Each page starts under its header, also where iOS 26's glass header would cover it.
        screenLayout={({ children }) => <BelowHeader>{children}</BelowHeader>}
        screenOptions={{
          headerShown: true,
          headerTitle: "Pick up & Drop",
          headerBackTitle: "Back",
          header: (props) => <StackHeader {...props} />,
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="choose" options={{ headerTitle: "Choose vehicle" }} />
        <Stack.Screen name="review" options={{ headerTitle: "Review parcel" }} />
        {/* The screen names itself: Sender details or Receiver details. */}
        <Stack.Screen name="contact" options={{ headerTitle: "Details" }} />
      </Stack>
    </ParcelDraftProvider>
  );
}
