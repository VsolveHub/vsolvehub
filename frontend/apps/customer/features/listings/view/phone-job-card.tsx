"use client";

import { jobExperience, jobLocation, jobPayLine, jobWorkMode } from "@vsolve/query";
import { Bookmark, Briefcase, Building2, MapPin } from "lucide-react";

import { listingFields, type Listing } from "../queries";
import type { JobMatch } from "../seeker-queries";
import { resolveCategoryTone } from "./career-tones";
import {
  EmployerMark,
  VerifiedBadge,
  employerDetailLine,
  employerName,
  listingEmployer,
} from "./employer-identity";

export interface PhoneJobCardProps {
  listing: Listing;
  isSaved: boolean;
  isApplied?: boolean;
  match?: JobMatch;
  onToggleSaved: (listingId: string) => void;
  onView: (listing: Listing) => void;
}

/** The job card below the desktop breakpoint. Nothing is cut short: long text wraps. */
export function PhoneJobCard({
  listing,
  isSaved,
  isApplied = false,
  match,
  onToggleSaved,
  onView,
}: PhoneJobCardProps) {
  const fields = listingFields(listing.structured_fields);
  const employer = listingEmployer(listing);
  const employerDetail = employerDetailLine(employer);
  const tone = resolveCategoryTone(listing.job_category || (fields.category as string), listing.title);
  const location = jobLocation(listing);
  const experience = jobExperience(listing);
  const workMode = jobWorkMode(listing);

  return (
    <article
      data-card={listing.id}
      className="flex min-w-0 flex-col gap-3 rounded-[22px] border border-line bg-surface p-4 shadow-xs"
    >
      <div className="flex items-start gap-3">
        <div
          className={`grid size-[54px] shrink-0 place-items-center overflow-hidden rounded-2xl border text-lg font-extrabold ${tone.badgeClass}`}
        >
          <EmployerMark employer={employer} />
        </div>

        <button
          type="button"
          onClick={() => onView(listing)}
          className="flex min-w-0 flex-1 flex-col items-start gap-1 text-left [overflow-wrap:anywhere]"
        >
          <span className="text-[15px] font-bold leading-snug text-text">{listing.title}</span>
          {match ? (
            <span className="rounded-full border border-line bg-canvas px-2 py-0.5 text-[11px] font-extrabold text-text">
              {match.score}% match
            </span>
          ) : null}
          <span className="text-[13px] font-semibold text-text">{employerName(employer)}</span>
          <VerifiedBadge employer={employer} className="text-[13px] font-semibold text-[#047857]" />
          {employerDetail ? <span className="text-[13px] text-text-muted">{employerDetail}</span> : null}
          {location ? (
            <span className="flex items-center gap-1 text-[13px] text-text-muted">
              <MapPin className="size-3.5 shrink-0" aria-hidden />
              {location}
            </span>
          ) : null}
        </button>

        <button
          type="button"
          onClick={() => onToggleSaved(listing.id)}
          aria-pressed={isSaved}
          aria-label={isSaved ? "Remove from saved" : "Save this job"}
          className={`-mr-2.5 -mt-2.5 grid size-11 shrink-0 place-items-center ${
            isSaved ? "text-[#B54700]" : "text-text-muted"
          }`}
        >
          <Bookmark className={`size-[18px] ${isSaved ? "fill-current" : ""}`} aria-hidden />
        </button>
      </div>

      <div className="mt-auto flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[13px] text-text-secondary">
        {experience ? (
          <span className="inline-flex items-center gap-1.5">
            <Briefcase className="size-3.5 shrink-0" aria-hidden />
            {experience}
          </span>
        ) : null}
        <strong className="font-bold text-text">{jobPayLine(listing) ?? "Pay on request"}</strong>
        {workMode ? (
          <span className="inline-flex items-center gap-1.5">
            <Building2 className="size-3.5 shrink-0" aria-hidden />
            {workMode}
          </span>
        ) : null}
      </div>

      <div className="flex items-center justify-between gap-2.5">
        <span className="min-w-0 rounded-lg bg-[#F3F0EB] px-2.5 py-1 text-xs font-semibold text-text-secondary">
          {tone.label}
        </span>
        {isApplied ? (
          <button
            type="button"
            disabled
            className="min-h-11 shrink-0 rounded-xl bg-[#ECFDF5] px-5 text-[13px] font-extrabold text-[#047857]"
          >
            Applied
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onView(listing)}
            className="min-h-11 shrink-0 rounded-xl bg-action px-5 text-[13px] font-extrabold text-action-text active:bg-action-active"
          >
            View job
          </button>
        )}
      </div>
    </article>
  );
}
