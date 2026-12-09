import { Fragment } from "react";
import Link from "next/link";
import {
  jobEmploymentType,
  jobExperience,
  jobLocation,
  jobPayLine,
  jobShift,
  jobWorkMode,
} from "@vsolve/query";
import {
  Briefcase,
  Calendar,
  Coins,
  Flame,
  Heart,
  MapPin,
  Sun,
} from "lucide-react";
import { Badge } from "@vsolve/ui";
import { listingHref } from "@/lib/routes";

import type { Listing } from "../queries";
import { getCareerImage } from "../career-images";
import {
  VerifiedBadge,
  employerDetailLine,
  employerName,
  listingEmployer,
} from "./employer-identity";

export interface ListingRowProps {
  listing: Listing;
}

export function ListingRow({ listing }: ListingRowProps) {
  const heroImage = getCareerImage(listing);

  const payText = jobPayLine(listing) ?? "Pay on request";

  const facts = [
    { Icon: MapPin, value: jobLocation(listing) },
    { Icon: Coins, value: payText },
    { Icon: Briefcase, value: jobExperience(listing) },
    { Icon: Calendar, value: jobEmploymentType(listing) },
    { Icon: Sun, value: jobShift(listing) ?? jobWorkMode(listing) },
  ].filter((fact): fact is { Icon: typeof MapPin; value: string } => Boolean(fact.value));

  const employer = listingEmployer(listing);
  const employerDetail = employerDetailLine(employer);

  return (
    <article className="group relative flex flex-col md:flex-row w-full min-h-[220px] md:h-[230px] rounded-[24px] border border-[#E8E3DE] bg-[#FFFFFF] shadow-[0_2px_12px_rgba(0,0,0,0.04)] hover:shadow-[0_6px_20px_rgba(0,0,0,0.07)] hover:border-[#ded8d2] transition-all duration-300 overflow-hidden">
      {listing.is_premium && (
        <div className="absolute top-4 right-16 z-10">
          <Badge tone="action" dot>
            <Flame className="size-3.5 text-signal-600" />
            Featured
          </Badge>
        </div>
      )}

      {/* Left Section: Image (~20-21% width, 100% card height, rounded top-left and bottom-left) */}
      <div className="relative w-full md:w-[21%] md:min-w-[200px] md:max-w-[240px] h-52 md:h-auto self-stretch shrink-0 overflow-hidden bg-slate-100">
        <Link href={listingHref(listing.slug)} className="block size-full" tabIndex={-1}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {heroImage ? (<img
            src={heroImage}
            alt={listing.title}
            className="absolute inset-0 size-full object-cover transition-transform duration-500 group-hover:scale-105"
          />) : null}
        </Link>
      </div>

      {/* Right Section: Job Information (~79-80% width) */}
      <div className="flex-1 flex flex-col justify-between py-6 px-6 md:py-7 md:pl-10 md:pr-8 min-w-0">
        <div>
          {/* Top Row: Job Title & Heart Icon */}
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <Link href={listingHref(listing.slug)} className="block focus-visible:outline-none">
                <h2 className="text-[26px] md:text-[28px] font-bold text-[#15264D] tracking-tight leading-tight hover:text-[#FF7900] transition-colors truncate">
                  {listing.title}
                </h2>
              </Link>

              {/* Second Row: Company Name, Separator, Verified Badge, and Label */}
              <div className="mt-2 flex items-center gap-2 flex-wrap">
                <span className="text-[15px] md:text-[16px] font-semibold text-[#15264D]/90 truncate">
                  {employerName(employer)}
                </span>
                {employer.is_verified ? (
                  <>
                    <span className="text-slate-400 font-bold" aria-hidden="true">
                      ·
                    </span>
                    <VerifiedBadge
                      employer={employer}
                      className="text-[13px] md:text-[14px] text-[#555555] font-normal [&_svg]:text-[#FF7900]"
                    />
                  </>
                ) : null}
              </div>
              {employerDetail ? (
                <p className="mt-1 text-[13px] text-[#5F6B7E] font-normal truncate">{employerDetail}</p>
              ) : null}
            </div>

            {/* Favorite / Heart Icon */}
            <div className="text-[#2D3748] hover:text-rose-500 focus-visible:outline-none transition-colors p-1 shrink-0">
              <Heart className="size-[26px] md:size-[28px] text-[#2D3748] hover:text-rose-500 transition-colors" strokeWidth={1.3} />
            </div>
          </div>

          {/* Third Row: Job Metadata in One Horizontal Row with Subtle Vertical Separators */}
          <div className="mt-3.5 flex flex-wrap md:flex-nowrap items-center gap-x-3.5 gap-y-2 text-[14px] text-[#333333] font-medium">
            {facts.map(({ Icon, value }, index) => (
              <Fragment key={index}>
                {index > 0 ? (
                  <span className="hidden md:inline-block h-4 w-px bg-[#E8E3DE] shrink-0" aria-hidden="true" />
                ) : null}
                <div className="inline-flex items-center gap-2 whitespace-nowrap">
                  <Icon className="size-[18px] text-[#2D3748] shrink-0" strokeWidth={1.4} />
                  <span>{value}</span>
                </div>
              </Fragment>
            ))}
          </div>
        </div>

        {/* Bottom-Right Section: Large Rectangular Orange Apply Button */}
        <div className="mt-2 flex items-center justify-end">
          <Link
            href={`${listingHref(listing.slug)}#apply-panel`}
            className="inline-flex items-center justify-center w-[114px] h-[46px] rounded-xl bg-[#FF7900] hover:bg-[#e66d00] active:bg-[#cc6100] text-[16px] font-bold text-white shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF7900] focus-visible:ring-offset-2"
          >
            Apply
          </Link>
        </div>
      </div>
    </article>
  );
}
