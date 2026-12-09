"use client";

import { Button, Dialog, buttonStyles, formatMoney } from "@vsolve/ui";
import { Coins } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { LottiePlayer, prefersReducedMotion } from "@/components/lottie-player";
import { formatBookingDate } from "@/features/bookings/view/booking-format";
import type { Visit } from "@/features/visit/queries";

import {
  markCoinsCelebrated,
  readCoinsCelebrated,
  shouldCelebrateCoins,
} from "../model/coins-celebration";
import type { CoinsReward } from "../model/coins-reward";
import coinBurstAnimation from "./coin-burst-lottie.json";

export const COINS_EARNED_TITLE = "V Coins earned";
const COUNT_UP_MS = 1_000;

/** 0 → `target` over about a second; the end value at once when `animate` is false. */
function useCountUp(target: number, animate: boolean): number {
  const [value, setValue] = useState(0);

  useEffect(() => {
    if (!animate) return;
    let frame = 0;
    let startedAt: number | null = null;
    const step = (now: number) => {
      startedAt ??= now;
      const progress = Math.min(1, (now - startedAt) / COUNT_UP_MS);
      setValue(Math.round(target * progress));
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, animate]);

  return animate ? value : target;
}

/**
 * The body of "V Coins earned" (S9b), inside a dialog titled `COINS_EARNED_TITLE`: the burst, the
 * count-up, what the coins are worth and when they can be used. Every value is the server's.
 */
export function CoinsEarnedBody({
  reward,
  reducedMotion,
  onDone,
  doneLabel = "Done",
}: {
  reward: CoinsReward;
  reducedMotion: boolean;
  onDone: () => void;
  /** "Continue" where the rating comes next (the thanks sheet). */
  doneLabel?: string;
}) {
  const shown = useCountUp(reward.coins, !reducedMotion);

  return (
    <div className="flex flex-col items-center gap-2 pb-3 text-center">
      <div className="size-28" aria-hidden>
        {reducedMotion ? (
          <span data-testid="coin-burst-static" className="grid size-full place-items-center">
            <span className="grid size-16 place-items-center rounded-full bg-signal-500 text-text-inverse">
              <Coins className="size-8" />
            </span>
          </span>
        ) : (
          <LottiePlayer src={coinBurstAnimation} loop={false} autoplay className="size-full" />
        )}
      </div>

      <p className="text-4xl font-bold tabular-nums text-text">
        {/* The moving number is for the eye; a screen reader hears the total once. */}
        <span aria-hidden data-testid="coins-count">
          +{shown.toLocaleString("en-IN")}
        </span>
        <span className="sr-only">+{reward.coins.toLocaleString("en-IN")} V Coins</span>
      </p>

      {reward.worth_paise !== null ? (
        <p className="text-sm font-semibold text-text">Worth up to {formatMoney(reward.worth_paise)} on a booking</p>
      ) : null}
      {reward.status === "READY" ? (
        <p className="text-sm text-text-secondary">Ready to use on your next booking</p>
      ) : reward.usable_from !== null ? (
        <p className="text-sm text-text-secondary">Usable from {formatBookingDate(reward.usable_from)}</p>
      ) : null}

      <div className="mt-3 flex w-full flex-col gap-2">
        <Link href="/account/coins" prefetch={false} className={buttonStyles({ size: "lg", block: true })}>
          See my coins
        </Link>
        <Button size="lg" variant="ghost" className="w-full" onClick={onDone}>
          {doneLabel}
        </Button>
      </div>
    </div>
  );
}

/**
 * "V Coins earned" on opening a page (S9b): once per visit on this device, for the first of
 * `visits` that `shouldCelebrateCoins`. After it closes, the next one (if any) gets its turn.
 * `paused` while another dialog has the screen (the thanks sheet shows the same celebration
 * itself), and `checking` while some of `visits` are still being read.
 *
 * `onShowingChange` lets the page hold its rating back, so the coins always come first: it is told
 * `true` in the same update that opens the celebration, and `false` only once the check has run
 * with nothing (more) to show. A page that holds from the start (state `true` until told
 * otherwise) never flashes its rating before the coins.
 */
export function CoinsCelebration({
  visits,
  paused = false,
  checking = false,
  onShowingChange,
}: {
  visits: readonly (Visit | undefined)[];
  paused?: boolean;
  checking?: boolean;
  onShowingChange?: (showing: boolean) => void;
}) {
  const [showing, setShowing] = useState<{ id: string; reward: CoinsReward } | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (showing !== null || paused) return;
    if (checking) {
      // A visit that just finished is still being read: hold the rating until its coins are known.
      onShowingChange?.(true);
      return;
    }
    const next = visits.find(
      (visit): visit is Visit =>
        visit !== undefined && shouldCelebrateCoins({ visit, celebrated: readCoinsCelebrated(visit.id) }),
    );
    if (next?.coins_reward == null) {
      onShowingChange?.(false);
      return;
    }
    markCoinsCelebrated(next.id);
    setReducedMotion(prefersReducedMotion());
    setShowing({ id: next.id, reward: next.coins_reward });
    onShowingChange?.(true);
  }, [visits, paused, checking, showing, onShowingChange]);

  // Focus the title, as the paid popup does.
  useEffect(() => {
    if (showing === null) return;
    const title = bodyRef.current?.closest("dialog")?.querySelector("h2");
    if (title instanceof HTMLElement) {
      title.tabIndex = -1;
      title.focus();
    }
  }, [showing]);

  if (showing === null) return null;

  return (
    <Dialog open onOpenChange={(open) => !open && setShowing(null)} title={COINS_EARNED_TITLE}>
      <div ref={bodyRef}>
        <CoinsEarnedBody reward={showing.reward} reducedMotion={reducedMotion} onDone={() => setShowing(null)} />
      </div>
    </Dialog>
  );
}
