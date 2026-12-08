"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Card, useT } from "@vsolve/ui";
import { BedDouble, Building2, CalendarClock, CheckCircle2, Star } from "lucide-react";

import { fetchPartnerStaySummary } from "@/features/stays/queries";

/** The owner's overview in one short strip: properties, rooms, what's free, reviews, and what
 * needs an answer. Four numbers sit side by side even on a phone, so the list stays in view. */
export function StaySummaryCards() {
  const t = useT();
  const summary = useQuery({
    queryKey: ["partner-stays", "summary"],
    queryFn: fetchPartnerStaySummary,
  });
  const data = summary.data;
  if (!data) return null;

  const rating = data.average_rating != null ? ` · ★ ${data.average_rating}` : "";
  return (
    <section aria-label={t("stays.summary.ariaLabel")} className="flex flex-col gap-3">
      <Card padding="none">
        <div className="grid grid-cols-4 divide-x divide-line">
          {[
            { label: t("stays.summary.properties"), value: data.total_properties, Icon: Building2 },
            { label: t("stays.summary.totalRooms"), value: data.total_rooms, Icon: BedDouble },
            { label: t("stays.summary.available"), value: data.available_rooms, Icon: CheckCircle2 },
            { label: t("stays.summary.reviews"), value: `${data.review_count}${rating}`, Icon: Star },
          ].map(({ label, value, Icon }) => (
            <div key={label} className="flex flex-col items-center justify-center gap-0.5 px-1 py-3 text-center sm:flex-row sm:gap-3 sm:py-4">
              <Icon className="hidden size-5 shrink-0 text-navy-700 sm:block" aria-hidden />
              <div className="flex flex-col items-center sm:items-start">
                <p className="text-lg font-extrabold leading-tight text-navy-900 sm:text-xl">{value}</p>
                <p className="text-[11px] leading-tight text-text-secondary sm:text-xs">{label}</p>
              </div>
            </div>
          ))}
        </div>
      </Card>
      {data.new_enquiries > 0 || data.pending_visits > 0 ? (
        <div className="flex flex-wrap gap-2">
          {data.new_enquiries > 0 ? (
            <Link
              href="/stays/enquiries"
              className="inline-flex items-center gap-2 rounded-full bg-action px-4 py-2 text-sm font-bold text-action-text shadow-sm hover:bg-action-hover"
            >
              {t("stays.summary.newEnquiries", { count: data.new_enquiries })}
            </Link>
          ) : null}
          {data.pending_visits > 0 ? (
            <Link
              href="/stays/visits"
              className="inline-flex items-center gap-2 rounded-full border border-action bg-surface px-4 py-2 text-sm font-bold text-action hover:bg-action-surface"
            >
              <CalendarClock className="size-4" aria-hidden />
              {t("stays.summary.pendingVisits", { count: data.pending_visits })}
            </Link>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
