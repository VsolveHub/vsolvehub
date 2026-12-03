"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Badge, Button, EmptyState, ErrorState, Input, PageHeader, Select, Spinner } from "@vsolve/ui";
import { describeError } from "@vsolve/query";
import { Bell, Check, ExternalLink, HelpCircle, Inbox, MapPinPlus, Search, XCircle } from "lucide-react";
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
        title="Partner Area Requests"
        description="Pincodes requested by applicants during onboarding where coverage was not yet available."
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

      {/* Filter and Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-line bg-surface p-3">
        <div className="flex w-full flex-wrap items-center gap-3 sm:w-auto">
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-text-muted" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search PIN code or place..."
              className="pl-8 text-xs"
            />
          </div>

          <div className="flex w-full items-center gap-2 text-xs text-text-secondary sm:w-auto">
            <span className="shrink-0 font-medium">Status:</span>
            <Select
              aria-label="Status"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="w-full py-2 text-sm sm:w-48 sm:text-xs"
            >
              <option value="ALL">All Statuses</option>
              <option value="WAITING">Waiting (No area)</option>
              <option value="READY">Ready (Area now open)</option>
              <option value="AREA_FULL">Area Full (Paused)</option>
              <option value="DONE">Done (partner holds the area)</option>
              <option value="NOT_VALID">Not valid</option>
            </Select>
          </div>

          {availableTrades.length > 0 ? (
            <div className="flex w-full items-center gap-2 text-xs text-text-secondary sm:w-auto">
              <span className="shrink-0 font-medium">Trade:</span>
              <Select
                aria-label="Trade"
                value={trade}
                onChange={(e) => setTrade(e.target.value)}
                className="w-full py-2 text-sm sm:w-44 sm:text-xs"
              >
                <option value="ALL">All Trades</option>
                {availableTrades.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </Select>
            </div>
          ) : null}
        </div>

        <div className="text-xs text-text-muted font-medium">
          {totalAsks} total applicant ask(s)
        </div>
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
        <div className="lg:overflow-x-auto lg:rounded-control lg:border lg:border-line lg:bg-surface">
          <table className="block w-full text-left text-xs lg:table lg:divide-y lg:divide-line">
            <thead className="hidden bg-surface-sunken font-semibold text-text-secondary lg:table-header-group">
              <tr>
                <th className="p-3 lg:px-3 xl:px-4">PIN & Place</th>
                <th className="p-3 lg:px-3 xl:px-4">Status</th>
                <th className="p-3 lg:px-3 xl:px-4">Trade Breakdown</th>
                <th className="p-3 text-right lg:px-3 xl:px-4">Demand</th>
                <th className="p-3 lg:px-3 xl:px-4">Requested & Notice</th>
                <th className="p-3 text-right lg:px-3 xl:px-4">Actions</th>
              </tr>
            </thead>
            <tbody className="block space-y-3 lg:table-row-group lg:space-y-0 lg:divide-y lg:divide-line">
              {requests.map((req: OperationsAreaRequestGroup) => (
                <tr
                  key={req.postal_code}
                  className="block space-y-1.5 rounded-control border border-line bg-surface p-3.5 hover:bg-surface-hover/50 lg:table-row lg:space-y-0 lg:rounded-none lg:border-0 lg:p-0"
                >
                  <td className="block pb-2 border-b border-line/60 lg:table-cell lg:border-b-0 lg:px-3 lg:py-3 xl:px-4">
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
                          Unknown Place
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="flex items-start justify-between gap-3 py-1 lg:table-cell lg:px-3 lg:py-3 xl:px-4">
                    <span className="font-medium text-text-secondary lg:hidden">Live Status</span>
                    <div className="flex flex-col items-end gap-1 lg:items-start">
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
                  <td className="flex flex-col gap-1.5 py-1 lg:table-cell lg:px-3 lg:py-3 xl:px-4">
                    <span className="font-medium text-text-secondary lg:hidden">Trade Breakdown</span>
                    <div className="flex flex-wrap gap-1 lg:max-w-[14rem]">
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
                  <td className="flex items-center justify-between gap-3 py-1 lg:table-cell lg:px-3 lg:py-3 xl:px-4 lg:text-right">
                    <span className="font-sans text-xs font-medium text-text-secondary lg:hidden">Asks</span>
                    <div className="lg:flex lg:flex-col lg:items-end">
                      <span className="font-mono text-sm font-extrabold text-text tabular-nums">
                        {req.request_count}
                      </span>
                      <span
                        className="hidden text-xs text-text-secondary tabular-nums lg:block"
                        title="Customers who tried this PIN and were turned away in the last 28 days"
                      >
                        {req.customer_lookups_28d} lookups · 28d
                      </span>
                    </div>
                  </td>
                  <td
                    className="flex items-center justify-between gap-3 py-1 font-mono text-text-secondary lg:hidden"
                    title="Customers who tried this PIN and were turned away in the last 28 days"
                  >
                    <span className="font-sans font-medium text-text-secondary">Customer lookups 28d</span>
                    <span>{req.customer_lookups_28d}</span>
                  </td>
                  <td className="flex items-center justify-between gap-3 py-1 text-text-secondary lg:table-cell lg:px-3 lg:py-3 xl:px-4">
                    <span className="font-medium text-text-secondary lg:hidden">First Requested</span>
                    <div className="lg:flex lg:flex-col lg:gap-0.5">
                      <span className="whitespace-nowrap">
                        {new Date(req.first_requested_at).toLocaleDateString()}
                      </span>
                      <span className="hidden text-xs lg:block">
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
                  <td className="flex items-center justify-between gap-3 py-1 text-text-secondary lg:hidden">
                    <span className="font-medium text-text-secondary">Notification Status</span>
                    {req.notified_at ? (
                      <span className="text-success-text font-medium text-xs">
                        Notified on {new Date(req.notified_at).toLocaleDateString()}
                      </span>
                    ) : (
                      <span className="text-text-muted text-xs">Not notified</span>
                    )}
                  </td>
                  <td className="block pt-2 border-t border-line/60 lg:table-cell lg:border-t-0 lg:px-3 lg:py-3 xl:px-4 lg:text-right">
                    <div className="flex flex-wrap justify-end items-center gap-1.5">
                      {req.status === "READY" ? (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => handleNotify(req.postal_code)}
                          disabled={notifyMutation.isPending}
                          className="min-h-8 whitespace-nowrap px-2.5 py-1 text-xs"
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
                          className="min-h-8 whitespace-nowrap px-2.5 py-1 text-xs"
                        >
                          <MapPinPlus className="w-3 h-3 mr-1 shrink-0" />
                          Open new area
                        </Button>
                      ) : null}

                      <Link href={`/operations/areas?pin=${req.postal_code}`}>
                        <Button
                          variant="outline"
                          size="sm"
                          className="min-h-8 whitespace-nowrap px-2.5 py-1 text-xs"
                        >
                          <ExternalLink className="w-3 h-3 mr-1 shrink-0" />
                          Link to Area
                        </Button>
                      </Link>

                      {req.status !== "NOT_VALID" && req.status !== "DONE" ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleDismiss(req.postal_code)}
                          disabled={dismissMutation.isPending}
                          className="min-h-8 whitespace-nowrap border-danger-line px-2.5 py-1 text-xs text-danger-text hover:bg-danger-surface"
                        >
                          <XCircle className="w-3 h-3 mr-1 shrink-0" />
                          Mark not valid
                        </Button>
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
