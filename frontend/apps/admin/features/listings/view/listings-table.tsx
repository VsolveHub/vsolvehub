import {
  BriefcaseBusiness,
  CheckCircle2,
  Clock,
  Crown,
  MoreHorizontal,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import { formatMoney, formatMoneyText, formatDate } from "@vsolve/ui";

import { listingFields, type AdminListing } from "../queries";

export interface ListingsTableProps {
  listings: AdminListing[];
  loading: boolean;
  onView: (listing: AdminListing) => void;
  onModerate: (listing: AdminListing) => void;
  onRemove: (listing: AdminListing) => void;
  onReinstate: (listing: AdminListing) => void;
}

export function ListingsTable({
  listings,
  loading,
  onView,
  onModerate,
  onRemove,
  onReinstate,
}: ListingsTableProps) {
  return (
    <div className="xl:overflow-visible xl:rounded-xl xl:border xl:border-line xl:bg-surface xl:shadow-sm">
      <div className="xl:overflow-visible">
        <table className="block w-full text-left text-sm text-text-secondary xl:table">
          <thead className="hidden bg-surface-muted text-xs font-semibold uppercase tracking-wider text-text-muted xl:table-header-group">
            <tr>
              <th className="px-3 py-3 xl:px-4">Job listing</th>
              <th className="px-3 py-3 xl:px-4">Pay &amp; schedule</th>
              <th className="px-3 py-3 xl:px-4">Contact</th>
              <th className="px-3 py-3 xl:px-4">Status &amp; applicants</th>
              <th className="px-3 py-3 text-right xl:px-4">Actions</th>
            </tr>
          </thead>
          <tbody className="block space-y-3 xl:table-row-group xl:space-y-0 [&>tr+tr]:xl:border-t [&>tr+tr]:xl:border-line">
            {loading && listings.length === 0 ? (
              <tr className="block rounded-xl border border-line bg-surface xl:table-row xl:rounded-none xl:border-0">
                <td colSpan={5} className="block px-4 py-12 text-center text-text-muted xl:table-cell">
                  <RefreshCw className="mx-auto mb-2 size-6 animate-spin text-orange-600" />
                  Loading listings from operations catalog...
                </td>
              </tr>
            ) : listings.length === 0 ? (
              <tr className="block rounded-xl border border-line bg-surface xl:table-row xl:rounded-none xl:border-0">
                <td colSpan={5} className="block px-4 py-12 text-center text-text-muted xl:table-cell">
                  <BriefcaseBusiness className="mx-auto mb-2 size-8 text-text-muted" />
                  No listings found matching the current filter.
                </td>
              </tr>
            ) : (
              listings.map((listing) => {
                const isPending =
                  listing.moderation_status === "PENDING" || listing.public_state === "PENDING_REVIEW";
                const isRemoved =
                  listing.status === "REMOVED" || listing.moderation_status === "REMOVED";
                const isPublished = listing.status === "PUBLISHED";
                const fields = listingFields(listing.structured_fields);

                return (
                  <tr
                    key={listing.id}
                    className="block space-y-2 rounded-xl border border-line bg-surface p-4 shadow-sm hover:bg-surface-hover xl:table-row xl:space-y-0 xl:rounded-none xl:border-0 xl:p-0 xl:shadow-none"
                  >
                    <td className="block pb-2 border-b border-line/60 xl:table-cell xl:border-b-0 xl:px-3 xl:py-4 xl:px-4">
                      <div className="flex flex-col gap-0.5">
                        <div className="flex items-start gap-2 font-semibold text-navy-900">
                          {listing.is_premium && (
                            <span title="Featured / Premium Listing">
                              <Crown className="mt-0.5 size-3.5 shrink-0 text-text-muted" />
                            </span>
                          )}
                          <span>{listing.title}</span>
                        </div>
                        {listing.location_text && (
                          <div className="flex items-center gap-1 text-xs text-text-muted">
                            <MapPin className="size-3 shrink-0 text-text-muted" />
                            <span>{listing.location_text}</span>
                          </div>
                        )}
                      </div>
                    </td>

                    <td className="flex items-start justify-between gap-3 py-1 xl:table-cell xl:px-3 xl:py-4 xl:px-4">
                      <span className="text-xs font-medium text-text-muted xl:hidden">Role & Pay</span>
                      <div className="flex flex-col items-end gap-1 text-xs xl:items-start">
                        {listing.salary_min_paise && listing.salary_min_paise > 0 ? (
                          <span className="font-semibold text-text">
                            {formatMoney(listing.salary_min_paise)}
                            {listing.salary_max_paise && listing.salary_max_paise > listing.salary_min_paise
                              ? ` - ${formatMoney(listing.salary_max_paise)}`
                              : ""}
                            {listing.salary_period ? ` / ${listing.salary_period.toLowerCase()}` : ""}
                          </span>
                        ) : listing.salary_display || fields.salary_range || fields.pay_range ? (
                          <span className="font-semibold text-text">
                            {formatMoneyText(String(listing.salary_display || fields.salary_range || fields.pay_range))}
                          </span>
                        ) : null}
                        <div className="flex flex-wrap justify-end gap-1 xl:justify-start">
                          {fields.role_type && (
                            <span className="rounded bg-surface-sunken px-1.5 py-0.5 font-medium text-text-secondary">
                              {String(fields.role_type)}
                            </span>
                          )}
                          {(fields.shift || fields.work_mode) && (
                            <span className="rounded bg-surface-sunken px-1.5 py-0.5 text-text-secondary">
                              {String((fields.shift || fields.work_mode))}
                            </span>
                          )}
                        </div>
                      </div>
                    </td>

                    <td className="flex items-start justify-between gap-3 py-1 xl:table-cell xl:px-3 xl:py-4 xl:px-4">
                      <span className="text-xs font-medium text-text-muted xl:hidden">Contact</span>
                      <div className="flex flex-col items-end gap-0.5 text-xs text-text-secondary xl:items-start">
                        {listing.contact_phone ? (
                          <div className="flex items-center gap-1">
                            <Phone className="size-3 shrink-0 text-text-muted" />
                            <span>{listing.contact_phone}</span>
                          </div>
                        ) : (
                          <span className="text-text-muted">Not provided</span>
                        )}
                        {listing.contact_email && (
                          <div className="flex items-center gap-1 text-text-muted">
                            <Mail className="size-3 shrink-0 text-text-muted" />
                            <span className="truncate max-w-[140px]">{listing.contact_email}</span>
                          </div>
                        )}
                      </div>
                    </td>

                    <td className="flex items-start justify-between gap-3 py-1 xl:table-cell xl:px-3 xl:py-4 xl:px-4">
                      <span className="text-xs font-medium text-text-muted xl:hidden">Status</span>
                      <div className="flex flex-col items-end gap-1 xl:items-start">
                        {isPending && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700 border border-amber-200">
                            <Clock className="size-3" />
                            Needs Review
                          </span>
                        )}
                        {isPublished && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 border border-emerald-200">
                            <CheckCircle2 className="size-3" />
                            Published
                          </span>
                        )}
                        {isRemoved && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-xs font-semibold text-rose-700 border border-rose-200">
                            <ShieldAlert className="size-3" />
                            Removed
                          </span>
                        )}
                        {!isPending && !isPublished && !isRemoved && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-surface-sunken px-2 py-0.5 text-xs font-medium text-text-secondary">
                            {listing.status.charAt(0) + listing.status.slice(1).toLowerCase().replaceAll("_", " ")}
                          </span>
                        )}
                        <span className="text-xs text-text-muted">
                          <span className="font-semibold text-text">{listing.application_count}</span>{" "}
                          candidates · {formatDate(listing.created_at)}
                        </span>
                        {listing.moderation_reason && (
                          <span
                            className="text-xs text-text-muted line-clamp-1"
                            title={listing.moderation_reason}
                          >
                            Note: {listing.moderation_reason}
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="block pt-2 border-t border-line/60 xl:table-cell xl:border-t-0 xl:px-3 xl:py-4 xl:text-right xl:px-4">
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => onView(listing)}
                          className="min-h-11 whitespace-nowrap rounded-control border border-line px-3 text-xs font-semibold text-text hover:bg-surface-hover"
                          title="View full listing details"
                        >
                          View details
                        </button>

                        {isPending && (
                          <button
                            type="button"
                            onClick={() => onModerate(listing)}
                            className="min-h-11 rounded-control bg-navy-900 px-3 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700"
                          >
                            Review listing
                          </button>
                        )}

                        {isPublished && (
                          <details className="relative">
                            <summary aria-label={`More actions for ${listing.title}`} className="flex min-h-11 cursor-pointer list-none items-center rounded-control border border-line px-3"><MoreHorizontal aria-hidden className="size-4" /></summary>
                            <div className="absolute right-0 z-10 mt-1 w-40 rounded-control border border-line bg-surface p-1 shadow-lg"><button type="button" className="min-h-11 w-full rounded px-3 text-left text-xs font-semibold text-danger-text hover:bg-danger-surface" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); onRemove(listing); }}>Take down listing</button></div>
                          </details>
                        )}

                        {isRemoved && (
                          <button
                            type="button"
                            onClick={() => onReinstate(listing)}
                            className="rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-semibold text-text-secondary hover:bg-surface-hover"
                          >
                            Reinstate
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
