import { Button, Text } from "@vsolve/mobile-ui";
import { friendlyErrorMessage } from "@vsolve/query/native";
import { View } from "react-native";

import type { useStayReviews } from "../use-stay-reviews";

/** Under a property's reviews: loads the next older ones, and says so when that fails. */
export function MoreReviews({ list }: { list: ReturnType<typeof useStayReviews> }) {
  if (!list.hasMore) return null;
  return (
    <View className="gap-2">
      {list.error ? (
        <Text accessibilityRole="alert" className="text-xs text-danger-text">
          {friendlyErrorMessage(list.error)}
        </Text>
      ) : null}
      <Button size="sm" variant="ghost" loading={list.loadingMore} onPress={list.loadMore}>
        Show more reviews
      </Button>
    </View>
  );
}
