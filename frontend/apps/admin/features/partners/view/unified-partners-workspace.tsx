"use client";

import { Badge, Button, Card, Dialog, useToast } from "@vsolve/ui";
import { Keyboard, Upload } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useCrewVerificationQueue } from "@/features/crew-verification/queries";
import { CrewVerificationWorkspace } from "@/features/crew-verification/view/crew-verification-workspace";
import { useApplicationQueue, type ApplicantTrack } from "@/features/partner-review/queries";
import { usePartnerDirectory, type PartnerDirectoryFilters } from "@/features/partners/queries";

import { IN_REVIEW_STATUS_SET } from "../model/unified-meta";
import {
  PartnerUnifiedInspector,
  type InspectorTab,
} from "./partner-unified-inspector";
import { UnifiedDirectoryPane } from "./unified-directory-pane";
import { UnifiedQueuePane } from "./unified-queue-pane";

export type WorkspaceMode = "review" | "directory" | "crew-documents";

function parseMode(raw: string | null): WorkspaceMode {
  if (raw === "directory") return "directory";
  if (raw === "crew-documents") return "crew-documents";
  return "review";
}

export function UnifiedPartnersWorkspace() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const toast = useToast();

  const initialPartner = params?.get("partner") ?? null;
  const initialMode = initialPartner ? "directory" : parseMode(params?.get("mode") ?? null);
  const initialQuery = params?.get("q") ?? params?.get("applicant") ?? "";

  const [mode, setMode] = useState<WorkspaceMode>(initialMode);
  const [selectedApplicationId, setSelectedApplicationId] = useState<string | null>(null);
  const [selectedPartnerId, setSelectedPartnerId] = useState<string | null>(initialPartner);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>(
    initialMode === "review" ? "kyc" : "overview",
  );
  const [showDetailOnMobile, setShowDetailOnMobile] = useState<boolean>(initialPartner !== null);
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  // Queue filters
  const [queueTabId, setQueueTabId] = useState("all");
  const [queueTrack, setQueueTrack] = useState<ApplicantTrack | "">("");
  const [queueSearch, setQueueSearch] = useState(
    initialMode === "review" ? initialQuery : "",
  );
  const [visibleQueueIds, setVisibleQueueIds] = useState<string[]>([]);

  // Directory filters
  const [dirFilters, setDirFilters] = useState<PartnerDirectoryFilters>(() =>
    initialMode === "directory" && initialQuery ? { q: initialQuery } : {},
  );
  const [visibleDirectoryIds, setVisibleDirectoryIds] = useState<string[]>([]);

  // Live Pulse Strip queries (real live counts, sharing TanStack Query cache with child panes)
  const allReviewQuery = useApplicationQueue({});
  const unassignedReviewQuery = useApplicationQueue({ unassigned: true });
  const approvedDirectoryQuery = usePartnerDirectory({ status: "APPROVED" });
  const allDirectoryQuery = usePartnerDirectory({});
  const crewPendingQuery = useCrewVerificationQueue("PENDING");

  const queueItems = useMemo(
    () => allReviewQuery.data?.pages.flatMap((p) => p.results) ?? [],
    [allReviewQuery.data],
  );
  const reviewCount = queueItems.length;
  const reviewMore = Boolean(allReviewQuery.hasNextPage);
  const unassignedCount =
    unassignedReviewQuery.data?.pages.flatMap((p) => p.results).length ?? 0;
  const unassignedMore = Boolean(unassignedReviewQuery.hasNextPage);
  const activePartnersCount =
    approvedDirectoryQuery.data?.pages.flatMap((p) => p.results).length ?? 0;
  const activePartnersMore = Boolean(approvedDirectoryQuery.hasNextPage);
  const totalDirectoryCount =
    allDirectoryQuery.data?.pages.flatMap((p) => p.results).length ?? 0;
  const totalDirectoryMore = Boolean(allDirectoryQuery.hasNextPage);
  const crewWaitingCount = crewPendingQuery.data?.memberships.length ?? 0;

  // Derived auto-selected desktop record so the inspector never sits empty when items exist.
  const effectiveApplicationId =
    selectedApplicationId &&
    (visibleQueueIds.length === 0 || visibleQueueIds.includes(selectedApplicationId))
      ? selectedApplicationId
      : (visibleQueueIds[0] ?? null);
  const effectivePartnerId = selectedPartnerId ?? visibleDirectoryIds[0] ?? null;

  // Single-entry mobile history back stack (preserving existing workspace test contract)
  const detailOpenRef = useRef<boolean>(showDetailOnMobile);
  useEffect(() => {
    detailOpenRef.current = showDetailOnMobile;
  }, [showDetailOnMobile]);

  useEffect(() => {
    const onPopState = () => {
      if (detailOpenRef.current) {
        setShowDetailOnMobile(false);
        setSelectedApplicationId(null);
        setSelectedPartnerId(null);
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const syncModeUrl = useCallback(
    (nextMode: WorkspaceMode) => {
      const nextParams = new URLSearchParams(params?.toString() ?? "");
      if (nextMode === "review") nextParams.delete("mode");
      else nextParams.set("mode", nextMode);
      nextParams.delete("partner");
      nextParams.delete("applicant");
      const queryStr = nextParams.toString();
      router.replace(queryStr ? `${pathname}?${queryStr}` : pathname, { scroll: false });
    },
    [params, pathname, router],
  );

  const switchMode = useCallback(
    (nextMode: WorkspaceMode) => {
      setMode(nextMode);
      setShowDetailOnMobile(false);
      syncModeUrl(nextMode);
      if (nextMode === "review") {
        setInspectorTab("kyc");
      } else if (nextMode === "directory") {
        setSelectedPartnerId(null);
        setInspectorTab("overview");
      }
    },
    [syncModeUrl],
  );

  const openFromQueue = useCallback((applicationId: string) => {
    if (!detailOpenRef.current) {
      window.history.pushState({ detailOpen: true }, "", window.location.href);
    }
    detailOpenRef.current = true;
    setSelectedApplicationId(applicationId);
    setSelectedPartnerId(null);
    setShowDetailOnMobile(true);
    setInspectorTab("kyc");
  }, []);

  const openFromDirectory = useCallback((partnerId: string, preferredTab: InspectorTab = "overview") => {
    if (!detailOpenRef.current) {
      window.history.pushState({ detailOpen: true }, "", window.location.href);
    }
    detailOpenRef.current = true;
    setSelectedPartnerId(partnerId);
    setSelectedApplicationId(null);
    setShowDetailOnMobile(true);
    setInspectorTab(preferredTab);
  }, []);

  // Keyboard triage: J / K / ArrowUp / ArrowDown / 1-4 / Escape
  const activeIds = useMemo(
    () => (mode === "review" ? visibleQueueIds : mode === "directory" ? visibleDirectoryIds : []),
    [mode, visibleQueueIds, visibleDirectoryIds],
  );
  const currentId = mode === "review" ? effectiveApplicationId : effectivePartnerId;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) ||
          target.isContentEditable ||
          target.closest('[role="dialog"]'))
      ) {
        return;
      }

      if (event.key === "Escape") {
        if (shortcutsOpen) {
          setShortcutsOpen(false);
          return;
        }
        if (detailOpenRef.current) {
          setShowDetailOnMobile(false);
          return;
        }
      }

      if (mode === "crew-documents") return;

      if (event.key === "j" || event.key === "ArrowDown") {
        if (activeIds.length === 0) return;
        event.preventDefault();
        const index = currentId ? activeIds.indexOf(currentId) : -1;
        const nextId = activeIds[Math.min(index + 1, activeIds.length - 1)] ?? activeIds[0];
        if (nextId) {
          if (mode === "review") openFromQueue(nextId);
          else openFromDirectory(nextId);
        }
      } else if (event.key === "k" || event.key === "ArrowUp") {
        if (activeIds.length === 0) return;
        event.preventDefault();
        const index = currentId ? activeIds.indexOf(currentId) : 0;
        const prevId = activeIds[Math.max(index - 1, 0)] ?? activeIds[0];
        if (prevId) {
          if (mode === "review") openFromQueue(prevId);
          else openFromDirectory(prevId);
        }
      } else if (["1", "2", "3", "4"].includes(event.key)) {
        const tabMap: Record<string, InspectorTab> = {
          "1": "overview",
          "2": "kyc",
          "3": "work",
          "4": "audit",
        };
        const nextTab = tabMap[event.key];
        if (nextTab) setInspectorTab(nextTab);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeIds, currentId, mode, openFromDirectory, openFromQueue, shortcutsOpen]);

  const handleDecisionCommitted = useCallback(
    (targetStatus: string) => {
      if (mode !== "review" || !autoAdvance || IN_REVIEW_STATUS_SET.has(targetStatus)) return;
      const nextId = visibleQueueIds.find((id) => id !== effectiveApplicationId);
      if (nextId) {
        const nextItem = queueItems.find((item) => item.id === nextId);
        openFromQueue(nextId);
        toast.notify(
          nextItem
            ? `Moved to next in queue: ${nextItem.display_name}`
            : "Moved to next application in queue.",
        );
      } else {
        setSelectedApplicationId(null);
        setShowDetailOnMobile(false);
      }
    },
    [
      autoAdvance,
      effectiveApplicationId,
      mode,
      openFromQueue,
      queueItems,
      toast,
      visibleQueueIds,
    ],
  );

  const isSplitDetailOnMobile = mode !== "crew-documents" && showDetailOnMobile;

  return (
    <div className="flex flex-col gap-4">
      {/* Top Workspace Card (hidden on mobile when inspecting a partner detail) */}
      <Card
        className={[
          "space-y-4 p-4 sm:p-5",
          isSplitDetailOnMobile ? "hidden lg:block" : "block",
        ].join(" ")}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <div
              aria-hidden
              className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-canvas"
            >
              <svg viewBox="0 0 28 28" className="h-6 w-6">
                <path
                  d="M5 13L14 5L23 13"
                  fill="none"
                  stroke="#f87000"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M9 13V22H19V13"
                  fill="none"
                  stroke="#00246b"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M12 17.5H16"
                  fill="none"
                  stroke="#00246b"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
              </svg>
            </div>
            <div className="min-w-0">
              <h1 className="text-lg font-bold tracking-tight text-text sm:text-xl">Partners</h1>
              <p className="mt-0.5 text-xs text-text-secondary sm:text-sm">
                One cockpit for application reviews, partner records, and crew verification.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShortcutsOpen(true)}
              className="hidden sm:inline-flex"
            >
              <Keyboard className="h-3.5 w-3.5" aria-hidden />
              <span>J / K keys</span>
            </Button>
            <Link href="/operations/partners/import">
              <Button size="sm" variant="primary">
                <Upload className="h-3.5 w-3.5" aria-hidden />
                <span>Import partners</span>
              </Button>
            </Link>
          </div>
        </div>

        {/* Clickable Live Pulse Strip (strictly from live queries) */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <button
            type="button"
            onClick={() => {
              switchMode("review");
              setQueueTabId("all");
            }}
            className={[
              "rounded-card border bg-canvas p-3 text-left transition-colors hover:border-navy-700",
              mode === "review" && queueTabId === "all" ? "border-navy-700" : "border-line",
            ].join(" ")}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-text-secondary">Waiting review</span>
              <Badge tone={reviewCount > 0 ? "warning" : "neutral"} className="tabular-nums">
                {allReviewQuery.isPending ? "…" : `${reviewCount}${reviewMore ? "+" : ""}`}
              </Badge>
            </div>
            <p className="mt-1 text-xs text-text-muted tabular-nums">
              {unassignedReviewQuery.isPending
                ? "Checking unassigned…"
                : `${unassignedCount}${unassignedMore ? "+" : ""} unassigned`}
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              switchMode("review");
              setQueueTabId("unassigned");
            }}
            className={[
              "rounded-card border bg-canvas p-3 text-left transition-colors hover:border-navy-700",
              mode === "review" && queueTabId === "unassigned"
                ? "border-navy-700"
                : "border-line",
            ].join(" ")}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-text-secondary">Unclaimed queue</span>
              <Badge tone={unassignedCount > 0 ? "info" : "neutral"} className="tabular-nums">
                {unassignedReviewQuery.isPending
                  ? "…"
                  : `${unassignedCount}${unassignedMore ? "+" : ""}`}
              </Badge>
            </div>
            <p className="mt-1 text-xs text-text-muted">Open to claim</p>
          </button>

          <button
            type="button"
            onClick={() => {
              switchMode("directory");
              setDirFilters({ status: "APPROVED" });
            }}
            className={[
              "rounded-card border bg-canvas p-3 text-left transition-colors hover:border-navy-700",
              mode === "directory" && dirFilters.status === "APPROVED"
                ? "border-navy-700"
                : "border-line",
            ].join(" ")}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-text-secondary">Active partners</span>
              <Badge tone="success" className="tabular-nums">
                {approvedDirectoryQuery.isPending
                  ? "…"
                  : `${activePartnersCount}${activePartnersMore ? "+" : ""}`}
              </Badge>
            </div>
            <p className="mt-1 text-xs text-text-muted tabular-nums">
              {allDirectoryQuery.isPending
                ? "Loading roster…"
                : `${totalDirectoryCount}${totalDirectoryMore ? "+" : ""} total roster`}
            </p>
          </button>

          <button
            type="button"
            onClick={() => switchMode("crew-documents")}
            className={[
              "rounded-card border bg-canvas p-3 text-left transition-colors hover:border-navy-700",
              mode === "crew-documents" ? "border-navy-700" : "border-line",
            ].join(" ")}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-text-secondary">Crew IDs waiting</span>
              <Badge tone={crewWaitingCount > 0 ? "info" : "neutral"} className="tabular-nums">
                {crewPendingQuery.isPending ? "…" : crewWaitingCount}
              </Badge>
            </div>
            <p className="mt-1 text-xs text-text-muted">Agency safety checks</p>
          </button>
        </div>

        {/* Mode Switcher + Auto-Advance Toggle */}
        <div className="-mb-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-2 sm:-mb-5">
          <div
            role="tablist"
            aria-label="Partner workspace modes"
            className="-mb-px flex items-center gap-1 overflow-x-auto whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === "review"}
              onClick={() => switchMode("review")}
              className={[
                "inline-flex min-h-11 shrink-0 items-center gap-2 border-b-2 px-3.5 text-sm font-semibold transition-colors",
                mode === "review"
                  ? "border-action text-navy-900"
                  : "border-transparent text-text-secondary hover:border-line-strong hover:text-text",
              ].join(" ")}
            >
              <span>Needs review</span>
              <Badge tone={reviewCount > 0 ? "warning" : "neutral"} className="tabular-nums">
                {allReviewQuery.isPending ? "…" : `${reviewCount}${reviewMore ? "+" : ""}`}
              </Badge>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={mode === "directory"}
              onClick={() => switchMode("directory")}
              className={[
                "inline-flex min-h-11 shrink-0 items-center gap-2 border-b-2 px-3.5 text-sm font-semibold transition-colors",
                mode === "directory"
                  ? "border-action text-navy-900"
                  : "border-transparent text-text-secondary hover:border-line-strong hover:text-text",
              ].join(" ")}
            >
              <span>All partners</span>
              <Badge tone="neutral" className="tabular-nums">
                {allDirectoryQuery.isPending
                  ? "…"
                  : `${totalDirectoryCount}${totalDirectoryMore ? "+" : ""}`}
              </Badge>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={mode === "crew-documents"}
              onClick={() => switchMode("crew-documents")}
              className={[
                "inline-flex min-h-11 shrink-0 items-center gap-2 border-b-2 px-3.5 text-sm font-semibold transition-colors",
                mode === "crew-documents"
                  ? "border-action text-navy-900"
                  : "border-transparent text-text-secondary hover:border-line-strong hover:text-text",
              ].join(" ")}
            >
              <span>Crew documents</span>
              <Badge tone={crewWaitingCount > 0 ? "info" : "neutral"} className="tabular-nums">
                {crewPendingQuery.isPending ? "…" : crewWaitingCount}
              </Badge>
            </button>
          </div>

          {mode === "review" ? (
            <label className="mb-1 inline-flex cursor-pointer items-center gap-2 rounded-control border border-line bg-canvas px-2.5 py-1.5 text-xs font-medium text-text">
              <input
                type="checkbox"
                checked={autoAdvance}
                onChange={(event) => {
                  const next = event.target.checked;
                  setAutoAdvance(next);
                  toast.notify(next ? "Auto-advance enabled." : "Auto-advance paused.");
                }}
                className="h-3.5 w-3.5 accent-navy-700"
              />
              <span>Auto-advance after decision</span>
            </label>
          ) : null}
        </div>
      </Card>

      {/* Main Content Area */}
      {mode === "crew-documents" ? (
        <div className="pb-6">
          <CrewVerificationWorkspace
            onOpenPartner={(partnerId) => {
              setMode("directory");
              syncModeUrl("directory");
              openFromDirectory(partnerId, "work");
            }}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[380px_minmax(0,1fr)]">
          <div
            className={[
              "min-w-0",
              showDetailOnMobile ? "hidden lg:block" : "block",
            ].join(" ")}
          >
            {mode === "review" ? (
              <UnifiedQueuePane
                selectedApplicationId={effectiveApplicationId}
                activeTabId={queueTabId}
                onTabChange={setQueueTabId}
                track={queueTrack}
                onTrackChange={setQueueTrack}
                search={queueSearch}
                onSearchChange={setQueueSearch}
                onSelect={openFromQueue}
                onVisibleIdsChange={setVisibleQueueIds}
              />
            ) : (
              <UnifiedDirectoryPane
                filters={dirFilters}
                onFiltersChange={setDirFilters}
                selectedPartnerId={effectivePartnerId}
                onSelect={(partnerId) => openFromDirectory(partnerId, "overview")}
                onVisibleIdsChange={setVisibleDirectoryIds}
              />
            )}
          </div>

          <div
            className={[
              "min-w-0",
              showDetailOnMobile ? "block" : "hidden lg:block",
            ].join(" ")}
          >
            <PartnerUnifiedInspector
              partnerId={mode === "directory" ? effectivePartnerId : null}
              applicationId={mode === "review" ? effectiveApplicationId : null}
              activeTab={inspectorTab}
              onTabChange={setInspectorTab}
              sourceMode={mode}
              onMobileBack={() => {
                setShowDetailOnMobile(false);
                if (window.history.state?.detailOpen) {
                  window.history.back();
                }
              }}
              onDecisionCommitted={handleDecisionCommitted}
            />
          </div>
        </div>
      )}

      {/* Keyboard Triage Shortcuts Dialog */}
      {shortcutsOpen ? (
        <Dialog
          open
          onOpenChange={setShortcutsOpen}
          title="Keyboard triage shortcuts"
          description="Navigate the queue and switch inspector sections without leaving the keyboard."
          footer={
            <Button variant="outline" size="sm" onClick={() => setShortcutsOpen(false)}>
              Close
            </Button>
          }
        >
          <ul className="m-0 list-none space-y-2.5 p-0 text-xs">
            <li className="flex items-center justify-between">
              <span className="text-text-secondary">Next row in list</span>
              <kbd className="rounded border border-line bg-surface-sunken px-2 py-0.5 font-mono font-semibold text-text">
                J / ↓
              </kbd>
            </li>
            <li className="flex items-center justify-between">
              <span className="text-text-secondary">Previous row in list</span>
              <kbd className="rounded border border-line bg-surface-sunken px-2 py-0.5 font-mono font-semibold text-text">
                K / ↑
              </kbd>
            </li>
            <li className="flex items-center justify-between">
              <span className="text-text-secondary">Inspector tabs</span>
              <kbd className="rounded border border-line bg-surface-sunken px-2 py-0.5 font-mono font-semibold text-text">
                1 – 4
              </kbd>
            </li>
            <li className="flex items-center justify-between">
              <span className="text-text-secondary">Close popover / mobile detail</span>
              <kbd className="rounded border border-line bg-surface-sunken px-2 py-0.5 font-mono font-semibold text-text">
                Esc
              </kbd>
            </li>
          </ul>
        </Dialog>
      ) : null}
    </div>
  );
}
