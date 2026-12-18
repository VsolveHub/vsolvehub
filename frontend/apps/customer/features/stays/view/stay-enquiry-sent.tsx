"use client";

import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { Button } from "@vsolve/ui";

import type { StayEnquiry } from "../model";
import { OwnerContact } from "./owner-contact";

/** What the guest sees once their enquiry is sent, with the owner's number if they unlocked it. */
export function StayEnquirySent({
  enquiry,
  onViewProperty,
  onBookVisit,
}: {
  enquiry: StayEnquiry;
  onViewProperty?: () => void;
  onBookVisit?: () => void;
}) {
  return (
    <div className="flex flex-col gap-4" role="status">
      <div className="flex items-start gap-3 rounded-control border border-emerald-200 bg-emerald-50 p-4">
        <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600" aria-hidden />
        <div>
          <p className="text-sm font-bold text-emerald-900">Enquiry sent</p>
          <p className="mt-0.5 text-xs leading-relaxed text-emerald-900/90">
            Your details have been sent to the owner. They will contact you shortly.
          </p>
        </div>
      </div>
      <OwnerContact
        hostName={enquiry.host_name}
        hostPhone={enquiry.host_phone}
        propertySlug={enquiry.property_slug}
        onViewProperty={onViewProperty}
      />
      <ol className="space-y-3 text-sm text-text">
        {["The owner calls", "Visit the room first", "The owner marks it booked"].map((step, index) => (
          <li key={step} className="flex items-center gap-3">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-action-surface font-bold text-action">{index + 1}</span>
            {step}
          </li>
        ))}
      </ol>
      <p className="rounded-control border border-line bg-surface-sunken p-3 text-sm font-semibold text-text">Never pay before you see the room.</p>
      <div className="grid grid-cols-2 gap-3">
        {onBookVisit ? <Button className="min-h-11" onClick={onBookVisit}>Book a visit</Button> : <Link href={`/stays/${enquiry.property_slug}?action=visit`} className="inline-flex min-h-11 items-center justify-center rounded-control bg-action px-3 text-sm font-bold text-action-text">Book a visit</Link>}
        <Link href="/stays/mine" className="inline-flex min-h-11 items-center justify-center rounded-control border border-line px-3 text-sm font-bold text-text">My stays</Link>
      </div>
    </div>
  );
}
