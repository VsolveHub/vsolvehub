"use client";

import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { chipStripStyles } from "@/features/money/service-tabs";
import { usePagedList } from "@vsolve/query";
import {
  Badge,
  Button,
  Card,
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
  Eye,
  Home,
  MapPin,
  PowerOff,
  RefreshCw,
  Search,
  User,
  X,
} from "lucide-react";

import {
  cancelOpsStayReservation,
  fetchOpsStayEnquiries,
  fetchOpsStayReservations,
  fetchOpsStaysPage,
  moderateOpsStay,
  type ModerationAction,
  type OpsStayProperty,
} from "./queries";
import { PartnerProfileDrawer } from "./partner-profile-drawer";
import { useDebounced } from "@/features/shared/use-debounced";
import { useListingCounts } from "@/features/money/money-tab";
import { TabLoading } from "@/features/money/service-workspace";
import { ServiceTabs, useServiceTab } from "@/features/money/service-tabs";

// Money and Plans are fetched only when opened.
const MoneyTab = dynamic(() => import("@/features/money/money-tab").then((m) => m.MoneyTab), {
  loading: TabLoading,
});
const HostPlans = dynamic(() => import("./stay-monetisation").then((m) => m.HostPlans), {
  loading: TabLoading,
});
const StayBookings = dynamic(() => import("./stay-bookings").then((m) => m.StayBookings), {
  loading: TabLoading,
});
const StayReviewModeration = dynamic(() => import("./stay-bookings").then((m) => m.StayReviewModeration), {
  loading: TabLoading,
});
const GuestContacts = dynamic(() => import("./stay-monetisation").then((m) => m.GuestContacts), {
  loading: TabLoading,
});
const GstAndHistory = dynamic(() => import("./stay-monetisation").then((m) => m.GstAndHistory), {
  loading: TabLoading,
});

const TABS = [
  { key: "properties", label: "Properties" },
  { key: "enquiries", label: "Enquiries" },
  { key: "reservations", label: "Reservations" },
  { key: "bookings", label: "Bookings" },
  { key: "reviews", label: "Reviews" },
  { key: "money", label: "Money" },
  { key: "contacts", label: "Guest contacts" },
  { key: "plans", label: "Host plans" },
  { key: "gst", label: "GST & history" },
] as const;
type StatusFilter = "ALL" | "ACTIVE" | "REMOVED" | "PENDING";

// The reason is stored on the property: the host sees it on a rejected or taken-down listing,
// so those two say so. Approve and reinstate keep it as an audit note only.
const ACTION_COPY: Record<
  ModerationAction,
  {
    title: string;
    description: string;
    confirm: string;
    danger: boolean;
    reasonLabel: string;
    reasonHint: string;
    placeholder: string;
  }
> = {
  APPROVE: {
    title: "Approve this listing",
    description: "It goes live for guests. This host's new listings then go live without a check.",
    confirm: "Approve",
    danger: false,
    reasonLabel: "Note",
    reasonHint: "Kept in the audit trail. The host does not see it.",
    placeholder: "e.g. Photos, address and rooms checked",
  },
  REJECT: {
    title: "Reject this listing",
    description: "It stays off Stays. The host fixes it and sends it again.",
    confirm: "Reject",
    danger: true,
    reasonLabel: "What should the host fix?",
    reasonHint: "The host sees this on their listing.",
    placeholder: "e.g. Add clear photos of the rooms",
  },
  REMOVE: {
    title: "Turn off / Take down property",
    description: "Guests will immediately stop seeing this property in search and stays.",
    confirm: "Turn Off Property",
    danger: true,
    reasonLabel: "Reason",
    reasonHint: "The host sees this on their listing.",
    placeholder: "e.g. Guest complaints, wrong address",
  },
  REINSTATE: {
    title: "Reinstate stay property",
    description: "This property will be turned back on and visible to guests.",
    confirm: "Reinstate Property",
    danger: false,
    reasonLabel: "Note",
    reasonHint: "Kept in the audit trail. The host does not see it.",
    placeholder: "e.g. Issue resolved with the host",
  },
};

function propertyStatusBadge(item: OpsStayProperty) {
  if (item.moderation_status === "APPROVED" || item.public_state === "PUBLISHED") {
    return <Badge tone="success">Live</Badge>;
  }
  if (item.moderation_status === "REMOVED" || item.public_state === "REMOVED") {
    return <Badge tone="danger">Taken Down</Badge>;
  }
  if (item.moderation_status === "PENDING" || item.public_state === "PENDING_REVIEW") {
    return <Badge tone="warning">To check</Badge>;
  }
  if (item.moderation_status === "REJECTED") {
    return <Badge tone="danger">Rejected</Badge>;
  }
  return <Badge tone="neutral">{String(item.moderation_status || item.public_state || "Unknown").replace(/_/g, " ")}</Badge>;
}

export function StaysOperationsWorkspace() {
  const qc = useQueryClient();
  const [activeTab, setActiveTab] = useServiceTab(TABS);
  // True totals from the server: the list below holds only the pages loaded so far.
  const serverCounts = useListingCounts("stays");
  const [filter, setFilter] = useState<StatusFilter>("ALL");
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounced(search.trim().toLowerCase());

  // Inspections and Modals
  const [inspectProperty, setInspectProperty] = useState<OpsStayProperty | null>(null);
  const [selectedHost, setSelectedHost] = useState<{
    id: string | null;
    name?: string;
    phone?: string;
  } | null>(null);
  const [decision, setDecision] = useState<{
    item: OpsStayProperty;
    action: ModerationAction;
  } | null>(null);
  const [decisionReason, setDecisionReason] = useState("");

  // Reservation cancellation modal
  const [cancellingReservation, setCancellingReservation] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState("");

  // Queries
  const staysPage = usePagedList(["ops-stays", filter === "PENDING" ? "PENDING" : undefined], (cursor) =>
    fetchOpsStaysPage(cursor, filter === "PENDING" ? "PENDING" : undefined),
  );

  // Fetched only for the tabs that show them (Properties shows the reservation count), so
  // opening Stays doesn't download every enquiry and reservation up front.
  const enquiries = useQuery({
    queryKey: ["ops-stays-enquiries"],
    queryFn: fetchOpsStayEnquiries,
    enabled: activeTab === "enquiries",
  });

  const reservations = useQuery({
    queryKey: ["ops-stays-reservations"],
    queryFn: fetchOpsStayReservations,
    enabled: activeTab === "reservations" || activeTab === "properties",
  });

  // Moderation Mutation
  const moderateMutation = useMutation({
    mutationFn: ({
      id,
      action,
      reason,
    }: {
      id: string;
      action: ModerationAction;
      reason: string;
    }) => moderateOpsStay(id, action, reason),
    onSuccess: () => {
      setDecision(null);
      setDecisionReason("");
      void qc.invalidateQueries({ queryKey: ["ops-stays"] });
    },
  });

  // Reservation cancel mutation
  const cancelReservationMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      cancelOpsStayReservation(id, reason),
    onSuccess: () => {
      setCancellingReservation(null);
      setCancelReason("");
      void qc.invalidateQueries({ queryKey: ["ops-stays-reservations"] });
    },
  });

  // Filtering properties
  const filteredProperties = useMemo(() => {
    return staysPage.items.filter((item) => {
      const isPending =
        item.moderation_status === "PENDING" || item.public_state === "PENDING_REVIEW";
      const isRemoved =
        item.moderation_status === "REMOVED" || item.public_state === "REMOVED";
      const isLive =
        (item.moderation_status === "APPROVED" || item.public_state === "PUBLISHED") && !isRemoved;

      if (filter === "ACTIVE" && !isLive) return false;
      if (filter === "REMOVED" && !isRemoved) return false;
      if (filter === "PENDING" && !isPending) return false;

      if (debouncedSearch) {
        const titleMatch = item.title?.toLowerCase().includes(debouncedSearch);
        const hostMatch = item.host_name?.toLowerCase().includes(debouncedSearch);
        const locMatch = item.location_text?.toLowerCase().includes(debouncedSearch);
        if (!titleMatch && !hostMatch && !locMatch) return false;
      }

      return true;
    });
  }, [staysPage.items, filter, debouncedSearch]);

  // Counts
  const counts = useMemo(() => {
    let live = 0;
    let removed = 0;
    let pending = 0;
    for (const item of staysPage.items) {
      if (item.moderation_status === "REMOVED" || item.public_state === "REMOVED") removed++;
      else if (item.moderation_status === "PENDING" || item.public_state === "PENDING_REVIEW") pending++;
      else live++;
    }
    return {
      total: serverCounts?.total ?? staysPage.items.length,
      live: serverCounts?.live ?? live,
      removed: serverCounts?.removed ?? removed,
      pending: serverCounts?.pending ?? pending,
      enquiries: enquiries.data?.length ?? 0,
      reservations: reservations.data?.length ?? 0,
    };
  }, [staysPage.items, enquiries.data, reservations.data, serverCounts]);

  const openDecision = (item: OpsStayProperty, action: ModerationAction) => {
    setDecisionReason("");
    moderateMutation.reset();
    setDecision({ item, action });
  };

  const copy = decision ? ACTION_COPY[decision.action] : null;

  return (
    <div className="flex w-full max-w-7xl flex-col gap-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Home className="size-6 text-brand-600" />
            <h1 className="text-2xl font-bold text-navy-900">Stays & Hospitality Management</h1>
          </div>
          <p className="mt-1 text-sm text-text-secondary">
            Manage stay properties, turn listings off or reinstate them, inspect hosts, and oversee guest enquiries & bookings.
          </p>
        </div>
      </div>

      <ServiceTabs tabs={TABS} active={activeTab} onChange={setActiveTab} label="Stays sections" />

      {activeTab === "money" ? <MoneyTab service="stays" /> : null}
      {activeTab === "plans" ? <HostPlans /> : null}
      {activeTab === "contacts" ? <GuestContacts /> : null}
      {activeTab === "gst" ? <GstAndHistory /> : null}
      {activeTab === "bookings" ? <StayBookings /> : null}
      {activeTab === "reviews" ? <StayReviewModeration /> : null}

      {/* Count cards belong to the property list, so they show on that tab only. */}
      {activeTab === "properties" ? (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <button
          type="button"
          onClick={() => {
            setActiveTab("properties");
            setFilter("ALL");
          }}
          className={`flex flex-col rounded-xl border p-3 text-left transition ${
            activeTab === "properties" && filter === "ALL"
              ? "border-brand-500 bg-brand-50/50 shadow-sm"
              : "border-line bg-surface hover:bg-surface-sunken"
          }`}
        >
          <span className="text-xs font-medium text-text-secondary">Properties</span>
          <span className="mt-1 text-xl font-bold text-navy-900">{counts.total}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab("properties");
            setFilter("ACTIVE");
          }}
          className={`flex flex-col rounded-xl border p-3 text-left transition ${
            activeTab === "properties" && filter === "ACTIVE"
              ? "border-success-line bg-success-surface shadow-sm"
              : "border-line bg-surface hover:bg-surface-sunken"
          }`}
        >
          <span className="text-xs font-medium text-success-text">Live Properties</span>
          <span className="mt-1 text-xl font-bold text-navy-900">{counts.live}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab("properties");
            setFilter("REMOVED");
          }}
          className={`flex flex-col rounded-xl border p-3 text-left transition ${
            activeTab === "properties" && filter === "REMOVED"
              ? "border-danger-line bg-danger-surface shadow-sm"
              : "border-line bg-surface hover:bg-surface-sunken"
          }`}
        >
          <span className="text-xs font-medium text-danger-text">Turned Off</span>
          <span className="mt-1 text-xl font-bold text-navy-900">{counts.removed}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab("properties");
            setFilter("PENDING");
          }}
          className={`flex flex-col rounded-xl border p-3 text-left transition ${
            activeTab === "properties" && filter === "PENDING"
              ? "border-brand-500 bg-brand-50/50 shadow-sm"
              : "border-line bg-surface hover:bg-surface-sunken"
          }`}
        >
          <span className="text-xs font-medium text-text-secondary">First listings to check</span>
          <span className="mt-1 text-xl font-bold text-navy-900">{counts.pending}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("reservations")}
          className="col-span-2 flex flex-col rounded-xl border border-line bg-surface p-3 text-left transition hover:bg-surface-sunken sm:col-span-1"
        >
          <span className="text-xs font-medium text-text-secondary">Bookings / Stays</span>
          <span className="mt-1 text-xl font-bold text-navy-900">{counts.reservations}</span>
        </button>
      </div>
      ) : null}

      {/* PROPERTIES TAB */}
      {activeTab === "properties" && (
        <>
          {/* Search & Filters */}
          <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:min-w-48 sm:flex-1 sm:max-w-md">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-muted" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by property title, host name, city..."
                className="w-full rounded-xl border border-line bg-surface py-2 pl-9 pr-4 text-sm text-navy-900 placeholder:text-text-muted focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-text-muted hover:text-text"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>

            <div className={chipStripStyles("gap-1.5")}>
              {(["ALL", "ACTIVE", "REMOVED", "PENDING"] as StatusFilter[]).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFilter(tab)}
                  className={`inline-flex min-h-10 shrink-0 items-center whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition sm:min-h-8 ${
                    filter === tab
                      ? "bg-navy-900 text-white"
                      : "bg-surface-sunken text-text-secondary hover:bg-surface-sunken/80"
                  }`}
                >
                  {tab === "ALL"
                    ? "All Properties"
                    : tab === "ACTIVE"
                      ? "Live"
                      : tab === "REMOVED"
                        ? "Taken Down"
                        : "First listings"}
                </button>
              ))}
            </div>
          </div>

          {/* Properties Table */}
          {staysPage.isLoading && staysPage.items.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-text-secondary">
              <RefreshCw className="size-5 animate-spin text-brand-600" />
              Loading stay properties…
            </div>
          ) : filteredProperties.length === 0 ? (
            <EmptyState
              title="No stay properties found"
              description="No properties match your filter criteria or search query."
            />
          ) : (
            <div className="lg:overflow-hidden lg:rounded-xl lg:border lg:border-line lg:bg-surface lg:shadow-card">
              <div className="lg:overflow-x-auto">
                <table className="block w-full text-left text-sm text-text lg:table">
                  <thead className="hidden border-b border-line bg-surface-sunken/70 text-xs font-semibold uppercase tracking-wider text-text-secondary lg:table-header-group">
                    <tr>
                      <th className="px-3 py-3 xl:px-4">Property &amp; Location</th>
                      <th className="px-3 py-3 xl:px-4">Units &amp; Pricing</th>
                      <th className="px-3 py-3 xl:px-4">Host</th>
                      <th className="px-3 py-3 xl:px-4">Status</th>
                      <th className="px-3 py-3 text-right xl:px-4">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="block space-y-3 lg:table-row-group lg:space-y-0 lg:divide-y lg:divide-line">
                    {filteredProperties.map((prop) => {
                      const media = (prop as { media?: { url?: string }[] }).media;
                      const photoUrl = media?.[0]?.url;
                      const isRemoved =
                        prop.moderation_status === "REMOVED" || prop.public_state === "REMOVED";
                      const isPending =
                        prop.moderation_status === "PENDING" || prop.public_state === "PENDING_REVIEW";
                      const isLive =
                        (prop.moderation_status === "APPROVED" || prop.public_state === "PUBLISHED") &&
                        !isRemoved;

                      const firstUnit = prop.units?.[0];
                      const rate = firstUnit?.nightly_rate_paise;
                      const unitCount = prop.units?.length ?? 0;

                      return (
                        <tr
                          key={prop.id}
                          className="block space-y-2 rounded-xl border border-line bg-surface p-4 shadow-card hover:bg-surface-sunken/40 lg:table-row lg:space-y-0 lg:rounded-none lg:border-0 lg:p-0 lg:shadow-none"
                        >
                          {/* Property Info & Location */}
                          <td className="block pb-2 border-b border-line/60 lg:table-cell lg:border-b-0 lg:px-3 lg:py-3 xl:px-4">
                            <div className="flex items-start gap-3">
                              <div className="relative size-11 shrink-0 overflow-hidden rounded-lg bg-surface-sunken">
                                {photoUrl ? (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img src={photoUrl} alt="" className="size-full object-cover" />
                                ) : (
                                  <div className="flex size-full items-center justify-center text-xs text-text-muted">
                                    No photo
                                  </div>
                                )}
                              </div>
                              <div className="flex min-w-0 flex-col gap-0.5">
                                <span className="font-semibold text-navy-900 line-clamp-1">
                                  {prop.title}
                                </span>
                                <span className="text-xs text-text-secondary">
                                  {prop.room_style ? `${prop.room_style} style` : "Hospitality stay"}
                                </span>
                                <span className="inline-flex items-center gap-1 text-xs text-text-muted">
                                  <MapPin className="size-3 shrink-0" />
                                  <span className="line-clamp-1">{prop.location_text || "Unspecified"}</span>
                                </span>
                              </div>
                            </div>
                          </td>

                          {/* Units & Pricing */}
                          <td className="flex items-start justify-between gap-3 py-1 lg:table-cell lg:px-3 lg:py-3 xl:px-4">
                            <span className="text-xs font-medium text-text-secondary lg:hidden">Units &amp; Pricing</span>
                            <div className="flex flex-col items-end text-xs lg:items-start">
                              <span className="font-bold text-navy-900 whitespace-nowrap">
                                {typeof rate === "number" ? `${formatMoney(rate)} / night` : "Rates vary"}
                              </span>
                              <span className="text-text-secondary">
                                {unitCount > 0 ? `${unitCount} room type(s)` : "Standard stay"}
                              </span>
                            </div>
                          </td>

                          {/* Host */}
                          <td className="flex items-start justify-between gap-3 py-1 lg:table-cell lg:px-3 lg:py-3 xl:px-4">
                            <span className="text-xs font-medium text-text-secondary lg:hidden">Host</span>
                            <div className="flex flex-col items-end gap-0.5 lg:items-start">
                              <button
                                type="button"
                                onClick={() =>
                                  setSelectedHost({
                                    id:
                                      (prop as unknown as { host_id?: string; partner_id?: string })
                                        .host_id ||
                                      (prop as unknown as { partner_id?: string }).partner_id ||
                                      null,
                                    name: prop.host_name,
                                    phone: (prop as unknown as { host_phone?: string }).host_phone,
                                  })
                                }
                                className="inline-flex min-h-10 items-center gap-1 text-left text-xs font-semibold text-brand-600 hover:underline hover:text-brand-700 sm:min-h-0"
                              >
                                <User className="size-3 shrink-0" />
                                <span>{prop.host_name || "Host"}</span>
                              </button>
                              {(prop as unknown as { host_phone?: string }).host_phone && (
                                <span className="text-xs text-text-muted">
                                  {(prop as unknown as { host_phone?: string }).host_phone}
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Status */}
                          <td className="flex items-center justify-between gap-3 py-1 lg:table-cell lg:px-3 lg:py-3 xl:px-4">
                            <span className="text-xs font-medium text-text-secondary lg:hidden">Status</span>
                            {propertyStatusBadge(prop)}
                          </td>

                          {/* Actions */}
                          <td className="block pt-2 border-t border-line/60 lg:table-cell lg:border-t-0 lg:px-3 lg:py-3 lg:text-right xl:px-4">
                            <div className="flex flex-wrap items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setInspectProperty(prop)}
                                title="Inspect complete stay details"
                                aria-label={`Inspect ${prop.title || "stay property"}`}
                                className="grid size-10 place-items-center rounded-lg border border-line bg-surface text-text-secondary hover:bg-surface-sunken hover:text-navy-900 sm:size-8"
                              >
                                <Eye className="size-4" />
                              </button>

                              {isLive && (
                                <Button
                                  size="sm"
                                  variant="danger"
                                  onClick={() => openDecision(prop, "REMOVE")}
                                  title="Turn off this stay property"
                                >
                                  <PowerOff className="mr-1 size-3.5" />
                                  Turn Off
                                </Button>
                              )}

                              {isRemoved && (
                                <Button
                                  size="sm"
                                  variant="primary"
                                  onClick={() => openDecision(prop, "REINSTATE")}
                                  title="Reinstate this stay property"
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
                                    onClick={() => openDecision(prop, "APPROVE")}
                                  >
                                    Approve
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => openDecision(prop, "REJECT")}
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

          <LoadMore
            hasMore={staysPage.hasMore}
            loading={staysPage.loadingMore}
            onLoadMore={staysPage.loadMore}
          />
        </>
      )}

      {/* ENQUIRIES TAB */}
      {activeTab === "enquiries" && (
        <Card>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-navy-900">Guest Enquiries & Messages</h2>
            <span className="text-xs text-text-secondary">
              {enquiries.data?.length ?? 0} active enquiries
            </span>
          </div>

          {enquiries.isLoading ? <p className="text-sm text-text-secondary">Loading enquiries…</p> : null}
          {enquiries.error ? (
            <p className="text-sm text-danger-text">{(enquiries.error as Error).message}</p>
          ) : null}
          {enquiries.data && enquiries.data.length === 0 ? (
            <EmptyState compact title="No enquiries" description="Guest questions show up here." />
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            {enquiries.data?.map((enquiry) => (
              <div key={enquiry.id} className="rounded-xl border border-line p-4 space-y-2 bg-surface">
                <div className="flex items-center justify-between">
                  <p className="font-semibold text-navy-900">{enquiry.property_title}</p>
                  <Badge tone={enquiry.status === "CONFIRMED" ? "success" : "neutral"}>
                    {enquiry.status}
                  </Badge>
                </div>
                <p className="text-xs text-text-secondary">
                  {formatDate(`${enquiry.check_in}T12:00:00`)} – {formatDate(`${enquiry.check_out}T12:00:00`)}
                  {typeof enquiry.total_quote_paise === "number"
                    ? ` · ${formatMoney(enquiry.total_quote_paise)}`
                    : ""}
                </p>
                <p className="text-xs text-text-muted">Guests: {enquiry.guest_count || 1}</p>
                {enquiry.message && (
                  <p className="rounded-lg bg-surface-sunken p-2.5 text-xs text-text-secondary italic">
                    &ldquo;{enquiry.message}&rdquo;
                  </p>
                )}
                {enquiry.host_response && (
                  <p className="text-xs text-brand-700">
                    <span className="font-semibold">Host reply:</span> {enquiry.host_response}
                  </p>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* RESERVATIONS TAB */}
      {activeTab === "reservations" && (
        <Card>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-navy-900">Confirmed Reservations & Bookings</h2>
            <span className="text-xs text-text-secondary">
              {reservations.data?.length ?? 0} reservations
            </span>
          </div>

          {reservations.isLoading ? (
            <p className="text-sm text-text-secondary">Loading reservations…</p>
          ) : null}
          {reservations.error ? (
            <p className="text-sm text-danger-text">{(reservations.error as Error).message}</p>
          ) : null}
          {reservations.data && reservations.data.length === 0 ? (
            <EmptyState
              compact
              title="No reservations"
              description="Hotel / short-stay bookings show up here."
            />
          ) : null}

          <div className="divide-y divide-line rounded-xl border border-line bg-surface">
            {reservations.data?.map((reservation) => (
              <div key={reservation.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="space-y-1">
                  <p className="font-semibold text-navy-900">
                    {reservation.property_title ?? "Stay Property"} · {reservation.unit_name ?? "Room"}
                  </p>
                  <p className="text-xs text-text-secondary">
                    {formatDate(`${reservation.check_in}T12:00:00`)} –{" "}
                    {formatDate(`${reservation.check_out}T12:00:00`)}
                    {typeof reservation.total_paise === "number"
                      ? ` · ${formatMoney(reservation.total_paise)}`
                      : ""}
                  </p>
                  <p className="text-xs text-text-muted">
                    Guest: <span className="font-semibold text-text">{reservation.customer_name || "Guest"}</span>
                    {reservation.customer_phone ? ` (${reservation.customer_phone})` : ""}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <Badge
                    tone={
                      reservation.status === "CONFIRMED"
                        ? "success"
                        : reservation.status === "CANCELLED"
                          ? "danger"
                          : "neutral"
                    }
                  >
                    {reservation.status}
                  </Badge>

                  {reservation.status !== "CANCELLED" && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setCancellingReservation(reservation.id)}
                    >
                      Cancel Reservation
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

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
            label={copy.reasonLabel}
            required
            showOptional={false}
            description={copy.reasonHint}
          >
            <Textarea
              rows={3}
              value={decisionReason}
              onChange={(event) => setDecisionReason(event.target.value)}
              placeholder={copy.placeholder}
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

      {/* Property Detail Inspection Modal */}
      {inspectProperty && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setInspectProperty(null);
          }}
          title="Stay Property Details"
          className="max-w-2xl"
          footer={
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  const host = {
                    id:
                      (inspectProperty as unknown as { host_id?: string; partner_id?: string })
                        .host_id ||
                      (inspectProperty as unknown as { partner_id?: string }).partner_id ||
                      null,
                    name: inspectProperty.host_name,
                    phone: (inspectProperty as unknown as { host_phone?: string }).host_phone,
                  };
                  setInspectProperty(null);
                  setSelectedHost(host);
                }}
                className="text-xs font-semibold text-brand-600 hover:underline"
              >
                Inspect Host Profile →
              </button>
              <Button variant="outline" size="sm" onClick={() => setInspectProperty(null)}>
                Close
              </Button>
            </div>
          }
        >
          <div className="space-y-5 text-sm">
            <div>
              <h4 className="text-lg font-bold text-navy-900 sm:text-xl">{inspectProperty.title}</h4>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                {propertyStatusBadge(inspectProperty)}
                <span className="text-xs text-text-secondary">
                  Location: {inspectProperty.location_text || "Unspecified"}
                </span>
              </div>
            </div>

            {/* Photos Gallery */}
            {inspectProperty.media && inspectProperty.media.length > 0 && (
              <div className="space-y-1.5">
                <span className="text-xs font-semibold uppercase text-text-secondary">
                  Property Photos ({inspectProperty.media.length})
                </span>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {inspectProperty.media.map((m, idx) => (
                    <div
                      key={m.id || idx}
                      className="relative aspect-[4/3] overflow-hidden rounded-lg bg-surface-sunken"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={m.url} alt="" className="size-full object-cover" />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Units / Rooms */}
            {inspectProperty.units && inspectProperty.units.length > 0 && (
              <div className="space-y-2">
                <span className="text-xs font-semibold uppercase text-text-secondary">
                  Room Types &amp; Configurations ({inspectProperty.units.length})
                </span>
                <div className="divide-y divide-line rounded-xl border border-line bg-surface">
                  {inspectProperty.units.map((unit) => (
                    <div
                      key={unit.id}
                      className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-navy-900">{unit.name}</p>
                        <p className="text-text-muted">
                          {unit.available_count ?? 1} room(s) · Up to {unit.max_guests} guests
                        </p>
                      </div>
                      <span className="whitespace-nowrap font-bold text-navy-900">
                        {formatMoney(unit.nightly_rate_paise)} / night
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Amenities */}
            {inspectProperty.amenities && inspectProperty.amenities.length > 0 && (
              <div className="space-y-2">
                <span className="text-xs font-semibold uppercase text-text-secondary">
                  Amenities
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {inspectProperty.amenities.map((amenity) => (
                    <span
                      key={amenity.key}
                      className="rounded-full bg-surface-sunken px-2.5 py-1 text-xs font-medium text-text-secondary ring-1 ring-line"
                    >
                      {amenity.label}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* House Rules & Policies */}
            {inspectProperty.house_rules && (
              <div className="rounded-xl border border-line p-4 space-y-1 text-xs bg-surface-sunken/40">
                <span className="font-semibold uppercase tracking-wider text-text-secondary">
                  House Rules
                </span>
                <p className="text-text leading-relaxed whitespace-pre-wrap">
                  {inspectProperty.house_rules}
                </p>
              </div>
            )}

            {inspectProperty.cancellation_policy_text && (
              <div className="rounded-xl border border-line p-4 space-y-1 text-xs bg-surface-sunken/40">
                <span className="font-semibold uppercase tracking-wider text-text-secondary">
                  Cancellation Policy
                </span>
                <p className="text-text leading-relaxed">
                  {inspectProperty.cancellation_policy_text}
                </p>
              </div>
            )}
          </div>
        </Dialog>
      )}

      {/* Cancel Reservation Modal */}
      {cancellingReservation && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) {
              setCancellingReservation(null);
              setCancelReason("");
            }
          }}
          title="Cancel Guest Reservation"
          description="Cancelling triggers an automatic refund and releases the booked room dates."
          footer={
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setCancellingReservation(null);
                  setCancelReason("");
                }}
              >
                Keep Reservation
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={!cancelReason.trim() || cancelReservationMutation.isPending}
                loading={cancelReservationMutation.isPending}
                onClick={() => {
                  if (!cancelReason.trim()) return;
                  cancelReservationMutation.mutate({
                    id: cancellingReservation,
                    reason: cancelReason.trim(),
                  });
                }}
              >
                Confirm Cancellation
              </Button>
            </>
          }
        >
          <Field label="Cancellation reason" required showOptional={false}>
            <Textarea
              rows={2}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="e.g. Host emergency, double-booking, guest requested cancel via ops..."
            />
          </Field>
        </Dialog>
      )}

      {/* Host Profile Drawer */}
      <PartnerProfileDrawer
        partnerId={selectedHost?.id ?? null}
        partnerName={selectedHost?.name}
        partnerPhone={selectedHost?.phone}
        open={selectedHost !== null}
        onClose={() => setSelectedHost(null)}
      />
    </div>
  );
}
