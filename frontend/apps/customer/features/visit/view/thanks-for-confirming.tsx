"use client";

import { useQuery } from "@tanstack/react-query";
import { Button, Dialog } from "@vsolve/ui";
import { CheckCircle2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { prefersReducedMotion } from "@/components/lottie-player";
import { coinsPollDelay, hasCelebratableCoins, markCoinsCelebrated } from "@/features/coins/model/coins-celebration";
import { COINS_EARNED_TITLE, CoinsEarnedBody } from "@/features/coins/view/coins-earned";

import { visitQuery } from "../queries";

/**
 * "Thanks for confirming" (S9a), opened once "Yes, the work is done" succeeds. Mount it only while
 * open: the 45 s count starts when it mounts.
 *
 * The server gives the visit's coins inside the confirm itself, and the confirm's answer is
 * already in the cache (`useConfirmCompletion`), so this normally opens straight on "V Coins
 * earned" (S9b). Its button says "Continue": the partner rating and the platform question come
 * next (`VisitFeedbackForm` waits for this sheet to close). Only when the confirm came back
 * without coins is the visit re-read every 3 s for up to 45 s (the server's background retry);
 * if none arrive it never mentions coins: the owner may have no earn rule switched on.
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
  const [reducedMotion] = useState(() => prefersReducedMotion());
  const bodyRef = useRef<HTMLDivElement>(null);

  const visit = useQuery({
    ...visitQuery(bookingId),
    refetchInterval: (query) => coinsPollDelay(query.state.data, startedAt, Date.now()),
  });
  const reward = hasCelebratableCoins(visit.data) ? (visit.data?.coins_reward ?? null) : null;

  useEffect(() => {
    if (reward !== null) markCoinsCelebrated(bookingId);
  }, [reward, bookingId]);

  // Focus the title, as the paid popup does; again when it turns into "V Coins earned".
  const title = reward !== null ? COINS_EARNED_TITLE : "Thanks for confirming";
  useEffect(() => {
    const heading = bodyRef.current?.closest("dialog")?.querySelector("h2");
    if (heading instanceof HTMLElement) {
      heading.tabIndex = -1;
      heading.focus();
    }
  }, [title]);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()} title={title}>
      <div ref={bodyRef}>
        {reward !== null ? (
          <CoinsEarnedBody reward={reward} reducedMotion={reducedMotion} onDone={onClose} doneLabel="Continue" />
        ) : (
          <div className="flex flex-col items-center gap-4 pb-3 text-center">
            <CheckCircle2 className="size-16 text-success-text" strokeWidth={1.5} aria-hidden />
            <p className="text-base text-text">
              {name !== null ? `Your visit with ${name} is done.` : "Your visit is done."}
            </p>
            <Button size="lg" className="w-full" onClick={onClose}>
              Continue
            </Button>
          </div>
        )}
      </div>
    </Dialog>
  );
}
