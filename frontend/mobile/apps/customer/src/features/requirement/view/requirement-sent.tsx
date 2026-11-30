// Ported from frontend/apps/customer/features/requirement/view/requirement-sent.tsx
import { Text, buttonStyles } from "@vsolve/mobile-ui";
import { useServerCountdown } from "@vsolve/query/native";
import { Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/**
 * After sending: what happens next, what it cost (nothing), and when quotes are due — read from
 * the server's deadline, never computed here.
 */
export interface RequirementSentProps {
  requirementId: string;
  isFree: boolean;
  quoteDeadlineAt: string | null;
  onFollowRequest: () => void;
  onBrowse: () => void;
}

export function RequirementSent({
  requirementId,
  isFree,
  quoteDeadlineAt,
  onFollowRequest,
  onBrowse,
}: RequirementSentProps) {
  const insets = useSafeAreaInsets();
  const countdown = useServerCountdown(quoteDeadlineAt, 60_000);

  return (
    <View className="flex-1 bg-canvas" style={{ paddingTop: insets.top }}>
      <ScrollView
        className="flex-1 bg-canvas"
        contentContainerClassName="gap-4 px-4"
        contentContainerStyle={{
          paddingTop: 16,
          paddingBottom: Math.max(insets.bottom + 24, 40),
        }}
      >
        <Text accessibilityRole="header" className="text-xl font-semibold text-text">
          Your request is with us
        </Text>
  
        <Text className="text-sm leading-6 text-text-secondary">
          We are finding professionals who can do this and asking them to quote. You do not have to
          do anything while that happens.
        </Text>
  
        {isFree ? (
          <View className="rounded-card border border-info-line bg-info-surface p-4">
            <Text className="text-sm leading-6 text-text">
              Sending this was free. Nothing has been charged, and nothing is charged until
              professionals have sent you quotes to look at.
            </Text>
          </View>
        ) : null}
  
        {countdown !== null && !countdown.isExpired ? (
          <Text className="text-sm leading-6 text-text-secondary">
            We aim to have quotes for you in{" "}
            <Text className="font-medium text-text">{countdown.announce.replace(/ left$/, "")}</Text>.
          </Text>
        ) : (
          <Text className="text-sm leading-6 text-text-secondary">
            We have not put a time on this one. Everything that happens to it is recorded on the
            request itself.
          </Text>
        )}
  
        <View className="mt-2 flex-row flex-wrap items-center gap-3">
          <Pressable accessibilityRole="button" onPress={onFollowRequest} className={buttonStyles()}>
            <Text className="text-sm font-semibold text-action-text">Follow this request</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={onBrowse}
            className={buttonStyles({ variant: "secondary" })}
          >
            <Text className="text-sm font-semibold text-action-secondary-text">
              Back to services
            </Text>
          </Pressable>
        </View>
  
        <Text className="text-xs text-text-secondary">
          Reference <Text className="font-mono">{requirementId.slice(0, 8)}</Text>
        </Text>
      </ScrollView>
    </View>
  );
}
