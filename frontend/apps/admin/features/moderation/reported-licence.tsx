"use client";

import { useQuery } from "@tanstack/react-query";
import { type Schemas } from "@vsolve/api-client";
import { friendlyErrorMessage } from "@vsolve/query";
import { Button, Spinner } from "@vsolve/ui";
import { useState } from "react";

import { openReportedLicence } from "./queries";
import { Fact } from "./vehicle-approvals";

/** The photo links work for 10 minutes, so an open licence is opened again before they stop. */
const REOPEN_MS = 9 * 60_000;

const CLASS_NAMES: Record<Schemas["OpsLicence"]["licence_class"], string> = {
  LMV: "LMV (car)",
  MCWG: "MCWG (two-wheeler with gear)",
  MCWOG: "MCWOG (two-wheeler without gear)",
};

const FULL_DAY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const fullDay = (iso: string): string => FULL_DAY.format(new Date(iso));

function LicencePhoto({ url, side }: { url: string | null; side: "Front" | "Back" }) {
  return (
    <figure className="min-w-0">
      {url ? (
        <a href={url} target="_blank" rel="noreferrer" aria-label={`Open the ${side.toLowerCase()} full size`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={url}
            alt={`${side} of the licence`}
            className="aspect-[1.6] w-full rounded-control border border-line bg-surface-sunken object-contain"
          />
        </a>
      ) : (
        <p className="grid aspect-[1.6] w-full place-items-center rounded-control border border-line bg-surface-sunken p-3 text-center text-xs text-danger-text">
          Can’t be opened right now
        </p>
      )}
      <figcaption className="mt-1 text-xs text-text-secondary">{side}</figcaption>
    </figure>
  );
}

function OpenLicence({ bookingId }: { bookingId: string }) {
  const { data: licence, error, refetch } = useQuery({
    queryKey: ["ops", "reported-licence", bookingId],
    queryFn: () => openReportedLicence(bookingId),
    // Every read is written down as this person opening the licence, so nothing reads it idly.
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchInterval: REOPEN_MS,
  });
  if (error) {
    return (
      <div role="alert" className="text-danger-text">
        <p>{friendlyErrorMessage(error)}</p>
        <Button size="sm" variant="outline" className="mt-2" onClick={() => void refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  if (!licence) {
    return (
      <p className="flex items-center gap-2">
        <Spinner size="sm" /> Opening the licence…
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-3 rounded-control bg-surface p-3 text-text">
      <div className="grid grid-cols-2 gap-3">
        <LicencePhoto url={licence.front_url} side="Front" />
        <LicencePhoto url={licence.back_url} side="Back" />
      </div>
      <dl className="grid grid-cols-2 gap-3">
        <Fact label="Name">{licence.customer_name || "Customer"}</Fact>
        <Fact label="Licence number">{licence.licence_number}</Fact>
        <Fact label="Expiry date">{fullDay(licence.expires_on)}</Fact>
        <Fact label="Date of birth">{fullDay(licence.date_of_birth)}</Fact>
        <Fact label="Class needed">{CLASS_NAMES[licence.licence_class]}</Fact>
      </dl>
    </div>
  );
}

/** What the customer sent, to settle a mismatch. It opens only when asked, and that is recorded. */
export function ReportedLicence({ bookingId }: { bookingId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-2">
      {open ? (
        <OpenLicence bookingId={bookingId} />
      ) : (
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
          View licence
        </Button>
      )}
    </div>
  );
}
