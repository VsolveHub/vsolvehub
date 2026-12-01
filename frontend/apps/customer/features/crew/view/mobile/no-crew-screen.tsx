"use client";

import { Button } from "@vsolve/ui";
import type { ReactNode } from "react";

import { MobileScreen } from "@/features/booking/view/mobile-screen";
import { TalkToUs } from "@/features/support/view/talk-to-us";

/**
 * A3 · 2 — Nobody accepted.
 *
 * The cascade ran out. Three real choices, ranked and quiet: search wider
 * keeps the published rate and costs nothing, talk to us puts a person on it,
 * and cancel is last because it is destructive. There is no fourth, pay-more
 * button — the A3 day rate is a published card above a statutory wage floor,
 * and a "boost" control would advertise a rate nobody could enforce.
 *
 * "Get quotes instead" used to be the middle choice. Partners have no crew
 * quote form, so it led nowhere (owner, 1 Dec 2026).
 */

export interface NoCrewScreenProps {
  serviceName: string;
  onBack: () => void;
  onSearchWider: () => void;
  /** What "Talk to us" opens the support chat with: which request this is. */
  talkToUsMessage: string;
  onCancel?: () => void;
  isPending: boolean;
  /** Refusals from search wider and cancel. */
  notice?: ReactNode;
}

export function NoCrewScreen({
  serviceName,
  onBack,
  onSearchWider,
  talkToUsMessage,
  onCancel,
  isPending,
  notice,
}: NoCrewScreenProps) {
  return (
    <MobileScreen title={serviceName} onBack={onBack}>
      {notice}

      <div className="flex flex-col items-center gap-1 pt-4 text-center">
        <span aria-hidden className="text-3xl">
          😕
        </span>
        <h2 className="mt-1 text-xl font-bold text-text">No one free at this rate</h2>
        <p className="text-sm text-text-secondary">Nothing charged.</p>
      </div>

      <div className="flex flex-col gap-2.5">
        <Button block onClick={onSearchWider} loading={isPending} loadingLabel="Widening the search">
          Search wider (same rate)
        </Button>
        <TalkToUs block message={talkToUsMessage} />
        {onCancel !== undefined ? (
          <Button block variant="ghost" onClick={onCancel} disabled={isPending}>
            Cancel
          </Button>
        ) : null}
      </div>

      <p className="text-center text-sm leading-6 text-text-secondary">
        Our team can help you find a crew. Nothing is charged to ask.
      </p>
    </MobileScreen>
  );
}
