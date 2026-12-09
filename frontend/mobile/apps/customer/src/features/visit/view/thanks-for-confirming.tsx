// Ported from frontend/apps/customer/features/visit/view/thanks-for-confirming.tsx
import { useQuery } from "@tanstack/react-query";
import { Button, COLOR_TOKENS, Dialog, Text } from "@vsolve/mobile-ui";
import { CheckCircle2 } from "lucide-react-native";
import { useEffect, useState } from "react";
import { AccessibilityInfo, View } from "react-native";

import { coinsPollDelay, hasCelebratableCoins, markCoinsCelebrated } from "@/features/account/model/coins-celebration";
import { COINS_EARNED_TITLE, CoinsEarnedBody, reduceMotionEnabled } from "@/features/account/view/coins-earned";

import { visitQuery } from "../queries";

/**
 * "Thanks for confirming" (S9a), opened once "Yes, the work is done" succeeds. Mount it only while
 * open: the 45 s count starts when it mounts.
 *
 * The server gives the visit's coins inside the confirm itself, and the confirm's answer is
 * already in the cache (`useConfirmCompletion`), so this normally opens straight on "V Coins
 * earned" (S9b). Its button says "Continue": the partner rating and the platform question come
 * next (the visit panel waits for this sheet to close). Only when the confirm came back without
 * coins is the visit re-read every 3 s for up to 45 s (the server's background retry); if none
 * arrive it never mentions coins: the owner may have no earn rule switched on.
 */
export function ThanksForConfirming({
  bookingId,
  name,
  onClose,
}: {
  bookingId: string;
  name: string | null;
  onClose: () => void;
}) {
  const [startedAt] = useState(() => Date.now());
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    void reduceMotionEnabled().then(setReducedMotion);
  }, []);

  const visit = useQuery({
    ...visitQuery(bookingId),
    refetchInterval: (query) => coinsPollDelay(query.state.data, startedAt, Date.now()),
  });
  const reward = hasCelebratableCoins(visit.data) ? (visit.data?.coins_reward ?? null) : null;

  // The app's dialog title is not a heading, so say it; again when it turns into "V Coins earned".
  const title = reward !== null ? COINS_EARNED_TITLE : "Thanks for confirming";
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(title);
  }, [title]);

  useEffect(() => {
    if (reward !== null) void markCoinsCelebrated(bookingId);
  }, [reward, bookingId]);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()} title={title}>
      {reward !== null ? (
        <CoinsEarnedBody reward={reward} reducedMotion={reducedMotion} onDone={onClose} doneLabel="Continue" />
      ) : (
        <View className="items-center gap-4">
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <CheckCircle2 size={64} strokeWidth={1.5} color={COLOR_TOKENS.successText} />
          </View>
          <Text className="text-center text-base text-text">
            {name !== null ? `Your visit with ${name} is done.` : "Your visit is done."}
          </Text>
          <Button size="xl" className="w-full" onPress={onClose}>
            Continue
          </Button>
        </View>
      )}
    </Dialog>
  );
}
