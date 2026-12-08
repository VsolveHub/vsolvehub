"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Badge, Button, EmptyState, ErrorState, Field, Input, PageHeader, Select, Spinner } from "@vsolve/ui";
import { describeError } from "@vsolve/query";
import { Bell, Check, ExternalLink, HelpCircle, Inbox, MapPinPlus, Search, MoreHorizontal, XCircle } from "lucide-react";
import {
  type OperationsAreaRequestGroup,
  useAreaRequests,
  useDismissAreaRequest,
  useNotifyAreaRequest,
} from "../queries";
import { OpenAreaDialog } from "./open-area-dialog";

export function AreaRequestsPage() {
  const [status, setStatus] = useState<string>("ALL");
  const [trade, setTrade] = useState<string>("ALL");
  const [search, setSearch] = useState<string>("");

  const [openFor, setOpenFor] = useState<OperationsAreaRequestGroup | null>(null);
  const [notificationResult, setNotificationResult] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const {
    data: requests = [],
    isLoading,
    error,
    refetch,
  } = useAreaRequests({
    status: status !== "ALL" ? status : undefined,
    trade: trade !== "ALL" ? trade : undefined,
    search: search.trim() || undefined,
  });

  const notifyMutation = useNotifyAreaRequest();
  const dismissMutation = useDismissAreaRequest();

  // Extract all distinct trade names from data
  const availableTrades = useMemo(() => {
    const set = new Set<string>();
    requests.forEach((item: OperationsAreaRequestGroup) => {
      item.trade_counts.forEach((t) => set.add(t.trade_name));
    });
    return Array.from(set).sort();
  }, [requests]);

  const totalAsks = useMemo(() => {
    return requests.reduce((acc: number, curr: OperationsAreaRequestGroup) => acc + curr.request_count, 0);
  }, [requests]);

  const handleNotify = (postalCode: string) => {
    if (
      !window.confirm(
        `Send notifications to partners who requested PIN ${postalCode}? Each partner will receive an update tailored to their application status.`,
      )
    ) {
      return;
    }
    setActionError(null);
    setNotificationResult(null);

    notifyMutation.mutate(postalCode, {
      onSuccess: (data) => {
        setNotificationResult(
          `Successfully notified ${data.notified_count} partner(s) for PIN ${postalCode}.`,
        );
      },
      onError: (err) => {
        setActionError(describeError(err).message);
      },
    });
  };

  const handleDismiss = (postalCode: string) => {
    if (
      !window.confirm(
        `Mark area requests for PIN ${postalCode} as not valid / dismissed?`,
      )
    ) {
      return;
    }
    setActionError(null);
    setNotificationResult(null);

    dismissMutation.mutate(
      { postalCode, reason: "Marked not valid by Operations" },
      {
        onSuccess: (data) => {
          setNotificationResult(
            `Dismissed ${(data as { count?: number } | undefined)?.count ?? 1} request(s) for PIN ${postalCode}.`,
          );
        },
        onError: (err) => {
          setActionError(describeError(err).message);
        },
      },
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Area requests"
        description="Review partner demand and connect requested PIN codes to service areas."
      />

      {notificationResult ? (
        <div className="rounded bg-success-surface p-3 text-xs text-success-text border border-success-line flex flex-wrap justify-between items-center gap-2">
          <span>{notificationResult}</span>
          <button
            onClick={() => setNotificationResult(null)}
            className="text-text-muted hover:text-text font-bold text-sm"
          >
            ×
          </button>
        </div>
      ) : null}

      {actionError ? (
        <div className="rounded bg-danger-surface p-3 text-xs text-danger-text border border-danger-line flex flex-wrap justify-between items-center gap-2">
          <span>{actionError}</span>
          <button
            onClick={() => setActionError(null)}
            className="text-text-muted hover:text-text font-bold text-sm"
          >
            ×
          </button>
        </div>
      ) : null}

      <div className="space-y-4 rounded-card border border-line bg-surface p-4 sm:p-5">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <Field label="Search requests" showOptional={false}><div className="relative"><Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-muted" /><Input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="PIN code or place" className="pl-9" /></div></Field>
          <Field label="Status" showOptional={false}><Select value={status} onChange={(event) => setStatus(event.target.value)}><option value="ALL">All statuses</option><option value="WAITING">Waiting for coverage</option><option value="READY">Ready to notify</option><option value="AREA_FULL">Area full</option><option value="DONE">Completed</option><option value="NOT_VALID">Not valid</option></Select></Field>
          <Field label="Trade" showOptional={false}><Select value={trade} onChange={(event) => setTrade(event.target.value)}><option value="ALL">All trades</option>{Array.from(new Set([...availableTrades, ...(trade !== "ALL" ? [trade] : [])])).map((name) => <option key={name} value={name}>{name}</option>)}</Select></Field>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-xs text-text-secondary"><p>{requests.length} PIN codes ? {totalAsks} applicant requests matching filters</p>{status !== "ALL" || trade !== "ALL" || search ? <Button size="sm" variant="ghost" onClick={() => { setStatus("ALL"); setTrade("ALL"); setSearch(""); }}>Reset filters</Button> : null}</div>
      </div>

      {/* Table Content */}
      {isLoading ? (
        <div className="flex justify-center p-12">
          <Spinner />
        </div>
      ) : error ? (
        <ErrorState
          title="Could not load area requests"
          message={describeError(error).message}
          actionLabel="Try Again"
          onAction={() => refetch()}
        />
      ) : requests.length === 0 ? (
        <EmptyState
          icon={<Inbox className="h-8 w-8 text-text-muted" />}
          title="No area requests found"
          description="There are currently no partner requests matching your filters."
        />
      ) : (
        <div className="xl:overflow-x-auto xl:rounded-control xl:border xl:border-line xl:bg-surface">
          <table className="block w-full text-left text-xs xl:table [&>tr+tr]:xl:border-t [&>tr+tr]:xl:border-line">
            <thead className="hidden bg-surface-sunken font-semibold text-text-secondary xl:table-header-group">
              <tr>
                <th className="p-3 xl:px-3 xl:px-4">PIN & Place</th>
                <th className="p-3 xl:px-3 xl:px-4">Status</th>
                <th className="p-3 xl:px-3 xl:px-4">Requested trades</th>
                <th className="p-3 text-right xl:px-3 xl:px-4">Requests</th>
                <th className="p-3 xl:px-3 xl:px-4">Request activity</th>
                <th className="p-3 text-right xl:px-3 xl:px-4">Actions</th>
              </tr>
            </thead>
            <tbody className="block space-y-3 xl:table-row-group xl:space-y-0 [&>tr+tr]:xl:border-t [&>tr+tr]:xl:border-line">
              {requests.map((req: OperationsAreaRequestGroup) => (
                <tr
                  key={req.postal_code}
                  className="block space-y-1.5 rounded-control border border-line bg-surface p-3.5 hover:bg-surface-hover/50 xl:table-row xl:space-y-0 xl:rounded-none xl:border-0 xl:p-0"
                >
                  <td className="block pb-2 border-b border-line/60 xl:table-cell xl:border-b-0 xl:px-3 xl:py-4 xl:px-4">
                    <div className="flex flex-col gap-0.5">
                      <span className="font-mono font-bold text-sm text-text">
                        {req.postal_code}
                      </span>
                      {req.in_pin_list ? (
                        <span className="inline-flex items-center text-xs text-success-text" title="Known in PIN database">
                          <Check className="w-3 h-3 mr-0.5 shrink-0" />
                          {req.place || "Verified"}
                        </span>
                      ) : (
                        <span className="inline-flex items-center text-xs text-warning-text" title="Uncatalogued PIN code">
                          <HelpCircle className="w-3 h-3 mr-0.5 shrink-0" />
                          Place not identified
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="flex items-start justify-between gap-3 py-1 xl:table-cell xl:px-3 xl:py-4 xl:px-4">
                    <span className="font-medium text-text-secondary xl:hidden">Live Status</span>
                    <div className="flex flex-col items-end gap-1 xl:items-start">
                      {req.status === "READY" ? (
                        <Badge tone="success" className="whitespace-nowrap">
                          Ready
                        </Badge>
                      ) : req.status === "AREA_FULL" ? (
                        <Badge tone="warning" className="whitespace-nowrap">
                          Area Full
                        </Badge>
                      ) : req.status === "WAITING" ? (
                        <Badge tone="neutral" className="whitespace-nowrap">
                          Waiting
                        </Badge>
                      ) : req.status === "NOT_VALID" ? (
                        <Badge tone="danger" className="whitespace-nowrap">
                          Not valid
                        </Badge>
                      ) : req.status === "DONE" ? (
                        <Badge tone="success" className="whitespace-nowrap">
                          Done
                        </Badge>
                      ) : (
                        <Badge tone="neutral" className="whitespace-nowrap">
                          {req.status}
                        </Badge>
                      )}
                      {req.status === "READY" || req.status === "AREA_FULL" ? (
                        <span className="text-xs text-text-secondary">
                          {req.status === "READY" ? "in " : ""}
                          {req.covering_area_name ?? "area"}
                        </span>
                      ) : req.status === "WAITING" ? (
                        <span className="text-xs text-text-muted">No area</span>
                      ) : null}
                    </div>
                  </td>
                  <td className="flex flex-col gap-1.5 py-1 xl:table-cell xl:px-3 xl:py-4 xl:px-4">
                    <span className="font-medium text-text-secondary xl:hidden">Requested trades</span>
                    <div className="flex flex-wrap gap-1 xl:max-w-[14rem]">
                      {req.trade_counts.map((t) => (
                        <span
                          key={t.trade_name}
                          className="inline-flex items-center rounded bg-surface-sunken px-2 py-0.5 text-xs font-medium border border-line"
                        >
                          {t.trade_name}{" "}
                          <span className="ml-1 font-bold text-text-secondary">({t.count})</span>
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="flex items-center justify-between gap-3 py-1 xl:table-cell xl:px-3 xl:py-4 xl:px-4 xl:text-right">
                    <span className="font-sans text-xs font-medium text-text-secondary xl:hidden">Asks</span>
                    <div className="xl:flex xl:flex-col xl:items-end">
                      <span className="text-base font-bold text-text tabular-nums">
                        {req.request_count}
                      </span>
                      <span
                        className="hidden text-xs text-text-secondary tabular-nums xl:block"
                        title="Customers who tried this PIN and were turned away in the last 28 days"
                      >
                        {req.customer_lookups_28d} lookups · 28d
                      </span>
                    </div>
                  </td>
                  <td
                    className="flex items-center justify-between gap-3 py-1 font-mono text-text-secondary xl:hidden"
                    title="Customers who tried this PIN and were turned away in the last 28 days"
                  >
                    <span className="font-sans font-medium text-text-secondary">Customer lookups 28d</span>
                    <span>{req.customer_lookups_28d}</span>
                  </td>
                  <td className="flex items-center justify-between gap-3 py-1 text-text-secondary xl:table-cell xl:px-3 xl:py-4 xl:px-4">
                    <span className="font-medium text-text-secondary xl:hidden">First Requested</span>
                    <div className="xl:flex xl:flex-col xl:gap-0.5">
                      <span className="whitespace-nowrap">
                        {new Date(req.first_requested_at).toLocaleDateString()}
                      </span>
                      <span className="hidden text-xs xl:block">
                        {req.notified_at ? (
                          <span className="text-success-text font-medium">
                            Notified {new Date(req.notified_at).toLocaleDateString()}
                          </span>
                        ) : (
                          <span className="text-text-muted">Not notified</span>
                        )}
                      </span>
                    </div>
                  </td>
                  <td className="flex items-center justify-between gap-3 py-1 text-text-secondary xl:hidden">
                    <span className="font-medium text-text-secondary">Notification Status</span>
                    {req.notified_at ? (
                      <span className="text-success-text font-medium text-xs">
                        Notified on {new Date(req.notified_at).toLocaleDateString()}
                      </span>
                    ) : (
                      <span className="text-text-muted text-xs">Not notified</span>
                    )}
                  </td>
                  <td className="block pt-2 border-t border-line/60 xl:table-cell xl:border-t-0 xl:px-3 xl:py-4 xl:px-4 xl:text-right">
                    <div className="flex flex-wrap justify-end items-center gap-1.5">
                      {req.status === "READY" ? (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => handleNotify(req.postal_code)}
                          disabled={notifyMutation.isPending}
                          className="min-h-11 whitespace-nowrap px-3 py-2 text-xs"
                        >
                          <Bell className="w-3 h-3 mr-1 shrink-0" />
                          Notify
                        </Button>
                      ) : null}

                      {req.status === "WAITING" ? (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => setOpenFor(req)}
                          className="min-h-11 whitespace-nowrap px-3 py-2 text-xs"
                        >
                          <MapPinPlus className="w-3 h-3 mr-1 shrink-0" />
                          Open new area
                        </Button>
                      ) : null}

                      <Link href={`/operations/areas?pin=${req.postal_code}`}>
                        <Button
                          variant="outline"
                          size="sm"
                          className="min-h-11 whitespace-nowrap px-3 py-2 text-xs"
                        >
                          <ExternalLink className="w-3 h-3 mr-1 shrink-0" />
                          Link to Area
                        </Button>
                      </Link>

                      {req.status !== "NOT_VALID" && req.status !== "DONE" ? (
                        <details className="relative">
                          <summary aria-label={`More actions for PIN ${req.postal_code}`} className="flex min-h-11 cursor-pointer list-none items-center rounded-control border border-line bg-surface px-3"><MoreHorizontal aria-hidden className="size-4" /></summary>
                          <div className="absolute right-0 z-10 mt-1 w-44 rounded-control border border-line bg-surface p-1 shadow-lg"><button type="button" disabled={dismissMutation.isPending} className="min-h-11 w-full rounded px-3 text-left text-xs font-semibold text-danger-text hover:bg-danger-surface" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); handleDismiss(req.postal_code); }}><XCircle aria-hidden className="mr-1 inline size-3" />Mark not valid</button></div>
                        </details>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <OpenAreaDialog
        group={openFor}
        onOpenChange={(open) => {
          if (!open) setOpenFor(null);
        }}
        onOpened={(areaName) =>
          setNotificationResult(`Opened ${areaName}. Notify the partners when you are ready.`)
        }
      />
    </div>
  );
}
