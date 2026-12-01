import {
  BriefcaseBusiness,
  CheckCircle2,
  Clock,
  Crown,
  Eye,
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
    <div className="lg:overflow-hidden lg:rounded-xl lg:border lg:border-line lg:bg-surface lg:shadow-sm">
      <div className="lg:overflow-x-auto">
        <table className="block w-full text-left text-sm text-text-secondary lg:table">
          <thead className="hidden bg-surface-muted text-xs font-semibold uppercase tracking-wider text-text-muted lg:table-header-group">
            <tr>
              <th className="px-3 py-3 xl:px-4">Listing Info</th>
              <th className="px-3 py-3 xl:px-4">Role &amp; Compensation</th>
              <th className="px-3 py-3 xl:px-4">Contact Details</th>
              <th className="px-3 py-3 xl:px-4">Status &amp; Activity</th>
              <th className="px-3 py-3 text-right xl:px-4">Actions</th>
            </tr>
          </thead>
          <tbody className="block space-y-3 lg:table-row-group lg:space-y-0 lg:divide-y lg:divide-line">
            {loading && listings.length === 0 ? (
              <tr className="block rounded-xl border border-line bg-surface lg:table-row lg:rounded-none lg:border-0">
                <td colSpan={5} className="block px-4 py-12 text-center text-text-muted lg:table-cell">
                  <RefreshCw className="mx-auto mb-2 size-6 animate-spin text-orange-600" />
                  Loading listings from operations catalog...
                </td>
              </tr>
            ) : listings.length === 0 ? (
              <tr className="block rounded-xl border border-line bg-surface lg:table-row lg:rounded-none lg:border-0">
                <td colSpan={5} className="block px-4 py-12 text-center text-text-muted lg:table-cell">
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
                    className="block space-y-2 rounded-xl border border-line bg-surface p-4 shadow-sm hover:bg-surface-hover lg:table-row lg:space-y-0 lg:rounded-none lg:border-0 lg:p-0 lg:shadow-none"
                  >
                    <td className="block pb-2 border-b border-line/60 lg:table-cell lg:border-b-0 lg:px-3 lg:py-3 xl:px-4">
                      <div className="flex flex-col gap-0.5">
                        <div className="flex items-center gap-1.5 font-semibold text-text">
                          {listing.is_premium && (
                            <span title="Featured / Premium Listing">
                              <Crown className="size-4 shrink-0 text-amber-500 fill-amber-400" />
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

                    <td className="flex items-start justify-between gap-3 py-1 lg:table-cell lg:px-3 lg:py-3 xl:px-4">
                      <span className="text-xs font-medium text-text-muted lg:hidden">Role & Pay</span>
                      <div className="flex flex-col items-end gap-1 text-xs lg:items-start">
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
                        <div className="flex flex-wrap justify-end gap-1 lg:justify-start">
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

                    <td className="flex items-start justify-between gap-3 py-1 lg:table-cell lg:px-3 lg:py-3 xl:px-4">
                      <span className="text-xs font-medium text-text-muted lg:hidden">Contact</span>
                      <div className="flex flex-col items-end gap-0.5 text-xs text-text-secondary lg:items-start">
                        {listing.contact_phone ? (
                          <div className="flex items-center gap-1">
                            <Phone className="size-3 shrink-0 text-text-muted" />
                            <span>{listing.contact_phone}</span>
                          </div>
                        ) : (
                          <span className="italic text-text-muted">No phone</span>
                        )}
                        {listing.contact_email && (
                          <div className="flex items-center gap-1 text-text-muted">
                            <Mail className="size-3 shrink-0 text-text-muted" />
                            <span className="truncate max-w-[140px]">{listing.contact_email}</span>
                          </div>
                        )}
                      </div>
                    </td>

                    <td className="flex items-start justify-between gap-3 py-1 lg:table-cell lg:px-3 lg:py-3 xl:px-4">
                      <span className="text-xs font-medium text-text-muted lg:hidden">Status</span>
                      <div className="flex flex-col items-end gap-1 lg:items-start">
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
                            {listing.status}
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

                    <td className="block pt-2 border-t border-line/60 lg:table-cell lg:border-t-0 lg:px-3 lg:py-3 lg:text-right xl:px-4">
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => onView(listing)}
                          className="rounded-lg p-1.5 text-text-muted hover:bg-surface-hover hover:text-text"
                          title="View full listing details"
                        >
                          <Eye className="size-4" />
                        </button>

                        {isPending && (
                          <button
                            type="button"
                            onClick={() => onModerate(listing)}
                            className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700"
                          >
                            Review & Decide
                          </button>
                        )}

                        {isPublished && (
                          <button
                            type="button"
                            onClick={() => onRemove(listing)}
                            className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                          >
                            Takedown
                          </button>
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
