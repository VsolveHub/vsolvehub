"use client";

import { cn } from "@vsolve/ui";
import { ChevronRight, Coins } from "lucide-react";
import Link from "next/link";

import type { Visit } from "@/features/visit/queries";

import { coinsRewardLine } from "../model/coins-reward";

/**
 * "+50 V Coins earned · Ready to use" on a finished visit, with the way to the coins page.
 * Nothing at all when the visit earned no coins: no promise the server has not made.
 */
export function CoinsRewardRow({ visit, className }: { visit: Visit; className?: string }) {
  // `?? null`: an older server sends no `coins_reward` at all.
  const line = coinsRewardLine(visit.coins_reward ?? null);
  if (line === null) return null;

  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-control px-3 py-2 text-sm",
        line.earned ? "bg-success-surface text-success-text" : "bg-surface-sunken text-text-secondary",
        className,
      )}
    >
      <span className="flex items-center gap-2 font-semibold">
        <Coins className="size-4 shrink-0" aria-hidden />
        {line.text}
      </span>
      <Link
        href="/account/coins"
        prefetch={false}
        className="inline-flex min-h-11 items-center gap-0.5 font-semibold text-text-link hover:underline"
      >
        My coins
        <ChevronRight className="size-4" aria-hidden />
      </Link>
    </div>
  );
}
