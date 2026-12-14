"use client";

import { Button, ErrorState, buttonStyles, useT } from "@vsolve/ui";
import {
  describeError,
  isShiftDayNotStarted,
  isStageTransitionNotAllowed,
  shiftDayStartsOn,
} from "@vsolve/query";
import { ChevronRight } from "lucide-react";
import Link from "next/link";

import { Pictogram } from "@/components/pictogram";
import type { Engagement } from "@/features/engagement/queries";

import { useConfirmShiftArrival, type ShiftCommandScope, type ShiftDay } from "../queries";
import { DAY_ONE_EARNS_FEE } from "../model/shift-copy";

/**
 * Day of, before arrival — where to go, who is going, one tap when there.
 *
 * Non-OTP arrival is the ordinary path in M2, not a fallback: a person who was
 * there says so and the server stamps the time. On day one that same tap earns
 * Vsolve's booking fee, so the button reports nothing until the server answers.
 *
 * The address and phone come off the engagement (`site_address`,
 * `customer_contact`), released once the fee is verified; until then the block
 * says so rather than showing an empty card.
 */

export interface MorningPhaseProps {
  readonly day: ShiftDay;
  readonly scope: ShiftCommandScope;
  readonly canConfirm: boolean;
  readonly engagement: Engagement | null;
  readonly crewHref?: string;
}

export function addressLine(address: Engagement["site_address"]): string {
  if (address === null) return "";
  return [
    address.line1,
    address.line2,
    address.landmark,
    address.locality,
    address.city,
    address.state,
    address.postal_code,
  ]
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .join(", ");
}

/** The server's route to the Customer's pin; a search for the text only if it sent none. */
export function mapsHref(address: Engagement["site_address"]): string {
  if (address?.directions_url) return address.directions_url;
  const query = addressLine(address);
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function SiteRow({ engagement }: { readonly engagement: Engagement | null }) {
  const t = useT();
  const address = engagement?.site_address ?? null;
  const contact = engagement?.customer_contact ?? null;
  const line = addressLine(address);

  return (
    <section className="rounded-2xl border border-line bg-surface p-4 shadow-xs" aria-label={t("work.visitJob.location.aria")}>
      <div className="flex items-start gap-3">
        <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-info-surface text-info-text">
          <Pictogram name="site" size="sm" />
        </span>
        <p className="min-w-0 flex-1 break-words text-sm font-semibold leading-6 text-text">
          {line === ""
            ? t(contact === null ? "work.morning.addressLocked" : "work.morning.addressPending")
            : line}
        </p>
      </div>
      {line !== "" || (contact !== null && contact.phone.trim() !== "") ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {line === "" ? null : (
            <a href={mapsHref(address)} target="_blank" rel="noreferrer" className={`${buttonStyles({ variant: "outline", size: "sm" })} flex-1`}>
              {t("work.engagementJob.map")}
            </a>
          )}
          {contact === null || contact.phone.trim() === "" ? null : (
            <a href={`tel:${contact.phone}`} className={`${buttonStyles({ variant: "outline", size: "sm" })} flex-1`}>
              <Pictogram name="call" size="xs" />
              {t("work.engagementJob.call")}
            </a>
          )}
        </div>
      ) : null}
    </section>
  );
}

export function MorningPhase({ day, scope, canConfirm, engagement, crewHref }: MorningPhaseProps) {
  const t = useT();
  const confirm = useConfirmShiftArrival(scope);
  const names = day.crew.map((member) => member.display_name).join(", ");
  // The server decides "today" in India time. Before the day there is nothing to tap: say when
  // it starts. A refusal for the same reason (the page was open past midnight, or the day moved)
  // is the same state, not an error to paint red.
  const refusedAsEarly = confirm.isError && isShiftDayNotStarted(confirm.error);
  const upcoming = day.day_state === "upcoming" || refusedAsEarly;
  const startsOn = dateLabel(shiftDayStartsOn(confirm.error) ?? day.scheduled_on);

  return (
    <section className="flex flex-col gap-3" aria-labelledby="morning-heading">
      <h2 id="morning-heading" className="sr-only">
        {t("work.morning.srHeading")}
      </h2>

      <SiteRow engagement={engagement} />

      <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-xs">
        <div className="flex items-center gap-3 p-4">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-sunken text-text-secondary">
            <Pictogram name="crew" size="sm" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-text-muted">{t("work.morning.crewLabel")}</p>
            <p className="mt-0.5 break-words text-sm font-semibold leading-5 text-text">{names}</p>
          </div>
          <span className="shrink-0 rounded-full border border-line bg-canvas px-2.5 py-1 text-xs font-semibold text-text-secondary">
            {t("work.shiftDay.namedCount", { count: day.crew.length })}
          </span>
        </div>
        {crewHref ? (
          <Link href={crewHref} className="flex min-h-11 items-center justify-between border-t border-line px-4 text-sm font-semibold text-action transition-colors hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring">
            {t("work.shiftDay.changeCrew")}
            <ChevronRight size={18} aria-hidden />
          </Link>
        ) : null}
      </div>

      {upcoming ? (
        <div role="status" className="flex flex-col gap-3 rounded-card border border-info-line bg-info-surface p-4">
          <div className="flex flex-col gap-1">
            {startsOn === null ? null : (
              <p className="text-base font-semibold text-info-text">{t("work.morning.upcoming.title", { date: startsOn })}</p>
            )}
            <p className="text-sm leading-6 text-text-secondary">{t("work.morning.upcoming.message")}</p>
          </div>
          {canConfirm ? (
            <Button type="button" block size="lg" disabled icon={<Pictogram name="go" size="sm" />}>
              {t("work.morning.reached")}
            </Button>
          ) : null}
        </div>
      ) : canConfirm ? (
        <Button
          type="button"
          block
          size="lg"
          onClick={() => confirm.mutate()}
          loading={confirm.isPending}
          loadingLabel={t("work.settlement.recording")}
          disabled={confirm.isPending}
          icon={<Pictogram name="go" size="sm" />}
        >
          {t("work.morning.reached")}
        </Button>
      ) : (
        <p className="text-sm text-text-secondary">{t("work.morning.cannotConfirm")}</p>
      )}

      {day.position === 1 && !upcoming ? <p className="text-xs text-text-muted">{t(DAY_ONE_EARNS_FEE)}</p> : null}

      {confirm.isError && !refusedAsEarly ? <ArrivalFailure error={confirm.error} /> : null}
    </section>
  );
}

/** "Fri 11 Dec" from "2026-12-11", read as a calendar date (never shifted by the browser's zone). */
function dateLabel(iso: string | null): string | null {
  const match = iso === null ? null : /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (match === null) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short" })
    .format(date)
    .replace(",", "");
}

function ArrivalFailure({ error }: { readonly error: unknown }) {
  const t = useT();
  const presentation = describeError(error, "mutation");
  if (isStageTransitionNotAllowed(error)) {
    return (
      <ErrorState
        title={t("work.morning.notReady.title")}
        message={t("work.morning.notReady.message")}
        severity="warning"
        reference={presentation.reference}
      />
    );
  }
  return (
    <ErrorState
      title={presentation.title}
      message={presentation.message}
      severity={presentation.severity}
      reference={presentation.reference}
    />
  );
}
