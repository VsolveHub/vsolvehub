// Ported from frontend/apps/customer/app/(app)/engagements/[engagementId]/receipt/page.tsx
import { useState } from "react";
import { RefreshControl, ScrollView } from "react-native";

import { useEngagement } from "../queries";
import { Receipt } from "./receipt";

import { COLOR_TOKENS } from "@vsolve/mobile-ui";
/** The receipt route: the website's document receipt on a phone-width page. */
export function EngagementReceipt({ engagementId }: { engagementId: string }) {
  const engagement = useEngagement(engagementId);
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = async () => {
    setRefreshing(true);
    await engagement.refetch();
    setRefreshing(false);
  };

  return (
    <ScrollView
      className="flex-1 bg-canvas"
      contentContainerClassName="px-4 pb-16 pt-6"
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLOR_TOKENS.action]} tintColor={COLOR_TOKENS.action} />
      }
    >
      <Receipt engagementId={engagementId} variant="document" />
    </ScrollView>
  );
}
