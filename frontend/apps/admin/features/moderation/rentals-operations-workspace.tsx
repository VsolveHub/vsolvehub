"use client";

import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { usePagedList } from "@vsolve/query";
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  Field,
  LoadMore,
  Textarea,
  formatDate,
  formatMoney,
} from "@vsolve/ui";
import {
  CheckCircle2,
  ExternalLink,
  MapPin,
  MoreHorizontal,
  Package,
  RefreshCw,
  Search,
  Truck,
  User,
  X,
} from "lucide-react";

import {
  fetchOpsRentalsPage,
  moderateOpsRental,
  type ModerationAction,
  type OpsRentalAsset,
} from "./queries";
import { PartnerProfileDrawer } from "./partner-profile-drawer";
import { useDebounced } from "@/features/shared/use-debounced";
import { useListingCounts } from "@/features/money/money-tab";
import { TabLoading } from "@/features/money/service-workspace";
import { ServiceTabs, useServiceTab } from "@/features/money/service-tabs";

// Each tab other than Listings is fetched only when opened.
const RentalBookings = dynamic(() => import("./rental-bookings").then((m) => m.RentalBookings), {
  loading: TabLoading,
});
const MoneyTab = dynamic(() => import("@/features/money/money-tab").then((m) => m.MoneyTab), {
  loading: TabLoading,
});
const RentalDisputeQueue = dynamic(() => import("./rental-disputes").then((m) => m.RentalDisputeQueue), {
  loading: TabLoading,
});
const VehicleCharges = dynamic(() => import("./vehicle-charges").then((m) => m.VehicleCharges), {
  loading: TabLoading,
});
const VehicleFines = dynamic(() => import("./vehicle-fines").then((m) => m.VehicleFines), {
  loading: TabLoading,
});
const VehicleReviews = dynamic(() => import("./vehicle-reviews").then((m) => m.VehicleReviews), {
  loading: TabLoading,
});
const RoadCases = dynamic(() => import("./road-cases").then((m) => m.RoadCases), {
  loading: TabLoading,
});
const VehicleApprovals = dynamic(() => import("./vehicle-approvals").then((m) => m.VehicleApprovals), {
  loading: TabLoading,
});
const SelfDriveRules = dynamic(() => import("./self-drive-rules").then((m) => m.SelfDriveRules), {
  loading: TabLoading,
});

const TABS = [
  { key: "listings", label: "Listings" },
  { key: "bookings", label: "Bookings" },
  { key: "money", label: "Money" },
  { key: "disputes", label: "Disputes" },
  { key: "road-help", label: "Road help" },
  { key: "vehicles", label: "Vehicles" },
  { key: "reviews", label: "Reviews" },
  { key: "self-drive-rules", label: "Self-drive rules" },
] as const;

type StatusFilter = "ALL" | "ACTIVE" | "PAUSED" | "REMOVED" | "PENDING";

const ACTION_COPY: Record<
  ModerationAction,
  { title: string; description: string; confirm: string; danger: boolean }
> = {
  APPROVE: {
    title: "Approve this rental asset",
    description: "It becomes visible to customers in the marketplace.",
    confirm: "Approve",
    danger: false,
  },
  REJECT: {
    title: "Reject this rental asset",
    description: "It stays off the marketplace. The partner can make corrections.",
    confirm: "Reject",
    danger: true,
  },
  REMOVE: {
    title: "Turn off / Take down listing",
    description: "Customers will immediately stop seeing this item on the marketplace.",
    confirm: "Turn Off Listing",
    danger: true,
  },
  REINSTATE: {
    title: "Reinstate rental listing",
    description: "This item will be turned back on and visible to customers.",
    confirm: "Reinstate Listing",
    danger: false,
  },
};

function statusBadge(item: OpsRentalAsset) {
  if (item.moderation_status === "APPROVED" || item.public_state === "PUBLISHED") {
    return <Badge tone="success">Live</Badge>;
  }
  if (item.moderation_status === "PAUSED" || item.public_state === "PAUSED") {
    return <Badge tone="warning">Paused by owner</Badge>;
  }
  if (item.moderation_status === "REMOVED" || item.public_state === "REMOVED") {
    return <Badge tone="danger">Turned off</Badge>;
  }
  if (item.moderation_status === "PENDING" || item.public_state === "PENDING_REVIEW") {
    return <Badge tone="neutral">Pending review</Badge>;
  }
  if (item.moderation_status === "REJECTED") {
    return <Badge tone="danger">Rejected</Badge>;
  }
  return <Badge tone="neutral">{String(item.moderation_status || item.public_state || "Unknown").replace(/_/g, " ")}</Badge>;
}

export function RentalsOperationsWorkspace() {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<StatusFilter>("ALL");
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounced(search.trim().toLowerCase());

  // Inspections and Modals
  const [inspectItem, setInspectItem] = useState<OpsRentalAsset | null>(null);
  const [selectedPartner, setSelectedPartner] = useState<{
    id: string | null;
    name?: string;
    phone?: string;
  } | null>(null);
  const [decision, setDecision] = useState<{
    item: OpsRentalAsset;
    action: ModerationAction;
  } | null>(null);
  const [decisionReason, setDecisionReason] = useState("");
  const [tab, setTab] = useServiceTab(TABS);
  // True totals from the server: the list below holds only the pages loaded so far.
  const serverCounts = useListingCounts("rentals");

  // Fetch items from ops endpoint
  // The listing list belongs to the Listings tab, so it loads only there.
  const query = usePagedList(
    ["ops-rentals", filter === "PENDING" ? "PENDING" : undefined],
    (cursor) => fetchOpsRentalsPage(cursor, filter === "PENDING" ? "PENDING" : undefined),
    { enabled: tab === "listings" },
  );

  const moderateMutation = useMutation({
    mutationFn: ({
      id,
      action,
      reason,
    }: {
      id: string;
      action: ModerationAction;
      reason: string;
    }) => moderateOpsRental(id, action, reason),
    onSuccess: () => {
      setDecision(null);
      setDecisionReason("");
      void qc.invalidateQueries({ queryKey: ["ops-rentals"] });
    },
  });

  // Client-side filtering across the loaded batch
  const filteredItems = useMemo(() => {
    return query.items.filter((item) => {
      // Status filtering
      const isPending =
        item.moderation_status === "PENDING" || item.public_state === "PENDING_REVIEW";
      const isRemoved =
        item.moderation_status === "REMOVED" || item.public_state === "REMOVED";
      const isPaused = item.moderation_status === "PAUSED" || item.public_state === "PAUSED";
      const isLive =
        (item.moderation_status === "APPROVED" || item.current_status === "ACTIVE") &&
        !isPaused &&
        !isRemoved;

      if (filter === "ACTIVE" && !isLive) return false;
      if (filter === "PAUSED" && !isPaused) return false;
      if (filter === "REMOVED" && !isRemoved) return false;
      if (filter === "PENDING" && !isPending) return false;

      // Text search
      if (debouncedSearch) {
        const titleMatch = item.title?.toLowerCase().includes(debouncedSearch);
        const partnerMatch = item.partner_name?.toLowerCase().includes(debouncedSearch);
        const locMatch =
          item.location_text?.toLowerCase().includes(debouncedSearch) ||
          item.pickup_city?.toLowerCase().includes(debouncedSearch);
        if (!titleMatch && !partnerMatch && !locMatch) return false;
      }

      return true;
    });
  }, [query.items, filter, debouncedSearch]);

  // Metrics computation across loaded items
  const counts = useMemo(() => {
    let live = 0;
    let paused = 0;
    let removed = 0;
    let pending = 0;
    for (const item of query.items) {
      if (item.moderation_status === "REMOVED" || item.public_state === "REMOVED") removed++;
      else if (item.moderation_status === "PAUSED" || item.public_state === "PAUSED") paused++;
      else if (item.moderation_status === "PENDING" || item.public_state === "PENDING_REVIEW") pending++;
      else live++;
    }
    const loaded = { total: query.items.length, live, paused, removed, pending };
    return serverCounts
      ? {
          total: serverCounts.total ?? loaded.total,
          live: serverCounts.live ?? loaded.live,
          paused: serverCounts.paused ?? loaded.paused,
          removed: serverCounts.removed ?? loaded.removed,
          pending: serverCounts.pending ?? loaded.pending,
        }
      : loaded;
  }, [query.items, serverCounts]);

  const openDecision = (item: OpsRentalAsset, action: ModerationAction) => {
    setDecisionReason("");
    moderateMutation.reset();
    setDecision({ item, action });
  };

  const copy = decision ? ACTION_COPY[decision.action] : null;

  return (
    <div className="flex w-full min-w-0 flex-col gap-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Package className="size-6 text-brand-600" />
            <h1 className="text-2xl font-bold text-navy-900">Rentals</h1>
          </div>
          <p className="mt-1 text-sm text-text-secondary">
            Manage listings, bookings, payments and disputes.
          </p>
        </div>

      </div>

      <ServiceTabs tabs={TABS} active={tab} onChange={setTab} label="Rentals sections" />

      {tab === "bookings" ? <RentalBookings /> : null}
      {tab === "money" ? <MoneyTab service="rentals" /> : null}
      {tab === "road-help" ? <RoadCases /> : null}
      {tab === "reviews" ? <VehicleReviews /> : null}
      {tab === "disputes" ? (
        <div className="flex flex-col gap-8">
          <VehicleCharges />
          <VehicleFines />
          <RentalDisputeQueue />
        </div>
      ) : null}
      {tab === "vehicles" ? <VehicleApprovals /> : null}
      {tab === "self-drive-rules" ? <SelfDriveRules /> : null}

      {tab === "listings" ? (
      <>
      {/* Metrics Row */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        <button
          type="button"
          aria-pressed={filter === "ALL"}
          onClick={() => setFilter("ALL")}
          className={`flex flex-col rounded-xl border p-3 text-left transition ${
            filter === "ALL" ? "border-brand-500 bg-brand-50/50 shadow-sm" : "border-line bg-surface hover:bg-surface-sunken"
          }`}
        >
          <span className="text-xs font-medium text-text-secondary">Total Listings</span>
          <span className="mt-1 text-xl font-bold text-navy-900">{counts.total}</span>
        </button>

        <button
          type="button"
          aria-pressed={filter === "ACTIVE"}
          onClick={() => setFilter("ACTIVE")}
          className={`flex flex-col rounded-xl border p-3 text-left transition ${
            filter === "ACTIVE" ? "border-success-line bg-success-surface shadow-sm" : "border-line bg-surface hover:bg-surface-sunken"
          }`}
        >
          <span className="text-xs font-medium text-success-text">Live</span>
          <span className="mt-1 text-xl font-bold text-navy-900">{counts.live}</span>
        </button>

        <button
          type="button"
          aria-pressed={filter === "PAUSED"}
          onClick={() => setFilter("PAUSED")}
          className={`flex flex-col rounded-xl border p-3 text-left transition ${
            filter === "PAUSED" ? "border-warning-line bg-warning-surface shadow-sm" : "border-line bg-surface hover:bg-surface-sunken"
          }`}
        >
          <span className="text-xs font-medium text-warning-text">Paused by owner</span>
          <span className="mt-1 text-xl font-bold text-navy-900">{counts.paused}</span>
        </button>

        <button
          type="button"
          aria-pressed={filter === "REMOVED"}
          onClick={() => setFilter("REMOVED")}
          className={`flex flex-col rounded-xl border p-3 text-left transition ${
            filter === "REMOVED" ? "border-danger-line bg-danger-surface shadow-sm" : "border-line bg-surface hover:bg-surface-sunken"
          }`}
        >
          <span className="text-xs font-medium text-danger-text">Turned off</span>
          <span className="mt-1 text-xl font-bold text-navy-900">{counts.removed}</span>
        </button>

        <button
          type="button"
          aria-pressed={filter === "PENDING"}
          onClick={() => setFilter("PENDING")}
          className={`col-span-2 flex flex-col rounded-xl border p-3 text-left transition sm:col-span-1 ${
            filter === "PENDING" ? "border-brand-500 bg-brand-50/50 shadow-sm" : "border-line bg-surface hover:bg-surface-sunken"
          }`}
        >
          <span className="text-xs font-medium text-text-secondary">Pending review</span>
          <span className="mt-1 text-xl font-bold text-navy-900">{counts.pending}</span>
        </button>
      </div>

      {/* Search and Filters Bar */}
      <div className="flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-surface p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:min-w-48 sm:flex-1 sm:max-w-md">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-muted" />
          <input
            type="search"
            aria-label="Search rental listings"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by rental item title, partner name, city..."
            className="w-full rounded-xl border border-line bg-surface py-2 pl-9 pr-4 text-sm text-navy-900 placeholder:text-text-muted focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
          />
          {search && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setSearch("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-text-muted hover:text-text"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>

        <p className="text-xs text-text-secondary sm:pr-2">{filteredItems.length} matching listings (loaded items)</p>
      </div>

      {/* Main Items Table / Cards Grid */}
      {query.isLoading && query.items.length === 0 ? (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-text-secondary">
          <RefreshCw className="size-5 animate-spin text-brand-600" />
          Loading rental inventory…
        </div>
      ) : filteredItems.length === 0 ? (
        <EmptyState
          title="No rental items match criteria"
          description="Try selecting another status tab or clearing your search query."
        />
      ) : (
        <div className="xl:overflow-visible xl:rounded-xl xl:border xl:border-line xl:bg-surface xl:shadow-card">
          <div className="xl:overflow-visible">
            <table className="block w-full text-left text-sm text-text xl:table xl:table-fixed">
              <thead className="hidden border-b border-line bg-surface-sunken/70 text-xs font-semibold uppercase tracking-wider text-text-secondary xl:table-header-group">
                <tr>
                  <th className="px-3 py-3 xl:px-4 xl:w-[36%]">Rental item</th>
                  <th className="px-3 py-3 xl:px-4 xl:w-[15%]">Daily rate</th>
                  <th className="px-3 py-3 xl:px-4 xl:w-[17%]">Owner</th>
                  <th className="px-3 py-3 xl:px-4 xl:w-[14%]">Status</th>
                  <th className="px-3 py-3 text-right xl:px-4">Actions</th>
                </tr>
              </thead>
              <tbody className="block space-y-3 xl:table-row-group xl:space-y-0 [&>tr+tr]:xl:border-t [&>tr+tr]:xl:border-line">
                {filteredItems.map((item) => {
                  const media = (item as { media?: { url?: string }[] }).media;
                  const photoUrl = media?.[0]?.url;
                  const isRemoved =
                    item.moderation_status === "REMOVED" || item.public_state === "REMOVED";
                  const isPending =
                    item.moderation_status === "PENDING" || item.public_state === "PENDING_REVIEW";
                  const isLive =
                    (item.moderation_status === "APPROVED" || item.current_status === "ACTIVE") &&
                    !isRemoved;
                  const locationText = [item.pickup_city || item.location_text, item.pickup_area]
                    .filter(Boolean)
                    .join(" · ");

                  return (
                    <tr
                      key={item.id}
                      className="block space-y-2 rounded-xl border border-line bg-surface p-4 shadow-card hover:bg-surface-sunken/40 xl:table-row xl:space-y-0 xl:rounded-none xl:border-0 xl:p-0 xl:shadow-none"
                    >
                      {/* Title, Media & Pickup Location */}
                      <td className="block pb-2 border-b border-line/60 xl:table-cell xl:border-b-0 xl:px-3 xl:py-3 xl:px-4">
                        <div className="flex items-start gap-3">
                          <div className="relative size-11 shrink-0 overflow-hidden rounded-lg bg-surface-sunken">
                            {photoUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={photoUrl} alt="" className="size-full object-contain p-1" />
                            ) : (
                              <div className="flex size-full items-center justify-center text-xs text-text-muted">
                                No photo
                              </div>
                            )}
                          </div>
                          <div className="flex min-w-0 flex-col gap-1">
                            <span className="font-semibold text-navy-900 line-clamp-2">
                              {item.title}
                            </span>
                            <span className="text-xs text-text-secondary">
                              {item.condition_grade
                                ? `${item.condition_grade.charAt(0)}${item.condition_grade.slice(1).toLowerCase()} condition`
                                : "Rental Equipment"}
                            </span>
                            <span className="inline-flex items-center gap-1 text-xs text-text-muted">
                              <MapPin className="size-3 shrink-0" />
                              <span className="line-clamp-1">{locationText || "Unspecified"}</span>
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* Pricing, Stock & Delivery */}
                      <td className="flex items-start justify-between gap-3 py-1 xl:table-cell xl:px-3 xl:py-3 xl:px-4">
                        <span className="text-xs font-medium text-text-secondary xl:hidden">Pricing &amp; Stock</span>
                        <div className="flex flex-col items-end gap-0.5 text-xs xl:items-start">
                          <span className="font-bold text-navy-900 whitespace-nowrap">
                            {formatMoney(item.daily_rate_paise)} / day
                          </span>
                          <span className="text-text-secondary whitespace-nowrap">
                            {typeof item.deposit_paise === "number" && Number.isFinite(item.deposit_paise)
                              ? `Deposit: ${formatMoney(item.deposit_paise)}`
                              : "No deposit"}
                          </span>
                          <span className="text-text-secondary">
                            {item.quantity_available ?? 1} unit{(item.quantity_available ?? 1) === 1 ? "" : "s"} ·{" "}
                            {item.delivery_available ? (
                              <span className="inline-flex items-center gap-1 font-medium text-brand-600">
                                <Truck className="size-3" /> Delivery
                              </span>
                            ) : (
                              "Pickup"
                            )}
                          </span>
                        </div>
                      </td>

                      {/* Poster */}
                      <td className="flex items-start justify-between gap-3 py-1 xl:table-cell xl:px-3 xl:py-3 xl:px-4">
                        <span className="text-xs font-medium text-text-secondary xl:hidden">Poster</span>
                        <div className="flex flex-col items-end gap-0.5 xl:items-start">
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedPartner({
                                id: (item as unknown as { partner_id?: string }).partner_id || null,
                                name: item.partner_name,
                                phone: (item as unknown as { partner_phone?: string }).partner_phone,
                              })
                            }
                            className="inline-flex min-h-10 items-center gap-1 text-left text-xs font-semibold text-brand-600 hover:underline hover:text-brand-700 sm:min-h-0"
                          >
                            <User className="size-3 shrink-0" />
                            <span>{item.partner_name || "Poster"}</span>
                          </button>
                          {(item as unknown as { partner_phone?: string }).partner_phone && (
                            <span className="text-xs text-text-muted">
                              {(item as unknown as { partner_phone?: string }).partner_phone}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Status */}
                      <td className="flex items-center justify-between gap-3 py-1 xl:table-cell xl:px-3 xl:py-3 xl:px-4">
                        <span className="text-xs font-medium text-text-secondary xl:hidden">Status</span>
                        {statusBadge(item)}
                      </td>

                      {/* Actions */}
                      <td className="block pt-2 border-t border-line/60 xl:table-cell xl:border-t-0 xl:px-3 xl:py-3 xl:text-right xl:px-4">
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <Button size="sm" variant="outline" onClick={() => setInspectItem(item)}>View details</Button>
                          {isLive && !isPending ? (
                            <details className="relative">
                              <summary aria-label={`More actions for ${item.title}`} className="flex min-h-11 cursor-pointer list-none items-center rounded-control border border-line px-3 font-bold"><MoreHorizontal aria-hidden className="size-4" /></summary>
                              <div className="absolute right-0 z-10 mt-1 w-40 rounded-control border border-line bg-surface p-1 shadow-lg"><button type="button" className="min-h-11 w-full rounded px-3 text-left text-sm text-danger-text hover:bg-danger-surface" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); openDecision(item, "REMOVE"); }}>Turn off listing</button></div>
                            </details>
                          ) : null}

                          {isRemoved && (
                            <Button
                              size="sm"
                              variant="primary"
                              onClick={() => openDecision(item, "REINSTATE")}
                              title="Reinstate this item to the live marketplace"
                            >
                              <CheckCircle2 className="mr-1 size-3.5" />
                              Reinstate
                            </Button>
                          )}

                          {isPending && (
                            <>
                              <Button
                                size="sm"
                                variant="primary"
                                onClick={() => openDecision(item, "APPROVE")}
                              >
                                Approve
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => openDecision(item, "REJECT")}
                              >
                                Reject
                              </Button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <LoadMore hasMore={query.hasMore} loading={query.loadingMore} onLoadMore={query.loadMore} />
      </>
      ) : null}

      {/* Moderation Confirmation Modal */}
      {decision && copy && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) {
              setDecision(null);
              setDecisionReason("");
              moderateMutation.reset();
            }
          }}
          title={copy.title}
          description={`${decision.item.title} · ${copy.description}`}
          footer={
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setDecision(null);
                  setDecisionReason("");
                  moderateMutation.reset();
                }}
              >
                Cancel
              </Button>
              <Button
                variant={copy.danger ? "danger" : "primary"}
                size="sm"
                disabled={!decisionReason.trim() || moderateMutation.isPending}
                loading={moderateMutation.isPending}
                onClick={() => {
                  if (!decisionReason.trim()) return;
                  moderateMutation.mutate({
                    id: decision.item.id,
                    action: decision.action,
                    reason: decisionReason.trim(),
                  });
                }}
              >
                {copy.confirm}
              </Button>
            </>
          }
        >
          <Field
            label="Reason for decision"
            required
            showOptional={false}
            description="Recorded in the permanent audit trail. Customer and partner do not see this internal note."
          >
            <Textarea
              rows={3}
              value={decisionReason}
              onChange={(event) => setDecisionReason(event.target.value)}
              placeholder="e.g. Policy violation, safety concerns, unverified listing, or partner request..."
            />
          </Field>
          {moderateMutation.isError && (
            <p className="mt-2 text-xs text-danger-text">
              {moderateMutation.error instanceof Error
                ? moderateMutation.error.message
                : "The moderation decision could not be saved."}
            </p>
          )}
        </Dialog>
      )}

      {/* Item Detail Inspection Modal */}
      {inspectItem && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setInspectItem(null);
          }}
          title="Rental Asset Details"
          className="max-w-2xl"
          footer={
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  const partner = {
                    id: (inspectItem as unknown as { partner_id?: string }).partner_id || null,
                    name: inspectItem.partner_name,
                    phone: (inspectItem as unknown as { partner_phone?: string }).partner_phone,
                  };
                  setInspectItem(null);
                  setSelectedPartner(partner);
                }}
                className="text-xs font-semibold text-brand-600 hover:underline"
              >
                Inspect Poster Profile →
              </button>
              <Button variant="outline" size="sm" onClick={() => setInspectItem(null)}>
                Close
              </Button>
            </div>
          }
        >
          <div className="space-y-5 text-sm">
            <div>
              <h4 className="text-lg font-bold text-navy-900 sm:text-xl">{inspectItem.title}</h4>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                {statusBadge(inspectItem)}
                <span className="text-xs text-text-secondary">
                  {inspectItem.created_at ? `Created ${formatDate(inspectItem.created_at)}` : "Rental item"}
                </span>
              </div>
            </div>

            {/* Photos Gallery */}
            {inspectItem.media && inspectItem.media.length > 0 && (
              <div className="space-y-1.5">
                <span className="text-xs font-semibold uppercase text-text-secondary">
                  Listing Photos ({inspectItem.media.length})
                </span>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {inspectItem.media.map((m, idx) => (
                    <div
                      key={m.id || idx}
                      className="relative aspect-[4/3] overflow-hidden rounded-lg bg-surface-sunken"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={m.url || m.image_url}
                        alt=""
                        className="size-full object-cover"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Pricing & Stock Card */}
            <div className="grid grid-cols-1 gap-3 rounded-xl bg-surface-sunken/60 p-4 text-xs sm:grid-cols-2">
              <div>
                <span className="text-text-muted">Daily Rental Rate:</span>
                <p className="font-bold text-navy-900 text-sm">
                  {formatMoney(inspectItem.daily_rate_paise)} / day
                </p>
              </div>
              <div>
                <span className="text-text-muted">Security Deposit:</span>
                <p className="font-bold text-navy-900 text-sm">
                  {formatMoney(inspectItem.deposit_paise)}
                </p>
              </div>
              <div>
                <span className="text-text-muted">Quantity Available:</span>
                <p className="font-semibold text-navy-900">
                  {inspectItem.quantity_available ?? 1} units
                </p>
              </div>
              <div>
                <span className="text-text-muted">Delivery:</span>
                <p className="font-semibold text-navy-900">
                  {inspectItem.delivery_available ? "Delivery Offered" : "Self Pickup Only"}
                </p>
              </div>
            </div>

            {/* Pickup Address */}
            <div className="rounded-xl border border-line p-4 space-y-1 text-xs">
              <span className="font-semibold uppercase tracking-wider text-text-secondary">
                Pickup Address
              </span>
              <p className="font-medium text-navy-900">
                {[
                  inspectItem.pickup_address_line,
                  inspectItem.pickup_area,
                  inspectItem.pickup_city,
                  inspectItem.pickup_pincode,
                ]
                  .filter(Boolean)
                  .join(", ") || inspectItem.location_text || "No address provided"}
              </p>
              {inspectItem.pickup_address?.maps_url && (
                <a
                  href={inspectItem.pickup_address.maps_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-brand-600 hover:underline pt-1"
                >
                  <ExternalLink className="size-3" /> View Map Location
                </a>
              )}
            </div>

            {/* Description */}
            {inspectItem.description && (
              <div>
                <span className="text-xs font-semibold uppercase text-text-secondary">
                  Description
                </span>
                <p className="mt-1 whitespace-pre-wrap rounded-xl border border-line bg-surface p-3 text-xs text-text-secondary leading-relaxed">
                  {inspectItem.description}
                </p>
              </div>
            )}
          </div>
        </Dialog>
      )}

      {/* Partner Profile Drawer */}
      <PartnerProfileDrawer
        partnerId={selectedPartner?.id ?? null}
        partnerName={selectedPartner?.name}
        partnerPhone={selectedPartner?.phone}
        open={selectedPartner !== null}
        onClose={() => setSelectedPartner(null)}
      />
    </div>
  );
}
